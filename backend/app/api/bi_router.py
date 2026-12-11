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
    cutoff_dead = datetime.utcnow() - timedelta(days=180)

    # 1. High-Performance SQL summary across 100,000+ items (<15ms)
    from sqlalchemy import text
    sum_row = db.execute(text("""
        SELECT 
            COUNT(*) as total_skus,
            COALESCE(SUM(stock_quantity), 0) as total_stock_units,
            COALESCE(SUM(CASE WHEN stock_quantity > 0 THEN stock_quantity * COALESCE(average_landed_cost, purchase_price + transportation_cost, 0) ELSE 0 END), 0) as total_invested_valuation,
            COALESCE(SUM(CASE WHEN stock_quantity > 0 THEN stock_quantity * COALESCE(selling_price, 0) ELSE 0 END), 0) as total_potential_retail_value,
            COALESCE(SUM(CASE WHEN stock_quantity <= 0 AND min_stock_alert >= 0 THEN 1 ELSE 0 END), 0) as out_of_stock_count,
            COALESCE(SUM(CASE WHEN stock_quantity > 0 AND min_stock_alert >= 0 AND stock_quantity <= min_stock_alert THEN 1 ELSE 0 END), 0) as low_stock_count,

            COALESCE(SUM(damaged_quantity), 0) as total_damaged_units,
            COALESCE(SUM(damaged_quantity * COALESCE(average_landed_cost, purchase_price + transportation_cost, 0)), 0) as total_damaged_loss_val,
            COALESCE(SUM(CASE WHEN stock_quantity > 0 AND ((last_sold_at IS NOT NULL AND last_sold_at < :cutoff) OR (last_sold_at IS NULL AND created_at < :cutoff)) THEN 1 ELSE 0 END), 0) as dead_stock_count,
            COALESCE(SUM(CASE WHEN stock_quantity > 0 AND ((last_sold_at IS NOT NULL AND last_sold_at < :cutoff) OR (last_sold_at IS NULL AND created_at < :cutoff)) THEN stock_quantity * COALESCE(average_landed_cost, purchase_price + transportation_cost, 0) ELSE 0 END), 0) as dead_stock_trapped_capital
        FROM products 
        WHERE is_active = TRUE;
    """), {"cutoff": cutoff_dead}).fetchone()

    total_skus = sum_row[0] or 0
    total_stock_units = sum_row[1] or 0
    total_invested_valuation = Decimal(str(sum_row[2] or 0))
    total_potential_retail_value = Decimal(str(sum_row[3] or 0))
    out_of_stock_count = sum_row[4] or 0
    low_stock_count = sum_row[5] or 0
    total_damaged_units = sum_row[6] or 0
    total_damaged_loss_val = Decimal(str(sum_row[7] or 0))
    dead_stock_count = sum_row[8] or 0
    dead_stock_trapped_capital = Decimal(str(sum_row[9] or 0))

    unrealized_profit = max(Decimal("0.00"), total_potential_retail_value - total_invested_valuation)
    unrealized_margin_pct = round(float((unrealized_profit / total_potential_retail_value) * Decimal("100.0")), 2) if total_potential_retail_value > 0 else 0.0

    # 2. High-Performance Category & Subcategory aggregation (<20ms)
    breakdown_rows = db.execute(text("""
        SELECT 
            COALESCE(p.category_id, 0) AS category_id,
            COALESCE(c.name, 'Unassigned') AS category_name,
            COALESCE(p.subcategory_id, 0) AS subcategory_id,
            COALESCE(sc.name, 'General') AS subcategory_name,
            COUNT(p.id) AS sku_count,
            COALESCE(SUM(p.stock_quantity), 0) AS in_stock_qty,
            COALESCE(SUM(CASE WHEN p.stock_quantity > 0 THEN p.stock_quantity * COALESCE(p.average_landed_cost, p.purchase_price + p.transportation_cost, 0) ELSE 0 END), 0) AS invested_valuation,
            COALESCE(SUM(CASE WHEN p.stock_quantity > 0 THEN p.stock_quantity * COALESCE(p.selling_price, 0) ELSE 0 END), 0) AS potential_retail_value
        FROM products p
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN subcategories sc ON sc.id = p.subcategory_id
        WHERE p.is_active = TRUE
        GROUP BY p.category_id, c.name, p.subcategory_id, sc.name;
    """)).fetchall()

    category_map = {}
    for r in breakdown_rows:
        c_id, c_name, s_id, s_name, sku_cnt, in_stock, inv_val, ret_val = r
        inv_dec = Decimal(str(inv_val or 0))
        ret_dec = Decimal(str(ret_val or 0))

        if c_id not in category_map:
            category_map[c_id] = {
                "category_id": c_id,
                "category_name": c_name,
                "sku_count": 0,
                "total_units": 0,
                "invested_valuation": Decimal("0.00"),
                "potential_retail_value": Decimal("0.00"),
                "subcategories": {}
            }
        cat = category_map[c_id]
        cat["sku_count"] += (sku_cnt or 0)
        cat["total_units"] += (in_stock or 0)
        cat["invested_valuation"] += inv_dec
        cat["potential_retail_value"] += ret_dec

        cat["subcategories"][s_id] = {
            "subcategory_id": s_id,
            "subcategory_name": s_name,
            "sku_count": sku_cnt or 0,
            "total_units": in_stock or 0,
            "invested_valuation": inv_dec,
            "potential_retail_value": ret_dec
        }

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

@router.get("/inventory-valuation/export-excel")
def export_inventory_valuation_excel(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Exports comprehensive Inventory Asset Valuation to formatted multi-tab Excel (.xlsx).
    """
    import io
    from collections import defaultdict
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from fastapi.responses import StreamingResponse
    from sqlalchemy import text

    val_data = get_complete_inventory_valuation(current_user=current_user, db=db)
    summary = val_data["summary"]
    categories = val_data["category_breakdown"]

    # Trailing 365 Days COGS & Turnover Calculation
    cutoff_1yr = datetime.utcnow() - timedelta(days=365)
    sales_cogs_res = db.execute(text("""
        SELECT COALESCE(SUM(ii.quantity * COALESCE(ii.cost_price, p.average_landed_cost, p.purchase_price + COALESCE(p.transportation_cost, 0), 0)), 0)
        FROM invoice_items ii
        JOIN invoices i ON i.id = ii.invoice_id
        LEFT JOIN products p ON p.id = ii.product_id
        WHERE i.is_cancelled = FALSE AND i.is_held = FALSE AND i.created_at >= :cutoff
    """), {"cutoff": cutoff_1yr}).scalar() or 0.0

    ret_cogs_res = db.execute(text("""
        SELECT COALESCE(SUM(ri.quantity * COALESCE(p.average_landed_cost, p.purchase_price + COALESCE(p.transportation_cost, 0), 0)), 0)
        FROM return_items ri
        JOIN returns r ON r.id = ri.return_id
        LEFT JOIN products p ON p.id = ri.product_id
        WHERE ri.restocked = TRUE AND r.created_at >= :cutoff
    """), {"cutoff": cutoff_1yr}).scalar() or 0.0

    net_annual_cogs = max(0.0, float(sales_cogs_res) - float(ret_cogs_res))
    current_asset_val = float(summary['total_invested_valuation'])
    itr = round(net_annual_cogs / current_asset_val, 2) if current_asset_val > 0 else 0.0
    dsi = round(365.0 / itr, 1) if itr > 0 else 0.0

    # Category-wise Trailing 365D COGS
    cat_cogs_rows = db.execute(text("""
        SELECT 
            COALESCE(p.category_id, 0) as category_id,
            COALESCE(SUM(ii.quantity * COALESCE(ii.cost_price, p.average_landed_cost, p.purchase_price + COALESCE(p.transportation_cost, 0), 0)), 0) as cat_sales_cogs
        FROM invoice_items ii
        JOIN invoices i ON i.id = ii.invoice_id
        JOIN products p ON p.id = ii.product_id
        WHERE i.is_cancelled = FALSE AND i.is_held = FALSE AND i.created_at >= :cutoff
        GROUP BY p.category_id
    """), {"cutoff": cutoff_1yr}).fetchall()

    cat_ret_cogs_rows = db.execute(text("""
        SELECT 
            COALESCE(p.category_id, 0) as category_id,
            COALESCE(SUM(ri.quantity * COALESCE(p.average_landed_cost, p.purchase_price + COALESCE(p.transportation_cost, 0), 0)), 0) as cat_ret_cogs
        FROM return_items ri
        JOIN returns r ON r.id = ri.return_id
        JOIN products p ON p.id = ri.product_id
        WHERE ri.restocked = TRUE AND r.created_at >= :cutoff
        GROUP BY p.category_id
    """), {"cutoff": cutoff_1yr}).fetchall()

    cat_cogs_map = defaultdict(float)
    for row in cat_cogs_rows:
        cat_cogs_map[row[0]] += float(row[1] or 0.0)
    for row in cat_ret_cogs_rows:
        cat_cogs_map[row[0]] = max(0.0, cat_cogs_map[row[0]] - float(row[1] or 0.0))

    wb = openpyxl.Workbook()

    # SHEET 1: Executive Summary
    ws1 = wb.active
    ws1.title = "Executive Summary"
    ws1.views.sheetView[0].showGridLines = True

    title_font = Font(name="Calibri", size=15, bold=True, color="1E1B4B")
    sub_font = Font(name="Calibri", size=10, italic=True, color="64748B")
    hdr_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    hdr_fill = PatternFill(start_color="4F46E5", end_color="4F46E5", fill_type="solid")
    val_bold = Font(name="Calibri", size=11, bold=True, color="0F172A")
    val_regular = Font(name="Calibri", size=11, color="334155")
    thin_border = Border(
        left=Side(style='thin', color="E2E8F0"),
        right=Side(style='thin', color="E2E8F0"),
        top=Side(style='thin', color="E2E8F0"),
        bottom=Side(style='thin', color="E2E8F0")
    )

    ws1["A1"] = "Dolly Toys & Kids Wear — Inventory Asset Valuation"
    ws1["A1"].font = title_font
    now_ist = datetime.utcnow() + timedelta(hours=5, minutes=30)
    ws1["A2"] = f"Official Store Valuation Statement • Generated on {now_ist.strftime('%d/%m/%Y at %I:%M %p IST')}"
    ws1["A2"].font = sub_font

    ws1.append([])
    ws1.append(["Key Asset Valuation Metric", "Value"])
    for col in ["A", "B"]:
        cell = ws1[f"{col}4"]
        cell.font = hdr_font
        cell.fill = hdr_fill
        cell.alignment = Alignment(horizontal="left" if col == "A" else "right", vertical="center")

    summary_rows = [
        ("Total Active SKUs / Product Lines", f"{summary['total_skus']:,}"),
        ("Total Physical Stock Units", f"{summary['total_stock_units']:,} pcs"),
        ("Current Inventory Asset Value (AVCO Landed Cost)", f"₹ {summary['total_invested_valuation']:,.2f}"),
        ("Total Potential Retail Value (MRP / Selling)", f"₹ {summary['total_potential_retail_value']:,.2f}"),
        ("Total Unrealized Gross Profit", f"₹ {summary['unrealized_gross_profit']:,.2f}"),
        ("Overall Unrealized Margin %", f"{summary['unrealized_margin_pct']:.2f}%"),
        ("Annual Realized COGS (Trailing 365 Days Cost of Goods Sold)", f"₹ {net_annual_cogs:,.2f}"),
        ("Inventory Turnover Ratio (COGS ÷ Asset Value)", f"{itr:.2f} × / year" if itr > 0 else "0.00 × / year"),
        ("Days Sales of Inventory (DSI / Stock Velocity)", f"{dsi:.1f} Days" if dsi > 0 else "N/A"),
        ("Out-of-Stock SKUs (Zero Units)", f"{summary['out_of_stock_count']:,}"),
        ("Low Stock Alert SKUs", f"{summary['low_stock_count']:,}"),
        ("Dead Stock Lines (>180 Days Dormant)", f"{summary['dead_stock_count']:,}"),
        ("Dead Capital Trapped in Dead Stock", f"₹ {summary['dead_stock_trapped_capital']:,.2f}"),
        ("Damaged Stock Units", f"{summary['damaged_units_count']:,} pcs"),
        ("Damaged Inventory Loss Valuation", f"₹ {summary['damaged_inventory_loss_val']:,.2f}"),
    ]

    for r_idx, (lbl, val) in enumerate(summary_rows, start=5):
        ws1.append([lbl, val])
        ws1[f"A{r_idx}"].font = val_regular
        ws1[f"A{r_idx}"].border = thin_border
        ws1[f"B{r_idx}"].font = val_bold
        ws1[f"B{r_idx}"].alignment = Alignment(horizontal="right")
        ws1[f"B{r_idx}"].border = thin_border

    ws1.column_dimensions["A"].width = 54
    ws1.column_dimensions["B"].width = 28

    # SHEET 2: Category Breakdown
    ws2 = wb.create_sheet(title="Category Breakdown")
    ws2.views.sheetView[0].showGridLines = True

    ws2["A1"] = "Dolly Toys & Kids Wear — Category & Subcategory Valuation Breakdown"
    ws2["A1"].font = title_font
    ws2["A2"] = f"Detailed Inventory Ledger • As of {now_ist.strftime('%d/%m/%Y %I:%M %p IST')}"
    ws2["A2"].font = sub_font

    ws2.append([])
    headers = [
        "Category", "Subcategory", "SKUs", "Units In Stock", 
        "Invested Cost (₹)", "Potential Retail (₹)", "Unrealized Profit (₹)", 
        "Margin %", "Share of Stock %", "Trailing 365D COGS (₹)", "Turnover Ratio (ITR)", "Days of Inventory (DSI)"
    ]
    ws2.append(headers)
    for col_idx, h in enumerate(headers, start=1):
        c_letter = openpyxl.utils.get_column_letter(col_idx)
        cell = ws2[f"{c_letter}4"]
        cell.font = hdr_font
        cell.fill = hdr_fill
        cell.alignment = Alignment(horizontal="left" if col_idx <= 2 else "right", vertical="center")

    curr_row = 5
    cat_hdr_fill = PatternFill(start_color="F1F5F9", end_color="F1F5F9", fill_type="solid")
    cat_font = Font(name="Calibri", size=11, bold=True, color="0F172A")

    for cat in categories:
        cat_cogs = cat_cogs_map.get(cat.get("category_id", 0), 0.0)
        cat_val = float(cat["invested_valuation"] or 0.0)
        cat_itr = round(cat_cogs / cat_val, 2) if cat_val > 0 else 0.0
        cat_dsi = round(365.0 / cat_itr, 1) if cat_itr > 0 else 0.0
        ws2.append([
            cat["category_name"],
            "— (All Subcategories)",
            cat["sku_count"],
            cat["total_units"],
            cat["invested_valuation"],
            cat["potential_retail_value"],
            cat["unrealized_profit"],
            f"{cat['unrealized_margin_pct']:.2f}%",
            f"{cat['inventory_share_pct']:.2f}%",
            cat_cogs,
            f"{cat_itr:.2f} ×" if cat_itr > 0 else "0.00 ×",
            f"{cat_dsi:.1f} Days" if cat_dsi > 0 else "N/A"
        ])
        for c_i in range(1, 13):
            cl = openpyxl.utils.get_column_letter(c_i)
            cell = ws2[f"{cl}{curr_row}"]
            cell.font = cat_font
            cell.fill = cat_hdr_fill
            if c_i == 10:
                cell.number_format = '₹ #,##0.00'
            cell.border = thin_border
            if c_i in [5, 6, 7]:
                cell.number_format = '₹ #,##0.00'
            if c_i > 2:
                cell.alignment = Alignment(horizontal="right")
        curr_row += 1

        for sub in cat.get("subcategories", []):
            ws2.append([
                "",
                f"  ↳ {sub['subcategory_name']}",
                sub["sku_count"],
                sub["total_units"],
                sub["invested_valuation"],
                sub["potential_retail_value"],
                sub["unrealized_profit"],
                f"{sub['unrealized_margin_pct']:.2f}%",
                "—",
                "—",
                "—",
                "—"
            ])
            for c_i in range(1, 13):
                cl = openpyxl.utils.get_column_letter(c_i)
                cell = ws2[f"{cl}{curr_row}"]
                cell.font = val_regular
                cell.border = thin_border
                if c_i in [5, 6, 7]:
                    cell.number_format = '₹ #,##0.00'
                if c_i > 2:
                    cell.alignment = Alignment(horizontal="right")
            curr_row += 1

    ws2.column_dimensions["A"].width = 25
    ws2.column_dimensions["B"].width = 30
    ws2.column_dimensions["C"].width = 10
    ws2.column_dimensions["D"].width = 16
    ws2.column_dimensions["E"].width = 20
    ws2.column_dimensions["F"].width = 20
    ws2.column_dimensions["G"].width = 20
    ws2.column_dimensions["H"].width = 12
    ws2.column_dimensions["I"].width = 16
    ws2.column_dimensions["J"].width = 22
    ws2.column_dimensions["K"].width = 18
    ws2.column_dimensions["L"].width = 20

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    filename = f"DollyToys_Inventory_Valuation_{now_ist.strftime('%Y-%m-%d')}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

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

    # 1. SQL Aggregation for Category & Subcategory stock inventory (<20ms)
    from sqlalchemy import text
    breakdown_rows = db.execute(text("""
        SELECT 
            COALESCE(p.category_id, 0) AS category_id,
            COALESCE(c.name, 'Unassigned') AS category_name,
            COALESCE(p.subcategory_id, 0) AS subcategory_id,
            COALESCE(sc.name, 'General') AS subcategory_name,
            COALESCE(SUM(p.stock_quantity), 0) AS in_stock_qty,
            COALESCE(SUM(CASE WHEN p.stock_quantity > 0 THEN p.stock_quantity * COALESCE(p.average_landed_cost, p.purchase_price + p.transportation_cost, 0) ELSE 0 END), 0) AS invested_valuation,
            COALESCE(SUM(CASE WHEN p.stock_quantity > 0 THEN p.stock_quantity * COALESCE(p.selling_price, 0) ELSE 0 END), 0) AS potential_retail_value
        FROM products p
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN subcategories sc ON sc.id = p.subcategory_id
        WHERE p.is_active = TRUE
        GROUP BY p.category_id, c.name, p.subcategory_id, sc.name;
    """)).fetchall()

    category_metrics = {}
    for r in breakdown_rows:
        cid, cname, sid, sname, in_stock, inv_val, ret_val = r
        if cid not in category_metrics:
            category_metrics[cid] = {
                "category_id": cid,
                "category_name": cname,
                "in_stock_qty": 0,
                "invested_valuation": Decimal("0.00"),
                "potential_retail_value": Decimal("0.00"),
                "units_sold": 0,
                "returned_units": 0,
                "gross_taxable_sales": Decimal("0.00"),
                "gst_collected": Decimal("0.00"),
                "returns_taxable": Decimal("0.00"),
                "cogs": Decimal("0.00"),
                "returned_cogs": Decimal("0.00"),
                "subcategories": {}
            }
        c = category_metrics[cid]
        c["in_stock_qty"] += int(in_stock or 0)
        c["invested_valuation"] += Decimal(str(inv_val or 0))
        c["potential_retail_value"] += Decimal(str(ret_val or 0))

        c["subcategories"][sid] = {
            "subcategory_id": sid,
            "subcategory_name": sname,
            "in_stock_qty": int(in_stock or 0),
            "invested_valuation": Decimal(str(inv_val or 0)),
            "potential_retail_value": Decimal(str(ret_val or 0)),
            "units_sold": 0,
            "returned_units": 0,
            "gross_taxable_sales": Decimal("0.00"),
            "gst_collected": Decimal("0.00"),
            "returns_taxable": Decimal("0.00"),
            "cogs": Decimal("0.00"),
            "returned_cogs": Decimal("0.00")
        }

    # Fetch product metadata ONLY for items sold or returned in this period (fast indexed lookup)
    relevant_prod_ids = set()
    for inv in invoices:
        for itm in inv.items:
            if itm.product_id:
                relevant_prod_ids.add(itm.product_id)
    for ret in returns:
        for itm in ret.items:
            if itm.product_id:
                relevant_prod_ids.add(itm.product_id)

    class FastProdMeta:
        def __init__(self, cat_id, sub_id, landed_cost):
            self.category_id = cat_id
            self.subcategory_id = sub_id
            self.average_landed_cost = landed_cost
            self.purchase_price = landed_cost
            self.transportation_cost = 0.0

    prod_map = {}
    if relevant_prod_ids:
        sold_products = db.query(
            Product.id, Product.category_id, Product.subcategory_id,
            Product.average_landed_cost, Product.purchase_price, Product.transportation_cost
        ).filter(Product.id.in_(relevant_prod_ids)).all()
        for p in sold_products:
            c_cost = float(p[3] or ((p[4] or 0.0) + (p[5] or 0.0)))
            prod_map[p[0]] = FastProdMeta(p[1], p[2], c_cost)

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

            # In Dolly POS, itm.total_price is already the pre-tax taxable amount = (unit_price - discount) * qty
            line_pre_tax = Decimal(str(itm.total_price or 0.0))
            line_tax = Decimal(str(itm.tax_amount or 0.0))

            # Landed cost with robust catalog fallback
            if itm.cost_price and itm.cost_price > 0:
                cost_val = Decimal(str(itm.cost_price))
            elif p:
                cost_val = Decimal(str(p.average_landed_cost or (p.purchase_price + (p.transportation_cost or 0.0))))
            else:
                cost_val = Decimal("0.00")
            line_cogs = cost_val * Decimal(str(itm.quantity))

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

            # In Dolly POS, refund_price is the pre-tax unit refund price
            r_pre_tax = Decimal(str(r_itm.refund_price * r_itm.quantity))
            c["returns_taxable"] += r_pre_tax
            c["returned_units"] += r_itm.quantity
            if s:
                s["returns_taxable"] += r_pre_tax
                s["returned_units"] += r_itm.quantity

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

        # Net Units Sold & STR Calculation
        net_units_sold = max(0, c["units_sold"] - c["returned_units"])
        avail_units = net_units_sold + c["in_stock_qty"]
        str_pct = round(float((Decimal(str(net_units_sold)) / Decimal(str(avail_units))) * Decimal("100.0")), 2) if avail_units > 0 else 0.0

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
            if s["in_stock_qty"] == 0 and s["units_sold"] == 0 and s["returned_units"] == 0:
                continue
            s_net_sales = max(Decimal("0.00"), s["gross_taxable_sales"] - s["returns_taxable"])
            s_net_cogs = max(Decimal("0.00"), s["cogs"] - s["returned_cogs"])
            s_gross_profit = s_net_sales - s_net_cogs
            s_margin = round(float((s_gross_profit / s_net_sales) * Decimal("100.0")), 2) if s_net_sales > 0 else 0.0
            
            s_net_units = max(0, s["units_sold"] - s["returned_units"])
            s_avail = s_net_units + s["in_stock_qty"]
            s_str = round(float((Decimal(str(s_net_units)) / Decimal(str(s_avail))) * Decimal("100.0")), 2) if s_avail > 0 else 0.0

            sub_list.append({
                "subcategory_id": sid,
                "subcategory_name": s["subcategory_name"],
                "in_stock_qty": s["in_stock_qty"],
                "invested_valuation": float(quantize_money(s["invested_valuation"])),
                "potential_retail_value": float(quantize_money(s["potential_retail_value"])),
                "units_sold": s["units_sold"],
                "returned_units": s["returned_units"],
                "net_units_sold": s_net_units,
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
            "returned_units": c["returned_units"],
            "net_units_sold": net_units_sold,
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
    top_units_cat = max(result_categories, key=lambda x: x["net_units_sold"])["category_name"] if result_categories and any(x["net_units_sold"] > 0 for x in result_categories) else "N/A"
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
        fab_tokens = [t.strip() for t in fab.split(",") if t.strip() and t.strip() != "NONE"]
        if "FNY" in fab_tokens or "FNY" in fab or "FANCY" in full_text:
            styles.append("Fancy")
        if "BTN" in fab_tokens or "BTN" in fab or "BUTTON" in full_text:
            styles.append("Button")
        if "R/N" in fab_tokens or "RN" in fab_tokens or "R/N" in fab or "ROUND NECK" in full_text:
            styles.append("Round Neck")
        if "COL" in fab_tokens or "COLLAR" in full_text or bool(re.search(r'\bCOL\b', full_text)):
            styles.append("Collar")
        if "HD" in fab_tokens or bool(re.search(r'\bHD\b', full_text)) or "HOODIE" in full_text:
            styles.append("Hoodie")
        if "SKM" in fab_tokens or bool(re.search(r'\bSKM\b', full_text)) or "SKIRT MIDI" in full_text:
            styles.append("Skirt Midi")
        if "TP" in fab_tokens or bool(re.search(r'\bTP\b', full_text)) or "TOP PANT" in full_text:
            styles.append("Top Pant")
        if "JACKET" in full_text:
            styles.append("With Jacket")

        # Include any custom short codes stored in product.fabric
        sleeve_tokens = {"F/S", "H/S", "C/S", "3/4"}
        known_style_tokens = {"FNY", "BTN", "R/N", "RN", "COL", "HD", "SKM", "TP"}
        for tok in fab_tokens:
            if tok not in sleeve_tokens and tok not in known_style_tokens and tok not in styles:
                styles.append(tok)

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
        # Invoices (exclude cancelled and held)
        inv_items = db.query(InvoiceItem).join(Invoice).filter(
            InvoiceItem.product_id.in_(product_ids),
            Invoice.created_at >= s_utc,
            Invoice.created_at <= e_utc,
            Invoice.is_cancelled == False,
            Invoice.is_held == False
        ).all()

        for itm in inv_items:
            m = sales_by_prod.get(itm.product_id)
            if m:
                m["units_sold"] += itm.quantity
                m["gross_taxable"] += Decimal(str(itm.total_price or 0.0))
                m["tax_amount"] += Decimal(str(itm.tax_amount or 0.0))
                
                # Landed cost fallback
                if itm.cost_price and itm.cost_price > 0:
                    cost_val = Decimal(str(itm.cost_price))
                else:
                    p = prod_map.get(itm.product_id)
                    cost_val = Decimal(str(p.average_landed_cost or (p.purchase_price + (p.transportation_cost or 0.0)))) if p else Decimal("0.00")
                m["cogs"] += cost_val * Decimal(str(itm.quantity))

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
                r_pre = Decimal(str(ritm.refund_price * ritm.quantity))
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
        returned_units = m["returned_units"]
        net_units_sold = max(0, units_sold - returned_units)

        net_sales = max(Decimal("0.00"), m["gross_taxable"] - m["returns_taxable"])
        net_cogs = max(Decimal("0.00"), m["cogs"] - m["returned_cogs"])
        net_profit = net_sales - net_cogs
        margin_pct = round(float((net_profit / net_sales) * Decimal("100.0")), 2) if net_sales > 0 else 0.0

        avail = net_units_sold + stock_qty
        str_pct = round(float((Decimal(str(net_units_sold)) / Decimal(str(avail))) * Decimal("100.0")), 2) if avail > 0 else 0.0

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
            "returned_units": returned_units,
            "net_units_sold": net_units_sold,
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
    total_returned_units = sum(item["returned_units"] for item in product_list)
    total_net_units_sold = sum(item["net_units_sold"] for item in product_list)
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
            "total_returned_units": total_returned_units,
            "total_net_units_sold": total_net_units_sold,
            "total_net_sales": total_net_sales,
            "total_net_profit": total_net_profit,
            "overall_margin_percent": overall_margin
        },
        "sleeve_breakdown": sleeve_counts,
        "style_breakdown": style_counts,
        "size_breakdown": sorted_size_counts,
        "products": product_list
    }



@router.get("/seasonal-intelligence")
def get_seasonal_demand_intelligence(
    season: Optional[str] = Query(None, description="Festival / Season e.g. Navratri, Winter, Monsoon / Rainy, All-Season"),
    category_id: Optional[int] = Query(None),
    subcategory_id: Optional[int] = Query(None),
    search: Optional[str] = Query(None),
    year: Optional[int] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Seasonal, Festival & Peak Demand Intelligence (Optimized for 100,000+ Items):
    - Fast SQL aggregations for storewide/filtered seasonal investment, revenue & profit
    - Monthly sales trend velocity & peak period detection in single SQL query
    - Top 150 seasonal product lines with full size/color variant clearance analysis
    """
    import re
    from collections import defaultdict
    from sqlalchemy import func, extract, and_, or_, desc

    month_names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    # Normalize parameters (support both FastAPI DI and direct python testing)
    season_str = season if isinstance(season, str) else None
    search_str = search if isinstance(search, str) else None
    cat_id_int = category_id if isinstance(category_id, int) else None
    subcat_id_int = subcategory_id if isinstance(subcategory_id, int) else None
    year_int = year if isinstance(year, int) else None

    # 1. Product Filter Criteria
    prod_filters = [Product.is_active == True]
    if season_str and season_str.strip().upper() != 'ALL':
        prod_filters.append(Product.season.ilike(f"%{season_str.strip()}%"))
    if cat_id_int:
        prod_filters.append(Product.category_id == cat_id_int)
    if subcat_id_int:
        prod_filters.append(Product.subcategory_id == subcat_id_int)
    if search_str and search_str.strip():
        s = f"%{search_str.strip()}%"
        prod_filters.append(or_(Product.name.ilike(s), Product.barcode.ilike(s), Product.fabric.ilike(s)))

    # 2. Product Stock Summary via SQL
    stock_agg = db.query(
        func.coalesce(func.sum(Product.stock_quantity), 0).label('remaining_stock'),
        func.coalesce(func.sum(Product.stock_quantity * func.coalesce(Product.average_landed_cost, Product.purchase_price + func.coalesce(Product.transportation_cost, 0))), 0).label('trapped_stock_cost')
    ).filter(*prod_filters).one()

    remaining_stock = int(stock_agg.remaining_stock)
    trapped_capital = float(stock_agg.trapped_stock_cost)

    # 3. Invoice Filter Criteria
    inv_filters = [
        Invoice.is_cancelled == False,
        Invoice.is_held == False,
        Product.is_active == True
    ]
    if season_str and season_str.strip().upper() != 'ALL':
        inv_filters.append(Product.season.ilike(f"%{season_str.strip()}%"))
    if cat_id_int:
        inv_filters.append(Product.category_id == cat_id_int)
    if subcat_id_int:
        inv_filters.append(Product.subcategory_id == subcat_id_int)
    if search_str and search_str.strip():
        s = f"%{search_str.strip()}%"
        inv_filters.append(or_(Product.name.ilike(s), Product.barcode.ilike(s), Product.fabric.ilike(s)))
    if year_int:
        inv_filters.append(extract('year', Invoice.created_at) == year_int)

    sales_agg = db.query(
        func.coalesce(func.sum(InvoiceItem.quantity), 0).label('sold_units'),
        func.coalesce(func.sum(InvoiceItem.total_price), 0).label('total_revenue'),
        func.coalesce(func.sum(InvoiceItem.quantity * func.coalesce(Product.average_landed_cost, Product.purchase_price + func.coalesce(Product.transportation_cost, 0))), 0).label('total_cogs')
    ).select_from(InvoiceItem)\
     .join(Invoice, InvoiceItem.invoice_id == Invoice.id)\
     .join(Product, InvoiceItem.product_id == Product.id)\
     .filter(*inv_filters).one()

    sold_units = int(sales_agg.sold_units)
    total_revenue = float(sales_agg.total_revenue)
    total_cogs = float(sales_agg.total_cogs)

    # 4. Return Orders Aggregation via SQL
    ret_filters = [Product.is_active == True]
    if season_str and season_str.strip().upper() != 'ALL':
        ret_filters.append(Product.season.ilike(f"%{season_str.strip()}%"))
    if cat_id_int:
        ret_filters.append(Product.category_id == cat_id_int)
    if subcat_id_int:
        ret_filters.append(Product.subcategory_id == subcat_id_int)
    if search_str and search_str.strip():
        s = f"%{search_str.strip()}%"
        ret_filters.append(or_(Product.name.ilike(s), Product.barcode.ilike(s), Product.fabric.ilike(s)))
    if year_int:
        ret_filters.append(extract('year', ReturnOrder.created_at) == year_int)

    ret_agg = db.query(
        func.coalesce(func.sum(ReturnItem.quantity), 0).label('ret_units'),
        func.coalesce(func.sum(ReturnItem.refund_price), 0).label('ret_amount'),
        func.coalesce(func.sum(ReturnItem.quantity * func.coalesce(Product.average_landed_cost, Product.purchase_price + func.coalesce(Product.transportation_cost, 0))), 0).label('ret_cogs')
    ).select_from(ReturnItem)\
     .join(ReturnOrder, ReturnItem.return_id == ReturnOrder.id)\
     .join(Product, ReturnItem.product_id == Product.id)\
     .filter(*ret_filters).one()

    sold_units = max(0, sold_units - int(ret_agg.ret_units))
    total_revenue = max(0.0, total_revenue - float(ret_agg.ret_amount))
    total_cogs = max(0.0, total_cogs - float(ret_agg.ret_cogs))

    total_initial_units = sold_units + remaining_stock
    total_investment_cost = total_cogs + trapped_capital
    realized_profit = total_revenue - total_cogs
    profit_margin = round((realized_profit / total_revenue * 100.0), 1) if total_revenue > 0 else 0.0
    sell_through = round((sold_units / total_initial_units * 100.0), 1) if total_initial_units > 0 else 0.0

    # 5. Monthly Sales Trend Velocity via SQL
    month_col = extract('month', Invoice.created_at).label('month_num')
    monthly_sales = db.query(
        month_col,
        func.coalesce(func.sum(InvoiceItem.quantity), 0).label('units'),
        func.coalesce(func.sum(InvoiceItem.total_price), 0).label('revenue')
    ).select_from(InvoiceItem)\
     .join(Invoice, InvoiceItem.invoice_id == Invoice.id)\
     .join(Product, InvoiceItem.product_id == Product.id)\
     .filter(*inv_filters)\
     .group_by(month_col).all()

    monthly_dict = {int(r[0]): (int(r[1]), float(r[2])) for r in monthly_sales if r[0]}

    monthly_trend = []
    max_m_units = 0
    max_m_idx = None
    for m in range(1, 13):
        u, r = monthly_dict.get(m, (0, 0.0))
        if u > max_m_units:
            max_m_units = u
            max_m_idx = m
        monthly_trend.append({
            "month": m,
            "month_name": month_names[m - 1],
            "units_sold": u,
            "revenue": round(r, 2),
            "is_peak": False
        })

    if max_m_idx and max_m_units > 0:
        monthly_trend[max_m_idx - 1]["is_peak"] = True
        peak_month_name = month_names[max_m_idx - 1]
        prev_m = ((max_m_idx - 2) % 12) + 1
        next_m = (max_m_idx % 12) + 1
        u_next, _ = monthly_dict.get(next_m, (0, 0.0))
        u_prev, _ = monthly_dict.get(prev_m, (0, 0.0))
        if u_next >= 0.3 * max_m_units:
            peak_window = f"{month_names[max_m_idx - 1]} - {month_names[next_m - 1]}"
        elif u_prev >= 0.3 * max_m_units:
            peak_window = f"{month_names[prev_m - 1]} - {month_names[max_m_idx - 1]}"
        else:
            peak_window = peak_month_name
    else:
        peak_month_name = "N/A"
        peak_window = "All-Season"

    # 6. Top Seasonal Products & Size Breakdown (Prioritize sold items, limit 150)
    sold_subq = db.query(
        InvoiceItem.product_id,
        func.sum(InvoiceItem.quantity).label('item_sold'),
        func.sum(InvoiceItem.total_price).label('item_rev')
    ).select_from(InvoiceItem)\
     .join(Invoice, InvoiceItem.invoice_id == Invoice.id)\
     .filter(Invoice.is_cancelled == False, Invoice.is_held == False)\
     .group_by(InvoiceItem.product_id).subquery()

    products_query = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).outerjoin(sold_subq, Product.id == sold_subq.c.product_id)\
     .filter(*prod_filters)\
     .order_by(
         desc(func.coalesce(sold_subq.c.item_sold, 0)),
         desc(Product.stock_quantity)
     ).limit(150)

    products_list = products_query.all()

    groups = defaultdict(list)
    for p in products_list:
        base_name = p.name.strip()
        cat_id = p.category_id or 0
        sub_id = p.subcategory_id or 0
        season_val = (p.season or 'All-Season').strip()
        group_key = (base_name.lower(), cat_id, sub_id, season_val.lower())
        groups[group_key].append(p)

    p_ids = [p.id for p in products_list]
    item_sales_map = defaultdict(lambda: (0, 0.0))
    if p_ids:
        p_sales = db.query(
            InvoiceItem.product_id,
            func.sum(InvoiceItem.quantity),
            func.sum(InvoiceItem.total_price)
        ).select_from(InvoiceItem)\
         .join(Invoice, InvoiceItem.invoice_id == Invoice.id)\
         .filter(Invoice.is_cancelled == False, Invoice.is_held == False, InvoiceItem.product_id.in_(p_ids))\
         .group_by(InvoiceItem.product_id).all()
        for pid, qty, rev in p_sales:
            item_sales_map[pid] = (int(qty or 0), float(rev or 0.0))

    product_groups_res = []

    for (name_key, cat_id, sub_id, season_key), prods in groups.items():
        sample_prod = prods[0]
        p_name = sample_prod.name.strip()
        c_name = sample_prod.category.name if sample_prod.category else "Unassigned"
        s_name = sample_prod.subcategory.name if sample_prod.subcategory else "General"
        p_season = sample_prod.season or "All-Season"

        group_ordered = 0
        group_sold = 0
        group_remaining = 0
        group_investment = 0.0
        group_revenue = 0.0
        group_cogs = 0.0
        variants_res = []

        for p in prods:
            in_stock = int(p.stock_quantity or 0)
            cost_price = float(p.average_landed_cost or (p.purchase_price + (p.transportation_cost or 0.0)))
            s_price = float(p.selling_price or 0.0)

            p_sold, p_rev = item_sales_map[p.id]
            p_ordered = p_sold + in_stock
            p_cogs = p_sold * cost_price
            p_profit = p_rev - p_cogs
            p_str = round((p_sold / p_ordered * 100.0), 1) if p_ordered > 0 else 0.0

            if in_stock == 0 and p_sold > 0:
                status = "SOLD_OUT"
            elif p_str >= 75.0:
                status = "BEST_SELLER"
            elif p_str >= 40.0:
                status = "BALANCED"
            else:
                status = "SLOW_STOCK"

            variants_res.append({
                "product_id": p.id,
                "barcode": p.barcode,
                "size": p.size or "No Size",
                "color": p.color or "Standard",
                "cost_price": round(cost_price, 2),
                "selling_price": round(s_price, 2),
                "total_pieces": p_ordered,
                "units_sold": p_sold,
                "remaining_stock": in_stock,
                "sell_through_pct": p_str,
                "revenue": round(p_rev, 2),
                "profit": round(p_profit, 2),
                "performance_status": status
            })

            group_ordered += p_ordered
            group_sold += p_sold
            group_remaining += in_stock
            group_investment += (p_ordered * cost_price)
            group_revenue += p_rev
            group_cogs += p_cogs

        def size_sort_key(v):
            sz = str(v.get("size") or "")
            match = re.search(r'\d+', sz)
            return (0, int(match.group())) if match else (1, sz)

        variants_res.sort(key=size_sort_key)

        g_profit = group_revenue - group_cogs
        g_margin = round((g_profit / group_revenue * 100.0), 1) if group_revenue > 0 else 0.0
        g_str = round((group_sold / group_ordered * 100.0), 1) if group_ordered > 0 else 0.0

        product_groups_res.append({
            "group_id": f"{sample_prod.id}_{cat_id}_{sub_id}",
            "product_name": p_name,
            "category_name": c_name,
            "subcategory_name": s_name,
            "season": p_season,
            "total_ordered": group_ordered,
            "total_sold": group_sold,
            "remaining_stock": group_remaining,
            "sell_through_pct": g_str,
            "total_investment": round(group_investment, 2),
            "total_revenue": round(group_revenue, 2),
            "realized_profit": round(g_profit, 2),
            "profit_margin_pct": g_margin,
            "peak_month": peak_month_name,
            "variants": variants_res
        })

    product_groups_res.sort(key=lambda g: (g["total_revenue"], g["total_sold"]), reverse=True)

    # 7. Available Filters
    preset_seasons = [
        'All-Season', 'Summer', 'Winter', 'Monsoon / Rainy',
        'Navratri', 'Diwali', 'Holi', 'Makar Sankranti',
        'Maha Shivratri', 'Gudi Padwa', 'Janmashtami',
        'Christmas', 'Chhath Puja', 'Ekadashi'
    ]
    all_seasons_raw = db.query(Product.season).distinct().all()
    db_seasons = [s[0] for s in all_seasons_raw if s[0]]
    combined_seasons = list(dict.fromkeys(preset_seasons + db_seasons))

    cats = db.query(Category).options(joinedload(Category.subcategories)).all()
    categories_res = []
    for c in cats:
        categories_res.append({
            "id": c.id,
            "name": c.name,
            "subcategories": [{"id": sc.id, "name": sc.name} for sc in c.subcategories]
        })

    years_raw = db.query(extract('year', Invoice.created_at)).distinct().all()
    invoice_years = {int(dt[0]) for dt in years_raw if dt[0]}
    current_year = datetime.utcnow().year
    distinct_years = sorted(list(invoice_years | {current_year}), reverse=True)

    return {
        "summary": {
            "total_initial_units": total_initial_units,
            "total_sold_units": sold_units,
            "total_remaining_stock": remaining_stock,
            "total_investment_cost": round(total_investment_cost, 2),
            "total_revenue": round(total_revenue, 2),
            "total_cogs": round(total_cogs, 2),
            "realized_gross_profit": round(realized_profit, 2),
            "profit_margin_pct": profit_margin,
            "sell_through_pct": sell_through,
            "trapped_capital": max(0.0, round(trapped_capital, 2)),
            "peak_month": peak_month_name,
            "peak_window": peak_window
        },
        "monthly_trend": monthly_trend,
        "products": product_groups_res,
        "available_seasons": combined_seasons,
        "available_categories": categories_res,
        "available_years": distinct_years
    }
