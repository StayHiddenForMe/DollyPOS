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
from app.models.return_order import ReturnOrder, ReturnType
from app.services.analytics_service import analytics_service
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
    period: str = Query("monthly", description="daily, weekly, monthly, yearly, custom"),
    start_date: Optional[str] = Query(None, description="YYYY-MM-DD for custom range"),
    end_date: Optional[str] = Query(None, description="YYYY-MM-DD for custom range"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if period == "custom" and start_date:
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
    total_discount = sum(i.discount_amount for i in invoices)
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
    store_credit_refunds = sum(r.total_refund_amount for r in refunds if r.return_type == ReturnType.STORE_CREDIT)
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

    # Net Sales: Real turnover kept by store.
    # Deducts Cash/UPI refunds and store credit issued out of the till.
    # Note: Exchange returns are item swaps where the replacement invoice grand_total was already adjusted.
    net_sales = max(0.0, total_sales - (cash_refunds + store_credit_refunds))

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
        "total_tax": round(total_tax, 2),
        "total_discount": round(total_discount, 2),
        "total_refunds": round(total_refunds, 2),
        "cash_refunds": round(cash_refunds, 2),
        "exchange_refunds": round(exchange_refunds, 2),
        "store_credit_refunds": round(store_credit_refunds, 2),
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
    clean_q = query.strip()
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
            "size": p.size or "Standard",
            "color": p.color or "Standard",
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
        sz = (item.size or "Standard").strip().upper()
        size_sold_map[sz]["sold_units"] += item.quantity
        size_sold_map[sz]["revenue"] += item.total_price

    for p in matching_prods:
        sz = (p.size or "Standard").strip().upper()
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

@router.get("/export/sales-excel")
def export_sales_excel(
    period: str = Query("all", description="daily, weekly, monthly, yearly, all, custom"),
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    query = db.query(Invoice).filter(Invoice.is_cancelled == False, Invoice.is_held == False)

    if period == "all":
        pass
    elif period in ["daily", "today", "day"]:
        start_dt, end_dt = get_ist_day_bounds_in_utc()
        query = query.filter(Invoice.created_at >= start_dt, Invoice.created_at <= end_dt)
    elif period in ["weekly", "week", "7days"]:
        _, end_dt = get_ist_day_bounds_in_utc()
        start_dt = end_dt - timedelta(days=7)
        query = query.filter(Invoice.created_at >= start_dt, Invoice.created_at <= end_dt)
    elif period in ["monthly", "month", "30days"]:
        start_dt, end_dt = get_ist_month_bounds_in_utc()
        query = query.filter(Invoice.created_at >= start_dt, Invoice.created_at <= end_dt)
    elif period in ["yearly", "year", "1year"]:
        start_dt, end_dt = get_ist_year_bounds_in_utc()
        query = query.filter(Invoice.created_at >= start_dt, Invoice.created_at <= end_dt)
    elif period == "custom" and start_date:
        s_date = datetime.strptime(start_date.strip(), "%Y-%m-%d").date() if len(start_date.strip()) == 10 else datetime.fromisoformat(start_date).date()
        e_date = datetime.strptime(end_date.strip(), "%Y-%m-%d").date() if (end_date and len(end_date.strip()) == 10) else (datetime.fromisoformat(end_date).date() if end_date else get_ist_today())
        start_dt, _ = get_ist_day_bounds_in_utc(s_date)
        _, end_dt = get_ist_day_bounds_in_utc(e_date)
        query = query.filter(Invoice.created_at >= start_dt, Invoice.created_at <= end_dt)
    elif start_date:
        s_date = datetime.strptime(start_date.strip(), "%Y-%m-%d").date() if len(start_date.strip()) == 10 else datetime.fromisoformat(start_date).date()
        e_date = datetime.strptime(end_date.strip(), "%Y-%m-%d").date() if (end_date and len(end_date.strip()) == 10) else (datetime.fromisoformat(end_date).date() if end_date else get_ist_today())
        start_dt, _ = get_ist_day_bounds_in_utc(s_date)
        _, end_dt = get_ist_day_bounds_in_utc(e_date)
        query = query.filter(Invoice.created_at >= start_dt, Invoice.created_at <= end_dt)

    invoices = query.with_entities(
        Invoice.bill_number,
        Invoice.created_at,
        Invoice.customer_name,
        Invoice.customer_phone,
        Invoice.subtotal,
        Invoice.discount_amount,
        Invoice.tax_amount,
        Invoice.grand_total,
        Invoice.paid_amount,
        Invoice.due_amount,
        Invoice.payment_mode
    ).order_by(desc(Invoice.created_at)).all()

    import openpyxl
    wb = openpyxl.Workbook(write_only=True)
    ws = wb.create_sheet(title='Sales Report')
    ws.append([
        "Bill Number", "Date & Time (IST)", "Customer Name", "Customer Phone",
        "Subtotal (₹)", "Discount (₹)", "Tax (₹)", "Grand Total (₹)",
        "Paid Amount (₹)", "Due Amount (₹)", "Payment Mode"
    ])

    for inv in invoices:
        ist_dt = convert_utc_to_ist(inv[1])
        ws.append([
            inv[0],
            ist_dt.strftime("%d-%m-%Y %I:%M %p") if ist_dt else "-",
            inv[2] or "Walk-in Customer",
            inv[3] or "-",
            float(inv[4] or 0),
            float(inv[5] or 0),
            float(inv[6] or 0),
            float(inv[7] or 0),
            float(inv[8] or 0),
            float(inv[9] or 0),
            str(inv[10].value if hasattr(inv[10], 'value') else inv[10] or "")
        ])

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    filename = f"DollyToys_SalesReport_{period}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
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
    if category_id:
        query = query.filter(Product.category_id == category_id)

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
