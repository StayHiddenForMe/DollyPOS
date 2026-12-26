from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import func, or_
from datetime import datetime, timedelta
from typing import Dict, Any

from app.core.database import get_db
from app.core.timezone import get_ist_now
from app.api.auth_router import get_current_user
from app.models.user import User
from app.models.product import Product
from app.models.vendor import Vendor
from app.models.customer import Customer
from app.models.invoice import Invoice
from app.models.lost_demand import LostDemand, LostDemandStatus, ProcurementNote
from app.models.mobile_print_queue import MobilePrintQueueItem
from app.models.settings import StoreSettings

router = APIRouter(prefix="/alerts", tags=["Live System Alerts"])


@router.get("/summary")
def get_alerts_summary(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Dict[str, Any]:
    """
    Consolidated real-time operational alert center for Navbar & status monitoring.
    Uses exact SQL COUNT/SUM queries (no .limit() truncation bugs).
    """
    # 1a. Out of Stock (qty <= 0, alerts enabled)
    out_of_stock_count = int(
        db.query(func.count(Product.id)).filter(
            Product.is_active == True,
            Product.min_stock_alert >= 0,
            Product.stock_quantity <= 0
        ).scalar() or 0
    )

    # 1b. Low Stock (1 .. min_stock_alert, alerts enabled)
    low_stock_count = int(
        db.query(func.count(Product.id)).filter(
            Product.is_active == True,
            Product.min_stock_alert >= 0,
            Product.stock_quantity > 0,
            Product.stock_quantity <= Product.min_stock_alert
        ).scalar() or 0
    )
    low_stock_sample = db.query(Product).filter(
        Product.is_active == True,
        Product.min_stock_alert >= 0,
        Product.stock_quantity <= Product.min_stock_alert
    ).order_by(Product.stock_quantity.asc(), Product.id.desc()).limit(8).all()

    # 2. Outstanding vendor dues
    vendor_totals = db.query(
        func.count(Vendor.id),
        func.coalesce(func.sum(Vendor.outstanding_due), 0.0)
    ).filter(
        Vendor.is_active == True,
        Vendor.outstanding_due > 0
    ).first()
    vendor_due_count = int(vendor_totals[0] or 0) if vendor_totals else 0
    total_vendor_dues = float(vendor_totals[1] or 0.0) if vendor_totals else 0.0
    top_vendors = db.query(Vendor).filter(
        Vendor.is_active == True,
        Vendor.outstanding_due > 0
    ).order_by(Vendor.outstanding_due.desc()).limit(5).all()

    # 3. Customer Khata dues
    khata_totals = db.query(
        func.count(Customer.id),
        func.coalesce(func.sum(Customer.credit_balance), 0.0)
    ).filter(
        Customer.credit_balance > 0
    ).first()
    khata_customer_count = int(khata_totals[0] or 0) if khata_totals else 0
    total_khata_due = float(khata_totals[1] or 0.0) if khata_totals else 0.0

    # 4. Dead stock & trapped capital (>1 Year / 365+ days using AVCO / landed cost)
    cutoff_dead = datetime.utcnow() - timedelta(days=365)
    landed_cost_expr = func.coalesce(
        func.nullif(Product.average_landed_cost, 0),
        Product.purchase_price + func.coalesce(Product.transportation_cost, 0.0)
    )
    dead_stock_totals = db.query(
        func.sum(Product.stock_quantity * landed_cost_expr).label("trapped_capital"),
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
    dead_stock_capital = round(float(dead_stock_totals.trapped_capital or 0.0), 2) if dead_stock_totals else 0.0
    dead_stock_count = int(dead_stock_totals.total_count or 0) if dead_stock_totals else 0

    # 5. Pending Mobile Print Queue
    mpq_totals = db.query(
        func.count(MobilePrintQueueItem.id),
        func.coalesce(func.sum(MobilePrintQueueItem.copies), 0)
    ).first()
    mobile_queue_items = int(mpq_totals[0] or 0) if mpq_totals else 0
    mobile_queue_copies = int(mpq_totals[1] or 0) if mpq_totals else 0

    # 6. Pending Customer Demand & Buying Notes
    pending_demand_count = int(
        db.query(func.count(LostDemand.id)).filter(
            LostDemand.status == LostDemandStatus.PENDING_PROCUREMENT
        ).scalar() or 0
    )
    pending_notes_count = int(
        db.query(func.count(ProcurementNote.id)).filter(
            ProcurementNote.status == "PENDING"
        ).scalar() or 0
    )
    total_pending_demand = pending_demand_count + pending_notes_count

    # 7. Zero-cost or zero/negative-margin sanity check (protects P&L)
    bad_margin_count = int(
        db.query(func.count(Product.id)).filter(
            Product.is_active == True,
            Product.stock_quantity > 0,
            or_(
                Product.purchase_price <= 0,
                Product.selling_price <= (Product.purchase_price + func.coalesce(Product.transportation_cost, 0.0))
            )
        ).scalar() or 0
    )

    # 8. Held / Parked Bills
    held_bills_count = int(
        db.query(func.count(Invoice.id)).filter(
            Invoice.is_held == True,
            Invoice.is_cancelled == False
        ).scalar() or 0
    )

    # 9. Shop Foundation Anniversary
    ist_now = get_ist_now()
    st = db.query(StoreSettings).first()
    shop_name = st.shop_name if st and st.shop_name else "Dolly Toys & Kids Wear"
    opening_date_str = st.opening_date if st and st.opening_date else "2002-01-01"

    opening_year, opening_month, opening_day = 2002, 1, 1
    try:
        sep = "-" if "-" in opening_date_str else ("/" if "/" in opening_date_str else None)
        if sep:
            parts = [int(p) for p in opening_date_str.split(sep) if p.isdigit()]
            if len(parts) == 3:
                if parts[0] > 1000:
                    opening_year, opening_month, opening_day = parts[0], parts[1], parts[2]
                else:
                    opening_day, opening_month, opening_year = parts[0], parts[1], parts[2]
    except Exception:
        pass

    is_anniversary = (ist_now.month == opening_month and ist_now.day == opening_day)
    years_passed = max(0, ist_now.year - opening_year)

    anniversary_info = {
        "is_anniversary_today": is_anniversary,
        "foundation_date": opening_date_str,
        "opening_year": opening_year,
        "years_passed": years_passed,
        "current_year": ist_now.year,
        "shop_name": shop_name,
        "title": f"Happy {years_passed}th Shop Anniversary! (Est. {opening_year})",
        "message": f"{shop_name} celebrates {years_passed} glorious years of success, trust, and customer smiles today! Established {opening_date_str} • Thank you for {opening_year}–{ist_now.year}."
    }

    total_alert_count = (
        (1 if is_anniversary else 0) +
        (1 if out_of_stock_count > 0 else 0) +
        (1 if low_stock_count > 0 else 0) +
        (1 if total_vendor_dues > 0 else 0) +
        (1 if total_khata_due > 0 else 0) +
        (1 if dead_stock_count > 0 else 0) +
        (1 if mobile_queue_items > 0 else 0) +
        (1 if total_pending_demand > 0 else 0) +
        (1 if bad_margin_count > 0 else 0) +
        (1 if held_bills_count > 0 else 0)
    )

    return {
        "total_alert_count": total_alert_count,
        "anniversary": anniversary_info,
        "out_of_stock": {
            "count": out_of_stock_count,
        },
        "low_stock": {
            "count": low_stock_count,
            "items": [{"id": p.id, "name": p.name, "stock": p.stock_quantity, "min": p.min_stock_alert} for p in low_stock_sample]
        },
        "vendor_dues": {
            "vendor_count": vendor_due_count,
            "total_due_amount": round(total_vendor_dues, 2),
            "vendors": [{"id": v.id, "name": v.name, "due": v.outstanding_due} for v in top_vendors]
        },
        "customer_khata": {
            "customer_count": khata_customer_count,
            "total_due_amount": round(total_khata_due, 2),
        },
        "dead_stock": {
            "item_count": dead_stock_count,
            "trapped_capital": dead_stock_capital
        },
        "mobile_print_queue": {
            "item_count": mobile_queue_items,
            "total_copies": mobile_queue_copies,
        },
        "pending_demand": {
            "demand_count": pending_demand_count,
            "notes_count": pending_notes_count,
            "total_count": total_pending_demand,
        },
        "bad_margin": {
            "count": bad_margin_count,
        },
        "held_bills": {
            "count": held_bills_count,
        },
    }
