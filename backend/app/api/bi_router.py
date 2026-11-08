from datetime import datetime, timedelta, date
from decimal import Decimal
import re
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func, desc, or_, and_, case

from app.core.database import get_db
from app.api.auth_router import get_current_user
from app.models.user import User
from app.models.product import Product
from app.models.category import Category, Subcategory
from app.models.invoice import Invoice, InvoiceItem, Payment, PaymentMode
from app.models.purchase import Purchase, PurchaseItem
from app.models.return_order import ReturnOrder, ReturnItem, ReturnType
from app.models.expense import Expense
from app.models.inventory_movement import InventoryMovement, MovementType
from app.models.inventory_snapshot import InventorySnapshot
from app.services.inventory_ledger_service import quantize_money, quantize_cost
from app.services.snapshot_service import snapshot_service
from app.core.timezone import (
    get_ist_today,
    get_ist_day_bounds_in_utc,
    get_ist_month_bounds_in_utc,
    get_ist_year_bounds_in_utc
)

router = APIRouter(prefix="/bi", tags=["Business Intelligence & Inventory Analytics"])

def resolve_period_dates(period: str, start_date: Optional[str] = None, end_date: Optional[str] = None):
    today = get_ist_today()
    if period == "custom" and start_date:
        s_date = datetime.strptime(start_date.strip(), "%Y-%m-%d").date() if len(start_date.strip()) == 10 else datetime.fromisoformat(start_date).date()
        e_date = datetime.strptime(end_date.strip(), "%Y-%m-%d").date() if (end_date and len(end_date.strip()) == 10) else (datetime.fromisoformat(end_date).date() if end_date else today)
    elif period == "today" or period == "daily":
        s_date = today
        e_date = today
    elif period == "7days" or period == "weekly":
        s_date = today - timedelta(days=6)
        e_date = today
    elif period == "30days":
        s_date = today - timedelta(days=29)
        e_date = today
    elif period == "this_year" or period == "yearly":
        s_date = date(today.year, 1, 1)
        e_date = today
    else:  # this_month default
        s_date = date(today.year, today.month, 1)
        e_date = today

    start_dt, _ = get_ist_day_bounds_in_utc(s_date)
    _, end_dt = get_ist_day_bounds_in_utc(e_date)
    return s_date, e_date, start_dt, end_dt

@router.get("/inventory-valuation")
def get_complete_inventory_valuation(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Comprehensive Active Inventory Asset Valuation:
    - SKUs count, Total Stock units
    - Invested Capital Valuation at Landing Cost (AVCO)
    - Potential Retail Value (at Selling Price)
    - Unrealized Potential Gross Profit & Margin %
    - Out-of-Stock, Low-Stock, Dead Stock trapped capital
    - Category-wise & Subcategory-wise Valuation Breakdown
    """
    products = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(Product.is_active == True).all()

    total_skus = len(products)
    total_stock_units = 0
    total_invested_valuation = Decimal("0.00")
    total_potential_retail_value = Decimal("0.00")
    out_of_stock_count = 0
    low_stock_count = 0
    total_damaged_units = 0
    total_damaged_loss_val = Decimal("0.00")

    category_map = {}
    cutoff_dead = datetime.utcnow() - timedelta(days=180)
    dead_stock_count = 0
    dead_stock_trapped_capital = Decimal("0.00")

    for p in products:
        stock = int(p.stock_quantity or 0)
        total_stock_units += stock
        cost = Decimal(str(p.average_landed_cost or (p.purchase_price + (p.transportation_cost or 0.0))))
        s_price = Decimal(str(p.selling_price or 0.0))
        
        line_invested = Decimal(str(stock)) * cost if stock > 0 else Decimal("0.00")
        line_retail = Decimal(str(stock)) * s_price if stock > 0 else Decimal("0.00")
        
        total_invested_valuation += line_invested
        total_potential_retail_value += line_retail

        dmg = int(p.damaged_quantity or 0)
        total_damaged_units += dmg
        total_damaged_loss_val += (Decimal(str(dmg)) * cost)

        if stock <= 0:
            out_of_stock_count += 1
        elif stock <= (p.min_stock_alert or 3):
            low_stock_count += 1

        # Dead stock detection: in-stock > 0 and no sales in 180+ days
        is_dead = False
        if stock > 0:
            if p.last_sold_at and p.last_sold_at < cutoff_dead:
                is_dead = True
            elif not p.last_sold_at and p.created_at < cutoff_dead:
                is_dead = True

        if is_dead:
            dead_stock_count += 1
            dead_stock_trapped_capital += line_invested

        # Category grouping
        cat_id = p.category_id or 0
        cat_name = p.category.name if p.category else "Unassigned"
        sub_id = p.subcategory_id or 0
        sub_name = p.subcategory.name if p.subcategory else "General"

        if cat_id not in category_map:
            category_map[cat_id] = {
                "category_id": cat_id,
                "category_name": cat_name,
                "sku_count": 0,
                "total_units": 0,
                "invested_valuation": Decimal("0.00"),
                "potential_retail_value": Decimal("0.00"),
                "subcategories": {}
            }

        cat_entry = category_map[cat_id]
        cat_entry["sku_count"] += 1
        cat_entry["total_units"] += stock
        cat_entry["invested_valuation"] += line_invested
        cat_entry["potential_retail_value"] += line_retail

        if sub_id not in cat_entry["subcategories"]:
            cat_entry["subcategories"][sub_id] = {
                "subcategory_id": sub_id,
                "subcategory_name": sub_name,
                "sku_count": 0,
                "total_units": 0,
                "invested_valuation": Decimal("0.00"),
                "potential_retail_value": Decimal("0.00")
            }
        sub_entry = cat_entry["subcategories"][sub_id]
        sub_entry["sku_count"] += 1
        sub_entry["total_units"] += stock
        sub_entry["invested_valuation"] += line_invested
        sub_entry["potential_retail_value"] += line_retail

    unrealized_profit = max(Decimal("0.00"), total_potential_retail_value - total_invested_valuation)
    unrealized_margin_pct = round(float((unrealized_profit / total_potential_retail_value) * Decimal("100.0")), 2) if total_potential_retail_value > 0 else 0.0

    # Format category breakdown list
    category_list = []
    for c_id, c_data in sorted(category_map.items(), key=lambda x: x[1]["invested_valuation"], reverse=True):
        c_invested = c_data["invested_valuation"]
        c_retail = c_data["potential_retail_value"]
        c_unrealized = max(Decimal("0.00"), c_retail - c_invested)
        c_margin = round(float((c_unrealized / c_retail) * Decimal("100.0")), 2) if c_retail > 0 else 0.0
        c_share = round(float((c_invested / total_invested_valuation) * Decimal("100.0")), 2) if total_invested_valuation > 0 else 0.0

        sub_list = []
        for s_id, s_data in sorted(c_data["subcategories"].items(), key=lambda x: x[1]["invested_valuation"], reverse=True):
            s_invested = s_data["invested_valuation"]
            s_retail = s_data["potential_retail_value"]
            s_unrealized = max(Decimal("0.00"), s_retail - s_invested)
            s_margin = round(float((s_unrealized / s_retail) * Decimal("100.0")), 2) if s_retail > 0 else 0.0
            sub_list.append({
                "subcategory_id": s_id,
                "subcategory_name": s_data["subcategory_name"],
                "sku_count": s_data["sku_count"],
                "total_units": s_data["total_units"],
                "invested_valuation": float(quantize_money(s_invested)),
                "potential_retail_value": float(quantize_money(s_retail)),
                "unrealized_profit": float(quantize_money(s_unrealized)),
                "unrealized_margin_pct": s_margin
            })

        category_list.append({
            "category_id": c_id,
            "category_name": c_data["category_name"],
            "sku_count": c_data["sku_count"],
            "total_units": c_data["total_units"],
            "invested_valuation": float(quantize_money(c_invested)),
            "potential_retail_value": float(quantize_money(c_retail)),
            "unrealized_profit": float(quantize_money(c_unrealized)),
            "unrealized_margin_pct": c_margin,
            "inventory_share_pct": c_share,
            "subcategories": sub_list
        })

    return {
        "summary": {
            "total_skus": total_skus,
            "total_stock_units": total_stock_units,
            "total_invested_valuation": float(quantize_money(total_invested_valuation)),
            "total_potential_retail_value": float(quantize_money(total_potential_retail_value)),
            "unrealized_gross_profit": float(quantize_money(unrealized_profit)),
            "unrealized_margin_pct": unrealized_margin_pct,
            "out_of_stock_count": out_of_stock_count,
            "low_stock_count": low_stock_count,
            "dead_stock_count": dead_stock_count,
            "dead_stock_trapped_capital": float(quantize_money(dead_stock_trapped_capital)),
            "damaged_units_count": total_damaged_units,
            "damaged_inventory_loss_val": float(quantize_money(total_damaged_loss_val))
        },
        "category_breakdown": category_list
    }

@router.get("/category-matrix")
def get_category_profitability_matrix(
    period: str = Query("this_month", description="today, 7days, 30days, this_month, this_year, custom"),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Enterprise Category & Subcategory Profitability Matrix:
    - Stock quantity, Landed Cost Valuation, Potential Retail Value
    - Units sold, Gross Revenue, Output GST collected
    - Net Sales Revenue (strictly excluding GST and deductions)
    - Net COGS, Realized Gross Profit & Gross Margin %
    - Sell-Through Rate (STR %) & Inventory Turnover Ratio (ITR Turns)
    - Category Ranking & Business Recommendations
    """
    s_date, e_date, start_dt, end_dt = resolve_period_dates(period, start_date, end_date)
    days_in_period = max(1, (e_date - s_date).days + 1)

    # 1. Fetch Invoices in window
    invoices = db.query(Invoice).options(joinedload(Invoice.items)).filter(
        Invoice.created_at >= start_dt,
        Invoice.created_at <= end_dt,
        Invoice.is_cancelled == False,
        Invoice.is_held == False
    ).all()

    # 2. Fetch Returns in window
    returns = db.query(ReturnOrder).options(joinedload(ReturnOrder.items)).filter(
        ReturnOrder.created_at >= start_dt,
        ReturnOrder.created_at <= end_dt
    ).all()

    # Pre-map all products to category/subcategory
    products = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(Product.is_active == True).all()

    prod_map = {p.id: p for p in products}

    # Structure category aggregation
    category_metrics = {}
    for p in products:
        cid = p.category_id or 0
        cname = p.category.name if p.category else "Unassigned"
        sid = p.subcategory_id or 0
        sname = p.subcategory.name if p.subcategory else "General"

        if cid not in category_metrics:
            category_metrics[cid] = {
                "category_id": cid,
                "category_name": cname,
                "in_stock_qty": 0,
                "invested_valuation": Decimal("0.00"),
                "potential_retail_value": Decimal("0.00"),
                "units_sold": 0,
                "gross_taxable_sales": Decimal("0.00"),
                "gst_collected": Decimal("0.00"),
                "returns_taxable": Decimal("0.00"),
                "cogs": Decimal("0.00"),
                "returned_cogs": Decimal("0.00"),
                "subcategories": {}
            }
        c = category_metrics[cid]
        c["in_stock_qty"] += int(p.stock_quantity or 0)
        c_cost = Decimal(str(p.average_landed_cost or (p.purchase_price + (p.transportation_cost or 0.0))))
        c_sprice = Decimal(str(p.selling_price or 0.0))
        c["invested_valuation"] += (Decimal(str(max(0, p.stock_quantity or 0))) * c_cost)
        c["potential_retail_value"] += (Decimal(str(max(0, p.stock_quantity or 0))) * c_sprice)

        if sid not in c["subcategories"]:
            c["subcategories"][sid] = {
                "subcategory_id": sid,
                "subcategory_name": sname,
                "in_stock_qty": 0,
                "invested_valuation": Decimal("0.00"),
                "potential_retail_value": Decimal("0.00"),
                "units_sold": 0,
                "gross_taxable_sales": Decimal("0.00"),
                "gst_collected": Decimal("0.00"),
                "returns_taxable": Decimal("0.00"),
                "cogs": Decimal("0.00"),
                "returned_cogs": Decimal("0.00")
            }
        s = c["subcategories"][sid]
        s["in_stock_qty"] += int(p.stock_quantity or 0)
        s["invested_valuation"] += (Decimal(str(max(0, p.stock_quantity or 0))) * c_cost)
        s["potential_retail_value"] += (Decimal(str(max(0, p.stock_quantity or 0))) * c_sprice)

    # Accumulate Sales
    for inv in invoices:
        for itm in inv.items:
            p = prod_map.get(itm.product_id)
            cid = p.category_id if p else 0
            sid = p.subcategory_id if p else 0

            if cid not in category_metrics:
                continue

            c = category_metrics[cid]
            s = c["subcategories"].get(sid)

            # Item pre-tax taxable amount = (unit_price * qty) - discount
            line_pre_tax = Decimal(str(itm.total_price or 0.0)) - Decimal(str(itm.tax_amount or 0.0))
            line_tax = Decimal(str(itm.tax_amount or 0.0))
            line_cogs = Decimal(str((itm.cost_price or 0.0) * itm.quantity))

            c["units_sold"] += itm.quantity
            c["gross_taxable_sales"] += line_pre_tax
            c["gst_collected"] += line_tax
            c["cogs"] += line_cogs

            if s:
                s["units_sold"] += itm.quantity
                s["gross_taxable_sales"] += line_pre_tax
                s["gst_collected"] += line_tax
                s["cogs"] += line_cogs

    # Accumulate Returns
    for ret in returns:
        for r_itm in ret.items:
            p = prod_map.get(r_itm.product_id)
            cid = p.category_id if p else 0
            sid = p.subcategory_id if p else 0

            if cid not in category_metrics:
                continue

            c = category_metrics[cid]
            s = c["subcategories"].get(sid)

            r_pre_tax = Decimal(str(r_itm.refund_price * r_itm.quantity)) - Decimal(str(r_itm.tax_amount or 0.0))
            c["returns_taxable"] += r_pre_tax
            if s:
                s["returns_taxable"] += r_pre_tax

            if r_itm.restocked:
                if p:
                    r_cogs = Decimal(str(p.average_landed_cost or (p.purchase_price + (p.transportation_cost or 0.0)))) * Decimal(str(r_itm.quantity))
                else:
                    # Fallback for orphaned return item: look up original invoice item or conservative cost ratio
                    fallback_cost = Decimal(str(r_itm.refund_price)) * Decimal("0.75")
                    if ret.invoice and ret.invoice.items:
                        for inv_itm in ret.invoice.items:
                            if (r_itm.barcode and inv_itm.barcode == r_itm.barcode) or (inv_itm.product_name == r_itm.item_name):
                                if inv_itm.cost_price and inv_itm.cost_price > 0:
                                    fallback_cost = Decimal(str(inv_itm.cost_price))
                                    break
                    r_cogs = fallback_cost * Decimal(str(r_itm.quantity))
                c["returned_cogs"] += r_cogs
                if s:
                    s["returned_cogs"] += r_cogs

    # Total Store Net Sales for contribution calculations
    total_store_net_sales = Decimal("0.00")
    for c in category_metrics.values():
        net_s = max(Decimal("0.00"), c["gross_taxable_sales"] - c["returns_taxable"])
        total_store_net_sales += net_s

    # Compute Final KPI Metrics for each category
    result_categories = []
    for cid, c in category_metrics.items():
        net_sales = max(Decimal("0.00"), c["gross_taxable_sales"] - c["returns_taxable"])
        net_cogs = max(Decimal("0.00"), c["cogs"] - c["returned_cogs"])
        gross_profit = net_sales - net_cogs
        margin_pct = round(float((gross_profit / net_sales) * Decimal("100.0")), 2) if net_sales > 0 else 0.0
        contrib_pct = round(float((net_sales / total_store_net_sales) * Decimal("100.0")), 2) if total_store_net_sales > 0 else 0.0

        # STR % = Units Sold / (Units Sold + In-Stock) * 100
        avail_units = c["units_sold"] + c["in_stock_qty"]
        str_pct = round(float((Decimal(str(c["units_sold"])) / Decimal(str(avail_units))) * Decimal("100.0")), 2) if avail_units > 0 else 0.0

        # ITR = Net COGS / Average Inventory Value
        # Opening value fetched via snapshot service
        opening_val = snapshot_service.get_inventory_valuation_at_date(db, s_date, category_id=cid)
        if opening_val <= Decimal("0.00"):
            opening_val = c["invested_valuation"]
        avg_inv_val = (opening_val + c["invested_valuation"]) / Decimal("2.0")
        itr_turns = round(float(net_cogs / avg_inv_val), 2) if avg_inv_val > 0 else 0.0
        dsi_days = round(float(Decimal(str(days_in_period)) / Decimal(str(itr_turns))), 1) if itr_turns > 0 else 0.0

        # Health Classification
        if margin_pct >= 30.0 and str_pct >= 20.0:
            health = "STAR_PERFORMER"
        elif margin_pct >= 35.0 and str_pct < 20.0:
            health = "HIGH_MARGIN_OPPORTUNITY"
        elif margin_pct < 25.0 and str_pct >= 30.0:
            health = "CASH_COW"
        elif c["in_stock_qty"] > 20 and str_pct < 5.0:
            health = "DEAD_CAPITAL"
        else:
            health = "STEADY"

        # Subcategories list
        sub_list = []
        for sid, s in c["subcategories"].items():
            s_net_sales = max(Decimal("0.00"), s["gross_taxable_sales"] - s["returns_taxable"])
            s_net_cogs = max(Decimal("0.00"), s["cogs"] - s["returned_cogs"])
            s_gross_profit = s_net_sales - s_net_cogs
            s_margin = round(float((s_gross_profit / s_net_sales) * Decimal("100.0")), 2) if s_net_sales > 0 else 0.0
            s_avail = s["units_sold"] + s["in_stock_qty"]
            s_str = round(float((Decimal(str(s["units_sold"])) / Decimal(str(s_avail))) * Decimal("100.0")), 2) if s_avail > 0 else 0.0

            sub_list.append({
                "subcategory_id": sid,
                "subcategory_name": s["subcategory_name"],
                "in_stock_qty": s["in_stock_qty"],
                "invested_valuation": float(quantize_money(s["invested_valuation"])),
                "potential_retail_value": float(quantize_money(s["potential_retail_value"])),
                "units_sold": s["units_sold"],
                "net_sales": float(quantize_money(s_net_sales)),
                "net_cogs": float(quantize_money(s_net_cogs)),
                "gross_profit": float(quantize_money(s_gross_profit)),
                "margin_percent": s_margin,
                "sell_through_rate_pct": s_str
            })

        result_categories.append({
            "category_id": cid,
            "category_name": c["category_name"],
            "in_stock_qty": c["in_stock_qty"],
            "invested_valuation": float(quantize_money(c["invested_valuation"])),
            "potential_retail_value": float(quantize_money(c["potential_retail_value"])),
            "units_sold": c["units_sold"],
            "gross_taxable_sales": float(quantize_money(c["gross_taxable_sales"])),
            "gst_collected": float(quantize_money(c["gst_collected"])),
            "net_sales": float(quantize_money(net_sales)),
            "net_cogs": float(quantize_money(net_cogs)),
            "gross_profit": float(quantize_money(gross_profit)),
            "gross_margin_percent": margin_pct,
            "sales_contribution_pct": contrib_pct,
            "sell_through_rate_pct": str_pct,
            "inventory_turnover_ratio": itr_turns,
            "days_sales_of_inventory": dsi_days,
            "health_classification": health,
            "subcategories": sorted(sub_list, key=lambda x: x["net_sales"], reverse=True)
        })

    # Sort categories by net sales descending
    result_categories.sort(key=lambda x: x["net_sales"], reverse=True)

    # Executive Highlights
    top_revenue_cat = result_categories[0]["category_name"] if result_categories and result_categories[0]["net_sales"] > 0 else "N/A"
    top_units_cat = max(result_categories, key=lambda x: x["units_sold"])["category_name"] if result_categories and any(x["units_sold"] > 0 for x in result_categories) else "N/A"
    top_margin_cat = max([c for c in result_categories if c["net_sales"] > 0], key=lambda x: x["gross_margin_percent"])["category_name"] if any(c["net_sales"] > 0 for c in result_categories) else "N/A"
    highest_unsold_cat = max(result_categories, key=lambda x: x["invested_valuation"])["category_name"] if result_categories else "N/A"

    return {
        "period": period,
        "start_date": s_date.isoformat(),
        "end_date": e_date.isoformat(),
        "days_in_period": days_in_period,
        "total_store_net_sales": float(quantize_money(total_store_net_sales)),
        "executive_insights": {
            "highest_revenue_category": top_revenue_cat,
            "highest_units_sold_category": top_units_cat,
            "highest_margin_category": top_margin_cat,
            "highest_unsold_inventory_category": highest_unsold_cat
        },
        "categories": result_categories
    }

@router.get("/financial-reconciliation")
def get_financial_reconciliation(
    period: str = Query("this_month", description="today, 7days, 30days, this_month, this_year, custom"),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Complete Financial & Liquidity Reconciliation Engine:
    Strictly isolates:
    1. Accrual Sales Performance (Gross Sales, Net Sales excl GST, COGS, Gross Profit, OpEx, Net Profit).
    2. Cash Flow & Drawer Liquidity (Till Cash in/out, UPI Bank Collections, Khata Receivables).
    3. Non-double-counting damaged inventory write-offs.
    """
    s_date, e_date, start_dt, end_dt = resolve_period_dates(period, start_date, end_date)

    invoices = db.query(Invoice).options(joinedload(Invoice.items), joinedload(Invoice.payments)).filter(
        Invoice.created_at >= start_dt,
        Invoice.created_at <= end_dt,
        Invoice.is_cancelled == False,
        Invoice.is_held == False
    ).all()

    returns = db.query(ReturnOrder).options(joinedload(ReturnOrder.items)).filter(
        ReturnOrder.created_at >= start_dt,
        ReturnOrder.created_at <= end_dt
    ).all()

    expenses = db.query(Expense).filter(
        Expense.expense_date >= start_dt,
        Expense.expense_date <= end_dt
    ).all()

    # 1. Accrual Side
    gross_taxable_sales = Decimal("0.00")
    total_gst_collected = Decimal("0.00")
    gross_cogs = Decimal("0.00")

    cash_tender_sales = Decimal("0.00")
    upi_tender_sales = Decimal("0.00")
    khata_credit_sales = Decimal("0.00")

    for inv in invoices:
        for itm in inv.items:
            pre_tax = Decimal(str(itm.total_price or 0.0)) - Decimal(str(itm.tax_amount or 0.0))
            gross_taxable_sales += pre_tax
            total_gst_collected += Decimal(str(itm.tax_amount or 0.0))
            gross_cogs += Decimal(str((itm.cost_price or 0.0) * itm.quantity))

        # Tender distribution
        if inv.payments:
            for p in inv.payments:
                amt = Decimal(str(p.amount or 0.0))
                if p.payment_mode == PaymentMode.CASH:
                    cash_tender_sales += amt
                elif p.payment_mode == PaymentMode.UPI:
                    upi_tender_sales += amt
                elif p.payment_mode in [PaymentMode.CREDIT_KHATA, PaymentMode.CREDIT, PaymentMode.KHATA]:
                    khata_credit_sales += amt
        else:
            paid = Decimal(str(inv.paid_amount or 0.0))
            due = Decimal(str(inv.due_amount or 0.0))
            if inv.payment_mode == PaymentMode.CASH:
                cash_tender_sales += paid
            elif inv.payment_mode == PaymentMode.UPI:
                upi_tender_sales += paid
            elif inv.payment_mode in [PaymentMode.CREDIT_KHATA, PaymentMode.CREDIT, PaymentMode.KHATA]:
                khata_credit_sales += due
            if due > 0 and inv.payment_mode != PaymentMode.CREDIT_KHATA:
                khata_credit_sales += due

    # 2. Returns Side
    returns_taxable = Decimal("0.00")
    returned_restocked_cogs = Decimal("0.00")
    cash_refunds_out = Decimal("0.00")
    upi_refunds_out = Decimal("0.00")

    for ret in returns:
        for itm in ret.items:
            r_pre_tax = Decimal(str(itm.refund_price * itm.quantity)) - Decimal(str(itm.tax_amount or 0.0))
            returns_taxable += r_pre_tax
            if itm.restocked:
                prod = db.query(Product).filter(Product.id == itm.product_id).first()
                cost = Decimal(str(prod.average_landed_cost or (prod.purchase_price + (prod.transportation_cost or 0.0)))) if prod else Decimal("0.00")
                returned_restocked_cogs += (cost * Decimal(str(itm.quantity)))

        ret_amt = Decimal(str(ret.total_refund_amount or 0.0))
        if ret.return_type == ReturnType.REFUND_CASH:
            cash_refunds_out += ret_amt
        elif ret.return_type == ReturnType.REFUND_UPI:
            upi_refunds_out += ret_amt

    # 3. Expenses Side
    operating_expenses = Decimal("0.00")
    cash_expenses_out = Decimal("0.00")
    upi_expenses_out = Decimal("0.00")

    for exp in expenses:
        amt = Decimal(str(exp.amount or 0.0))
        operating_expenses += amt
        if (exp.payment_mode or "").upper() == "CASH":
            cash_expenses_out += amt
        else:
            upi_expenses_out += amt

    # 4. In-Store Damaged Goods Write-Off Loss (from movement ledger)
    in_store_dmg_loss = db.query(
        func.coalesce(func.sum(InventoryMovement.total_cost), 0.0)
    ).filter(
        InventoryMovement.created_at >= start_dt,
        InventoryMovement.created_at <= end_dt,
        InventoryMovement.movement_type == MovementType.DAMAGE_WRITEOFF,
        InventoryMovement.reference_type == "MANUAL" # Only in-store write-offs; defective returns are absorbed via 0 revenue in COGS
    ).scalar() or 0.0
    damaged_stock_loss = Decimal(str(in_store_dmg_loss))

    # Net Financial Performance
    net_sales = max(Decimal("0.00"), gross_taxable_sales - returns_taxable)
    net_cogs = max(Decimal("0.00"), gross_cogs - returned_restocked_cogs)
    realized_gross_profit = net_sales - net_cogs
    take_home_net_profit = realized_gross_profit - operating_expenses - damaged_stock_loss

    # Drawer Till Net Cash
    net_drawer_cash = cash_tender_sales - cash_refunds_out - cash_expenses_out
    net_bank_upi = upi_tender_sales - upi_refunds_out - upi_expenses_out

    return {
        "period": period,
        "start_date": s_date.isoformat(),
        "end_date": e_date.isoformat(),
        "accrual_pnl": {
            "gross_taxable_sales": float(quantize_money(gross_taxable_sales)),
            "output_gst_liability": float(quantize_money(total_gst_collected)),
            "sales_returns_excl_tax": float(quantize_money(returns_taxable)),
            "net_sales_revenue": float(quantize_money(net_sales)),
            "gross_cogs": float(quantize_money(gross_cogs)),
            "returned_restocked_cogs": float(quantize_money(returned_restocked_cogs)),
            "net_cogs": float(quantize_money(net_cogs)),
            "realized_gross_profit": float(quantize_money(realized_gross_profit)),
            "gross_margin_pct": round(float((realized_gross_profit / net_sales) * Decimal("100.0")), 2) if net_sales > 0 else 0.0,
            "operating_expenses": float(quantize_money(operating_expenses)),
            "in_store_damaged_loss": float(quantize_money(damaged_stock_loss)),
            "take_home_net_profit": float(quantize_money(take_home_net_profit))
        },
        "liquidity_reconciliation": {
            "cash_in_from_sales": float(quantize_money(cash_tender_sales)),
            "cash_refunds_out": float(quantize_money(cash_refunds_out)),
            "cash_expenses_paid_from_till": float(quantize_money(cash_expenses_out)),
            "net_drawer_cash_balance": float(quantize_money(net_drawer_cash)),
            "upi_bank_sales_in": float(quantize_money(upi_tender_sales)),
            "upi_refunds_out": float(quantize_money(upi_refunds_out)),
            "upi_expenses_out": float(quantize_money(upi_expenses_out)),
            "net_bank_upi_balance": float(quantize_money(net_bank_upi)),
            "khata_credit_sales_uncollected": float(quantize_money(khata_credit_sales))
        }
    }

@router.get("/movement-ledger")
def get_inventory_movement_ledger(
    product_id: Optional[int] = None,
    movement_type: Optional[str] = None,
    limit: int = Query(50, le=200),
    offset: int = 0,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Returns the immutable inventory transaction ledger with running stock balances."""
    query = db.query(InventoryMovement).options(joinedload(InventoryMovement.product))
    if product_id:
        query = query.filter(InventoryMovement.product_id == product_id)
    if movement_type and movement_type != "ALL":
        query = query.filter(InventoryMovement.movement_type == movement_type)

    total_count = query.count()
    movements = query.order_by(desc(InventoryMovement.created_at)).offset(offset).limit(limit).all()

    results = []
    for m in movements:
        results.append({
            "id": m.id,
            "product_id": m.product_id,
            "product_name": m.product.name if m.product else "N/A",
            "barcode": m.product.barcode if m.product else None,
            "movement_type": m.movement_type.value,
            "reference_type": m.reference_type,
            "reference_id": m.reference_id,
            "reference_number": m.reference_number,
            "quantity_change": m.quantity_change,
            "balance_after": m.balance_after,
            "unit_cost": float(m.unit_cost or 0.0),
            "total_cost": float(m.total_cost or 0.0),
            "reason": m.reason,
            "notes": m.notes,
            "created_at": m.created_at.isoformat()
        })

    return {
        "total_count": total_count,
        "offset": offset,
        "limit": limit,
        "movements": results
    }

@router.get("/product-performance")
def get_product_performance_ranking(
    period: str = Query("this_month", description="today, 7days, 30days, this_month, this_year, custom"),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    limit: int = Query(20, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Returns Top Best-Sellers, Dead Stock, and Out-of-Stock items."""
    s_date, e_date, start_dt, end_dt = resolve_period_dates(period, start_date, end_date)

    # 1. Product Sales Aggregation
    sales_query = db.query(
        InvoiceItem.product_id,
        InvoiceItem.item_name,
        InvoiceItem.barcode,
        func.sum(InvoiceItem.quantity).label("units_sold"),
        func.sum(InvoiceItem.total_price).label("gross_revenue"),
        func.sum(InvoiceItem.quantity * (InvoiceItem.cost_price or 0.0)).label("total_cogs")
    ).join(Invoice, Invoice.id == InvoiceItem.invoice_id)\
     .filter(
        Invoice.created_at >= start_dt,
        Invoice.created_at <= end_dt,
        Invoice.is_cancelled == False,
        Invoice.is_held == False
    ).group_by(
        InvoiceItem.product_id,
        InvoiceItem.item_name,
        InvoiceItem.barcode
    )

    ranked_items = sales_query.all()
    item_list = []
    for r in ranked_items:
        rev = float(r.gross_revenue or 0.0)
        cogs = float(r.total_cogs or 0.0)
        profit = round(rev - cogs, 2)
        margin = round((profit / rev * 100), 2) if rev > 0 else 0.0
        
        # Check current stock
        prod = db.query(Product).filter(Product.id == r.product_id).first() if r.product_id else None
        current_stock = prod.stock_quantity if prod else 0

        item_list.append({
            "product_id": r.product_id,
            "product_name": r.item_name,
            "barcode": r.barcode,
            "units_sold": int(r.units_sold or 0),
            "gross_revenue": rev,
            "gross_profit": profit,
            "margin_percent": margin,
            "current_stock": current_stock
        })

    top_by_revenue = sorted(item_list, key=lambda x: x["gross_revenue"], reverse=True)[:limit]
    top_by_units = sorted(item_list, key=lambda x: x["units_sold"], reverse=True)[:limit]
    top_by_profit = sorted(item_list, key=lambda x: x["gross_profit"], reverse=True)[:limit]

    # Dead Stock (no sales in 180+ days with positive stock)
    cutoff_dead = datetime.utcnow() - timedelta(days=180)
    dead_prods = db.query(Product).filter(
        Product.is_active == True,
        Product.stock_quantity > 0,
        or_(
            and_(Product.last_sold_at != None, Product.last_sold_at < cutoff_dead),
            and_(Product.last_sold_at == None, Product.created_at < cutoff_dead)
        )
    ).order_by(desc(Product.stock_quantity * Product.average_landed_cost)).limit(limit).all()

    dead_list = []
    for dp in dead_prods:
        cost = float(dp.average_landed_cost or (dp.purchase_price + (dp.transportation_cost or 0.0)))
        trapped = round(dp.stock_quantity * cost, 2)
        dead_list.append({
            "product_id": dp.id,
            "name": dp.name,
            "barcode": dp.barcode,
            "category": dp.category.name if dp.category else "N/A",
            "stock_quantity": dp.stock_quantity,
            "average_landed_cost": cost,
            "trapped_capital": trapped,
            "last_sold_at": dp.last_sold_at.isoformat() if dp.last_sold_at else "Never Sold"
        })

    # Out of Stock (stock <= 0 but active)
    out_of_stock = db.query(Product).filter(
        Product.is_active == True,
        Product.stock_quantity <= 0
    ).order_by(Product.name).limit(limit).all()

    out_list = [{
        "product_id": op.id,
        "name": op.name,
        "barcode": op.barcode,
        "category": op.category.name if op.category else "N/A",
        "selling_price": op.selling_price,
        "last_sold_at": op.last_sold_at.isoformat() if op.last_sold_at else "N/A"
    } for op in out_of_stock]

    return {
        "period": period,
        "top_by_revenue": top_by_revenue,
        "top_by_units": top_by_units,
        "top_by_profit": top_by_profit,
        "dead_stock": dead_list,
        "out_of_stock": out_list
    }


@router.get("/subcategory-products")
def get_subcategory_products(
    category_id: int = Query(..., description="Category ID (0 for unassigned)"),
    subcategory_id: int = Query(..., description="Subcategory ID (0 for unassigned)"),
    period: str = Query("this_month", description="today, 7days, 30days, this_month, this_year, all_time, custom"),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    s_date, e_date, s_utc, e_utc = resolve_period_dates(period, start_date, end_date)
    days_in_period = max(1, (e_date - s_date).days + 1)

    # Resolve category and subcategory names
    cat_name = "Unassigned"
    subcat_name = "General"
    if category_id > 0:
        c_obj = db.query(Category).filter(Category.id == category_id).first()
        if c_obj:
            cat_name = c_obj.name
    if subcategory_id > 0:
        s_obj = db.query(Subcategory).filter(Subcategory.id == subcategory_id).first()
        if s_obj:
            subcat_name = s_obj.name

    # Query products
    p_filter = [Product.is_active == True]
    if category_id > 0:
        p_filter.append(Product.category_id == category_id)
    else:
        p_filter.append(or_(Product.category_id == None, Product.category_id == 0))

    if subcategory_id > 0:
        p_filter.append(Product.subcategory_id == subcategory_id)
    else:
        p_filter.append(or_(Product.subcategory_id == None, Product.subcategory_id == 0))

    products = db.query(Product).filter(*p_filter).order_by(Product.name).all()
    prod_map = {p.id: p for p in products}
    product_ids = list(prod_map.keys())

    # Attribute parser helper for sleeve and style detection
    def parse_attributes(p: Product):
        fab = (p.fabric or "").upper()
        desc = (p.description or "").upper()
        tags = (p.tags or "").upper()
        name = (p.name or "").upper()
        full_text = f"{name} {fab} {desc} {tags}"

        sleeve = "Standard"
        if "C/S" in fab or "C/S" in name or "CUT SLEEVE" in full_text or "SLEEVELESS" in full_text:
            sleeve = "Cut Sleeves"
        elif "F/S" in fab or "F/S" in name or "FULL SLEEVE" in full_text or ("FULL" in name and "SLEEVE" in name):
            sleeve = "Full Sleeves"
        elif "H/S" in fab or "H/S" in name or "HALF SLEEVE" in full_text or "HALF" in name:
            sleeve = "Half Sleeves"
        elif "3/4" in full_text:
            sleeve = "3/4th Sleeves"

        styles = []
        if "FNY" in fab or "FANCY" in full_text:
            styles.append("Fancy")
        if "BTN" in fab or "BUTTON" in full_text:
            styles.append("Button")
        if "R/N" in fab or "RN" in fab or "ROUND NECK" in full_text:
            styles.append("Round Neck")
        if "COLLAR" in full_text or bool(re.search(r'\bCOL\b', full_text)) or "COL" in fab:
            styles.append("Collar")
        if "JACKET" in full_text:
            styles.append("With Jacket")

        style_str = ", ".join(styles) if styles else "Regular"
        return sleeve, style_str

    # Sales aggregation for these products
    sales_by_prod: Dict[int, Dict[str, Any]] = {
        pid: {
            "units_sold": 0,
            "gross_taxable": Decimal("0.00"),
            "tax_amount": Decimal("0.00"),
            "cogs": Decimal("0.00"),
            "returned_units": 0,
            "returns_taxable": Decimal("0.00"),
            "returned_cogs": Decimal("0.00")
        }
        for pid in product_ids
    }

    if product_ids:
        # Invoices
        inv_items = db.query(InvoiceItem).join(Invoice).filter(
            InvoiceItem.product_id.in_(product_ids),
            Invoice.created_at >= s_utc,
            Invoice.created_at <= e_utc
        ).all()

        for itm in inv_items:
            m = sales_by_prod.get(itm.product_id)
            if m:
                m["units_sold"] += itm.quantity
                m["gross_taxable"] += Decimal(str(itm.total_price or 0.0)) - Decimal(str(itm.tax_amount or 0.0))
                m["tax_amount"] += Decimal(str(itm.tax_amount or 0.0))
                m["cogs"] += Decimal(str((itm.cost_price or 0.0) * itm.quantity))

        # Returns
        ret_items = db.query(ReturnItem).join(ReturnOrder).filter(
            ReturnItem.product_id.in_(product_ids),
            ReturnOrder.created_at >= s_utc,
            ReturnOrder.created_at <= e_utc
        ).all()

        for ritm in ret_items:
            m = sales_by_prod.get(ritm.product_id)
            if m:
                m["returned_units"] += ritm.quantity
                r_pre = Decimal(str(ritm.refund_price * ritm.quantity)) - Decimal(str(ritm.tax_amount or 0.0))
                m["returns_taxable"] += r_pre
                if ritm.restocked:
                    p = prod_map.get(ritm.product_id)
                    cost = Decimal(str(p.average_landed_cost or (p.purchase_price + (p.transportation_cost or 0.0)))) if p else Decimal("0.00")
                    m["returned_cogs"] += cost * Decimal(str(ritm.quantity))

    # Build Product Performance List
    product_list = []
    sleeve_counts: Dict[str, int] = {}
    style_counts: Dict[str, int] = {}
    size_counts: Dict[str, int] = {}

    for p in products:
        sleeve, style = parse_attributes(p)
        sleeve_counts[sleeve] = sleeve_counts.get(sleeve, 0) + 1
        for st in style.split(", "):
            st_clean = st.strip()
            if st_clean:
                style_counts[st_clean] = style_counts.get(st_clean, 0) + 1

        sz = (p.size or "").strip()
        if not sz or sz.lower() in ["none", "nan", "-"]:
            sz_key = "No Size"
        else:
            sz_key = sz
        size_counts[sz_key] = size_counts.get(sz_key, 0) + 1

        cost = float(p.average_landed_cost or (p.purchase_price + (p.transportation_cost or 0.0)))
        sprice = float(p.selling_price or 0.0)
        stock_qty = int(p.stock_quantity or 0)
        stock_hold_val = round(max(0, stock_qty) * cost, 2)
        potential_val = round(max(0, stock_qty) * sprice, 2)

        m = sales_by_prod.get(p.id, {
            "units_sold": 0, "gross_taxable": Decimal("0.00"), "cogs": Decimal("0.00"),
            "returned_units": 0, "returns_taxable": Decimal("0.00"), "returned_cogs": Decimal("0.00")
        })

        units_sold = m["units_sold"]
        net_sales = max(Decimal("0.00"), m["gross_taxable"] - m["returns_taxable"])
        net_cogs = max(Decimal("0.00"), m["cogs"] - m["returned_cogs"])
        net_profit = net_sales - net_cogs
        margin_pct = round(float((net_profit / net_sales) * Decimal("100.0")), 2) if net_sales > 0 else 0.0

        avail = units_sold + stock_qty
        str_pct = round(float((Decimal(str(units_sold)) / Decimal(str(avail))) * Decimal("100.0")), 2) if avail > 0 else 0.0

        product_list.append({
            "product_id": p.id,
            "name": p.name,
            "barcode": p.barcode or "N/A",
            "sku": p.sku or "N/A",
            "sleeve_type": sleeve,
            "style_pattern": style,
            "size": sz_key if sz_key != "No Size" else "-",
            "color": p.color or "-",
            "fabric": p.fabric or "-",
            "stock_quantity": stock_qty,
            "average_landed_cost": cost,
            "stock_hold_value": stock_hold_val,
            "selling_price": sprice,
            "potential_sales_value": potential_val,
            "units_sold": units_sold,
            "returned_units": m["returned_units"],
            "net_sales": float(quantize_money(net_sales)),
            "net_cogs": float(quantize_money(net_cogs)),
            "net_profit": float(quantize_money(net_profit)),
            "margin_percent": margin_pct,
            "sell_through_rate_pct": str_pct,
            "last_sold_at": p.last_sold_at.isoformat() if p.last_sold_at else None
        })

    # Natural sort for sizes (numbers first, then letters, then No Size)
    def natural_sort_key(k: str):
        if k == "No Size":
            return (2, 9999, k)
        try:
            return (0, int(k), "")
        except ValueError:
            return (1, 0, k)

    sorted_size_counts = {k: size_counts[k] for k in sorted(size_counts.keys(), key=natural_sort_key)}

    # Summary Totals for Header Banner
    total_prods = len(product_list)
    total_stock_qty = sum(item["stock_quantity"] for item in product_list)
    total_stock_hold = round(sum(item["stock_hold_value"] for item in product_list), 2)
    total_potential_val = round(sum(item["potential_sales_value"] for item in product_list), 2)
    total_units_sold = sum(item["units_sold"] for item in product_list)
    total_net_sales = round(sum(item["net_sales"] for item in product_list), 2)
    total_net_profit = round(sum(item["net_profit"] for item in product_list), 2)
    overall_margin = round((total_net_profit / total_net_sales * 100.0), 2) if total_net_sales > 0 else 0.0

    return {
        "category_id": category_id,
        "category_name": cat_name,
        "subcategory_id": subcategory_id,
        "subcategory_name": subcat_name,
        "period": period,
        "date_range": {"start": s_date.isoformat(), "end": e_date.isoformat()},
        "summary": {
            "total_products": total_prods,
            "total_in_stock_qty": total_stock_qty,
            "total_stock_hold_value": total_stock_hold,
            "total_potential_value": total_potential_val,
            "total_units_sold": total_units_sold,
            "total_net_sales": total_net_sales,
            "total_net_profit": total_net_profit,
            "overall_margin_percent": overall_margin
        },
        "sleeve_breakdown": sleeve_counts,
        "style_breakdown": style_counts,
        "size_breakdown": sorted_size_counts,
        "products": product_list
    }

