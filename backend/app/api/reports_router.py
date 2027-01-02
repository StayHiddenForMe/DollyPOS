import io
import json
import uuid
from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func, desc, or_, extract
from datetime import datetime, timedelta, date
from typing import Optional, List, Dict, Any
from collections import defaultdict

from app.core.database import get_db
from app.api.auth_router import get_current_user, require_owner
from app.models.user import User
from app.models.settings import StoreSettings
from app.models.invoice import Invoice, InvoiceItem, PaymentMode
from app.models.expense import Expense
from app.models.product import Product
from app.models.category import Category, Subcategory
from app.models.customer import Customer
from app.models.vendor import Vendor
from app.models.purchase import Purchase, PurchaseItem
from app.models.return_order import ReturnOrder, ReturnType
from app.services.analytics_service import analytics_service
from app.models.financial_year import FinancialYear
from app.services.accounting_service import accounting_service
from app.core.timezone import (
    get_ist_now,
    get_ist_today,
    get_ist_day_bounds_in_utc,
    get_ist_month_bounds_in_utc,
    get_ist_year_bounds_in_utc,
    convert_utc_to_ist
)

router = APIRouter(prefix="/reports", tags=["Reports & Analytics"])

@router.get("/sales-summary")
def get_sales_report(
    period: str = Query("monthly", description="daily, weekly, monthly, yearly, fy, all, custom"),
    start_date: Optional[str] = Query(None, description="YYYY-MM-DD for custom range"),
    end_date: Optional[str] = Query(None, description="YYYY-MM-DD for custom range"),
    fy_code: Optional[str] = Query(None, description="e.g. FY 2026-27"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    fy_label = None
    clean_fy = None if (fy_code is None or hasattr(fy_code, 'default')) else (str(fy_code).strip() or None)
    clean_period = str(period.default if hasattr(period, 'default') else period or "monthly")
    if (clean_period in ["fy", "current_fy", "previous_fy"]) or clean_fy:
        if clean_fy:
            fy_obj = db.query(FinancialYear).filter(FinancialYear.fy_code == clean_fy).first()
        elif clean_period == "previous_fy":
            curr_fy = accounting_service.get_or_create_current_fy(db)
            prev_code = f"FY {curr_fy.start_date.year - 1}-{str(curr_fy.end_date.year - 1)[-2:]}"
            fy_obj = db.query(FinancialYear).filter(FinancialYear.fy_code == prev_code).first()
        else:
            fy_obj = accounting_service.get_or_create_current_fy(db)

        if fy_obj:
            start_dt, _ = get_ist_day_bounds_in_utc(fy_obj.start_date)
            _, end_dt = get_ist_day_bounds_in_utc(fy_obj.end_date)
            fy_label = fy_obj.fy_code
        else:
            start_dt, end_dt = get_ist_year_bounds_in_utc()
    elif period == "all":
        start_dt = datetime(2000, 1, 1, 0, 0, 0)
        _, end_dt = get_ist_day_bounds_in_utc()
    elif period == "custom" and start_date:
        s_date = datetime.strptime(start_date.strip(), "%Y-%m-%d").date() if len(start_date.strip()) == 10 else datetime.fromisoformat(start_date).date()
        e_date = datetime.strptime(end_date.strip(), "%Y-%m-%d").date() if (end_date and len(end_date.strip()) == 10) else (datetime.fromisoformat(end_date).date() if end_date else get_ist_today())
        start_dt, _ = get_ist_day_bounds_in_utc(s_date)
        _, end_dt = get_ist_day_bounds_in_utc(e_date)
    elif period == "daily":
        start_dt, end_dt = get_ist_day_bounds_in_utc()
    elif period == "weekly":
        _, end_dt = get_ist_day_bounds_in_utc()
        start_dt = end_dt - timedelta(days=7)
    elif period == "yearly":
        start_dt, end_dt = get_ist_year_bounds_in_utc()
    else:  # monthly default
        start_dt, end_dt = get_ist_month_bounds_in_utc()

    invoices = db.query(Invoice).options(joinedload(Invoice.items)).filter(
        Invoice.created_at >= start_dt,
        Invoice.created_at <= end_dt,
        Invoice.is_cancelled == False,
        Invoice.is_held == False
    ).all()

    total_sales = sum(i.grand_total for i in invoices)
    total_tax = sum(i.tax_amount for i in invoices)
    total_discount = sum(
        0.0 if (getattr(i, 'discount_type', None) == 'RETURN_EXCHANGE' or (i.notes and 'Exchange for Return' in str(i.notes)))
        else float(i.discount_amount or 0.0)
        for i in invoices
    )
    bill_count = len(invoices)

    total_cogs = 0.0
    total_units_sold = 0
    product_sales_map = {}

    for inv in invoices:
        for itm in inv.items:
            total_cogs += (itm.cost_price or 0.0) * itm.quantity
            total_units_sold += itm.quantity

            if itm.product_id:
                if itm.product_id not in product_sales_map:
                    product_sales_map[itm.product_id] = {
                        "name": itm.item_name,
                        "barcode": itm.barcode,
                        "quantity_sold": 0,
                        "revenue": 0.0
                    }
                product_sales_map[itm.product_id]["quantity_sold"] += itm.quantity
                product_sales_map[itm.product_id]["revenue"] += itm.total_price

    cash_total = sum(i.paid_amount for i in invoices if i.payment_mode == PaymentMode.CASH)
    upi_total = sum(i.paid_amount for i in invoices if i.payment_mode == PaymentMode.UPI)
    credit_total = sum(i.due_amount for i in invoices if i.payment_mode == PaymentMode.CREDIT_KHATA or i.due_amount > 0)

    # Refunds in same period
    refunds = db.query(ReturnOrder).options(joinedload(ReturnOrder.items)).filter(
        ReturnOrder.created_at >= start_dt,
        ReturnOrder.created_at <= end_dt
    ).all()
    total_refunds = sum(r.total_refund_amount for r in refunds)
    cash_refunds = sum(r.total_refund_amount for r in refunds if r.return_type in [ReturnType.REFUND_CASH, ReturnType.REFUND_UPI])
    exchange_refunds = sum(r.total_refund_amount for r in refunds if r.return_type == ReturnType.EXCHANGE)
    refund_count = len(refunds)

    # Calculate returned COGS (wholesale cost of items restocked into inventory)
    returned_cogs = 0.0
    for r in refunds:
        for itm in r.items:
            if itm.restocked:
                cost_found = None
                if r.invoice_id:
                    inv_item = db.query(InvoiceItem).filter(
                        InvoiceItem.invoice_id == r.invoice_id,
                        (InvoiceItem.product_id == itm.product_id) | (InvoiceItem.barcode == itm.barcode)
                    ).first()
                    if inv_item and inv_item.cost_price is not None:
                        cost_found = float(inv_item.cost_price)
                if cost_found is None:
                    p_obj = None
                    if itm.product_id:
                        p_obj = db.query(Product).filter(Product.id == itm.product_id).first()
                    elif itm.barcode:
                        p_obj = db.query(Product).filter(Product.barcode == itm.barcode).first()
                    if p_obj:
                        cost_found = float(p_obj.purchase_price or 0.0) + float(getattr(p_obj, "transportation_cost", 0.0) or 0.0)
                if cost_found is not None:
                    returned_cogs += cost_found * itm.quantity

    net_cogs = max(0.0, total_cogs - returned_cogs)

    # Returned GST: Tax reversed on customer returns (Credit Note rule)
    returned_tax = 0.0
    for r in refunds:
        for itm in r.items:
            t_amt = float(itm.tax_amount or 0.0)
            if t_amt <= 0.0 and itm.tax_percent:
                t_amt = round((float(itm.refund_price or 0.0) * float(itm.tax_percent) / 100.0) * itm.quantity, 2)
            returned_tax += t_amt

    net_tax = max(0.0, total_tax - returned_tax)

    # Net Sales: Real turnover kept by store excluding net tax liability.
    # Deducts Cash/UPI refunds, store credit issued out of the till, and net GST collected (which is owed to the government).
    # Note: Exchange returns are item swaps where the replacement invoice grand_total was already adjusted.
    net_sales = max(0.0, total_sales - cash_refunds - net_tax)

    gross_profit = round(net_sales - net_cogs, 2)
    gross_margin_percent = round((gross_profit / net_sales * 100), 2) if net_sales > 0 else 0.0

    # Expenses in same period
    expenses = db.query(Expense).filter(
        Expense.expense_date >= start_dt,
        Expense.expense_date <= end_dt
    ).all()

    expenses_total = sum(e.amount for e in expenses)

    expense_categories = {}
    for e in expenses:
        cat = e.category or "MISCELLANEOUS"
        expense_categories[cat] = expense_categories.get(cat, 0.0) + e.amount

    take_home_net_profit = round(gross_profit - expenses_total, 2)
    avg_bill_value = round(total_sales / bill_count, 2) if bill_count > 0 else 0.0

    # Fast-moving products (Top 8 sorted by quantity)
    fast_moving = sorted(product_sales_map.values(), key=lambda x: x["quantity_sold"], reverse=True)[:8]

    # Dead stock & Slow moving (unsold in 365+ days / >1 Year)
    cutoff_dead = datetime.utcnow() - timedelta(days=365)
    dead_stock_totals = db.query(
        func.sum(Product.stock_quantity * (Product.purchase_price + func.coalesce(Product.transportation_cost, 0.0))).label("trapped_capital"),
        func.count(Product.id).label("total_count")
    ).filter(
        Product.is_active == True,
        Product.stock_quantity > 0,
        (
            (Product.last_sold_at != None) & (Product.last_sold_at < cutoff_dead)
        ) | (
            (Product.last_sold_at == None) & (Product.created_at < cutoff_dead)
        )
    ).first()

    dead_stock_data = analytics_service.get_dead_stock(db, days=365, limit=50)
    dead_stock_trapped = round(float(dead_stock_totals.trapped_capital or 0.0), 2) if dead_stock_totals else 0.0
    dead_stock_count = int(dead_stock_totals.total_count or 0) if dead_stock_totals else 0

    return {
        "period": period,
        "fy_code": fy_label or (accounting_service.get_or_create_current_fy(db).fy_code),
        "start_date": start_dt.isoformat(),
        "end_date": end_dt.isoformat(),
        "bill_count": bill_count,
        "total_sales": round(total_sales, 2),
        "net_sales": round(net_sales, 2),
        "total_cogs": round(net_cogs, 2),
        "gross_cogs": round(total_cogs, 2),
        "returned_cogs": round(returned_cogs, 2),
        "gross_profit": round(gross_profit, 2),
        "gross_margin_percent": gross_margin_percent,
        "total_units_sold": total_units_sold,
        "avg_bill_value": avg_bill_value,
        "total_tax": round(net_tax, 2),
        "gross_tax": round(total_tax, 2),
        "returned_tax": round(returned_tax, 2),
        "net_tax": round(net_tax, 2),
        "total_discount": round(total_discount, 2),
        "total_refunds": round(total_refunds, 2),
        "cash_refunds": round(cash_refunds, 2),
        "exchange_refunds": round(exchange_refunds, 2),
        "store_credit_refunds": 0.0,
        "refund_count": refund_count,
        "cash_total": round(cash_total, 2),
        "upi_total": round(upi_total, 2),
        "credit_total": round(credit_total, 2),
        "expenses_total": round(expenses_total, 2),
        "expense_breakdown": [{"category": k, "amount": round(v, 2)} for k, v in expense_categories.items()],
        "take_home_net_profit": take_home_net_profit,
        "fast_moving_products": fast_moving,
        "dead_stock_summary": {
            "dead_stock_products": dead_stock_data,
            "total_trapped_capital": dead_stock_trapped,
            "dead_stock_count": dead_stock_count
        }
    }

@router.get("/yoy-comparison")
def get_yoy_comparison(
    query: str = Query("Raincoat", description="Search product name or keyword (e.g. Raincoat, Holi, Kurta, Frock, Boys Wear)"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Year-over-Year (YoY) Deep Analytics & Seasonality Comparison Engine:
    Enterprise-grade analysis for any product keyword or category across multi-year history,
    monthly seasonality with peak detection, attribute breakdown (sleeves, department),
    subcategory growth & profitability matrix, and itemized product performance ranking.
    """
    clean_q = (query.default if hasattr(query, 'default') else str(query or "")).strip() or "Raincoat"
    ist_now = get_ist_now()
    current_year = ist_now.year

    # Helper function to detect sleeve style
    def detect_sleeve(name: str, desc: str = "", tags: str = "") -> str:
        text = f"{name} {desc} {tags}".lower()
        if any(w in text for w in ["full sleeve", "full-sleeve", "fullsleeve", "full_sleeve", "full"]):
            return "Full Sleeves"
        elif any(w in text for w in ["half sleeve", "half-sleeve", "halfsleeve", "half_sleeve", "half"]):
            return "Half Sleeves"
        elif any(w in text for w in ["sleeveless", "without sleeve"]):
            return "Sleeveless"
        elif "3/4" in text or "three quarter" in text:
            return "3/4th Sleeves"
        return "Regular / Standard"

    # Helper function to detect department / gender
    def detect_dept(p: Optional[Product], name: str) -> str:
        if p and p.gender:
            g = p.gender.strip().lower()
            if "boy" in g:
                return "Boys Wear"
            elif "girl" in g:
                return "Girls Wear"
            elif any(w in g for w in ["infant", "baby", "born"]):
                return "Infant & Baby"
            elif "unisex" in g:
                return "Unisex"
        text = name.lower()
        if "boy" in text or "baba" in text:
            return "Boys Wear"
        elif "girl" in text or "frock" in text or "skirt" in text:
            return "Girls Wear"
        elif any(w in text for w in ["baby", "infant", "new born", "born"]):
            return "Infant & Baby"
        return "Unisex / General"

    # 1. Fetch matching active products in inventory
    matching_prods = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(
        Product.is_active == True,
        or_(
            Product.name.ilike(f"%{clean_q}%"),
            Product.brand.ilike(f"%{clean_q}%"),
            Product.tags.ilike(f"%{clean_q}%"),
            Product.category.has(Category.name.ilike(f"%{clean_q}%")),
            Product.subcategory.has(Subcategory.name.ilike(f"%{clean_q}%"))
        )
    ).all()

    matching_prod_ids = {p.id for p in matching_prods}
    prod_lookup = {p.id: p for p in matching_prods}

    # 2. Fetch invoice items matching product IDs or query string
    if matching_prod_ids:
        items_query = db.query(InvoiceItem, Invoice.created_at)\
            .join(Invoice, Invoice.id == InvoiceItem.invoice_id)\
            .filter(Invoice.is_cancelled == False)\
            .filter(
                or_(
                    InvoiceItem.item_name.ilike(f"%{clean_q}%"),
                    InvoiceItem.product_id.in_(matching_prod_ids)
                )
            ).all()
    else:
        items_query = db.query(InvoiceItem, Invoice.created_at)\
            .join(Invoice, Invoice.id == InvoiceItem.invoice_id)\
            .filter(Invoice.is_cancelled == False)\
            .filter(InvoiceItem.item_name.ilike(f"%{clean_q}%")).all()

    # If any invoice item has product_id not in prod_lookup, fetch it
    missing_pids = {item.product_id for item, _ in items_query if item.product_id and item.product_id not in prod_lookup}
    if missing_pids:
        extra_prods = db.query(Product).options(
            joinedload(Product.category),
            joinedload(Product.subcategory)
        ).filter(Product.id.in_(missing_pids)).all()
        for ep in extra_prods:
            prod_lookup[ep.id] = ep

    # 3. Aggregations
    yearly_data = defaultdict(lambda: {"units_sold": 0, "revenue": 0.0, "cogs": 0.0, "gross_profit": 0.0, "bill_count": 0})
    monthly_trend = defaultdict(lambda: {"units": 0, "revenue": 0.0})

    MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    seasonality_months = {
        i: {
            "month_num": i,
            "month_name": MONTH_NAMES[i - 1],
            "units": 0,
            "revenue": 0.0,
            "top_product_name": "",
            "top_product_units": 0,
            "_prod_counts": defaultdict(int)
        } for i in range(1, 13)
    }

    # Track subcategory sales
    subcat_sales = defaultdict(lambda: {
        "subcategory_name": "General",
        "category_name": "",
        "this_year_units": 0,
        "this_year_revenue": 0.0,
        "last_year_units": 0,
        "last_year_revenue": 0.0,
        "total_sold_units": 0,
        "total_revenue": 0.0,
        "total_cogs": 0.0,
        "total_gross_profit": 0.0
    })

    # Track attribute sales
    sleeve_map = defaultdict(lambda: {"units_sold": 0, "revenue": 0.0, "in_stock": 0})
    dept_map = defaultdict(lambda: {"units_sold": 0, "revenue": 0.0, "in_stock": 0})

    # Track product sales
    prod_sales_map = defaultdict(lambda: {"sold_units": 0, "revenue": 0.0, "cogs": 0.0, "gross_profit": 0.0})

    for item, created_at in items_query:
        ist_created = convert_utc_to_ist(created_at) if created_at else None
        if not ist_created:
            continue
        yr = ist_created.year
        m_num = ist_created.month
        month_str = ist_created.strftime("%Y-%m")

        p = prod_lookup.get(item.product_id)
        unit_cost = item.cost_price if (item.cost_price and item.cost_price > 0) else ((p.purchase_price or 0.0) + (getattr(p, 'transportation_cost', 0.0) or 0.0) if p else 0.0)
        cogs = unit_cost * item.quantity
        gp = item.total_price - cogs

        yearly_data[yr]["units_sold"] += item.quantity
        yearly_data[yr]["revenue"] += item.total_price
        yearly_data[yr]["cogs"] += cogs
        yearly_data[yr]["gross_profit"] += gp
        yearly_data[yr]["bill_count"] += 1

        seasonality_months[m_num]["units"] += item.quantity
        seasonality_months[m_num]["revenue"] += item.total_price
        seasonality_months[m_num]["_prod_counts"][item.item_name] += item.quantity

        monthly_trend[month_str]["units"] += item.quantity
        monthly_trend[month_str]["revenue"] += item.total_price

        # Attributes
        slv = detect_sleeve(item.item_name, getattr(p, "description", "") or "", getattr(p, "tags", "") or "")
        dpt = detect_dept(p, item.item_name)
        sleeve_map[slv]["units_sold"] += item.quantity
        sleeve_map[slv]["revenue"] += item.total_price
        dept_map[dpt]["units_sold"] += item.quantity
        dept_map[dpt]["revenue"] += item.total_price

        # Subcategory
        subcat_key = p.subcategory.name if (p and p.subcategory) else ("Uncategorized" if not (p and p.category) else f"{p.category.name} - General")
        cat_key = p.category.name if (p and p.category) else ""
        subcat_entry = subcat_sales[subcat_key]
        subcat_entry["subcategory_name"] = subcat_key
        subcat_entry["category_name"] = cat_key
        subcat_entry["total_sold_units"] += item.quantity
        subcat_entry["total_revenue"] += item.total_price
        subcat_entry["total_cogs"] += cogs
        subcat_entry["total_gross_profit"] += gp
        if yr == current_year:
            subcat_entry["this_year_units"] += item.quantity
            subcat_entry["this_year_revenue"] += item.total_price
        elif yr == current_year - 1:
            subcat_entry["last_year_units"] += item.quantity
            subcat_entry["last_year_revenue"] += item.total_price

        # Product sales
        if item.product_id:
            prod_sales_map[item.product_id]["sold_units"] += item.quantity
            prod_sales_map[item.product_id]["revenue"] += item.total_price
            prod_sales_map[item.product_id]["cogs"] += cogs
            prod_sales_map[item.product_id]["gross_profit"] += gp

    # Complete seasonality top product per month
    for m_num, m_val in seasonality_months.items():
        if m_val["_prod_counts"]:
            top_n, top_q = max(m_val["_prod_counts"].items(), key=lambda x: x[1])
            m_val["top_product_name"] = top_n
            m_val["top_product_units"] = top_q
        del m_val["_prod_counts"]

    seasonality_list = list(seasonality_months.values())
    peak_month_obj = max(seasonality_list, key=lambda x: x["units"])
    lowest_month_obj = min(seasonality_list, key=lambda x: x["units"])

    this_year_stats = yearly_data[current_year]
    last_year_stats = yearly_data[current_year - 1]
    two_years_ago_stats = yearly_data[current_year - 2]

    # Calculate YoY growth %
    if last_year_stats["revenue"] > 0:
        yoy_growth_revenue = round(((this_year_stats["revenue"] - last_year_stats["revenue"]) / last_year_stats["revenue"]) * 100, 1)
        yoy_growth_units = round(((this_year_stats["units_sold"] - last_year_stats["units_sold"]) / last_year_stats["units_sold"]) * 100, 1)
    else:
        yoy_growth_revenue = 100.0 if this_year_stats["revenue"] > 0 else 0.0
        yoy_growth_units = 100.0 if this_year_stats["units_sold"] > 0 else 0.0

    sorted_monthly = [{"month": k, "units": v["units"], "revenue": round(v["revenue"], 2)} for k, v in sorted(monthly_trend.items())][-12:]

    # Inventory summary for matching products
    total_remaining_stock = sum(p.stock_quantity for p in matching_prods)
    total_damaged_stock = sum(p.damaged_quantity or 0 for p in matching_prods)
    total_stock_value = sum(p.stock_quantity * ((p.purchase_price or 0.0) + (getattr(p, 'transportation_cost', 0.0) or 0.0)) for p in matching_prods)

    # Stock by attributes & subcategories
    subcat_stock = defaultdict(lambda: {"in_stock_units": 0, "landed_stock_value": 0.0})
    for p in matching_prods:
        slv = detect_sleeve(p.name, p.description or "", p.tags or "")
        dpt = detect_dept(p, p.name)
        sleeve_map[slv]["in_stock"] += p.stock_quantity
        dept_map[dpt]["in_stock"] += p.stock_quantity

        subcat_key = p.subcategory.name if p.subcategory else ("Uncategorized" if not p.category else f"{p.category.name} - General")
        landed_unit = (p.purchase_price or 0.0) + (getattr(p, 'transportation_cost', 0.0) or 0.0)
        subcat_stock[subcat_key]["in_stock_units"] += p.stock_quantity
        subcat_stock[subcat_key]["landed_stock_value"] += (p.stock_quantity * landed_unit)

    # Subcategory breakdown list
    all_subcat_keys = set(list(subcat_sales.keys()) + list(subcat_stock.keys()))
    subcategories_breakdown = []
    for sk in all_subcat_keys:
        s_data = subcat_sales[sk]
        st_data = subcat_stock[sk]
        ty_u = s_data["this_year_units"]
        ly_u = s_data["last_year_units"]
        growth_u = round(((ty_u - ly_u) / ly_u) * 100, 1) if ly_u > 0 else (100.0 if ty_u > 0 else 0.0)
        tot_rev = s_data["total_revenue"]
        tot_gp = s_data["total_gross_profit"]
        margin_pct = round((tot_gp / max(0.01, tot_rev)) * 100, 1) if tot_rev > 0 else 0.0

        if growth_u >= 25 and ty_u >= 10:
            badge = "🔥 High Growth"
        elif growth_u >= 0 and ty_u > 0:
            badge = "⚡ Steady Performer"
        elif ly_u > 0 and growth_u < 0:
            badge = "📉 Slowing Down"
        else:
            badge = "💤 Low Volume / Emerging"

        subcategories_breakdown.append({
            "subcategory_name": sk,
            "category_name": s_data["category_name"],
            "this_year_units": ty_u,
            "this_year_revenue": round(s_data["this_year_revenue"], 2),
            "last_year_units": ly_u,
            "last_year_revenue": round(s_data["last_year_revenue"], 2),
            "growth_units_percent": growth_u,
            "total_sold_units": s_data["total_sold_units"],
            "total_revenue": round(tot_rev, 2),
            "total_gross_profit": round(tot_gp, 2),
            "gross_margin_percent": margin_pct,
            "in_stock_units": st_data["in_stock_units"],
            "landed_stock_value": round(st_data["landed_stock_value"], 2),
            "badge": badge
        })
    subcategories_breakdown.sort(key=lambda x: (x["this_year_units"], x["total_sold_units"]), reverse=True)

    # Product breakdown
    product_breakdown = []
    for p in matching_prods:
        sold_u = prod_sales_map[p.id]["sold_units"]
        sold_r = round(prod_sales_map[p.id]["revenue"], 2)
        sold_gp = round(prod_sales_map[p.id]["gross_profit"], 2)
        margin_pct = round((sold_gp / max(0.01, sold_r)) * 100, 1) if sold_r > 0 else 0.0
        in_stk = p.stock_quantity
        dmg_qty = p.damaged_quantity or 0
        total_brought = sold_u + in_stk + dmg_qty
        sell_through = round((sold_u / max(1, total_brought)) * 100, 1) if total_brought > 0 else 0.0

        if sell_through >= 75:
            status = "🔥 Best Seller"
        elif sell_through >= 40:
            status = "⚡ Steady Mover"
        else:
            status = "❄️ High Stock Leftover"

        product_breakdown.append({
            "product_id": p.id,
            "name": p.name,
            "barcode": p.barcode,
            "sku": p.sku or "",
            "size": p.size or "",
            "color": p.color or "",
            "category_name": p.category.name if p.category else "",
            "subcategory_name": p.subcategory.name if p.subcategory else "",
            "purchase_price": p.purchase_price,
            "transportation_cost": getattr(p, "transportation_cost", 0.0) or 0.0,
            "effective_cost": round((p.purchase_price or 0.0) + (getattr(p, "transportation_cost", 0.0) or 0.0), 2),
            "selling_price": p.selling_price,
            "sold_units": sold_u,
            "sold_revenue": sold_r,
            "sold_gross_profit": sold_gp,
            "gross_margin_percent": margin_pct,
            "in_stock": in_stk,
            "damaged_quantity": dmg_qty,
            "total_brought": total_brought,
            "sell_through_percent": sell_through,
            "status": status
        })

    product_breakdown.sort(key=lambda x: (x["sold_units"], x["in_stock"]), reverse=True)

    # Size breakdown
    size_sold_map = defaultdict(lambda: {"sold_units": 0, "revenue": 0.0})
    size_stock_map = defaultdict(int)
    size_damage_map = defaultdict(int)

    for item, _ in items_query:
        sz = (item.size or "No Size").strip().upper()
        size_sold_map[sz]["sold_units"] += item.quantity
        size_sold_map[sz]["revenue"] += item.total_price

    for p in matching_prods:
        sz = (p.size or "No Size").strip().upper()
        size_stock_map[sz] += p.stock_quantity
        size_damage_map[sz] += (p.damaged_quantity or 0)

    all_sizes = sorted(list(set(list(size_sold_map.keys()) + list(size_stock_map.keys()))))
    size_breakdown = []
    for sz in all_sizes:
        sold_u = size_sold_map[sz]["sold_units"]
        sold_r = round(size_sold_map[sz]["revenue"], 2)
        in_stk = size_stock_map[sz]
        dmg_u = size_damage_map[sz]
        procured = sold_u + in_stk + dmg_u
        sell_through = round((sold_u / max(1, procured)) * 100, 1) if procured > 0 else 0.0

        if sell_through >= 75:
            status = "🔥 Best Seller"
        elif sell_through >= 40:
            status = "⚡ Steady Mover"
        else:
            status = "❄️ High Stock Leftover"

        size_breakdown.append({
            "size": sz,
            "sold_units": sold_u,
            "sold_revenue": sold_r,
            "in_stock": in_stk,
            "damaged_quantity": dmg_u,
            "total_procured": procured,
            "sell_through_percent": sell_through,
            "status": status
        })
    size_breakdown.sort(key=lambda x: x["sold_units"], reverse=True)

    best_size = size_breakdown[0]["size"] if size_breakdown and size_breakdown[0]["sold_units"] > 0 else "N/A"
    most_stock_size = sorted(size_breakdown, key=lambda x: x["in_stock"], reverse=True)[0]["size"] if size_breakdown and size_breakdown[0]["in_stock"] > 0 else "N/A"
    total_units_sold_all_time = sum(s["sold_units"] for s in size_breakdown)
    overall_sell_through = round((total_units_sold_all_time / max(1, total_units_sold_all_time + total_remaining_stock + total_damaged_stock)) * 100, 1)

    smart_advice = (
        f"🏆 Top-Selling Size: '{best_size}'. Peak demand month: '{peak_month_obj['month_name']}' ({peak_month_obj['units']} units). "
        f"Next season recommendation: Stock up on {best_size} 3 weeks ahead of {peak_month_obj['month_name']}. "
        f"Monitor size '{most_stock_size}' ({size_stock_map.get(most_stock_size, 0)} units in stock) to avoid capital lockup."
        if best_size != "N/A" else f"Catalog currently has {total_remaining_stock} units in stock. Check seasonal promotion."
    )

    return {
        "search_query": clean_q,
        "current_year": current_year,
        "this_year": {
            "year": current_year,
            "units_sold": this_year_stats["units_sold"],
            "revenue": round(this_year_stats["revenue"], 2),
            "gross_profit": round(this_year_stats["gross_profit"], 2),
            "bill_count": this_year_stats["bill_count"]
        },
        "last_year": {
            "year": current_year - 1,
            "units_sold": last_year_stats["units_sold"],
            "revenue": round(last_year_stats["revenue"], 2),
            "gross_profit": round(last_year_stats["gross_profit"], 2),
            "bill_count": last_year_stats["bill_count"]
        },
        "two_years_ago": {
            "year": current_year - 2,
            "units_sold": two_years_ago_stats["units_sold"],
            "revenue": round(two_years_ago_stats["revenue"], 2),
            "gross_profit": round(two_years_ago_stats["gross_profit"], 2),
            "bill_count": two_years_ago_stats["bill_count"]
        },
        "yoy_growth_revenue_percent": yoy_growth_revenue,
        "yoy_growth_units_percent": yoy_growth_units,
        "seasonality_analysis": {
            "peak_month": peak_month_obj["month_name"] if peak_month_obj["units"] > 0 else "N/A",
            "peak_units": peak_month_obj["units"],
            "peak_revenue": round(peak_month_obj["revenue"], 2),
            "lowest_month": lowest_month_obj["month_name"] if lowest_month_obj["units"] > 0 else "N/A",
            "monthly_seasonality": seasonality_list
        },
        "monthly_trend": sorted_monthly,
        "attributes_breakdown": {
            "sleeves": [{"sleeve": k, "units_sold": v["units_sold"], "revenue": round(v["revenue"], 2), "in_stock": v["in_stock"]} for k, v in sorted(sleeve_map.items(), key=lambda x: x[1]["units_sold"], reverse=True)],
            "departments": [{"department": k, "units_sold": v["units_sold"], "revenue": round(v["revenue"], 2), "in_stock": v["in_stock"]} for k, v in sorted(dept_map.items(), key=lambda x: x[1]["units_sold"], reverse=True)]
        },
        "subcategories_breakdown": subcategories_breakdown,
        "inventory_summary": {
            "total_in_stock": total_remaining_stock,
            "total_damaged_stock": total_damaged_stock,
            "total_stock_value": round(total_stock_value, 2),
            "total_sold_all_time": total_units_sold_all_time,
            "overall_sell_through_percent": overall_sell_through,
            "best_selling_size": best_size,
            "most_stock_remaining_size": most_stock_size,
            "smart_advice": smart_advice
        },
        "size_breakdown": size_breakdown,
        "product_breakdown": product_breakdown
    }

@router.get("/category-boom")
def get_category_boom_analysis(
    mode: str = Query("rolling_30", description="rolling_30 or calendar_mtd"),
    current_user: User = Depends(get_current_user), 
    db: Session = Depends(get_db)
):
    """
    Category Boom & Growth Radar:
    Compares category revenue and unit momentum for equal time windows.
    - rolling_30: Last 30 Days vs Prior 30 Days (prevents artificial -100% drops at month start)
    - calendar_mtd: Month-to-Date (Day 1 to Current Day) vs Same Days of Last Month
    """
    from datetime import timedelta
    now_utc = datetime.utcnow()
    ist_today = get_ist_today()

    if mode == "calendar_mtd":
        days_into_month = max(1, ist_today.day)
        curr_start, _ = get_ist_month_bounds_in_utc()
        curr_end = now_utc
        last_m_year = ist_today.year if ist_today.month > 1 else ist_today.year - 1
        last_m_month = ist_today.month - 1 if ist_today.month > 1 else 12
        last_start, _ = get_ist_month_bounds_in_utc(last_m_year, last_m_month)
        prev_start = last_start
        prev_end = last_start + timedelta(days=days_into_month)
    else:
        # Default: Rolling 30-Day Velocity (Apples-to-Apples fair window)
        curr_end = now_utc
        curr_start = curr_end - timedelta(days=30)
        prev_end = curr_start
        prev_start = prev_end - timedelta(days=30)

    categories = db.query(Category).all()
    results = []

    for cat in categories:
        # Current Period Sales
        this_month_items = db.query(func.sum(InvoiceItem.total_price).label("rev"), func.sum(InvoiceItem.quantity).label("qty"))\
                             .join(Invoice, Invoice.id == InvoiceItem.invoice_id)\
                             .join(Product, Product.id == InvoiceItem.product_id)\
                             .filter(Invoice.created_at >= curr_start, Invoice.created_at <= curr_end, Invoice.is_cancelled == False)\
                             .filter(Product.category_id == cat.id).first()

        # Previous Period Sales
        last_month_items = db.query(func.sum(InvoiceItem.total_price).label("rev"), func.sum(InvoiceItem.quantity).label("qty"))\
                             .join(Invoice, Invoice.id == InvoiceItem.invoice_id)\
                             .join(Product, Product.id == InvoiceItem.product_id)\
                             .filter(Invoice.created_at >= prev_start, Invoice.created_at <= prev_end, Invoice.is_cancelled == False)\
                             .filter(Product.category_id == cat.id).first()

        this_rev = this_month_items.rev or 0.0
        this_qty = this_month_items.qty or 0
        last_rev = last_month_items.rev or 0.0
        last_qty = last_month_items.qty or 0

        # Skip categories with zero sales in both periods to avoid prefilled synthetic data
        if this_rev == 0.0 and last_rev == 0.0 and this_qty == 0 and last_qty == 0:
            continue

        growth = round(((this_rev - last_rev) / max(1.0, last_rev)) * 100, 1) if last_rev > 0 else (100.0 if this_rev > 0 else 0.0)

        if growth >= 40:
            status = "🔥 MEGA BOOM"
        elif growth >= 15:
            status = "🚀 HIGH GROWTH"
        elif growth >= -10:
            status = "⚡ STEADY"
        else:
            status = "📉 SLOWDOWN"

        results.append({
            "category_id": cat.id,
            "category_name": cat.name,
            "this_month_revenue": round(this_rev, 2),
            "this_month_units": this_qty,
            "last_month_revenue": round(last_rev, 2),
            "growth_percent": growth,
            "momentum_status": status
        })

    results.sort(key=lambda x: x["growth_percent"], reverse=True)
    return results

def get_festival_date_for_year(fest_key: str, year: int) -> str:
    """
    Perpetual Indian Festival Date Engine.
    Accurate astronomical mapping for 2024-2035, with lunisolar perpetual projection for 2036-2075+.
    """
    KNOWN_DATES: Dict[str, Dict[int, str]] = {
        "DIWALI": {
            2024: "2024-11-01", 2025: "2025-10-20", 2026: "2026-11-08", 2027: "2027-10-29",
            2028: "2028-10-17", 2029: "2029-11-05", 2030: "2030-10-26", 2031: "2031-11-14",
            2032: "2032-11-02", 2033: "2033-10-22", 2034: "2034-11-10", 2035: "2035-10-30"
        },
        "HOLI": {
            2024: "2024-03-25", 2025: "2025-03-14", 2026: "2026-03-04", 2027: "2027-03-22",
            2028: "2028-03-11", 2029: "2029-03-01", 2030: "2030-03-20", 2031: "2031-03-09",
            2032: "2032-03-26", 2033: "2033-03-15", 2034: "2034-03-05", 2035: "2035-03-24"
        },
        "GANESH": {
            2024: "2024-09-07", 2025: "2025-08-27", 2026: "2026-09-14", 2027: "2027-09-04",
            2028: "2028-08-24", 2029: "2029-09-11", 2030: "2030-09-01", 2031: "2031-09-19",
            2032: "2032-09-08", 2033: "2033-08-29", 2034: "2034-09-16", 2035: "2035-09-06"
        },
        "RAKSHA_BANDHAN": {
            2024: "2024-08-19", 2025: "2025-08-09", 2026: "2026-08-28", 2027: "2027-08-17",
            2028: "2028-08-05", 2029: "2029-08-24", 2030: "2030-08-13", 2031: "2031-08-02",
            2032: "2032-08-21", 2033: "2033-08-10", 2034: "2034-08-29", 2035: "2035-08-19"
        },
        "JANMASHTAMI": {
            2024: "2024-08-26", 2025: "2025-08-16", 2026: "2026-09-04", 2027: "2027-08-25",
            2028: "2028-08-13", 2029: "2029-09-01", 2030: "2030-08-21", 2031: "2031-08-10",
            2032: "2032-08-28", 2033: "2033-08-18", 2034: "2034-09-05", 2035: "2035-08-26"
        },
        "NAVRATRI": {
            2024: "2024-10-03", 2025: "2025-09-22", 2026: "2026-10-11", 2027: "2027-09-30",
            2028: "2028-10-19", 2029: "2029-10-08", 2030: "2030-09-28", 2031: "2031-10-16",
            2032: "2032-10-04", 2033: "2033-09-24", 2034: "2034-10-13", 2035: "2035-10-02"
        },
        "DUSSEHRA": {
            2024: "2024-10-12", 2025: "2025-10-02", 2026: "2026-10-20", 2027: "2027-10-09",
            2028: "2028-10-28", 2029: "2029-10-17", 2030: "2030-10-06", 2031: "2031-10-25",
            2032: "2032-10-14", 2033: "2033-10-03", 2034: "2034-10-22", 2035: "2035-10-11"
        },
        "EID_UL_FITR": {
            2024: "2024-04-11", 2025: "2025-03-31", 2026: "2026-03-20", 2027: "2027-03-10",
            2028: "2028-02-27", 2029: "2029-02-15", 2030: "2030-02-05", 2031: "2031-01-25",
            2032: "2032-01-14", 2033: "2033-01-03", 2034: "2034-12-13", 2035: "2035-12-02"
        },
        "SHIVRATRI": {
            2024: "2024-03-08", 2025: "2025-02-26", 2026: "2026-03-17", 2027: "2027-03-06",
            2028: "2028-02-23", 2029: "2029-03-13", 2030: "2030-03-03", 2031: "2031-02-20",
            2032: "2032-03-09", 2033: "2033-02-27", 2034: "2034-03-17", 2035: "2035-03-07"
        },
        "GUDI_PADWA": {
            2024: "2024-04-09", 2025: "2025-03-30", 2026: "2026-03-19", 2027: "2027-04-07",
            2028: "2028-03-27", 2029: "2029-04-14", 2030: "2030-04-03", 2031: "2031-03-24",
            2032: "2032-04-10", 2033: "2033-03-30", 2034: "2034-04-19", 2035: "2035-04-08"
        }
    }

    if fest_key in KNOWN_DATES and year in KNOWN_DATES[fest_key]:
        return KNOWN_DATES[fest_key][year]

    # Perpetual projection for 2036-2075+ based on 19-year Metonic cycle
    if fest_key in KNOWN_DATES:
        base_year = year - 19
        while base_year > 2035:
            base_year -= 19
        while base_year < 2024:
            base_year += 19
        if base_year in KNOWN_DATES[fest_key]:
            base_date_str = KNOWN_DATES[fest_key][base_year]
            month_day = base_date_str[5:]
            return f"{year}-{month_day}"

    return f"{year}-10-25"

class CustomFestivalItemCreate(BaseModel):
    festival_name: str
    item_name: str
    scope: str = "ALL_YEARS"  # "ALL_YEARS" or "THIS_YEAR"
    year: Optional[int] = None

@router.get("/seasonal-calendar")
def get_seasonal_festival_calendar(
    year: Optional[int] = Query(None, description="Year to calculate (e.g. 2025, 2026, 2030, 2035, 2050...)"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Perpetual Indian Festival & Retail Peak Season Calendar.
    Perpetually calculates festival dates, countdowns, stocking advice, and today's active festival alert for ANY year (2024 to 2075+).
    """
    target_year = year or get_ist_today().year
    today_dt = get_ist_today()

    # Load custom items from store settings
    st = db.query(StoreSettings).first()
    custom_items_list = []
    if st and st.custom_festival_items:
        try:
            custom_items_list = json.loads(st.custom_festival_items)
            if not isinstance(custom_items_list, list):
                custom_items_list = []
        except Exception:
            custom_items_list = []

    festivals_db = [
        {
            "name": "Makar Sankranti & Pongal",
            "date": f"{target_year}-01-14",
            "category": "HARVEST_FESTIVAL",
            "icon": "🪁",
            "season": "Winter / Spring",
            "recommended_stock": ["Kite Toy Sets", "Winter Wear Clearance", "Sweets Packaging Bags", "Bright Ethnic Kurta Sets"],
            "stock_lead_days": 14
        },
        {
            "name": "Republic Day Sale",
            "date": f"{target_year}-01-26",
            "category": "NATIONAL",
            "icon": "🇮🇳",
            "season": "Winter",
            "recommended_stock": ["Tri-Color Kids Badges & Ribbons", "School Stationery Sets", "Winter Hoodies"],
            "stock_lead_days": 7
        },
        {
            "name": f"Dolly Toys {target_year - 2002}th Foundation Day & Shop Anniversary 🎉",
            "date": f"{target_year}-02-17",
            "category": "SHOP_ANNIVERSARY",
            "icon": "🎂",
            "season": "Store Foundation Day (Est. 17 Feb 2002)",
            "recommended_stock": ["Anniversary Celebration Offers", "Customer Loyalty Return Gifts", "Kids Free Balloons & Treats"],
            "stock_lead_days": 10
        },
        {
            "name": "Maha Shivratri",
            "date": get_festival_date_for_year("SHIVRATRI", target_year),
            "category": "RELIGIOUS",
            "icon": "🔱",
            "season": "Spring",
            "recommended_stock": ["Traditional Kurtas", "Puja Prop Toys", "Ethnic Frocks"],
            "stock_lead_days": 10
        },
        {
            "name": "Holi & Dhuleti Festival of Colors",
            "date": get_festival_date_for_year("HOLI", target_year),
            "category": "MAJOR_FESTIVAL",
            "icon": "🎨",
            "season": "Summer Arrival",
            "recommended_stock": ["100% Pure Cotton White T-Shirts & Shorts", "Water Guns & Pichkaris", "High-Pressure Water Tanks", "Light Summer Frocks"],
            "stock_lead_days": 21
        },
        {
            "name": "Gudi Padwa & Chaitra Navratri / Ugadi",
            "date": get_festival_date_for_year("GUDI_PADWA", target_year),
            "category": "NEW_YEAR",
            "icon": "🚩",
            "season": "Spring / Summer",
            "recommended_stock": ["Traditional Maharashtrian Dhoti Sets", "Nauvari Sarees for Kids", "Silk Frocks"],
            "stock_lead_days": 14
        },
        {
            "name": "Eid-ul-Fitr",
            "date": get_festival_date_for_year("EID_UL_FITR", target_year),
            "category": "MAJOR_FESTIVAL",
            "icon": "🌙",
            "season": "Summer",
            "recommended_stock": ["Grand Party Wear Sherwanis", "Embroidered Frocks & Gowns", "Musical Toys & Remote Cars for Eidi Gifts"],
            "stock_lead_days": 25
        },
        {
            "name": "Summer Vacation & Back to School Season",
            "date": f"{target_year}-06-01",
            "category": "RETAIL_SEASON",
            "icon": "🎒",
            "season": "Summer / School Reopen",
            "recommended_stock": ["School Backpacks & Trolleys", "Insulated Lunch Boxes & Steel Bottles", "Pencil Cases & Stationary Combos", "Battery Ride-On Trikes"],
            "stock_lead_days": 30
        },
        {
            "name": "Monsoon & Rainwear Season",
            "date": f"{target_year}-07-01",
            "category": "RETAIL_SEASON",
            "icon": "🌧️",
            "season": "Monsoon",
            "recommended_stock": ["Kids Character Raincoats", "Cartoon Umbrellas (LED / Auto-Open)", "Gumboots & Waterproof Sandals", "Waterproof Bag Covers"],
            "stock_lead_days": 20
        },
        {
            "name": "Raksha Bandhan",
            "date": get_festival_date_for_year("RAKSHA_BANDHAN", target_year),
            "category": "SIBLING_FESTIVAL",
            "icon": "🎁",
            "season": "Festive Arrival",
            "recommended_stock": ["Brother-Sister Matching Ethnic Sets", "Gift Toy Packs & Doll Sets", "Kurta Pyjamas & Lehengas"],
            "stock_lead_days": 20
        },
        {
            "name": "Shri Krishna Janmashtami",
            "date": get_festival_date_for_year("JANMASHTAMI", target_year),
            "category": "RELIGIOUS",
            "icon": "🦚",
            "season": "Festive Arrival",
            "recommended_stock": ["Bal Gopal / Kanha Costumes & Mor Pankh Mukuts", "Radha Gopi Lehengas", "Wooden & Plastic Flutes", "Traditional Mojaris"],
            "stock_lead_days": 15
        },
        {
            "name": "Ganesh Chaturthi (10 Days Festival)",
            "date": get_festival_date_for_year("GANESH", target_year),
            "category": "MAJOR_FESTIVAL",
            "icon": "🐘",
            "season": "Festive Peak",
            "recommended_stock": ["Silk Kurta Pajama Sets", "Traditional Dhotis & Waistcoats", "Lehenga Cholis", "Musical Toys & Aarti Props"],
            "stock_lead_days": 21
        },
        {
            "name": "Sharad Navratri & Durga Puja (9 Nights)",
            "date": get_festival_date_for_year("NAVRATRI", target_year),
            "category": "MAJOR_FESTIVAL",
            "icon": "💃",
            "season": "Festive Peak",
            "recommended_stock": ["Mirror-Work Chaniya Cholis", "Kedia & Dhoti Sets", "Dandiya Sticks (Wood & Light)", "Traditional Jewelry Props"],
            "stock_lead_days": 25
        },
        {
            "name": "Dussehra (Vijayadashami)",
            "date": get_festival_date_for_year("DUSSEHRA", target_year),
            "category": "MAJOR_FESTIVAL",
            "icon": "🏹",
            "season": "Festive Peak",
            "recommended_stock": ["Party Wear Suits & Blazers", "Kids Bow-Tie Shirt Sets", "Bow & Arrow Toy Sets", "Action Hero Toys"],
            "stock_lead_days": 15
        },
        {
            "name": "Dhanteras & Diwali Mega Shopping Week",
            "date": get_festival_date_for_year("DIWALI", target_year),
            "category": "MEGA_PEAK",
            "icon": "🪔",
            "season": "Biggest Retail Peak of the Year",
            "recommended_stock": [
                "Heavy Embroidered Lehengas & Gowns",
                "3-Piece Tuxedos & Velvet Blazers",
                "Large Rechargeable Battery Cars & Jeeps",
                "High-Speed Drones, RC Helicopters & Board Games",
                "Festival Gift Boxes & Accessories"
            ],
            "stock_lead_days": 35
        },
        {
            "name": "Bhai Dooj & Dev Uthani Ekadashi",
            "date": f"{target_year}-11-10",
            "category": "FESTIVAL",
            "icon": "✨",
            "season": "Wedding Season Start",
            "recommended_stock": ["Wedding Reception Kids Suits", "Sherwanis", "Designer Frocks", "Sibling Gift Packs"],
            "stock_lead_days": 14
        },
        {
            "name": "Children's Day Bonanza",
            "date": f"{target_year}-11-14",
            "category": "SPECIAL_DAY",
            "icon": "🧸",
            "season": "Winter Peak",
            "recommended_stock": ["STEM Educational Toys", "DIY Craft Kits", "Plush Soft Toys", "Board Games"],
            "stock_lead_days": 10
        },
        {
            "name": "Winter Season & Holiday Collection",
            "date": f"{target_year}-12-01",
            "category": "RETAIL_SEASON",
            "icon": "❄️",
            "season": "Winter",
            "recommended_stock": ["Quilted Jackets & Windcheaters", "Thermal Inners & Woolen Sets", "Caps, Gloves & Booties", "Indoor Games"],
            "stock_lead_days": 25
        },
        {
            "name": "Christmas & New Year Celebration",
            "date": f"{target_year}-12-25",
            "category": "HOLIDAY",
            "icon": "🎄",
            "season": "Year-End Holiday",
            "recommended_stock": ["Santa Costumes & Caps", "Red & White Winter Party Frocks", "Musical Christmas Toys", "Gift Sets"],
            "stock_lead_days": 15
        }
    ]

    calculated = []
    active_today_festivals = []

    for f in festivals_db:
        fest_date = datetime.strptime(f["date"], "%Y-%m-%d").date()
        days_diff = (fest_date - today_dt).days

        is_today = (fest_date == today_dt)
        if is_today:
            active_today_festivals.append(f)

        # Match custom items for this festival and year
        f_custom = [
            it for it in custom_items_list
            if it.get("festival_name", "").strip().lower() == f["name"].strip().lower()
            and (it.get("scope") == "ALL_YEARS" or int(it.get("year", target_year)) == target_year)
        ]

        calculated.append({
            **f,
            "custom_stock": f_custom,
            "days_remaining": days_diff,
            "is_past": days_diff < 0,
            "is_today": is_today,
            "is_upcoming": 0 <= days_diff <= 45,
            "status_text": "TODAY! 🎉" if is_today else (f"in {days_diff} days" if days_diff > 0 else f"{abs(days_diff)} days ago")
        })

    calculated.sort(key=lambda x: x["date"])

    return {
        "year": target_year,
        "today_date": today_dt.strftime("%Y-%m-%d"),
        "has_active_festival_today": len(active_today_festivals) > 0,
        "today_festivals": active_today_festivals,
        "festivals": calculated
    }

@router.post("/festival-custom-item")
def add_custom_festival_item(
    payload: CustomFestivalItemCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Adds a custom stock lead item to a festival (e.g. Colourful Dhoti kurta) for this year or all years."""
    st = db.query(StoreSettings).first()
    if not st:
        st = StoreSettings(shop_name="Dolly Toys and Kids Wear")
        db.add(st)
        db.commit()
        db.refresh(st)

    items = []
    if st.custom_festival_items:
        try:
            items = json.loads(st.custom_festival_items)
            if not isinstance(items, list):
                items = []
        except Exception:
            items = []

    new_item = {
        "id": f"cst_{uuid.uuid4().hex[:10]}",
        "festival_name": payload.festival_name.strip(),
        "item_name": payload.item_name.strip(),
        "scope": payload.scope,
        "year": payload.year or get_ist_today().year,
        "created_at": datetime.utcnow().isoformat()
    }
    items.append(new_item)
    st.custom_festival_items = json.dumps(items)
    db.commit()
    return {"success": True, "item": new_item}

@router.delete("/festival-custom-item/{item_id}")
def delete_custom_festival_item(
    item_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Deletes a custom festival stock lead item."""
    st = db.query(StoreSettings).first()
    if not st or not st.custom_festival_items:
        return {"success": True, "message": "Item deleted"}

    try:
        items = json.loads(st.custom_festival_items)
        if isinstance(items, list):
            items = [it for it in items if str(it.get("id")) != str(item_id)]
            st.custom_festival_items = json.dumps(items)
            db.commit()
    except Exception:
        pass

    return {"success": True, "message": "Item deleted"}

def resolve_report_dates(period: str, start_date: Optional[str] = None, end_date: Optional[str] = None):
    start_dt, end_dt = None, None
    clean_p = (period or "").lower().strip()
    if clean_p in ["daily", "today", "day"]:
        start_dt, end_dt = get_ist_day_bounds_in_utc()
    elif clean_p in ["weekly", "week", "7days"]:
        _, end_dt = get_ist_day_bounds_in_utc()
        start_dt = end_dt - timedelta(days=7)
    elif clean_p in ["monthly", "month", "30days", "this_month"]:
        start_dt, end_dt = get_ist_month_bounds_in_utc()
    elif clean_p in ["current_fy", "fy", "financial_year"]:
        today = get_ist_today()
        start_yr = today.year if today.month >= 4 else today.year - 1
        start_dt, _ = get_ist_day_bounds_in_utc(date(start_yr, 4, 1))
        _, end_dt = get_ist_day_bounds_in_utc(date(start_yr + 1, 3, 31))
    elif clean_p in ["previous_fy", "prev_fy"]:
        today = get_ist_today()
        start_yr = (today.year if today.month >= 4 else today.year - 1) - 1
        start_dt, _ = get_ist_day_bounds_in_utc(date(start_yr, 4, 1))
        _, end_dt = get_ist_day_bounds_in_utc(date(start_yr + 1, 3, 31))
    elif clean_p in ["yearly", "year", "1year", "this_year"]:
        start_dt, end_dt = get_ist_year_bounds_in_utc()
    elif (clean_p == "custom" and start_date) or start_date:
        s_date = datetime.strptime(start_date.strip(), "%Y-%m-%d").date() if len(start_date.strip()) == 10 else datetime.fromisoformat(start_date).date()
        e_date = datetime.strptime(end_date.strip(), "%Y-%m-%d").date() if (end_date and len(end_date.strip()) == 10) else (datetime.fromisoformat(end_date).date() if end_date else get_ist_today())
        start_dt, _ = get_ist_day_bounds_in_utc(s_date)
        _, end_dt = get_ist_day_bounds_in_utc(e_date)
    return start_dt, end_dt

@router.get("/export/sales-excel")
def export_sales_excel(
    period: str = Query("all", description="daily, weekly, monthly, yearly, all, custom"),
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Upgraded Sales & Profitability Register:
    Includes Invoices and Standalone Return Vouchers (RET...), COGS, Realized Gross Profit, 
    Gross Margin %, Taxable Value, CGST, and SGST.
    """
    start_dt, end_dt = resolve_report_dates(period, start_date, end_date)
    query = db.query(Invoice).options(joinedload(Invoice.items)).filter(Invoice.is_cancelled == False, Invoice.is_held == False)
    if start_dt and end_dt:
        query = query.filter(Invoice.created_at >= start_dt, Invoice.created_at <= end_dt)

    invoices = query.all()

    # Query Standalone Return Orders (Cash / UPI refunds that are not item-for-item exchange swaps)
    ret_query = db.query(ReturnOrder).options(
        joinedload(ReturnOrder.items),
        joinedload(ReturnOrder.customer),
        joinedload(ReturnOrder.invoice)
    )
    if start_dt and end_dt:
        ret_query = ret_query.filter(ReturnOrder.created_at >= start_dt, ReturnOrder.created_at <= end_dt)

    return_orders = [r for r in ret_query.all() if r.return_type != ReturnType.EXCHANGE]

    # Combine Invoices and Return Orders, sorted chronologically descending
    combined_records = []
    for inv in invoices:
        combined_records.append(("INVOICE", inv.created_at, inv))
    for ret in return_orders:
        combined_records.append(("RETURN", ret.created_at, ret))

    combined_records.sort(key=lambda x: x[1] if x[1] else datetime.min, reverse=True)

    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Sales & Profitability"

    headers = [
        "Bill Number", "Bill Type", "Date & Time (IST)", "Customer Name", "Customer Phone",
        "Payment Mode", "Subtotal (Rs.)", "Trade Discount (Rs.)", "Exchange Credit Applied (Rs.)",
        "Taxable Value (Rs.)", "CGST (Rs.)", "SGST (Rs.)", "Total Tax GST (Rs.)", "Grand Total (Rs.)",
        "Total Bill COGS (Rs.)", "Realized Gross Profit (Rs.)", "Gross Margin %",
        "Paid Amount (Rs.)", "Due Amount (Rs.)", "Payment Status"
    ]
    ws.append(headers)

    for rec_type, rec_dt, rec_obj in combined_records:
        ist_dt = convert_utc_to_ist(rec_dt)
        date_str = ist_dt.strftime("%d-%m-%Y %I:%M %p") if ist_dt else "-"

        if rec_type == "INVOICE":
            inv = rec_obj
            bill_cogs = sum((itm.cost_price or 0.0) * (itm.quantity or 1) for itm in inv.items)

            is_exchange = (inv.discount_type == "RETURN_EXCHANGE") or (inv.notes and "Exchange for Return" in inv.notes)
            bill_type = "EXCHANGE" if is_exchange else "REGULAR"
            trade_discount = 0.0 if is_exchange else float(inv.discount_amount or 0.0)
            exchange_credit = float(inv.discount_amount or 0.0) if is_exchange else 0.0

            taxable = max(0.0, float(inv.subtotal or 0.0) - trade_discount)
            gross_profit = round(taxable - bill_cogs, 2)
            margin = round((gross_profit / taxable * 100.0), 2) if taxable > 0 else 0.0
            cgst = round((inv.cgst_amount or (inv.tax_amount / 2.0 if inv.tax_amount else 0.0)), 2)
            sgst = round((inv.sgst_amount or (inv.tax_amount / 2.0 if inv.tax_amount else 0.0)), 2)
            mode_str = inv.payment_mode.value if hasattr(inv.payment_mode, 'value') else str(inv.payment_mode or '')
            status_str = inv.payment_status.value if hasattr(inv.payment_status, 'value') else str(inv.payment_status or '')

            ws.append([
                inv.bill_number,
                bill_type,
                date_str,
                inv.customer_name or "Walk-in Customer",
                inv.customer_phone or "-",
                mode_str,
                round(float(inv.subtotal or 0.0), 2),
                round(trade_discount, 2),
                round(exchange_credit, 2),
                round(taxable, 2),
                cgst,
                sgst,
                round(inv.tax_amount or 0.0, 2),
                round(inv.grand_total or 0.0, 2),
                round(bill_cogs, 2),
                gross_profit,
                f"{margin}%",
                round(inv.paid_amount or 0.0, 2),
                round(inv.due_amount or 0.0, 2),
                status_str
            ])
        else:
            # Standalone RETURN VOUCHER (RET...)
            ret = rec_obj
            ret_items = ret.items or []
            ret_gross = float(ret.total_refund_amount or 0.0)
            ret_tax = sum(float(itm.tax_amount or 0.0) for itm in ret_items)
            ret_cgst = sum(float(itm.cgst_amount or (itm.tax_amount / 2.0 if itm.tax_amount else 0.0)) for itm in ret_items)
            ret_sgst = sum(float(itm.sgst_amount or (itm.tax_amount / 2.0 if itm.tax_amount else 0.0)) for itm in ret_items)

            if ret_tax <= 0.0:
                for itm in ret_items:
                    if itm.tax_percent:
                        t = round((float(itm.refund_price or 0.0) * float(itm.tax_percent) / 100.0) * itm.quantity, 2)
                        ret_tax += t
                        ret_cgst += t / 2.0
                        ret_sgst += t / 2.0

            ret_subtotal = sum(float(itm.refund_price or 0.0) * itm.quantity for itm in ret_items)
            if ret_subtotal <= 0.0:
                ret_subtotal = max(0.0, ret_gross - ret_tax)

            ret_taxable = max(0.0, ret_gross - ret_tax) if ret_tax > 0 else ret_subtotal

            ret_cogs = 0.0
            for itm in ret_items:
                if itm.restocked:
                    c_price = None
                    if itm.product_id:
                        p_obj = db.query(Product).filter(Product.id == itm.product_id).first()
                        if p_obj:
                            c_price = float(p_obj.average_landed_cost or (p_obj.purchase_price + (getattr(p_obj, "transportation_cost", 0.0) or 0.0)))
                    if c_price is None and itm.barcode:
                        p_obj = db.query(Product).filter(Product.barcode == itm.barcode).first()
                        if p_obj:
                            c_price = float(p_obj.average_landed_cost or (p_obj.purchase_price + (getattr(p_obj, "transportation_cost", 0.0) or 0.0)))
                    if c_price is None:
                        c_price = float(itm.refund_price or 0.0) * 0.70
                    ret_cogs += c_price * itm.quantity

            ret_profit = round(ret_taxable - ret_cogs, 2)
            ret_margin = round((ret_profit / ret_taxable * 100.0), 2) if ret_taxable > 0 else 0.0

            cust_name = (ret.customer.name if ret.customer and ret.customer.name else (ret.invoice.customer_name if ret.invoice and ret.invoice.customer_name else "Walk-in Customer"))
            cust_phone = (ret.customer.phone if ret.customer and ret.customer.phone else (ret.invoice.customer_phone if ret.invoice and ret.invoice.customer_phone else "-"))
            mode_val = ret.return_type.value if hasattr(ret.return_type, 'value') else str(ret.return_type or "")
            mode_str = mode_val.replace("REFUND_", "")

            # Output negative figures so Excel column SUMs accurately compute Net Turnover, Net Tax, and Net COGS
            ws.append([
                ret.return_number,
                "RETURN VOUCHER",
                date_str,
                cust_name,
                cust_phone,
                mode_str,
                -round(ret_subtotal, 2),
                0.0,
                0.0,
                -round(ret_taxable, 2),
                -round(ret_cgst, 2),
                -round(ret_sgst, 2),
                -round(ret_tax, 2),
                -round(ret_gross, 2),
                -round(ret_cogs, 2),
                -round(ret_profit, 2),
                f"{ret_margin}%",
                -round(ret_gross, 2),
                0.0,
                "REFUNDED"
            ])

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    filename = f"DollyToys_SalesProfitRegister_{period}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

@router.get("/export/pnl-excel")
def export_pnl_excel(
    period: str = Query("monthly", description="daily, weekly, monthly, yearly, all, custom"),
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Executive Profit & Loss (P&L) Statement:
    Revenue, Returns, Discounts, Landed COGS, Gross Profit, Operating Expenses & Net Earnings.
    """
    start_dt, end_dt = resolve_report_dates(period, start_date, end_date)

    inv_q = db.query(Invoice).options(joinedload(Invoice.items)).filter(Invoice.is_cancelled == False, Invoice.is_held == False)
    if start_dt and end_dt:
        inv_q = inv_q.filter(Invoice.created_at >= start_dt, Invoice.created_at <= end_dt)
    invoices = inv_q.all()

    gross_sales = sum(i.grand_total for i in invoices)
    total_discounts = sum(
        0.0 if (getattr(i, 'discount_type', None) == 'RETURN_EXCHANGE' or (i.notes and 'Exchange for Return' in str(i.notes)))
        else float(i.discount_amount or 0.0)
        for i in invoices
    )
    total_tax = sum(i.tax_amount for i in invoices)
    bill_count = len(invoices)

    ret_q = db.query(ReturnOrder).options(joinedload(ReturnOrder.items))
    if start_dt and end_dt:
        ret_q = ret_q.filter(ReturnOrder.created_at >= start_dt, ReturnOrder.created_at <= end_dt)
    refunds = ret_q.all()

    total_returns = sum(r.total_refund_amount for r in refunds)
    cash_refunds = sum(r.total_refund_amount for r in refunds if r.return_type in [ReturnType.REFUND_CASH, ReturnType.REFUND_UPI])
    exchange_refunds = sum(r.total_refund_amount for r in refunds if r.return_type == ReturnType.EXCHANGE)
    till_refunds = cash_refunds

    total_cogs = 0.0
    for inv in invoices:
        for itm in inv.items:
            total_cogs += (itm.cost_price or 0.0) * itm.quantity

    returned_cogs = 0.0
    for r in refunds:
        for itm in r.items:
            if itm.restocked and itm.product_id:
                p_obj = db.query(Product).filter(Product.id == itm.product_id).first()
                if p_obj:
                    cost = float(p_obj.purchase_price or 0.0) + float(getattr(p_obj, "transportation_cost", 0.0) or 0.0)
                    returned_cogs += cost * itm.quantity

    returned_tax = 0.0
    for r in refunds:
        for itm in r.items:
            t_amt = float(itm.tax_amount or 0.0)
            if t_amt <= 0.0 and itm.tax_percent:
                t_amt = round((float(itm.refund_price or 0.0) * float(itm.tax_percent) / 100.0) * itm.quantity, 2)
            returned_tax += t_amt

    gross_tax = total_tax
    net_tax = max(0.0, gross_tax - returned_tax)

    net_cogs = max(0.0, total_cogs - returned_cogs)
    net_sales_revenue = max(0.0, gross_sales - till_refunds - net_tax)
    gross_profit = round(net_sales_revenue - net_cogs, 2)
    gross_margin_pct = round((gross_profit / net_sales_revenue * 100.0), 2) if net_sales_revenue > 0 else 0.0

    exp_q = db.query(Expense)
    if start_dt and end_dt:
        exp_q = exp_q.filter(Expense.expense_date >= start_dt, Expense.expense_date <= end_dt)
    expenses = exp_q.all()

    expense_breakdown = {}
    for e in expenses:
        cat_key = e.category.value if hasattr(e.category, 'value') else str(e.category or 'MISCELLANEOUS')
        expense_breakdown[cat_key] = expense_breakdown.get(cat_key, 0.0) + float(e.amount or 0.0)

    total_operating_expenses = sum(expense_breakdown.values())
    net_operating_profit = round(gross_profit - total_operating_expenses, 2)
    net_margin_pct = round((net_operating_profit / net_sales_revenue * 100.0), 2) if net_sales_revenue > 0 else 0.0

    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Profit & Loss Statement"

    ws.append(["DOLLY TOYS & KIDS WEAR - EXECUTIVE PROFIT & LOSS STATEMENT"])
    date_label = f"{start_dt.strftime('%d-%m-%Y')} to {end_dt.strftime('%d-%m-%Y')}" if (start_dt and end_dt) else "All-Time Lifecycle"
    ws.append(["Report Period:", date_label])
    ws.append(["Generated At:", datetime.now().strftime("%d-%m-%Y %I:%M %p")])
    ws.append([])

    ws.append(["PARTICULARS", "AMOUNT (Rs.)"])
    ws.append(["1. OPERATING REVENUE"])
    ws.append(["   Gross Sales Amount (Customer Billed)", round(gross_sales, 2)])
    ws.append(["   Less: Cash & Store Credit Customer Refunds", round(till_refunds, 2)])
    if exchange_refunds > 0:
        ws.append(["   -> Note: Item Exchanges (Swaps Settled via Replacement Bills)", round(exchange_refunds, 2)])
    ws.append(["   GST Tax Accounting Breakdown:"])
    ws.append(["      - Gross GST Collected on Sales", round(gross_tax, 2)])
    ws.append(["      - Less: GST Refunded / Reversed on Returns", round(returned_tax, 2)])
    ws.append(["      = Net GST Liability (Payable to Govt)", round(net_tax, 2)])
    ws.append(["   Less: Net GST Liability (Govt Tax Reserve)", round(net_tax, 2)])
    ws.append(["   = Net Store Sales Revenue (Tax-Free)", round(net_sales_revenue, 2)])
    ws.append([])

    ws.append(["2. COST OF GOODS SOLD (COGS)"])
    ws.append(["   Total Landed Cost of Products Sold", round(net_cogs, 2)])
    ws.append(["   = REALIZED GROSS PROFIT", gross_profit])
    ws.append(["   Gross Profit Margin %", f"{gross_margin_pct}%"])
    ws.append([])

    ws.append(["3. OPERATING EXPENDITURES"])
    for cat_name, amt in expense_breakdown.items():
        ws.append([f"   {cat_name.replace('_', ' ').title()}", round(amt, 2)])
    ws.append(["   = Total Store Operating Expenses", round(total_operating_expenses, 2)])
    ws.append([])

    ws.append(["4. NET STORE EARNINGS (TAKE-HOME)"])
    ws.append(["   = NET OPERATING PROFIT", net_operating_profit])
    ws.append(["   Net Profit Margin %", f"{net_margin_pct}%"])
    ws.append(["   Total Invoices Billed", bill_count])

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    filename = f"DollyToys_PNL_Statement_{period}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

@router.get("/export/inventory-ageing-excel")
def export_inventory_ageing_excel(
    category_id: Optional[int] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Inventory Ageing & Dead Stock Performance:
    Stock age buckets (0-30, 31-60, 61-90, 91-180, >180 Days Dead Stock).
    """
    query = db.query(Product).options(joinedload(Product.category), joinedload(Product.subcategory)).filter(
        Product.is_active == True,
        Product.stock_quantity > 0
    )
    real_cat_id = None if (category_id is None or hasattr(category_id, 'default')) else category_id
    if real_cat_id:
        query = query.filter(Product.category_id == real_cat_id)

    products = query.order_by(Product.category_id, desc(Product.stock_quantity)).all()
    now = datetime.utcnow()

    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Inventory Ageing"

    headers = [
        "Barcode", "SKU", "Product Name", "Category", "Subcategory",
        "Size", "Color", "In-Stock Qty (pcs)", "Landed Cost (₹)", "Selling Price (₹)",
        "Trapped Capital (₹)", "Potential Retail Value (₹)", "Days in Stock",
        "Ageing Bracket", "Velocity / Action Status"
    ]
    ws.append(headers)

    for p in products:
        ref_date = p.last_sold_at or p.created_at or now
        days_held = max(0, (now - ref_date).days)
        cost = float(p.average_landed_cost or (p.purchase_price + (p.transportation_cost or 0.0)))
        s_price = float(p.selling_price or 0.0)
        trapped = round(p.stock_quantity * cost, 2)
        retail_val = round(p.stock_quantity * s_price, 2)

        if days_held <= 30:
            bracket = "0-30 Days"
            status = "Fresh Stock (Fast)"
        elif days_held <= 60:
            bracket = "31-60 Days"
            status = "Active Movement"
        elif days_held <= 90:
            bracket = "61-90 Days"
            status = "Normal Movement"
        elif days_held <= 180:
            bracket = "91-180 Days"
            status = "Slow Moving Alert"
        else:
            bracket = ">180 Days"
            status = "⚠️ DEAD STOCK (Trapped Capital)"

        ws.append([
            p.barcode,
            p.sku or "",
            p.name,
            p.category.name if p.category else "Unassigned",
            p.subcategory.name if p.subcategory else "General",
            p.size or "No Size",
            p.color or "Standard",
            p.stock_quantity,
            round(cost, 2),
            round(s_price, 2),
            trapped,
            retail_val,
            days_held,
            bracket,
            status
        ])

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    filename = f"DollyToys_InventoryAgeing_DeadStock_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

@router.get("/export/expenses-excel")
def export_expenses_excel(
    period: str = Query("all"),
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Itemized Store Expense Register:
    Rent, Electricity, Tea, Transport, Salary, Packaging, Maintenance, etc.
    """
    start_dt, end_dt = resolve_report_dates(period, start_date, end_date)
    query = db.query(Expense).options(joinedload(Expense.logged_by_user))
    if start_dt and end_dt:
        query = query.filter(Expense.expense_date >= start_dt, Expense.expense_date <= end_dt)

    expenses = query.order_by(desc(Expense.expense_date)).all()

    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Expense Register"

    headers = [
        "Expense ID", "Date (IST)", "Category", "Title / Description",
        "Paid To", "Payment Mode", "Amount (₹)", "Staff Logged", "Notes"
    ]
    ws.append(headers)

    for exp in expenses:
        ist_dt = convert_utc_to_ist(exp.expense_date)
        date_str = ist_dt.strftime("%d-%m-%Y %I:%M %p") if ist_dt else "-"
        cat_str = exp.category.value if hasattr(exp.category, 'value') else str(exp.category or '')
        staff_str = exp.logged_by_user.username if exp.logged_by_user else "-"

        ws.append([
            f"EXP-{exp.id:04d}",
            date_str,
            cat_str.replace('_', ' ').title(),
            exp.title,
            exp.paid_to or "-",
            exp.payment_mode or "CASH",
            round(exp.amount or 0.0, 2),
            staff_str,
            exp.notes or ""
        ])

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    filename = f"DollyToys_ExpenseRegister_{period}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

@router.get("/export/customer-khata-excel")
def export_customer_khata_excel(
    dues_only: bool = Query(False, description="Filter only customers with outstanding due balance"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Customer Khata Ledger & Dues Sheet:
    Outstanding balance, mobile numbers, and follow-up status.
    """
    query = db.query(Customer).filter(Customer.is_active == True)
    is_dues_only = False if hasattr(dues_only, 'default') else bool(dues_only)
    if is_dues_only:
        query = query.filter(Customer.credit_balance > 0)

    customers = query.order_by(desc(Customer.credit_balance), desc(Customer.total_spend)).all()

    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Customer Khata Dues"

    headers = [
        "Customer ID", "Customer Name", "Mobile Number", "City",
        "Total Lifetime Spend (₹)", "Visits Count", "Outstanding Due Balance (₹)",
        "Last Visit Date (IST)", "Account Status"
    ]
    ws.append(headers)

    for c in customers:
        ist_dt = convert_utc_to_ist(c.last_visit_at) if c.last_visit_at else None
        date_str = ist_dt.strftime("%d-%m-%Y") if ist_dt else "-"
        status = "⚠️ Active Due Balance" if (c.credit_balance or 0) > 0 else "✅ Cleared / Normal"

        ws.append([
            f"CUST-{c.id:04d}",
            c.name,
            c.phone or "-",
            c.city or "Dhule",
            round(c.total_spend or 0.0, 2),
            c.visit_count or 0,
            round(c.credit_balance or 0.0, 2),
            date_str,
            status
        ])

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    filename = f"DollyToys_CustomerKhataDues_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

@router.get("/export/seasonal-performance-excel")
def export_seasonal_performance_excel(
    season: Optional[str] = Query(None),
    year: Optional[int] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Seasonal, Festival & Peak Demand Excel Export:
    Lifecycle metrics, size clearance rates, batch investment, and peak sales months.
    """
    from app.api.bi_router import get_seasonal_demand_intelligence
    data = get_seasonal_demand_intelligence(season=season, year=year, db=db, current_user=current_user)

    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Seasonal Performance"

    ws.append(["DOLLY TOYS & KIDS WEAR - SEASONAL DEMAND & FESTIVAL CYCLE REPORT"])
    ws.append(["Season Filter:", season or "All Seasons & Festivals"])
    ws.append(["Year Horizon:", str(year) if year else "All-Time Lifecycle"])
    ws.append([])

    headers = [
        "Festival / Season", "Product Model Name", "Category", "Subcategory",
        "Sizes Range", "Batch Size Ordered (pcs)", "Units Sold (pcs)", "Remaining Stock (pcs)",
        "Sell-Through Rate %", "Total Investment (₹)", "Total Revenue (₹)",
        "Realized Profit (₹)", "Gross Margin %", "Peak Selling Month"
    ]
    ws.append(headers)

    for p in data.get("products", []):
        sizes_str = ", ".join(str(v.get("size")) for v in p.get("variants", []))
        ws.append([
            p.get("season", "All Season"),
            p.get("product_name", ""),
            p.get("category_name", ""),
            p.get("subcategory_name", ""),
            sizes_str,
            p.get("total_ordered", 0),
            p.get("total_sold", 0),
            p.get("remaining_stock", 0),
            f"{p.get('sell_through_pct', 0)}%",
            p.get("total_investment", 0),
            p.get("total_revenue", 0),
            p.get("realized_profit", 0),
            f"{p.get('profit_margin_pct', 0)}%",
            p.get("peak_month", "")
        ])

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    filename = f"DollyToys_SeasonalPerformance_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

@router.get("/export/inventory-excel")
def export_inventory_excel(
    category_id: Optional[int] = Query(None, description="Optional category filter"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    query = db.query(Product).options(joinedload(Product.category)).filter(Product.is_active == True)
    real_cat_id = None if (category_id is None or hasattr(category_id, 'default')) else category_id
    if real_cat_id:
        query = query.filter(Product.category_id == real_cat_id)

    products = query.order_by(desc(Product.id)).all()

    data = []
    for p in products:
        data.append({
            "Barcode": p.barcode,
            "Speed Dial Code": p.speed_dial_code or "",
            "SKU": p.sku or "",
            "Product Name": p.name,
            "Category": p.category.name if p.category else "",
            "Size": p.size or "",
            "Color": p.color or "",
            "Fabric": p.fabric or "",
            "Purchase Price (₹)": p.purchase_price,
            "Selling Price (₹)": p.selling_price,
            "MRP (₹)": p.mrp,
            "GST (%)": p.gst_percent,
            "Margin (%)": p.margin_percent,
            "Stock Quantity": p.stock_quantity,
            "Total Value (₹)": round(p.stock_quantity * p.purchase_price, 2),
            "Min Alert Qty": p.min_stock_alert,
            "Damaged Qty": p.damaged_quantity
        })

    import pandas as pd
    df = pd.DataFrame(data)
    output = io.BytesIO()
    with pd.ExcelWriter(output, engine='openpyxl') as writer:
        df.to_excel(writer, index=False, sheet_name='Inventory Catalog')
    output.seek(0)

    filename = f"DollyToys_InventoryReport_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )


def _aggregate_product_and_category_sales(db: Session, start_dt: Optional[datetime], end_dt: Optional[datetime]) -> Dict[str, Any]:
    # Aggregates EVERY product sold/returned and every Category -> Subcategory sales breakdown with zero Top-N cap.
    inv_q = db.query(Invoice).options(joinedload(Invoice.items)).filter(
        Invoice.is_cancelled == False,
        Invoice.is_held == False,
    )
    ret_q = db.query(ReturnOrder).options(joinedload(ReturnOrder.items))
    if start_dt and end_dt:
        inv_q = inv_q.filter(Invoice.created_at >= start_dt, Invoice.created_at <= end_dt)
        ret_q = ret_q.filter(ReturnOrder.created_at >= start_dt, ReturnOrder.created_at <= end_dt)

    invoices = inv_q.all()
    returns = ret_q.all()

    relevant_pids = set()
    relevant_barcodes = set()
    for inv in invoices:
        for itm in inv.items:
            if itm.product_id:
                relevant_pids.add(itm.product_id)
            elif itm.barcode:
                relevant_barcodes.add(itm.barcode)
    for ret in returns:
        for ritm in ret.items:
            if ritm.product_id:
                relevant_pids.add(ritm.product_id)
            elif ritm.barcode:
                relevant_barcodes.add(ritm.barcode)

    prod_by_id: Dict[int, Product] = {}
    prod_by_barcode: Dict[str, Product] = {}
    if relevant_pids or relevant_barcodes:
        conds = []
        if relevant_pids:
            conds.append(Product.id.in_(relevant_pids))
        if relevant_barcodes:
            conds.append(Product.barcode.in_(relevant_barcodes))
        from sqlalchemy import or_ as sa_or
        prods = db.query(Product).options(
            joinedload(Product.category),
            joinedload(Product.subcategory),
        ).filter(sa_or(*conds)).all()
        for p in prods:
            prod_by_id[p.id] = p
            if p.barcode:
                prod_by_barcode[p.barcode] = p

    prod_stats: Dict[str, Dict[str, Any]] = {}
    cat_stats: Dict[int, Dict[str, Any]] = {}
    subcat_stats: Dict[tuple, Dict[str, Any]] = {}
    season_stats: Dict[str, Dict[str, Any]] = {}

    def resolve_prod_and_cat(pid: Optional[int], barcode: Optional[str]):
        p = prod_by_id.get(pid) if pid else None
        if not p and barcode:
            p = prod_by_barcode.get(barcode)
        cid = (p.category_id if p and p.category_id else 0)
        cname = (p.category.name if p and p.category else "Unassigned / Custom")
        sid = (p.subcategory_id if p and p.subcategory_id else 0)
        sname = (p.subcategory.name if p and p.subcategory else "General")
        season_name = (p.season.strip() if p and p.season and p.season.strip() else "Unassigned")
        return p, cid, cname, sid, sname, season_name

    def ensure_cat_sub(cid: int, cname: str, sid: int, sname: str):
        if cid not in cat_stats:
            cat_stats[cid] = {
                "category_id": cid,
                "category_name": cname,
                "bill_ids": set(),
                "product_keys": set(),
                "qty_sold": 0,
                "returned_qty": 0,
                "gross_sales": 0.0,
                "discount_amount": 0.0,
                "returns_amount": 0.0,
                "tax_amount": 0.0,
                "returned_tax": 0.0,
                "cogs": 0.0,
                "returned_cogs": 0.0,
            }
        key = (cid, sid)
        if key not in subcat_stats:
            subcat_stats[key] = {
                "category_id": cid,
                "category_name": cname,
                "subcategory_id": sid,
                "subcategory_name": sname,
                "bill_ids": set(),
                "product_keys": set(),
                "qty_sold": 0,
                "returned_qty": 0,
                "gross_sales": 0.0,
                "discount_amount": 0.0,
                "returns_amount": 0.0,
                "tax_amount": 0.0,
                "returned_tax": 0.0,
                "cogs": 0.0,
                "returned_cogs": 0.0,
            }
        return cat_stats[cid], subcat_stats[key]

    def ensure_season(season_name: str):
        if season_name not in season_stats:
            season_stats[season_name] = {
                "season": season_name,
                "bill_ids": set(),
                "product_keys": set(),
                "qty_sold": 0,
                "returned_qty": 0,
                "gross_sales": 0.0,
                "discount_amount": 0.0,
                "returns_amount": 0.0,
                "tax_amount": 0.0,
                "returned_tax": 0.0,
                "cogs": 0.0,
                "returned_cogs": 0.0,
            }
        return season_stats[season_name]

    def ensure_product_row(p: Optional[Product], pid: Optional[int], item_name: str, barcode: Optional[str], size: Optional[str], color: Optional[str], cid: int, cname: str, sid: int, sname: str, season_name: str = "Unassigned"):
        pkey = f"id:{p.id}" if p else (f"id:{pid}" if pid else f"raw:{(item_name or '').strip().lower()}|{(barcode or '').strip()}|{(size or '').strip()}|{(color or '').strip()}")
        if pkey not in prod_stats:
            prod_stats[pkey] = {
                "product_key": pkey,
                "product_id": p.id if p else pid,
                "product_name": (p.name if p else item_name) or "Unknown Product",
                "barcode": (p.barcode if p else barcode) or "-",
                "size": (p.size if p else size) or "",
                "color": (p.color if p else color) or "",
                "category_id": cid,
                "category_name": cname,
                "subcategory_id": sid,
                "subcategory_name": sname,
                "season": season_name,
                "bill_ids": set(),
                "qty_sold": 0,
                "returned_qty": 0,
                "gross_sales": 0.0,
                "discount_amount": 0.0,
                "returns_amount": 0.0,
                "tax_amount": 0.0,
                "returned_tax": 0.0,
                "cogs": 0.0,
                "returned_cogs": 0.0,
                "current_stock": int(p.stock_quantity or 0) if p else 0,
            }
        return pkey, prod_stats[pkey]

    for inv in invoices:
        is_exch = getattr(inv, "discount_type", None) == "RETURN_EXCHANGE"
        bill_disc = float(inv.discount_amount or 0.0) if not is_exch else 0.0
        inv_pre_tax_sum = sum(float(x.total_price or 0.0) for x in inv.items)
        for itm in inv.items:
            qty = int(itm.quantity or 0)
            p, cid, cname, sid, sname, season_name = resolve_prod_and_cat(itm.product_id, itm.barcode)
            pkey, p_row = ensure_product_row(p, itm.product_id, itm.item_name, itm.barcode, itm.size, itm.color, cid, cname, sid, sname, season_name)
            c_row, s_row = ensure_cat_sub(cid, cname, sid, sname)
            se_row = ensure_season(season_name)

            line_pre_tax = float(itm.total_price or 0.0)
            item_disc_share = (bill_disc * (line_pre_tax / inv_pre_tax_sum)) if (bill_disc > 0 and inv_pre_tax_sum > 0) else 0.0
            line_tax = float(itm.tax_amount or 0.0)
            # Match Financial P&L exact COGS rule: honour recorded item cost_price even when 0.0
            if itm.cost_price is not None:
                unit_cost = float(itm.cost_price)
            elif p:
                unit_cost = float(p.average_landed_cost or ((p.purchase_price or 0.0) + (getattr(p, "transportation_cost", 0.0) or 0.0)))
            else:
                unit_cost = 0.0
            line_cogs = unit_cost * qty

            for bucket in (p_row, c_row, s_row, se_row):
                bucket["bill_ids"].add(inv.id)
                bucket["qty_sold"] += qty
                bucket["gross_sales"] += line_pre_tax
                bucket["discount_amount"] += item_disc_share
                bucket["tax_amount"] += line_tax
                bucket["cogs"] += line_cogs
            c_row["product_keys"].add(pkey)
            s_row["product_keys"].add(pkey)
            se_row["product_keys"].add(pkey)

    for ret in returns:
        for ritm in ret.items:
            qty = int(ritm.quantity or 0)
            p, cid, cname, sid, sname, season_name = resolve_prod_and_cat(ritm.product_id, ritm.barcode)
            pkey, p_row = ensure_product_row(p, ritm.product_id, ritm.item_name, ritm.barcode, p.size if p else None, p.color if p else None, cid, cname, sid, sname, season_name)
            c_row, s_row = ensure_cat_sub(cid, cname, sid, sname)
            se_row = ensure_season(season_name)

            r_amt = float(ritm.refund_price or 0.0) * qty
            r_tax = float(ritm.tax_amount or 0.0)
            if r_tax <= 0.0 and ritm.tax_percent:
                r_tax = round((float(ritm.refund_price or 0.0) * float(ritm.tax_percent) / 100.0) * qty, 2)

            r_cogs = 0.0
            if ritm.restocked:
                if p:
                    u_cost = float(p.average_landed_cost or ((p.purchase_price or 0.0) + (getattr(p, "transportation_cost", 0.0) or 0.0)))
                    r_cogs = u_cost * qty

            for bucket in (p_row, c_row, s_row, se_row):
                bucket["returned_qty"] += qty
                bucket["returns_amount"] += r_amt
                bucket["returned_tax"] += r_tax
                bucket["returned_cogs"] += r_cogs
            c_row["product_keys"].add(pkey)
            s_row["product_keys"].add(pkey)
            se_row["product_keys"].add(pkey)

    products_list = []
    for row in prod_stats.values():
        net_qty = max(0, row["qty_sold"] - row["returned_qty"])
        net_sales = round(max(0.0, row["gross_sales"] - row["discount_amount"] - row["returns_amount"]), 2)
        net_cogs = round(max(0.0, row["cogs"] - row["returned_cogs"]), 2)
        net_tax = round(max(0.0, row["tax_amount"] - row["returned_tax"]), 2)
        profit = round(net_sales - net_cogs, 2)
        margin_pct = round((profit / net_sales) * 100.0, 2) if net_sales > 0 else 0.0
        avg_rate = round(row["gross_sales"] / row["qty_sold"], 2) if row["qty_sold"] > 0 else 0.0
        products_list.append({
            "product_id": row["product_id"],
            "product_name": row["product_name"],
            "barcode": row["barcode"],
            "size": row["size"],
            "color": row["color"],
            "category_id": row["category_id"],
            "category_name": row["category_name"],
            "subcategory_id": row["subcategory_id"],
            "subcategory_name": row["subcategory_name"],
            "season": row.get("season", "Unassigned"),
            "bill_count": len(row["bill_ids"]),
            "qty_sold": row["qty_sold"],
            "returned_qty": row["returned_qty"],
            "net_qty": net_qty,
            "avg_rate": avg_rate,
            "gross_sales": round(row["gross_sales"], 2),
            "returns_amount": round(row["returns_amount"], 2),
            "tax_amount": net_tax,
            "net_sales": net_sales,
            "cogs": net_cogs,
            "gross_profit": profit,
            "margin_percent": margin_pct,
            "current_stock": row["current_stock"],
        })
    products_list.sort(key=lambda x: (x["net_sales"], x["net_qty"]), reverse=True)

    total_store_net_sales = sum(p["net_sales"] for p in products_list)

    def finalize_group_rows(raw_values):
        out = []
        for row in raw_values:
            net_qty = max(0, row["qty_sold"] - row["returned_qty"])
            net_sales = round(max(0.0, row["gross_sales"] - row["discount_amount"] - row["returns_amount"]), 2)
            net_cogs = round(max(0.0, row["cogs"] - row["returned_cogs"]), 2)
            net_tax = round(max(0.0, row["tax_amount"] - row["returned_tax"]), 2)
            profit = round(net_sales - net_cogs, 2)
            margin_pct = round((profit / net_sales) * 100.0, 2) if net_sales > 0 else 0.0
            share_pct = round((net_sales / total_store_net_sales) * 100.0, 2) if total_store_net_sales > 0 else 0.0
            item = {
                "category_id": row["category_id"],
                "category_name": row["category_name"],
                "sku_count": len(row["product_keys"]),
                "bill_count": len(row["bill_ids"]),
                "qty_sold": row["qty_sold"],
                "returned_qty": row["returned_qty"],
                "net_qty": net_qty,
                "gross_sales": round(row["gross_sales"], 2),
                "returns_amount": round(row["returns_amount"], 2),
                "tax_amount": net_tax,
                "net_sales": net_sales,
                "cogs": net_cogs,
                "gross_profit": profit,
                "margin_percent": margin_pct,
                "sales_share_pct": share_pct,
            }
            if "subcategory_name" in row:
                item["subcategory_id"] = row["subcategory_id"]
                item["subcategory_name"] = row["subcategory_name"]
            out.append(item)
        out.sort(key=lambda x: (x["net_sales"], x["net_qty"]), reverse=True)
        return out

    categories_list = finalize_group_rows(cat_stats.values())
    subcategories_list = finalize_group_rows(subcat_stats.values())

    seasons_list = []
    for row in season_stats.values():
        net_qty = max(0, row["qty_sold"] - row["returned_qty"])
        net_sales = round(max(0.0, row["gross_sales"] - row["discount_amount"] - row["returns_amount"]), 2)
        net_cogs = round(max(0.0, row["cogs"] - row["returned_cogs"]), 2)
        net_tax = round(max(0.0, row["tax_amount"] - row["returned_tax"]), 2)
        profit = round(net_sales - net_cogs, 2)
        margin_pct = round((profit / net_sales) * 100.0, 2) if net_sales > 0 else 0.0
        share_pct = round((net_sales / total_store_net_sales) * 100.0, 2) if total_store_net_sales > 0 else 0.0
        seasons_list.append({
            "season": row["season"],
            "sku_count": len(row["product_keys"]),
            "bill_count": len(row["bill_ids"]),
            "qty_sold": row["qty_sold"],
            "returned_qty": row["returned_qty"],
            "net_qty": net_qty,
            "gross_sales": round(row["gross_sales"], 2),
            "returns_amount": round(row["returns_amount"], 2),
            "tax_amount": net_tax,
            "net_sales": net_sales,
            "cogs": net_cogs,
            "gross_profit": profit,
            "margin_percent": margin_pct,
            "sales_share_pct": share_pct,
        })
    seasons_list.sort(key=lambda x: (x["net_sales"], x["net_qty"]), reverse=True)

    return {
        "products": products_list,
        "categories": categories_list,
        "subcategories": subcategories_list,
        "seasons": seasons_list,
    }


def _apply_excel_table_styling(ws, header_row_idx: int, total_row_idx: Optional[int] = None):
    from openpyxl.styles import Font, PatternFill, Alignment
    from openpyxl.utils import get_column_letter

    header_fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF", size=10)
    for cell in ws[header_row_idx]:
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")

    if total_row_idx:
        tot_fill = PatternFill(start_color="FCE7F3", end_color="FCE7F3", fill_type="solid")
        tot_font = Font(bold=True, color="831843", size=10)
        for cell in ws[total_row_idx]:
            cell.fill = tot_fill
            cell.font = tot_font

    for col_idx, col_cells in enumerate(ws.columns, start=1):
        max_len = 0
        for c in col_cells:
            val = str(c.value or "")
            if len(val) > max_len:
                max_len = len(val)
        ws.column_dimensions[get_column_letter(col_idx)].width = min(max(max_len + 4, 12), 42)


@router.get("/product-sales")
def get_product_sales_report(
    period: str = Query("monthly", description="daily, monthly, last_month, yearly, all, custom"),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    category_id: Optional[int] = Query(None),
    season: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    start_dt, end_dt = resolve_report_dates(period, start_date, end_date)
    agg = _aggregate_product_and_category_sales(db, start_dt, end_dt)
    items = agg["products"]

    real_cat_id = None if (category_id is None or hasattr(category_id, "default")) else category_id
    if real_cat_id is not None:
        items = [it for it in items if it["category_id"] == real_cat_id]

    raw_season = "" if (season is None or hasattr(season, "default")) else str(season).strip()
    if raw_season:
        items = [it for it in items if (it.get("season") or "Unassigned").lower() == raw_season.lower()]

    raw_q = "" if (q is None or hasattr(q, "default")) else str(q)
    clean_q = raw_q.strip().lower()
    if clean_q:
        items = [
            it for it in items
            if clean_q in (it["product_name"] or "").lower()
            or clean_q in (it["barcode"] or "").lower()
            or clean_q in (it["size"] or "").lower()
            or clean_q in (it["color"] or "").lower()
            or clean_q in (it["category_name"] or "").lower()
            or clean_q in (it["subcategory_name"] or "").lower()
            or clean_q in (it.get("season") or "").lower()
        ]

    # Collect all distinct active product seasons so dropdown always lists every real season/event tag
    db_season_rows = db.query(Product.season).filter(Product.is_active == True, Product.season != None).distinct().all()
    season_set = {r[0].strip() for r in db_season_rows if r[0] and r[0].strip()}
    for se in agg["seasons"]:
        season_set.add(se["season"])
    available_seasons = sorted([x for x in season_set if x != "Unassigned"]) + (["Unassigned"] if "Unassigned" in season_set else [])

    total_qty = sum(i["qty_sold"] for i in items)
    total_ret = sum(i["returned_qty"] for i in items)
    total_net_qty = sum(i["net_qty"] for i in items)
    total_gross = round(sum(i["gross_sales"] for i in items), 2)
    total_net_sales = round(sum(i["net_sales"] for i in items), 2)
    total_cogs = round(sum(i["cogs"] for i in items), 2)
    total_profit = round(sum(i["gross_profit"] for i in items), 2)
    margin_pct = round((total_profit / total_net_sales) * 100.0, 2) if total_net_sales > 0 else 0.0

    date_label = f"{convert_utc_to_ist(start_dt).strftime('%d-%m-%Y')} to {convert_utc_to_ist(end_dt).strftime('%d-%m-%Y')}" if (start_dt and end_dt) else "All-Time"

    return {
        "period": period,
        "date_label": date_label,
        "summary": {
            "product_count": len(items),
            "qty_sold": total_qty,
            "returned_qty": total_ret,
            "net_qty": total_net_qty,
            "gross_sales": total_gross,
            "net_sales": total_net_sales,
            "cogs": total_cogs,
            "gross_profit": total_profit,
            "margin_percent": margin_pct,
        },
        "items": items,
        "seasons": agg["seasons"],
        "available_seasons": available_seasons,
    }


@router.get("/export/product-sales-excel")
def export_product_sales_excel(
    period: str = Query("monthly", description="daily, monthly, last_month, yearly, all, custom"),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    category_id: Optional[int] = Query(None),
    season: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    data = get_product_sales_report(period=period, start_date=start_date, end_date=end_date, q=q, category_id=category_id, season=season, current_user=current_user, db=db)
    items = data["items"]
    s = data["summary"]
    raw_q = "" if (q is None or hasattr(q, "default")) else str(q).strip()
    raw_season = "" if (season is None or hasattr(season, "default")) else str(season).strip()

    import openpyxl
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Product Sales"

    ws.append(["DOLLY TOYS & KIDS WEAR - ITEM-WISE PRODUCT SALES REPORT"])
    filter_desc = " | ".join([x for x in [f"Season: {raw_season}" if raw_season else "", raw_q] if x]) or "All Products"
    ws.append(["Period:", data["date_label"], "Filter:", filter_desc])
    ws.append(["Generated At:", get_ist_now().strftime("%d-%m-%Y %I:%M %p")])
    ws.append([])

    headers = [
        "Product Name", "Size", "Color", "Barcode", "Category", "Subcategory", "Season / Event",
        "Bills", "Qty Sold", "Returned Qty", "Net Qty", "Avg Rate (Rs.)",
        "Gross Sales (Rs.)", "Returns (Rs.)", "Tax GST (Rs.)", "Net Sales (Rs.)",
        "COGS (Rs.)", "Gross Profit (Rs.)", "Margin %", "Stock Left"
    ]
    ws.append(headers)
    header_row_idx = ws.max_row

    for it in items:
        ws.append([
            it["product_name"], it["size"] or "-", it["color"] or "-", it["barcode"],
            it["category_name"], it["subcategory_name"], it.get("season", "Unassigned"),
            it["bill_count"], it["qty_sold"], it["returned_qty"], it["net_qty"], it["avg_rate"],
            it["gross_sales"], it["returns_amount"], it["tax_amount"], it["net_sales"],
            it["cogs"], it["gross_profit"], f"{it['margin_percent']}%", it["current_stock"]
        ])

    ws.append([
        f"TOTAL ({s['product_count']} Products)", "", "", "", "", "", "",
        "-", s["qty_sold"], s["returned_qty"], s["net_qty"], "-",
        s["gross_sales"], round(sum(i["returns_amount"] for i in items), 2),
        round(sum(i["tax_amount"] for i in items), 2), s["net_sales"],
        s["cogs"], s["gross_profit"], f"{s['margin_percent']}%", "-"
    ])
    total_row_idx = ws.max_row
    _apply_excel_table_styling(ws, header_row_idx, total_row_idx)

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    filename = f"DollyToys_ProductSales_{period}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )


@router.get("/export/category-sales-excel")
def export_category_sales_excel(
    period: str = Query("monthly", description="daily, monthly, last_month, yearly, all, custom"),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    start_dt, end_dt = resolve_report_dates(period, start_date, end_date)
    agg = _aggregate_product_and_category_sales(db, start_dt, end_dt)
    cats = agg["categories"]
    subcats = agg["subcategories"]
    seasons_rows = agg["seasons"]
    date_label = f"{convert_utc_to_ist(start_dt).strftime('%d-%m-%Y')} to {convert_utc_to_ist(end_dt).strftime('%d-%m-%Y')}" if (start_dt and end_dt) else "All-Time"

    import openpyxl
    wb = openpyxl.Workbook()

    ws1 = wb.active
    ws1.title = "Category Sales"
    ws1.append(["DOLLY TOYS & KIDS WEAR - CATEGORY SALES SUMMARY"])
    ws1.append(["Period:", date_label, "Generated At:", get_ist_now().strftime("%d-%m-%Y %I:%M %p")])
    ws1.append([])
    ws1.append([
        "Category", "Unique SKUs Sold", "Bills", "Qty Sold", "Returned Qty", "Net Qty",
        "Gross Sales (Rs.)", "Returns (Rs.)", "GST Tax (Rs.)", "Net Sales (Rs.)",
        "COGS (Rs.)", "Gross Profit (Rs.)", "Margin %", "Sales Share %"
    ])
    h1 = ws1.max_row
    for c in cats:
        ws1.append([
            c["category_name"], c["sku_count"], c["bill_count"], c["qty_sold"], c["returned_qty"], c["net_qty"],
            c["gross_sales"], c["returns_amount"], c["tax_amount"], c["net_sales"],
            c["cogs"], c["gross_profit"], f"{c['margin_percent']}%", f"{c['sales_share_pct']}%"
        ])
    tot_net_sales = round(sum(c["net_sales"] for c in cats), 2)
    tot_cogs = round(sum(c["cogs"] for c in cats), 2)
    tot_profit = round(sum(c["gross_profit"] for c in cats), 2)
    tot_margin = round((tot_profit / tot_net_sales) * 100.0, 2) if tot_net_sales > 0 else 0.0
    ws1.append([
        f"TOTAL ({len(cats)} Categories)", sum(c["sku_count"] for c in cats), "-",
        sum(c["qty_sold"] for c in cats), sum(c["returned_qty"] for c in cats), sum(c["net_qty"] for c in cats),
        round(sum(c["gross_sales"] for c in cats), 2), round(sum(c["returns_amount"] for c in cats), 2),
        round(sum(c["tax_amount"] for c in cats), 2), tot_net_sales,
        tot_cogs, tot_profit, f"{tot_margin}%", "100%" if tot_net_sales > 0 else "0%"
    ])
    _apply_excel_table_styling(ws1, h1, ws1.max_row)

    ws2 = wb.create_sheet("Category & Subcategory")
    ws2.append(["DOLLY TOYS & KIDS WEAR - CATEGORY & SUBCATEGORY SALES BREAKDOWN"])
    ws2.append(["Period:", date_label, "Generated At:", get_ist_now().strftime("%d-%m-%Y %I:%M %p")])
    ws2.append([])
    ws2.append([
        "Category", "Subcategory", "Unique SKUs Sold", "Bills", "Qty Sold", "Returned Qty", "Net Qty",
        "Gross Sales (Rs.)", "Returns (Rs.)", "GST Tax (Rs.)", "Net Sales (Rs.)",
        "COGS (Rs.)", "Gross Profit (Rs.)", "Margin %", "Store Share %"
    ])
    h2 = ws2.max_row
    for sc in subcats:
        ws2.append([
            sc["category_name"], sc["subcategory_name"], sc["sku_count"], sc["bill_count"],
            sc["qty_sold"], sc["returned_qty"], sc["net_qty"],
            sc["gross_sales"], sc["returns_amount"], sc["tax_amount"], sc["net_sales"],
            sc["cogs"], sc["gross_profit"], f"{sc['margin_percent']}%", f"{sc['sales_share_pct']}%"
        ])
    ws2.append([
        "TOTAL", f"({len(subcats)} Subcategories)", sum(s["sku_count"] for s in subcats), "-",
        sum(s["qty_sold"] for s in subcats), sum(s["returned_qty"] for s in subcats), sum(s["net_qty"] for s in subcats),
        round(sum(s["gross_sales"] for s in subcats), 2), round(sum(s["returns_amount"] for s in subcats), 2),
        round(sum(s["tax_amount"] for s in subcats), 2), tot_net_sales,
        tot_cogs, tot_profit, f"{tot_margin}%", "100%" if tot_net_sales > 0 else "0%"
    ])
    _apply_excel_table_styling(ws2, h2, ws2.max_row)

    ws3 = wb.create_sheet("Season & Event Sales")
    ws3.append(["DOLLY TOYS & KIDS WEAR - SEASON & EVENT SALES SUMMARY"])
    ws3.append(["Period:", date_label, "Generated At:", get_ist_now().strftime("%d-%m-%Y %I:%M %p")])
    ws3.append([])
    ws3.append([
        "Season / Event", "Unique SKUs Sold", "Bills", "Qty Sold", "Returned Qty", "Net Qty",
        "Gross Sales (Rs.)", "Returns (Rs.)", "GST Tax (Rs.)", "Net Sales (Rs.)",
        "COGS (Rs.)", "Gross Profit (Rs.)", "Margin %", "Sales Share %"
    ])
    h3 = ws3.max_row
    for se in seasons_rows:
        ws3.append([
            se["season"], se["sku_count"], se["bill_count"], se["qty_sold"], se["returned_qty"], se["net_qty"],
            se["gross_sales"], se["returns_amount"], se["tax_amount"], se["net_sales"],
            se["cogs"], se["gross_profit"], f"{se['margin_percent']}%", f"{se['sales_share_pct']}%"
        ])
    se_net_sales = round(sum(se["net_sales"] for se in seasons_rows), 2)
    se_cogs = round(sum(se["cogs"] for se in seasons_rows), 2)
    se_profit = round(sum(se["gross_profit"] for se in seasons_rows), 2)
    se_margin = round((se_profit / se_net_sales) * 100.0, 2) if se_net_sales > 0 else 0.0
    ws3.append([
        f"TOTAL ({len(seasons_rows)} Seasons/Events)", sum(se["sku_count"] for se in seasons_rows), "-",
        sum(se["qty_sold"] for se in seasons_rows), sum(se["returned_qty"] for se in seasons_rows), sum(se["net_qty"] for se in seasons_rows),
        round(sum(se["gross_sales"] for se in seasons_rows), 2), round(sum(se["returns_amount"] for se in seasons_rows), 2),
        round(sum(se["tax_amount"] for se in seasons_rows), 2), se_net_sales,
        se_cogs, se_profit, f"{se_margin}%", "100%" if se_net_sales > 0 else "0%"
    ])
    _apply_excel_table_styling(ws3, h3, ws3.max_row)

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)
    filename = f"DollyToys_CategorySubcategorySales_{period}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )




class PrivateNoteCreateRequest(BaseModel):
    note_date: str
    title: str
    period_label: Optional[str] = None
    net_profit: float = 0.0
    percentage: float = 0.0
    amount: float = 0.0


@router.get("/private-notes")
def list_private_notes(
    current_user: User = Depends(require_owner),
    db: Session = Depends(get_db)
):
    from sqlalchemy import text
    rows = db.execute(
        text(
            "SELECT id, note_date, title, period_label, net_profit, percentage, amount, created_at "
            "FROM private_profit_notes ORDER BY note_date DESC, id DESC"
        )
    ).mappings().all()
    return [
        {
            "id": r["id"],
            "note_date": r["note_date"],
            "title": r["title"],
            "period_label": r["period_label"] or "",
            "net_profit": round(float(r["net_profit"] or 0.0), 2),
            "percentage": round(float(r["percentage"] or 0.0), 4),
            "amount": round(float(r["amount"] or 0.0), 2),
            "created_at": r["created_at"].isoformat() if r["created_at"] else None,
        }
        for r in rows
    ]


@router.post("/private-notes")
def create_private_note(
    req: PrivateNoteCreateRequest,
    current_user: User = Depends(require_owner),
    db: Session = Depends(get_db)
):
    from fastapi import HTTPException
    from sqlalchemy import text
    title_clean = (req.title or "").strip()
    if not title_clean:
        raise HTTPException(status_code=400, detail="Title is required")
    date_clean = (req.note_date or "").strip() or datetime.now().strftime("%Y-%m-%d")
    row = db.execute(
        text(
            "INSERT INTO private_profit_notes (note_date, title, period_label, net_profit, percentage, amount) "
            "VALUES (:d, :t, :pl, :np, :pct, :amt) "
            "RETURNING id, note_date, title, period_label, net_profit, percentage, amount, created_at"
        ),
        {
            "d": date_clean,
            "t": title_clean,
            "pl": (req.period_label or "").strip(),
            "np": round(float(req.net_profit or 0.0), 2),
            "pct": round(float(req.percentage or 0.0), 4),
            "amt": round(float(req.amount or 0.0), 2),
        }
    ).mappings().first()
    db.commit()
    return {
        "id": row["id"],
        "note_date": row["note_date"],
        "title": row["title"],
        "period_label": row["period_label"] or "",
        "net_profit": round(float(row["net_profit"] or 0.0), 2),
        "percentage": round(float(row["percentage"] or 0.0), 4),
        "amount": round(float(row["amount"] or 0.0), 2),
        "created_at": row["created_at"].isoformat() if row["created_at"] else None,
    }


@router.delete("/private-notes/{note_id}")
def delete_private_note(
    note_id: int,
    current_user: User = Depends(require_owner),
    db: Session = Depends(get_db)
):
    from sqlalchemy import text
    db.execute(text("DELETE FROM private_profit_notes WHERE id = :id"), {"id": note_id})
    db.commit()
    return {"success": True}
