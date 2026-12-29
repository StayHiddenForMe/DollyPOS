import os
import socket
import time
import random
from datetime import datetime, date, timedelta
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Query, status, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import func, text, desc, or_

from app.core.database import get_db
from app.config import settings
from app.api.auth_router import get_current_user
from app.core.security import decode_access_token
from app.models.user import User, UserRole
from app.models.invoice import Invoice, InvoiceItem, Payment, PaymentMode
from app.models.product import Product
from app.models.customer import Customer
from app.models.expense import Expense, ExpenseCategory
from app.models.category import Category, Subcategory
from app.models.settings import StoreSettings
from app.models.return_order import ReturnOrder, ReturnItem, ReturnType
from app.models.lost_demand import LostDemand, LostDemandStatus, LostDemandUrgency
from app.models.product_price_history import ProductPriceHistory
from app.models.mobile_print_queue import MobilePrintQueueItem
from app.services.backup_service import backup_service
from app.services.inventory_ledger_service import inventory_ledger_service
from app.services.cloud_sync_service import trigger_instant_cloud_sync
from app.core.audit import log_action
from app.api.inventory_router import generate_next_daily_barcode, _apply_product_updates
from app.models.product import ProductBarcode
from app.services.barcode_service import find_product_by_any_barcode, find_barcode_owner, get_extra_barcodes_map, sync_product_extra_barcodes

router = APIRouter(prefix="/mobile", tags=["Mobile App API"])

def get_mobile_user(request: Request, db: Session = Depends(get_db)) -> User:
    """Authenticates mobile requests via Bearer JWT or matching LAN Store Token."""
    auth_hdr = request.headers.get("Authorization", "")
    if auth_hdr.lower().startswith("bearer "):
        token = auth_hdr[7:].strip()
        payload = decode_access_token(token)
        if payload and payload.get("sub"):
            user = db.query(User).filter(User.username == payload["sub"], User.is_active == True).first()
            if user:
                return user
    store_hdr = (request.headers.get("X-Store-Token") or "").strip().upper()
    if store_hdr:
        st = db.query(StoreSettings).first()
        local_tok = (getattr(st, "store_token", None) or "").strip().upper()
        if local_tok and store_hdr == local_tok:
            owner = db.query(User).filter(User.is_active == True).order_by(User.id.asc()).first()
            if owner:
                return owner
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

# -------------------------------------------------------------
# Timezone Conversion Helpers (India Standard Time = UTC + 05:30)
# -------------------------------------------------------------
IST_OFFSET = timedelta(hours=5, minutes=30)

def get_ist_now() -> datetime:
    """Returns the current datetime in India Standard Time."""
    return datetime.utcnow() + IST_OFFSET

def get_utc_range_for_ist(start_date_str: str, end_date_str: str) -> tuple[datetime, datetime]:
    """
    Converts start and end dates (YYYY-MM-DD in IST) to exact UTC timestamps
    for database querying against UTC timestamped columns.
    """
    s_date = datetime.strptime(start_date_str, "%Y-%m-%d")
    e_date = datetime.combine(datetime.strptime(end_date_str, "%Y-%m-%d").date(), datetime.max.time())
    start_utc = s_date - IST_OFFSET
    end_utc = e_date - IST_OFFSET
    return start_utc, end_utc

# -------------------------------------------------------------
# High-Performance In-Memory Cache
# -------------------------------------------------------------
_CACHE: Dict[str, Dict[str, Any]] = {}

def get_from_cache(key: str, ttl_seconds: int = 10) -> Optional[Any]:
    entry = _CACHE.get(key)
    if entry and (time.time() - entry["timestamp"] < ttl_seconds):
        return entry["data"]
    return None

def set_in_cache(key: str, data: Any):
    _CACHE[key] = {"data": data, "timestamp": time.time()}

def clear_cache_prefix(prefix: str):
    keys_to_del = [k for k in _CACHE if k.startswith(prefix)]
    for k in keys_to_del:
        del _CACHE[k]

def get_laptop_local_ip() -> str:
    """Detects local LAN / Wi-Fi IP address of the laptop for phone connection."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.1)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"

_MOBILE_LAN_ACTIVITY: Dict[str, Any] = {
    "last_seen_ts": None,
    "client_ip": None,
    "endpoint": None,
}
_LAPTOP_IP_CACHE: Dict[str, Any] = {"ip": "127.0.0.1", "ts": 0.0}

def record_mobile_lan_ping(client_ip: str, endpoint: str) -> None:
    """Records direct LAN requests from Mobile Companion so desktop status bar shows live link state."""
    _MOBILE_LAN_ACTIVITY["last_seen_ts"] = time.time()
    _MOBILE_LAN_ACTIVITY["client_ip"] = client_ip
    _MOBILE_LAN_ACTIVITY["endpoint"] = endpoint

def get_mobile_link_health() -> Dict[str, Any]:
    """Returns live Green/Yellow/Red mobile + Wi-Fi + Cloud Sync status for the desktop footer bulb."""
    now_ts = time.time()
    if now_ts - float(_LAPTOP_IP_CACHE.get("ts") or 0.0) > 15.0:
        _LAPTOP_IP_CACHE["ip"] = get_laptop_local_ip()
        _LAPTOP_IP_CACHE["ts"] = now_ts
    laptop_ip = _LAPTOP_IP_CACHE["ip"] or "127.0.0.1"
    wifi_online = bool(laptop_ip and not laptop_ip.startswith("127."))

    last_ts = _MOBILE_LAN_ACTIVITY.get("last_seen_ts")
    age_sec = int(max(0, round(now_ts - last_ts))) if last_ts else None
    mobile_lan_active = bool(wifi_online and age_sec is not None and age_sec <= 220)

    cloud_enabled = False
    cloud_status = "IDLE"
    last_cloud_sync_at = None
    try:
        from app.core.database import SessionLocal
        db = SessionLocal()
        try:
            row = db.query(
                StoreSettings.cloud_sync_enabled,
                StoreSettings.cloud_sync_status,
                StoreSettings.last_cloud_sync_at,
            ).first()
            if row:
                cloud_enabled = bool(row[0])
                cloud_status = str(row[1] or "IDLE").upper()
                last_cloud_sync_at = (row[2].isoformat() + "Z") if row[2] else None
        finally:
            db.close()
    except Exception:
        pass

    cloud_ok = bool(cloud_enabled and cloud_status in ("SUCCESS", "SYNCING"))
    if mobile_lan_active:
        bulb_state = "green"
    elif wifi_online and cloud_ok:
        bulb_state = "yellow"
    else:
        bulb_state = "red"

    return {
        "bulb_state": bulb_state,
        "wifi_online": wifi_online,
        "laptop_ip": laptop_ip,
        "mobile_lan_active": mobile_lan_active,
        "mobile_last_seen_sec": age_sec,
        "mobile_client_ip": _MOBILE_LAN_ACTIVITY.get("client_ip"),
        "cloud_sync_enabled": cloud_enabled,
        "cloud_sync_status": cloud_status,
        "last_cloud_sync_at": last_cloud_sync_at,
    }


# -------------------------------------------------------------
# 1. Network & Pairing Info (Dynamic Store Name on Every Request)
# -------------------------------------------------------------
@router.get("/network-info")
def get_mobile_network_info(db: Session = Depends(get_db)):
    """Returns local LAN IP, port, live shop name, and status for 1-tap mobile pairing."""
    db.expire_all()
    st = db.query(StoreSettings).first()
    local_ip = get_laptop_local_ip()
    port = int(os.environ.get("PORT", settings.PORT))
    ist_now = get_ist_now()

    return {
        "shop_name": st.shop_name if st and st.shop_name else "Dolly Toys & Kids Wear",
        "tagline": st.tag_line if st and st.tag_line else "Exclusive Kids Wear & Quality Toys",
        "local_ip": local_ip,
        "port": port,
        "api_base_url": f"http://{local_ip}:{port}/api/v1",
        "server_time": ist_now.strftime("%Y-%m-%d %I:%M:%S %p"),
        "status": "ONLINE",
        "pairing_code": f"DLY-{local_ip.replace('.', '')}-{port}",
        "store_token": getattr(st, "store_token", None) if st else None,
        "cloud_hub_url": getattr(st, "cloud_hub_url", "https://dollypos-hub.onrender.com") if st else "https://dollypos-hub.onrender.com"
    }


# -------------------------------------------------------------
# 2. Live Business Pulse Dashboard (Range-Aware with Profit & Money)
# -------------------------------------------------------------
@router.get("/overview")
def get_mobile_dashboard_overview(
    period: str = Query("TODAY", description="TODAY, YESTERDAY, WEEK, MONTH, YEAR, CUSTOM"),
    start_date: Optional[str] = Query(None, description="Start date YYYY-MM-DD for CUSTOM"),
    end_date: Optional[str] = Query(None, description="End date YYYY-MM-DD for CUSTOM"),
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    """
    Returns high-level sales, gross/net profits, expenses, payment breakdowns,
    hourly velocity, top products, and low stock alerts for any selected range.
    All times computed in IST.
    """
    ist_now = get_ist_now()
    today_ist = ist_now.date()

    # Determine date range strings (in IST)
    p_upper = period.upper()
    if p_upper == "YESTERDAY":
        y_date = today_ist - timedelta(days=1)
        s_str = y_date.strftime("%Y-%m-%d")
        e_str = s_str
        date_label = f"Yesterday • {y_date.strftime('%d %b %Y')}"
    elif p_upper == "WEEK":
        w_start = today_ist - timedelta(days=7)
        s_str = w_start.strftime("%Y-%m-%d")
        e_str = today_ist.strftime("%Y-%m-%d")
        date_label = f"Last 7 Days ({w_start.strftime('%d %b')} – {today_ist.strftime('%d %b %Y')})"
    elif p_upper == "MONTH":
        m_start = date(today_ist.year, today_ist.month, 1)
        s_str = m_start.strftime("%Y-%m-%d")
        e_str = today_ist.strftime("%Y-%m-%d")
        date_label = f"This Month ({today_ist.strftime('%B %Y')})"
    elif p_upper == "YEAR":
        yr_start = date(today_ist.year, 1, 1)
        s_str = yr_start.strftime("%Y-%m-%d")
        e_str = today_ist.strftime("%Y-%m-%d")
        date_label = f"This Year ({today_ist.year})"
    elif p_upper == "CUSTOM" and start_date and end_date:
        s_str = start_date
        e_str = end_date
        date_label = f"{start_date} to {end_date}"
    else:
        # Default TODAY
        s_str = today_ist.strftime("%Y-%m-%d")
        e_str = s_str
        date_label = f"Today - {today_ist.strftime('%d %b %Y')}"

    db.expire_all()
    st = db.query(StoreSettings).first()
    live_shop_name = st.shop_name if st and st.shop_name else "Dolly Toys & Kids Wear"

    cache_key = f"mobile_overview_{current_user.id}_{p_upper}_{s_str}_{e_str}"
    cached = get_from_cache(cache_key, ttl_seconds=10)
    if cached:
        cached["shop_name"] = live_shop_name
        return cached

    # Convert IST date boundaries to UTC for database querying
    s_utc, e_utc = get_utc_range_for_ist(s_str, e_str)

    # 1. Invoices Query (exclude cancelled & held bills — exact parity with Desktop Reports & Dashboard)
    invoices = db.query(Invoice).filter(
        Invoice.created_at >= s_utc,
        Invoice.created_at <= e_utc,
        Invoice.is_cancelled == False,
        Invoice.is_held == False
    ).all()

    bill_count = len(invoices)
    total_grand = float(sum(inv.grand_total or 0.0 for inv in invoices))
    gross_sales = float(sum(inv.subtotal or inv.grand_total for inv in invoices))
    total_tax = float(sum(inv.tax_amount or 0.0 for inv in invoices))
    # Exclude RETURN_EXCHANGE credits from Discounts Given (returned items are NOT discounts!)
    total_discount = float(sum(
        0.0 if (getattr(inv, 'discount_type', None) == 'RETURN_EXCHANGE' or (inv.notes and 'Exchange for Return' in str(inv.notes)))
        else (inv.discount_amount or 0.0)
        for inv in invoices
    ))
    avg_bill = round(total_grand / bill_count, 2) if bill_count > 0 else 0.0

    # 2. Cost of Goods Sold (COGS), Restocked Returns & Net Tax — exact parity with Desktop Reports P&L
    invoice_ids = [inv.id for inv in invoices]
    gross_cogs = 0.0
    if invoice_ids:
        cogs_query = (
            db.query(func.coalesce(func.sum(InvoiceItem.quantity * InvoiceItem.cost_price), 0.0))
            .filter(InvoiceItem.invoice_id.in_(invoice_ids))
            .scalar()
        )
        gross_cogs = float(cogs_query or 0.0)

    period_refunds = db.query(ReturnOrder).options(joinedload(ReturnOrder.items)).filter(
        ReturnOrder.created_at >= s_utc,
        ReturnOrder.created_at <= e_utc
    ).all()
    cash_refunds = float(sum(
        r.total_refund_amount or 0.0 for r in period_refunds
        if r.return_type in (ReturnType.REFUND_CASH, ReturnType.REFUND_UPI)
    ))
    returned_cogs = 0.0
    returned_tax = 0.0
    for r in period_refunds:
        for itm in r.items:
            t_amt = float(itm.tax_amount or 0.0)
            if t_amt <= 0.0 and itm.tax_percent:
                t_amt = round((float(itm.refund_price or 0.0) * float(itm.tax_percent) / 100.0) * itm.quantity, 2)
            returned_tax += t_amt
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
                        cost_found = float(p_obj.purchase_price or 0.0) + float(getattr(p_obj, 'transportation_cost', 0.0) or 0.0)
                if cost_found is not None:
                    returned_cogs += cost_found * itm.quantity

    net_tax = max(0.0, total_tax - returned_tax)
    total_cogs = max(0.0, gross_cogs - returned_cogs)
    net_sales = max(0.0, total_grand - cash_refunds - net_tax)
    gross_profit = round(net_sales - total_cogs, 2)
    margin_percent = round((gross_profit / net_sales * 100), 1) if net_sales > 0 else 0.0

    # 3. Expenses in Period
    period_expenses = db.query(func.coalesce(func.sum(Expense.amount), 0.0)).filter(
        Expense.expense_date >= s_utc,
        Expense.expense_date <= e_utc
    ).scalar()
    period_expenses_val = round(float(period_expenses or 0.0), 2)

    net_profit = round(gross_profit - period_expenses_val, 2)

    # 4. Payment Modes Breakdown (Inclusive of multi-tender split and direct invoice payments)
    payment_modes = {"CASH": 0.0, "UPI": 0.0, "CARD": 0.0, "CREDIT": 0.0}
    invoices_with_payments = set()
    if invoice_ids:
        payments = db.query(Payment).filter(
            Payment.invoice_id.in_(invoice_ids)
        ).all()
        for p in payments:
            invoices_with_payments.add(p.invoice_id)
            mode_str = str(p.payment_mode.value if hasattr(p.payment_mode, "value") else p.payment_mode).upper()
            if "CASH" in mode_str:
                payment_modes["CASH"] += float(p.amount)
            elif "UPI" in mode_str or "ONLINE" in mode_str:
                payment_modes["UPI"] += float(p.amount)
            elif "CARD" in mode_str:
                payment_modes["CARD"] += float(p.amount)
            elif "CREDIT" in mode_str or "KHATA" in mode_str:
                payment_modes["CREDIT"] += float(p.amount)
            else:
                payment_modes["CASH"] += float(p.amount)

        # Catch-up for invoices that do not have separate rows in payments table
        for inv in invoices:
            if inv.id not in invoices_with_payments:
                mode_str = str(inv.payment_mode.value if hasattr(inv.payment_mode, "value") else inv.payment_mode).upper()
                amt = float(inv.paid_amount or inv.grand_total or 0.0)
                if "CASH" in mode_str:
                    payment_modes["CASH"] += amt
                elif "UPI" in mode_str or "ONLINE" in mode_str:
                    payment_modes["UPI"] += amt
                elif "CARD" in mode_str:
                    payment_modes["CARD"] += amt
                elif "CREDIT" in mode_str or "KHATA" in mode_str:
                    payment_modes["CREDIT"] += amt
                else:
                    payment_modes["CASH"] += amt

    for k in payment_modes:
        payment_modes[k] = round(payment_modes[k], 2)

    # 5. Hourly Sales Velocity (IST local hour conversion)
    hourly_map: Dict[int, Dict[str, Any]] = {}
    for h in range(9, 23):
        label = datetime.strptime(str(h), "%H").strftime("%I %p")
        hourly_map[h] = {"hour": label, "amount": 0.0, "bills": 0}

    for inv in invoices:
        # Convert UTC invoice timestamp to IST local hour
        ist_dt = inv.created_at + IST_OFFSET
        h = ist_dt.hour
        if h in hourly_map:
            hourly_map[h]["amount"] = round(hourly_map[h]["amount"] + float(inv.grand_total), 2)
            hourly_map[h]["bills"] += 1

    hourly_velocity = list(hourly_map.values())

    # 6. Top Selling Products
    top_items = []
    if invoice_ids:
        top_query = (
            db.query(
                InvoiceItem.item_name,
                func.sum(InvoiceItem.quantity).label("total_qty"),
                func.sum(InvoiceItem.total_price).label("total_rev")
            )
            .filter(InvoiceItem.invoice_id.in_(invoice_ids))
            .group_by(InvoiceItem.item_name)
            .order_by(desc("total_qty"))
            .limit(5)
            .all()
        )
        for name, qty, rev in top_query:
            top_items.append({
                "product_name": name,
                "quantity": int(qty or 0),
                "revenue": round(float(rev or 0.0), 2)
            })

    # 7. Low Stock Alerts
    low_stock_query = (
        db.query(Product.id, Product.name, Product.stock_quantity, Product.min_stock_alert, Product.barcode)
        .filter(Product.is_active == True, Product.min_stock_alert >= 0, Product.stock_quantity <= Product.min_stock_alert)
        .order_by(Product.stock_quantity.asc())
        .limit(10)
        .all()
    )
    low_stock_items = [
        {
            "id": p.id,
            "name": p.name,
            "stock": p.stock_quantity,
            "min_stock": p.min_stock_alert,
            "barcode": p.barcode or "—"
        }
        for p in low_stock_query
    ]

    total_low_stock_count = db.query(Product).filter(
        Product.is_active == True,
        Product.min_stock_alert >= 0,
        Product.stock_quantity <= Product.min_stock_alert
    ).count()

    # 8. Customer Khata Outstanding Total
    khata_outstanding = db.query(func.coalesce(func.sum(Customer.credit_balance), 0.0)).filter(
        Customer.credit_balance > 0
    ).scalar()

    # Live shop name from store settings (never stale)
    st = db.query(StoreSettings).first()
    live_shop_name = st.shop_name if st and st.shop_name else "Dolly Toys & Kids Wear"

    data = {
        "shop_name": live_shop_name,
        "period": p_upper,
        "date_str": date_label,
        "start_date": s_str,
        "end_date": e_str,
        "last_updated": ist_now.strftime("%I:%M:%S %p"),
        "sales": {
            "gross_sales": round(gross_sales, 2),
            "net_sales": round(net_sales, 2),
            "total_cogs": round(total_cogs, 2),
            "gross_profit": gross_profit,
            "net_profit": net_profit,
            "margin_percent": margin_percent,
            "total_tax": round(total_tax, 2),
            "total_discount": round(total_discount, 2),
            "bill_count": bill_count,
            "average_bill": avg_bill
        },
        "period_expenses": period_expenses_val,
        "payment_breakdown": payment_modes,
        "hourly_velocity": hourly_velocity,
        "top_products": top_items,
        "low_stock_count": total_low_stock_count,
        "low_stock_items": low_stock_items,
        "khata_outstanding": round(float(khata_outstanding or 0.0), 2)
    }

    set_in_cache(cache_key, data)
    return data


# -------------------------------------------------------------
# 3. High-Speed Inventory Lookup (Engineered for 10,000+ Items)
# -------------------------------------------------------------
@router.get("/inventory")
def get_mobile_inventory_lookup(
    search: Optional[str] = Query(None, description="Search product name, barcode, shortcode, or speed dial"),
    category_id: Optional[int] = Query(None),
    low_stock_only: bool = Query(False),
    sort_by: str = Query("NEWEST", description="NEWEST, NAME_ASC, NAME_DESC, STOCK_LOW, PRICE_ASC, PRICE_DESC"),
    page: int = Query(1, ge=1),
    limit: int = Query(50, le=200),
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    """
    High-speed paginated catalog lookup for mobile with full desktop parity & sorting.
    """
    cat_map = get_from_cache("cat_map", ttl_seconds=60)
    if not cat_map:
        cats = db.query(Category.id, Category.name).all()
        cat_map = {c.id: c.name for c in cats}
        set_in_cache("cat_map", cat_map)

    sub_map = get_from_cache("subcat_map", ttl_seconds=60)
    if not sub_map:
        subs = db.query(Subcategory.id, Subcategory.name).all()
        sub_map = {s.id: s.name for s in subs}
        set_in_cache("subcat_map", sub_map)

    query = db.query(
        Product.id,
        Product.name,
        Product.barcode,
        Product.category_id,
        Product.subcategory_id,
        Product.size,
        Product.color,
        Product.fabric,
        Product.season,
        Product.gst_percent,
        Product.transportation_cost,
        Product.vendor_code,
        Product.is_speed_dial,
        Product.speed_dial_code,
        Product.stock_quantity,
        Product.selling_price,
        Product.mrp,
        Product.purchase_price,
        Product.min_stock_alert,
        Product.created_at
    ).filter(Product.is_active == True)

    if search and search.strip():
        term = search.strip()
        if term.isdigit() and len(term) >= 4:
            alias_sq = db.query(ProductBarcode.product_id).filter(ProductBarcode.barcode.like(f"{term}%"))
            query = query.filter(
                or_(
                    Product.barcode.like(f"{term}%"),
                    Product.id.in_(alias_sq),
                    func.upper(Product.speed_dial_code) == term.upper()
                )
            )
        else:
            alias_sq = db.query(ProductBarcode.product_id).filter(ProductBarcode.barcode.ilike(f"%{term}%"))
            query = query.filter(
                or_(
                    Product.name.ilike(f"%{term}%"),
                    Product.barcode.ilike(f"%{term}%"),
                    Product.id.in_(alias_sq),
                    Product.speed_dial_code.ilike(f"%{term}%"),
                    Product.fabric.ilike(f"%{term}%"),
                    Product.size.ilike(f"%{term}%"),
                    Product.color.ilike(f"%{term}%"),
                    Product.vendor_code.ilike(f"%{term}%")
                )
            )

    if category_id:
        query = query.filter(Product.category_id == category_id)

    if low_stock_only:
        query = query.filter(Product.min_stock_alert >= 0, Product.stock_quantity <= Product.min_stock_alert)

    sort_upper = (sort_by or "NEWEST").upper()
    if sort_upper == "NAME_ASC":
        order_clause = (Product.name.asc(), Product.id.desc())
    elif sort_upper == "NAME_DESC":
        order_clause = (Product.name.desc(), Product.id.desc())
    elif sort_upper == "STOCK_LOW":
        order_clause = (Product.stock_quantity.asc(), Product.id.desc())
    elif sort_upper == "PRICE_ASC":
        order_clause = (Product.selling_price.asc(), Product.id.desc())
    elif sort_upper == "PRICE_DESC":
        order_clause = (Product.selling_price.desc(), Product.id.desc())
    else:
        order_clause = (Product.id.desc(),)

    total_count = query.count()
    offset = (page - 1) * limit
    products_raw = query.order_by(*order_clause).offset(offset).limit(limit).all()

    extra_bc_map = get_extra_barcodes_map(db, [p.id for p in products_raw])
    items = []
    for p in products_raw:
        cat_name = cat_map.get(p.category_id, "General")
        sub_name = sub_map.get(p.subcategory_id) if p.subcategory_id else None
        eff_min = p.min_stock_alert if p.min_stock_alert is not None else 3
        is_low = eff_min >= 0 and (p.stock_quantity or 0) <= eff_min
        items.append({
            "id": p.id,
            "name": p.name,
            "barcode": p.barcode or "—",
            "extra_barcodes": extra_bc_map.get(p.id, []),
            "category": cat_name,
            "category_id": p.category_id,
            "subcategory_id": p.subcategory_id,
            "subcategory_name": sub_name,
            "size": p.size,
            "color": p.color,
            "fabric": p.fabric,
            "season": p.season,
            "gst_percent": round(float(p.gst_percent or 0.0), 2),
            "transportation_cost": round(float(p.transportation_cost or 0.0), 2),
            "vendor_code": p.vendor_code,
            "is_speed_dial": bool(p.is_speed_dial),
            "speed_dial_code": p.speed_dial_code,
            "current_stock": p.stock_quantity or 0,
            "selling_price": round(float(p.selling_price or 0.0), 2),
            "mrp": round(float(p.mrp or p.selling_price or 0.0), 2),
            "purchase_price": round(float(p.purchase_price or 0.0), 2),
            "min_stock": eff_min,
            "is_low_stock": is_low,
            "created_at": p.created_at.isoformat() if p.created_at else None,
        })

    return {
        "page": page,
        "limit": limit,
        "total_count": total_count,
        "has_more": (offset + len(items)) < total_count,
        "products": items
    }


@router.get("/inventory/check-barcode/{code}")
def check_mobile_barcode_unique(
    code: str,
    exclude_product_id: Optional[int] = None,
    db: Session = Depends(get_db)
):
    """Fast B-Tree uniqueness check across primary + alias barcodes for mobile."""
    clean = (code or "").strip()
    if not clean:
        return {"available": True, "barcode": ""}
    owner, match_type = find_barcode_owner(db, clean, exclude_product_id=exclude_product_id)
    if owner:
        return {
            "available": False,
            "barcode": clean,
            "conflict_product_id": owner.id,
            "conflict_name": owner.name,
            "conflict_price": float(owner.selling_price or 0.0),
            "match_type": match_type,
        }
    return {"available": True, "barcode": clean}


@router.get("/inventory/check-speed-dial/{code}")
def mobile_check_speed_dial(code: str, exclude_id: Optional[int] = Query(None), db: Session = Depends(get_db)):
    clean = (code or "").strip().upper()
    if not clean:
        return {"available": True}
    q = db.query(Product).filter(Product.is_active == True, func.upper(Product.speed_dial_code) == clean)
    if exclude_id:
        q = q.filter(Product.id != exclude_id)
    existing = q.first()
    if existing:
        return {"available": False, "conflict_name": existing.name}
    return {"available": True}


def _normalize_size_str(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    s = str(raw).strip()
    if s.lower() in ["standard", "none", "nan", "-", ""]:
        return None
    if s.lower() in ["free size", "freesize", "fs"]:
        return "F SZ"
    return s


def _enqueue_mobile_print_job(
    db: Session,
    prod: Product,
    copies: int,
) -> MobilePrintQueueItem:
    c_val = max(1, int(copies or 1))
    existing = db.query(MobilePrintQueueItem).filter(MobilePrintQueueItem.barcode == prod.barcode).first()
    if existing:
        existing.copies = c_val
        existing.product_name = prod.name
        existing.size = prod.size
        existing.color = prod.color
        existing.fabric = prod.fabric
        existing.mrp = float(prod.mrp or prod.selling_price or 0.0)
        existing.selling_price = float(prod.selling_price or 0.0)
        existing.product_id = prod.id
        return existing
    item = MobilePrintQueueItem(
        product_id=prod.id,
        product_name=prod.name,
        barcode=prod.barcode,
        size=prod.size,
        color=prod.color,
        fabric=prod.fabric,
        mrp=float(prod.mrp or prod.selling_price or 0.0),
        selling_price=float(prod.selling_price or 0.0),
        copies=c_val,
        source="MOBILE",
    )
    db.add(item)
    return item


# -------------------------------------------------------------
# 4. Add & Update Product from Mobile App Directly (Full Parity)
# -------------------------------------------------------------
class MobileVariantInput(BaseModel):
    size: Optional[str] = None
    color: Optional[str] = None
    quantity: int = 1
    speed_dial_code: Optional[str] = None


class MobileAddProductRequest(BaseModel):
    name: str
    barcode: Optional[str] = None
    extra_barcodes: Optional[List[str]] = None
    category_id: Optional[int] = None
    subcategory_id: Optional[int] = None
    size: Optional[str] = None
    color: Optional[str] = None
    fabric: Optional[str] = None
    season: Optional[str] = None
    gst_percent: float = 0.0
    purchase_price: float = 0.0
    transportation_cost: float = 0.0
    selling_price: float = 0.0
    mrp: Optional[float] = None
    stock_quantity: int = 1
    min_stock_alert: int = 3
    vendor_code: Optional[str] = None
    speed_dial_code: Optional[str] = None
    variants: Optional[List[MobileVariantInput]] = None
    send_to_queue: bool = False
    queue_copies: Optional[int] = None


class MobileUpdateProductRequest(BaseModel):
    name: Optional[str] = None
    barcode: Optional[str] = None
    extra_barcodes: Optional[List[str]] = None
    category_id: Optional[int] = None
    subcategory_id: Optional[int] = None
    size: Optional[str] = None
    color: Optional[str] = None
    fabric: Optional[str] = None
    season: Optional[str] = None
    gst_percent: Optional[float] = None
    purchase_price: Optional[float] = None
    transportation_cost: Optional[float] = None
    selling_price: Optional[float] = None
    mrp: Optional[float] = None
    stock_quantity: Optional[int] = None
    add_stock_qty: Optional[int] = None
    min_stock_alert: Optional[int] = None
    vendor_code: Optional[str] = None
    speed_dial_code: Optional[str] = None
    send_to_queue: bool = False
    queue_copies: Optional[int] = None


@router.post("/inventory")
def add_product_from_mobile(
    req: MobileAddProductRequest,
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    """Adds single or multi-size products directly from mobile into Dolly POS DB (barcodes 501-999)."""
    name_clean = req.name.strip()
    if not name_clean:
        raise HTTPException(status_code=400, detail="Product name is required")

    gst_val = float(req.gst_percent or 0.0)
    cgst_val = round(gst_val / 2.0, 2) if gst_val > 0 else 0.0
    sgst_val = round(gst_val / 2.0, 2) if gst_val > 0 else 0.0
    t_cost = float(req.transportation_cost or 0.0)
    p_cost = float(req.purchase_price or 0.0)
    s_price = float(req.selling_price or 0.0)
    mrp_val = float(req.mrp) if req.mrp and req.mrp > 0 else s_price
    eff_cost = p_cost + t_cost
    margin_pct = round(((s_price - eff_cost) / eff_cost) * 100, 2) if eff_cost > 0 and s_price > 0 else 0.0

    variant_rows = req.variants if req.variants and len(req.variants) > 0 else [
        MobileVariantInput(size=req.size, color=req.color, quantity=max(0, int(req.stock_quantity or 0)), speed_dial_code=req.speed_dial_code)
    ]

    reserved_codes = set()
    reserved_sds = set()
    base_ts = int(datetime.utcnow().timestamp())
    created_list: List[Product] = []

    # Validate speed dials first before inserting anything
    for idx, v in enumerate(variant_rows):
        sd = (v.speed_dial_code or "").strip().upper() or None
        if sd:
            if sd in reserved_sds:
                raise HTTPException(status_code=400, detail=f"Duplicate speed dial '{sd}' across sizes")
            dup = db.query(Product).filter(Product.is_active == True, func.upper(Product.speed_dial_code) == sd).first()
            if dup:
                raise HTTPException(status_code=400, detail=f"Speed dial '{sd}' is already used by '{dup.name}'")
            reserved_sds.add(sd)

    for idx, v in enumerate(variant_rows):
        bc = (req.barcode or "").strip() if idx == 0 else ""
        if bc:
            existing_p, _mt = find_barcode_owner(db, bc)
            if existing_p or bc in reserved_codes:
                if len(variant_rows) == 1:
                    raise HTTPException(status_code=400, detail=f"Barcode '{bc}' already exists: {existing_p.name if existing_p else bc}")
                bc = ""
        if not bc:
            bc = generate_next_daily_barcode(db, reserved_codes=reserved_codes, source="mobile")
        else:
            reserved_codes.add(bc)

        sz_norm = _normalize_size_str(v.size)
        sd_clean = (v.speed_dial_code or "").strip().upper() or None
        qty_val = max(0, int(v.quantity if v.quantity is not None else req.stock_quantity))
        sku_val = f"DLY-{sz_norm or 'M'}-{base_ts}-{idx + 1}"

        prod = Product(
            name=name_clean,
            barcode=bc,
            sku=sku_val,
            category_id=req.category_id,
            subcategory_id=req.subcategory_id,
            size=sz_norm,
            color=(v.color or req.color or "").strip() or None,
            fabric=(req.fabric or "").strip() or None,
            season=(req.season or "").strip() or None,
            vendor_code=(req.vendor_code or "").strip() or None,
            purchase_price=p_cost,
            transportation_cost=t_cost,
            average_landed_cost=eff_cost,
            selling_price=s_price,
            mrp=mrp_val,
            gst_percent=gst_val,
            cgst_percent=cgst_val,
            sgst_percent=sgst_val,
            margin_percent=margin_pct,
            stock_quantity=qty_val,
            min_stock_alert=int(req.min_stock_alert if req.min_stock_alert is not None else 3),
            is_speed_dial=bool(sd_clean),
            speed_dial_code=sd_clean,
            is_active=True,
            created_at=datetime.utcnow(),
        )
        db.add(prod)
        db.flush()

        if idx == 0 and len(variant_rows) == 1 and req.extra_barcodes:
            sync_product_extra_barcodes(db, prod, req.extra_barcodes, strict=True)

        if qty_val > 0:
            inventory_ledger_service.record_manual_stock_adjustment(
                db=db, product=prod, new_stock_quantity=qty_val,
                reason="Added from Mobile App", user_id=current_user.id
            )
        db.add(ProductPriceHistory(
            product_id=prod.id,
            old_purchase_price=0.0, new_purchase_price=p_cost,
            old_selling_price=0.0, new_selling_price=s_price,
            old_mrp=0.0, new_mrp=mrp_val,
            reason="Mobile Add Product",
            changed_by=current_user.full_name or current_user.username,
        ))
        if req.send_to_queue:
            copies_val = req.queue_copies if (req.queue_copies and req.queue_copies > 0 and len(variant_rows) == 1) else max(1, qty_val)
            _enqueue_mobile_print_job(db, prod, copies_val)
        created_list.append(prod)

    db.commit()
    for p in created_list:
        db.refresh(p)

    clear_cache_prefix("mobile_overview")
    clear_cache_prefix("cat_map")
    log_action(
        db=db, user_id=current_user.id, action_type="CREATE",
        entity="PRODUCT", entity_id=str(created_list[0].id),
        details={"name": name_clean, "count": len(created_list), "source": "mobile"}
    )
    trigger_instant_cloud_sync()

    first_p = created_list[0]
    return {
        "success": True,
        "message": f"Added {len(created_list)} item(s) for '{first_p.name}'!",
        "queued": bool(req.send_to_queue),
        "product": {
            "id": first_p.id,
            "name": first_p.name,
            "barcode": first_p.barcode,
            "selling_price": first_p.selling_price,
            "stock_quantity": first_p.stock_quantity,
        },
        "products": [{"id": p.id, "barcode": p.barcode, "size": p.size, "stock_quantity": p.stock_quantity} for p in created_list],
    }


@router.put("/inventory/{product_id}")
def update_product_from_mobile(
    product_id: int,
    req: MobileUpdateProductRequest,
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    """Updates an existing product (fields, AVCO restock, speed dial, and optional barcode print queue) from mobile."""
    product = db.query(Product).options(
        joinedload(Product.category),
        joinedload(Product.subcategory)
    ).filter(Product.id == product_id, Product.is_active == True).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    orig_prices = (
        product.purchase_price,
        getattr(product, "transportation_cost", 0.0) or 0.0,
        product.selling_price,
        product.mrp,
    )

    update_data = req.model_dump(exclude_unset=True)
    add_qty = int(update_data.pop("add_stock_qty", 0) or 0)
    send_to_queue = bool(update_data.pop("send_to_queue", False))
    queue_copies = update_data.pop("queue_copies", None)

    if add_qty > 0:
        update_data.pop("stock_quantity", None)
        inward_cost = update_data.get("purchase_price", product.purchase_price)
        inward_transport = update_data.get("transportation_cost", getattr(product, "transportation_cost", 0.0) or 0.0)
        movement = inventory_ledger_service.record_purchase_inward(
            db=db, product=product, quantity=add_qty,
            unit_cost_price=inward_cost, allocated_freight=inward_transport,
            purchase_number=None, user_id=current_user.id
        )
        movement.reason = f"Mobile Restock (+{add_qty} pcs)"

    p_out = _apply_product_updates(
        db=db, product=product, update_data=update_data,
        current_user=current_user,
        reason=f"Mobile Restock (+{add_qty} pcs)" if add_qty > 0 else "Mobile Update",
        use_avco_for_margin=(add_qty > 0),
        orig_prices=orig_prices,
        action_type="RESTOCK_PRODUCT" if add_qty > 0 else "UPDATE_PRODUCT"
    )
    if send_to_queue:
        db.refresh(product)
        copies_val = queue_copies if (queue_copies and queue_copies > 0) else max(1, add_qty or product.stock_quantity or 1)
        _enqueue_mobile_print_job(db, product, copies_val)
        db.commit()

    clear_cache_prefix("mobile_overview")
    return {"success": True, "message": f"Updated '{product.name}'", "product": p_out.model_dump()}


# -------------------------------------------------------------
# 5. Categories & Subcategories List
# -------------------------------------------------------------
@router.get("/categories")
def get_mobile_categories(db: Session = Depends(get_db)):
    """Returns category list with nested subcategories for mobile product creation."""
    cats = db.query(Category).options(joinedload(Category.subcategories)).order_by(Category.name.asc()).all()
    return [
        {
            "id": c.id,
            "name": c.name,
            "subcategories": sorted(
                [{"id": s.id, "name": s.name} for s in (c.subcategories or [])],
                key=lambda x: x["name"].lower()
            )
        }
        for c in cats
    ]


# -------------------------------------------------------------
# 5b. Mobile Print Queue (Managed from Mobile & Desktop Barcode Studio)
# -------------------------------------------------------------
class MobilePrintQueueAddRequest(BaseModel):
    product_id: Optional[int] = None
    barcode: Optional[str] = None
    product_name: Optional[str] = None
    size: Optional[str] = None
    color: Optional[str] = None
    fabric: Optional[str] = None
    mrp: Optional[float] = 0.0
    selling_price: Optional[float] = 0.0
    copies: int = 1


class MobilePrintQueueCopiesUpdate(BaseModel):
    copies: int


@router.get("/print-queue")
def get_mobile_print_queue(db: Session = Depends(get_db)):
    rows = db.query(MobilePrintQueueItem).order_by(MobilePrintQueueItem.created_at.desc()).all()
    items = [
        {
            "id": r.id,
            "product_id": r.product_id,
            "product_name": r.product_name,
            "barcode": r.barcode,
            "size": r.size,
            "color": r.color,
            "fabric": r.fabric,
            "mrp": r.mrp,
            "selling_price": r.selling_price,
            "copies": r.copies,
            "source": r.source,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]
    return {"items": items, "total_copies": sum(r.copies for r in rows)}


@router.post("/print-queue")
def add_to_mobile_print_queue(req: MobilePrintQueueAddRequest, db: Session = Depends(get_db)):
    copies_val = max(1, int(req.copies or 1))
    prod = None
    if req.product_id:
        prod = db.query(Product).filter(Product.id == req.product_id).first()
    elif req.barcode:
        prod = find_product_by_any_barcode(db, req.barcode.strip(), active_only=False)

    if prod:
        existing = db.query(MobilePrintQueueItem).filter(MobilePrintQueueItem.barcode == prod.barcode).first()
        if existing:
            existing.copies = existing.copies + copies_val
            db.commit()
            db.refresh(existing)
            return {"status": "success", "id": existing.id, "copies": existing.copies}
        item = _enqueue_mobile_print_job(db, prod, copies_val)
        db.commit()
        db.refresh(item)
        return {"status": "success", "id": item.id, "copies": item.copies}

    bc_val = (req.barcode or "").strip()
    if not bc_val:
        raise HTTPException(status_code=400, detail="Product or barcode required")
    existing = db.query(MobilePrintQueueItem).filter(MobilePrintQueueItem.barcode == bc_val).first()
    if existing:
        existing.copies = existing.copies + copies_val
        db.commit()
        db.refresh(existing)
        return {"status": "success", "id": existing.id, "copies": existing.copies}

    item = MobilePrintQueueItem(
        product_id=req.product_id,
        product_name=(req.product_name or bc_val).strip(),
        barcode=bc_val,
        size=req.size,
        color=req.color,
        fabric=req.fabric,
        mrp=float(req.mrp or req.selling_price or 0.0),
        selling_price=float(req.selling_price or req.mrp or 0.0),
        copies=copies_val,
        source="MOBILE",
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return {"status": "success", "id": item.id, "copies": item.copies}


@router.put("/print-queue/{item_id}")
def update_mobile_print_queue_copies(item_id: int, req: MobilePrintQueueCopiesUpdate, db: Session = Depends(get_db)):
    item = db.query(MobilePrintQueueItem).filter(MobilePrintQueueItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Queued label not found")
    item.copies = max(1, int(req.copies or 1))
    db.commit()
    return {"status": "success", "copies": item.copies}


@router.delete("/print-queue/{item_id}")
def delete_mobile_print_queue_item(item_id: int, db: Session = Depends(get_db)):
    db.query(MobilePrintQueueItem).filter(MobilePrintQueueItem.id == item_id).delete()
    db.commit()
    return {"status": "success"}


@router.delete("/print-queue")
def clear_mobile_print_queue(db: Session = Depends(get_db)):
    db.query(MobilePrintQueueItem).delete()
    db.commit()
    return {"status": "success"}


# -------------------------------------------------------------
# 6. Full Mobile Reports Studio (Custom Date Range + 6 Report Types)
# -------------------------------------------------------------
@router.get("/reports")
def get_mobile_reports(
    start_date: str = Query(..., description="Start date in YYYY-MM-DD (IST)"),
    end_date: str = Query(..., description="End date in YYYY-MM-DD (IST)"),
    report_type: str = Query("SALES", description="SALES, PAYMENTS, CATEGORIES, EXPENSES, DAMAGED, PLANNER"),
    limit: int = Query(25, le=10000),
    export: bool = Query(False),
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    """
    Comprehensive multi-format report generator:
    1. SALES: Detailed Bill Register with Payment Mode & Customer
    2. PAYMENTS: Cash / UPI / Card / Khata Collection breakdown
    3. CATEGORIES: Category revenue distribution
    4. EXPENSES: Full expenses register
    5. DAMAGED: Damaged goods loss valuation
    6. PLANNER: Reorder & demand stock planner
    """
    try:
        s_utc, e_utc = get_utc_range_for_ist(start_date, end_date)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Use YYYY-MM-DD")

    st = db.query(StoreSettings).first()
    store_title = st.shop_name if st and st.shop_name else "Dolly Toys & Kids Wear"
    rep_upper = report_type.upper()

    # ------------------ 1. SALES REGISTER ------------------
    if rep_upper == "SALES":
        invoices = (
            db.query(Invoice)
            .filter(Invoice.created_at >= s_utc, Invoice.created_at <= e_utc, Invoice.is_cancelled == False, Invoice.is_held == False)
            .order_by(Invoice.created_at.desc())
            .all()
        )

        rows = []
        total_gross = 0.0
        total_net = 0.0
        total_discount = 0.0
        total_tax = 0.0
        unique_dates = set()
        max_rows = 10000 if export else limit

        for inv in invoices:
            ist_dt = inv.created_at + IST_OFFSET
            g = float(inv.subtotal or inv.grand_total)
            n = float(inv.grand_total)
            is_exch = getattr(inv, 'discount_type', None) == 'RETURN_EXCHANGE' or bool(inv.notes and 'Exchange for Return' in str(inv.notes))
            d = 0.0 if is_exch else float(inv.discount_amount or 0.0)
            t = float(inv.tax_amount or 0.0)
            unique_dates.add(ist_dt.strftime("%Y-%m-%d"))

            total_gross += g
            total_net += n
            total_discount += d
            total_tax += t

            # Cap preview rows to 25 for mobile screen (instant rendering, zero lag).
            # When exporting as Excel or PDF, export all invoices.
            if len(rows) < max_rows:
                mode_str = str(inv.payment_mode.value if hasattr(inv.payment_mode, "value") else inv.payment_mode).upper()
                rows.append({
                    "date": ist_dt.strftime("%d %b %Y"),
                    "time": ist_dt.strftime("%I:%M %p"),
                    "bill_number": inv.bill_number or f"#{inv.id}",
                    "customer": inv.customer_name or "Walk-in Customer",
                    "payment_mode": mode_str,
                    "gross_amount": round(g, 2),
                    "discount": round(d, 2),
                    "tax": round(t, 2),
                    "net_amount": round(n, 2)
                })

        return {
            "report_type": "SALES",
            "title": f"Sales Register ({start_date} to {end_date})",
            "store_name": store_title,
            "start_date": start_date,
            "end_date": end_date,
            "summary": {
                "total_bills": len(invoices),
                "total_gross": round(total_gross, 2),
                "total_discount": round(total_discount, 2),
                "total_tax": round(total_tax, 2),
                "total_net": round(total_net, 2),
                "avg_daily_sales": round(total_net / max(len(unique_dates), 1), 2)
            },
            "columns": ["Date", "Bill #", "Customer", "Payment Mode", "Gross (₹)", "Discount", "Tax", "Net Amount (₹)"],
            "rows": rows,
            "total_rows": len(invoices),
            "is_truncated": len(invoices) > len(rows)
        }

    # ------------------ 2. PAYMENTS BREAKDOWN ------------------
    elif rep_upper == "PAYMENTS":
        payments = db.query(Payment).filter(Payment.created_at >= s_utc, Payment.created_at <= e_utc).all()
        invoices = db.query(Invoice).filter(Invoice.created_at >= s_utc, Invoice.created_at <= e_utc, Invoice.is_cancelled == False).all()

        mode_stats = {
            "CASH": {"mode": "Cash Counter", "bills": 0, "amount": 0.0},
            "UPI": {"mode": "UPI / QR / Online", "bills": 0, "amount": 0.0},
            "CARD": {"mode": "Card / EDC POS", "bills": 0, "amount": 0.0},
            "CREDIT": {"mode": "Khata Udhar Dues", "bills": 0, "amount": 0.0},
        }

        invoices_with_payments = set()
        total_collected = 0.0
        for p in payments:
            invoices_with_payments.add(p.invoice_id)
            m = str(p.payment_mode.value if hasattr(p.payment_mode, "value") else p.payment_mode).upper()
            amt = float(p.amount)
            total_collected += amt
            if "CASH" in m:
                mode_stats["CASH"]["bills"] += 1
                mode_stats["CASH"]["amount"] += amt
            elif "UPI" in m or "ONLINE" in m:
                mode_stats["UPI"]["bills"] += 1
                mode_stats["UPI"]["amount"] += amt
            elif "CARD" in m:
                mode_stats["CARD"]["bills"] += 1
                mode_stats["CARD"]["amount"] += amt
            else:
                mode_stats["CREDIT"]["bills"] += 1
                mode_stats["CREDIT"]["amount"] += amt

        # Add invoices that do not have rows in payments (e.g. CREDIT_KHATA)
        for inv in invoices:
            if inv.id not in invoices_with_payments:
                m = str(inv.payment_mode.value if hasattr(inv.payment_mode, "value") else inv.payment_mode).upper()
                amt = float(inv.grand_total)
                total_collected += amt
                if "CASH" in m:
                    mode_stats["CASH"]["bills"] += 1
                    mode_stats["CASH"]["amount"] += amt
                elif "UPI" in m or "ONLINE" in m:
                    mode_stats["UPI"]["bills"] += 1
                    mode_stats["UPI"]["amount"] += amt
                elif "CARD" in m:
                    mode_stats["CARD"]["bills"] += 1
                    mode_stats["CARD"]["amount"] += amt
                else:
                    mode_stats["CREDIT"]["bills"] += 1
                    mode_stats["CREDIT"]["amount"] += amt

        rows = []
        for k, v in mode_stats.items():
            pct = round((v["amount"] / total_collected * 100), 1) if total_collected > 0 else 0.0
            rows.append({
                "mode": v["mode"],
                "bills": v["bills"],
                "amount": round(v["amount"], 2),
                "share_pct": pct
            })

        total_tx = len(payments) + len([inv for inv in invoices if inv.id not in invoices_with_payments])

        return {
            "report_type": "PAYMENTS",
            "title": f"Payment Mode Collections ({start_date} to {end_date})",
            "store_name": store_title,
            "start_date": start_date,
            "end_date": end_date,
            "summary": {
                "total_collected": round(total_collected, 2),
                "total_transactions": total_tx
            },
            "columns": ["Payment Channel", "Bills", "Amount Collected (₹)", "Share (%)"],
            "rows": rows
        }

    # ------------------ 3. CATEGORIES ------------------
    elif rep_upper == "CATEGORIES":
        inv_items = (
            db.query(
                Category.name.label("category_name"),
                func.sum(InvoiceItem.quantity).label("total_qty"),
                func.sum(InvoiceItem.total_price).label("total_rev")
            )
            .join(Invoice, Invoice.id == InvoiceItem.invoice_id)
            .outerjoin(Product, Product.id == InvoiceItem.product_id)
            .outerjoin(Category, Category.id == Product.category_id)
            .filter(Invoice.created_at >= s_utc, Invoice.created_at <= e_utc, Invoice.is_cancelled == False)
            .group_by(Category.name)
            .order_by(desc("total_rev"))
            .all()
        )

        rows = []
        grand_total = sum(float(r[2] or 0.0) for r in inv_items)
        for cat_name, qty, rev in inv_items:
            rev_val = round(float(rev or 0.0), 2)
            share_pct = round((rev_val / grand_total * 100), 1) if grand_total > 0 else 0.0
            rows.append({
                "category": cat_name or "General / Uncategorized",
                "units_sold": int(qty or 0),
                "revenue": rev_val,
                "share_pct": share_pct
            })

        return {
            "report_type": "CATEGORIES",
            "title": f"Category Performance ({start_date} to {end_date})",
            "store_name": store_title,
            "start_date": start_date,
            "end_date": end_date,
            "summary": {
                "total_categories": len(rows),
                "total_revenue": round(grand_total, 2)
            },
            "columns": ["Category", "Units Sold", "Revenue (₹)", "Share (%)"],
            "rows": rows
        }

    # ------------------ 4. EXPENSES ------------------
    elif rep_upper == "EXPENSES":
        expenses = db.query(Expense).filter(
            Expense.expense_date >= s_utc,
            Expense.expense_date <= e_utc
        ).order_by(Expense.expense_date.desc()).all()

        total_exp = 0.0
        rows = []
        for exp in expenses:
            amt = float(exp.amount or 0.0)
            total_exp += amt
            cat_name = (
                exp.category.value if hasattr(exp.category, "value")
                else (exp.category.name if hasattr(exp.category, "name") else str(exp.category))
            ) if exp.category else "General"
            desc_text = exp.title or exp.notes or "—"
            ist_exp_dt = (exp.expense_date + IST_OFFSET) if exp.expense_date else None
            date_str = ist_exp_dt.strftime("%d %b %Y") if ist_exp_dt else "—"

            rows.append({
                "date": date_str,
                "category": cat_name,
                "description": desc_text,
                "payment_mode": exp.payment_mode or "CASH",
                "amount": round(amt, 2)
            })

        return {
            "report_type": "EXPENSES",
            "title": f"Expenses Register ({start_date} to {end_date})",
            "store_name": store_title,
            "start_date": start_date,
            "end_date": end_date,
            "summary": {
                "total_entries": len(rows),
                "total_expense": round(total_exp, 2)
            },
            "columns": ["Date", "Category", "Description", "Mode", "Amount (₹)"],
            "rows": rows
        }

    # ------------------ 5. DAMAGED GOODS ------------------
    elif rep_upper == "DAMAGED":
        damaged_prods = db.query(Product).filter(
            Product.damaged_quantity > 0,
            Product.is_active == True
        ).all()

        rows = []
        total_dmg_units = 0
        total_cost_loss = 0.0

        for p in damaged_prods:
            qty = p.damaged_quantity
            c_loss = round(float(p.purchase_price or 0.0) * qty, 2)
            total_dmg_units += qty
            total_cost_loss += c_loss

            rows.append({
                "product_name": p.name,
                "barcode": p.barcode or "—",
                "damaged_units": qty,
                "cost_price": round(float(p.purchase_price or 0.0), 2),
            })

        return {
            "report_type": "DAMAGED",
            "title": "Damaged Goods Register",
            "store_name": store_title,
            "start_date": start_date,
            "end_date": end_date,
            "summary": {
                "damaged_products_count": len(rows),
                "total_damaged_units": total_dmg_units,
                "total_cost_loss": round(total_cost_loss, 2)
            },
            "columns": ["Product Name", "Barcode", "Damaged Qty", "Cost Price (₹)"],
            "rows": rows
        }

    # ------------------ 6. REORDER & DEMAND PLANNER ------------------
    elif rep_upper == "PLANNER":
        low_items = db.query(Product).filter(
            Product.is_active == True,
            Product.min_stock_alert >= 0,
            Product.stock_quantity <= Product.min_stock_alert
        ).order_by(Product.stock_quantity.asc()).limit(100).all()

        rows = []
        total_suggested_reorder = 0

        for p in low_items:
            cur = p.stock_quantity
            min_s = p.min_stock_alert
            suggested = max((min_s * 3) - cur, min_s)
            total_suggested_reorder += suggested

            rows.append({
                "product_name": p.name,
                "current_stock": cur,
                "suggested_order": suggested,
            })

        return {
            "report_type": "PLANNER",
            "title": "Smart Stock Replenishment Planner",
            "store_name": store_title,
            "start_date": start_date,
            "end_date": end_date,
            "summary": {
                "critical_items_count": len(rows),
                "total_suggested_units": total_suggested_reorder
            },
            "columns": ["Product Name", "Stock Left", "Suggested Order"],
            "rows": rows
        }

    else:
        # Default to Sales
        return get_mobile_reports(start_date, end_date, "SALES", current_user, db)


# -------------------------------------------------------------
# 7. Customer Khata & Balances (Udhar Ledger)
# -------------------------------------------------------------
@router.get("/customers/khata")
def get_mobile_customers_khata(
    search: Optional[str] = Query(None, description="Search by name or phone"),
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    """
    Returns list of customers with pending credit/khata balance.
    Includes pre-formatted WhatsApp payment reminder messages.
    """
    st = db.query(StoreSettings).first()
    shop_title = st.shop_name if st and st.shop_name else "Dolly Toys & Kids Wear"
    upi_id = st.upi_id if st else ""

    query = db.query(Customer).filter(Customer.credit_balance > 0)
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.filter((Customer.name.ilike(term)) | (Customer.phone.ilike(term)))

    customers = query.order_by(Customer.credit_balance.desc()).limit(100).all()
    total_outstanding = sum(float(c.credit_balance) for c in customers)

    rows = []
    for c in customers:
        clean_phone = "".join(filter(str.isdigit, c.phone or ""))
        if clean_phone.startswith("91") and len(clean_phone) > 10:
            clean_phone = clean_phone[2:]

        bal = round(float(c.credit_balance), 2)
        wa_text = (
            f"Dear {c.name},\n"
            f"Greetings from *{shop_title}*!\n\n"
            f"This is a gentle reminder that your pending balance is *₹{bal:,.2f}*.\n"
            f"{f'You can pay via UPI to: *{upi_id}*' if upi_id else ''}\n\n"
            f"Thank you for your valued patronage! 🙏"
        )
        wa_url = f"https://wa.me/91{clean_phone}?text={wa_text}" if clean_phone else None

        rows.append({
            "id": c.id,
            "name": c.name,
            "phone": c.phone or "—",
            "clean_phone": clean_phone,
            "balance": bal,
            "whatsapp_url": wa_url
        })

    return {
        "total_customers": len(rows),
        "total_outstanding": round(total_outstanding, 2),
        "customers": rows
    }


# -------------------------------------------------------------
# 8. 1-Click Database Backup Download for Mobile
# -------------------------------------------------------------
@router.get("/backup-download")
def download_database_backup_to_mobile(
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    """
    Creates an instant complete database snapshot JSON and streams it
    directly to the mobile phone for 1-tap local saving / WhatsApp sharing.
    """
    target_dir = backup_service.get_backup_directory(db)
    res = backup_service.create_database_backup(db, custom_path=target_dir)

    if not res.get("success"):
        raise HTTPException(status_code=500, detail="Failed to create database backup snapshot.")

    fpath = res["file_path"]
    fname = res["file_name"]

    if not os.path.exists(fpath):
        raise HTTPException(status_code=404, detail="Generated backup file not found.")

    return FileResponse(
        path=fpath,
        filename=fname,
        media_type="application/json"
    )


# -------------------------------------------------------------
# 9. Vendor Management System for Mobile
# -------------------------------------------------------------
class MobileVendorCreate(BaseModel):
    name: str
    phone: str
    company_name: Optional[str] = None
    alt_phone: Optional[str] = None
    email: Optional[str] = None
    gstin: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = "Maharashtra"
    notes: Optional[str] = None
    bank_name: Optional[str] = None
    bank_account_no: Optional[str] = None
    bank_ifsc: Optional[str] = None
    bank_holder_name: Optional[str] = None
    vendor_upi_id: Optional[str] = None
    opening_due: Optional[float] = 0.0

class MobileVendorUpdate(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    company_name: Optional[str] = None
    alt_phone: Optional[str] = None
    email: Optional[str] = None
    gstin: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    notes: Optional[str] = None
    bank_name: Optional[str] = None
    bank_account_no: Optional[str] = None
    bank_ifsc: Optional[str] = None
    bank_holder_name: Optional[str] = None
    vendor_upi_id: Optional[str] = None

class MobileVendorPayment(BaseModel):
    amount: float
    payment_mode: Optional[str] = "UPI"
    reference_no: Optional[str] = None
    notes: Optional[str] = None
    payment_type: Optional[str] = "ADVANCE"
    payment_date: Optional[str] = None

@router.get("/vendors")
def get_mobile_vendors(
    search: Optional[str] = Query(None, description="Search by name, phone or company"),
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    from app.models.vendor import Vendor
    query = db.query(Vendor).filter(Vendor.is_active == True)
    if search and search.strip():
        s = f"%{search.strip()}%"
        query = query.filter(or_(Vendor.name.ilike(s), Vendor.phone.ilike(s), Vendor.company_name.ilike(s)))

    vendors = query.order_by(Vendor.name.asc()).all()
    total_dues = sum(float(v.outstanding_due or 0.0) for v in vendors)

    rows = []
    for v in vendors:
        rows.append({
            "id": v.id,
            "vendor_code": v.vendor_code,
            "name": v.name,
            "company_name": v.company_name,
            "phone": v.phone,
            "alt_phone": v.alt_phone,
            "email": v.email,
            "gstin": v.gstin,
            "address": v.address,
            "city": v.city,
            "state": v.state,
            "notes": v.notes,
            "bank_name": v.bank_name,
            "bank_account_no": v.bank_account_no,
            "bank_ifsc": v.bank_ifsc,
            "bank_holder_name": v.bank_holder_name,
            "vendor_upi_id": v.vendor_upi_id,
            "outstanding_due": round(float(v.outstanding_due or 0.0), 2),
            "is_active": v.is_active,
            "created_at": v.created_at.isoformat() if v.created_at else None
        })

    return {
        "total_vendors": len(rows),
        "total_dues": round(total_dues, 2),
        "vendors": rows
    }

@router.post("/vendors")
def create_mobile_vendor(
    payload: MobileVendorCreate,
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    from app.models.vendor import Vendor, VendorLedger, VendorLedgerType
    vendor = Vendor(
        name=payload.name.strip(),
        phone=payload.phone.strip(),
        company_name=payload.company_name,
        alt_phone=payload.alt_phone,
        email=payload.email,
        gstin=payload.gstin,
        address=payload.address,
        city=payload.city,
        state=payload.state or "Maharashtra",
        notes=payload.notes,
        bank_name=payload.bank_name,
        bank_account_no=payload.bank_account_no,
        bank_ifsc=payload.bank_ifsc,
        bank_holder_name=payload.bank_holder_name,
        vendor_upi_id=payload.vendor_upi_id,
        outstanding_due=payload.opening_due or 0.0,
        is_active=True,
        created_at=datetime.utcnow()
    )
    db.add(vendor)
    db.flush()

    if (payload.opening_due or 0.0) > 0:
        ledger = VendorLedger(
            vendor_id=vendor.id,
            entry_type=VendorLedgerType.ADJUSTMENT,
            reference_no="OPENING_BALANCE",
            credit_amount=payload.opening_due,
            debit_amount=0.0,
            balance_after=payload.opening_due,
            notes="Opening balance adjustment from mobile companion"
        )
        db.add(ledger)

    db.commit()
    db.refresh(vendor)
    log_action(db, user_id=current_user.id, action_type="CREATE_VENDOR_MOBILE", entity="VENDOR", entity_id=str(vendor.id))
    try:
        from app.services.cloud_sync_service import trigger_instant_cloud_sync
        trigger_instant_cloud_sync()
    except Exception:
        pass

    return {
        "id": vendor.id,
        "name": vendor.name,
        "phone": vendor.phone,
        "company_name": vendor.company_name,
        "outstanding_due": vendor.outstanding_due,
        "vendor_upi_id": vendor.vendor_upi_id
    }

@router.put("/vendors/{vendor_id}")
def update_mobile_vendor(
    vendor_id: int,
    payload: MobileVendorUpdate,
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    from app.models.vendor import Vendor
    vendor = db.query(Vendor).filter(Vendor.id == vendor_id).first()
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")

    for k, val in payload.model_dump(exclude_unset=True).items():
        if not hasattr(vendor, k):
            continue
        if k in ["name", "phone"]:
            if isinstance(val, str) and val.strip():
                setattr(vendor, k, val.strip())
        else:
            cleaned = val.strip() if isinstance(val, str) else val
            setattr(vendor, k, cleaned if cleaned != "" else None)

    db.commit()
    db.refresh(vendor)
    try:
        from app.services.cloud_sync_service import trigger_instant_cloud_sync
        trigger_instant_cloud_sync()
    except Exception:
        pass
    return {"status": "success", "message": "Vendor updated successfully"}

@router.post("/vendors/{vendor_id}/payment")
def record_mobile_vendor_payment(
    vendor_id: int,
    payload: MobileVendorPayment,
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    from app.models.vendor import Vendor, VendorLedger, VendorLedgerType
    vendor = db.query(Vendor).filter(Vendor.id == vendor_id).first()
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")

    is_due = (payload.payment_type or "ADVANCE").strip().upper() == "DUE"
    cur_due = float(vendor.outstanding_due or 0.0)

    if is_due:
        new_due = round(cur_due + payload.amount, 2)
        ledger = VendorLedger(
            vendor_id=vendor.id,
            entry_type=VendorLedgerType.ADJUSTMENT,
            reference_no=payload.reference_no or "MOBILE_DUE_ENTRY",
            debit_amount=0.0,
            credit_amount=payload.amount,
            balance_after=new_due,
            payment_mode=payload.payment_mode or "CREDIT",
            notes=payload.notes or "Due / bill added via Dolly POS Mobile App"
        )
    else:
        new_due = round(cur_due - payload.amount, 2)
        ledger = VendorLedger(
            vendor_id=vendor.id,
            entry_type=VendorLedgerType.PAYMENT_MADE,
            reference_no=payload.reference_no or "MOBILE_UPI_PAYMENT",
            debit_amount=payload.amount,
            credit_amount=0.0,
            balance_after=new_due,
            payment_mode=payload.payment_mode or "UPI",
            notes=payload.notes or "Payment via Dolly POS Mobile App"
        )

    if payload.payment_date:
        try:
            parsed_dt = datetime.strptime(payload.payment_date.strip()[:10], "%Y-%m-%d")
            ledger.created_at = parsed_dt.replace(hour=6, minute=30)  # Noon IST stored cleanly as UTC
        except Exception:
            pass

    vendor.outstanding_due = new_due
    db.add(ledger)
    db.commit()
    db.refresh(ledger)
    log_action(db, user_id=current_user.id, action_type="VENDOR_PAYMENT_MOBILE", entity="VENDOR", entity_id=str(vendor.id), details={"amount": payload.amount, "type": payload.payment_type})
    try:
        from app.services.cloud_sync_service import trigger_instant_cloud_sync
        trigger_instant_cloud_sync()
    except Exception:
        pass

    action_label = "Due" if is_due else "Payment"
    return {
        "status": "success",
        "message": f"{action_label} of ₹{payload.amount:,.2f} recorded! Dues updated.",
        "new_due": vendor.outstanding_due
    }

@router.get("/vendors/{vendor_id}/ledger")
def get_mobile_vendor_ledger(
    vendor_id: int,
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    from app.models.vendor import VendorLedger
    entries = db.query(VendorLedger).filter(VendorLedger.vendor_id == vendor_id).order_by(desc(VendorLedger.created_at)).all()
    rows = []
    for e in entries:
        t_str = e.entry_type.value if hasattr(e.entry_type, "value") else str(e.entry_type)
        rows.append({
            "id": e.id,
            "vendor_id": e.vendor_id,
            "entry_type": t_str,
            "reference_no": e.reference_no or "—",
            "debit_amount": round(float(e.debit_amount or 0.0), 2),
            "credit_amount": round(float(e.credit_amount or 0.0), 2),
            "balance_after": round(float(e.balance_after or 0.0), 2),
            "payment_mode": e.payment_mode or "—",
            "notes": e.notes or "—",
            "created_at": (e.created_at + IST_OFFSET).strftime("%d %b %Y, %I:%M %p") if e.created_at else None
        })
    return rows


# -------------------------------------------------------------
# 10. Customer Demand Register (LAN-First Two-Way Mobile API)
# -------------------------------------------------------------
class MobileDemandCreate(BaseModel):
    item_description: str
    category_name: Optional[str] = None
    preferred_size: Optional[str] = None
    preferred_color: Optional[str] = None
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    urgency: Optional[str] = "NORMAL"
    notes: Optional[str] = None


class MobileDemandStatusUpdate(BaseModel):
    status: str
    item_description: Optional[str] = None
    customer_phone: Optional[str] = None


def _clean_demand_notes(raw: Optional[str]) -> str:
    if not raw:
        return ""
    return raw.replace("Logged remotely from Dolly POS Mobile App", "").strip()


def _normalize_demand_status(raw: str) -> LostDemandStatus:
    s = (raw or "").strip().upper()
    if s in ["FULFILLED", "ARRIVED", "STOCK ARRIVED", "RECEIVED", "COMPLETED"]:
        return LostDemandStatus.FULFILLED
    if s in ["ORDERED", "ORDERED_WITH_VENDOR"]:
        return LostDemandStatus.ORDERED_WITH_VENDOR
    return LostDemandStatus.PENDING_PROCUREMENT


@router.get("/demands")
def get_mobile_demands(
    status: Optional[str] = Query(None),
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    query = db.query(LostDemand)
    if status and status.upper() != "ALL":
        query = query.filter(LostDemand.status == _normalize_demand_status(status))
    logs = query.order_by(desc(LostDemand.created_at), desc(LostDemand.id)).all()
    out = []
    for d in logs:
        raw_notes = _clean_demand_notes(d.notes)
        src = getattr(d, "source", None) or ("MOBILE" if (d.notes and "Mobile App" in d.notes) else "DESKTOP")
        ist_dt = (d.created_at + IST_OFFSET) if d.created_at else None
        out.append({
            "id": d.id,
            "item_description": d.item_description,
            "category_name": d.category_name or "Kids Wear",
            "preferred_size": d.preferred_size or "",
            "preferred_color": d.preferred_color or "",
            "customer_name": d.customer_name or "",
            "customer_phone": d.customer_phone or "",
            "request_count": d.request_count,
            "urgency": d.urgency.value if hasattr(d.urgency, "value") else str(d.urgency),
            "status": d.status.value if hasattr(d.status, "value") else str(d.status),
            "notes": raw_notes,
            "source": src,
            "created_at": ist_dt.strftime("%d %b, %I:%M %p") if ist_dt else "",
        })
    return {"demands": out}


@router.post("/demands")
def create_mobile_demand(
    req: MobileDemandCreate,
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    clean_desc = (req.item_description or "").strip()
    if not clean_desc:
        raise HTTPException(status_code=400, detail="Item description is required")
    try:
        urg = LostDemandUrgency((req.urgency or "NORMAL").upper())
    except Exception:
        urg = LostDemandUrgency.NORMAL

    existing = db.query(LostDemand).filter(
        LostDemand.item_description.ilike(clean_desc),
        LostDemand.status == LostDemandStatus.PENDING_PROCUREMENT
    ).first()
    if existing:
        existing.request_count += 1
        if req.customer_name and not existing.customer_name:
            existing.customer_name = req.customer_name
        if req.customer_phone and not existing.customer_phone:
            existing.customer_phone = req.customer_phone
        if req.notes:
            existing.notes = f"{_clean_demand_notes(existing.notes)}; {req.notes.strip()}".strip("; ")
        db.commit()
        trigger_instant_cloud_sync()
        return {"success": True, "id": existing.id, "request_count": existing.request_count}

    new_d = LostDemand(
        item_description=clean_desc,
        category_name=req.category_name,
        preferred_size=req.preferred_size,
        preferred_color=req.preferred_color,
        customer_name=req.customer_name,
        customer_phone=req.customer_phone,
        request_count=1,
        urgency=urg,
        status=LostDemandStatus.PENDING_PROCUREMENT,
        notes=req.notes.strip() if req.notes else None,
        source="MOBILE",
        created_at=datetime.utcnow(),
    )
    db.add(new_d)
    db.commit()
    db.refresh(new_d)
    trigger_instant_cloud_sync()
    return {"success": True, "id": new_d.id}


def _find_demand_row(db: Session, demand_id: int, item_description: Optional[str] = None, customer_phone: Optional[str] = None):
    cand_ids = [demand_id]
    if demand_id >= 100000:
        cand_ids.append(demand_id - 100000)
    row = db.query(LostDemand).filter(LostDemand.id.in_(cand_ids)).first()
    if not row and item_description and item_description.strip():
        q = db.query(LostDemand).filter(func.lower(LostDemand.item_description) == item_description.strip().lower())
        if customer_phone and customer_phone.strip():
            q = q.filter(LostDemand.customer_phone == customer_phone.strip())
        row = q.first()
    return row


@router.put("/demands/{demand_id}/status")
def update_mobile_demand_status(
    demand_id: int,
    req: MobileDemandStatusUpdate,
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    row = _find_demand_row(db, demand_id, req.item_description, req.customer_phone)
    if not row:
        raise HTTPException(status_code=404, detail="Demand record not found")
    row.status = _normalize_demand_status(req.status)
    db.commit()
    trigger_instant_cloud_sync()
    return {"success": True, "status": row.status.value}


@router.delete("/demands/{demand_id}")
def delete_mobile_demand(
    demand_id: int,
    item_description: Optional[str] = Query(None),
    customer_phone: Optional[str] = Query(None),
    current_user: User = Depends(get_mobile_user),
    db: Session = Depends(get_db)
):
    row = _find_demand_row(db, demand_id, item_description, customer_phone)
    if not row:
        raise HTTPException(status_code=404, detail="Demand record not found")
    db.delete(row)
    db.commit()
    trigger_instant_cloud_sync()
    return {"success": True}
