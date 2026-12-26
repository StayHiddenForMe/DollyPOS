from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import desc, or_, and_, func
from typing import List, Optional
from datetime import datetime, timedelta
import io
import math
import re
from pydantic import BaseModel

from app.core.database import get_db
from app.api.auth_router import get_current_user, require_owner
from app.models.user import User
from app.models.invoice import Invoice, InvoiceItem, Payment, PaymentMode, PaymentStatus
from app.models.product import Product
from app.services.barcode_service import find_product_by_any_barcode
from app.models.customer import Customer, CustomerLedger, CustomerLedgerType
from app.models.settings import StoreSettings
from app.schemas.billing_schema import InvoiceCreate, InvoiceOut, HeldBillSummary
from app.services.receipt_service import receipt_service
from app.services.upi_service import upi_service
from app.core.audit import log_action
from app.services.cloud_sync_service import trigger_instant_cloud_sync
from app.services.inventory_ledger_service import inventory_ledger_service

router = APIRouter(prefix="/billing", tags=["Billing & Checkout"])

class UpdatePaymentModeRequest(BaseModel):
    payment_mode: PaymentMode
    notes: Optional[str] = None

class AdjustSettlementRequest(BaseModel):
    settled_amount: float
    payment_mode: Optional[PaymentMode] = None
    reason: Optional[str] = None
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None

def generate_bill_number(db: Session) -> str:
    from app.core.timezone import get_ist_now
    ist_now = get_ist_now()
    today_str = ist_now.strftime("%y%m%d")
    settings = db.query(StoreSettings).first()
    pfx = (settings.bill_prefix.strip().upper() if settings and settings.bill_prefix and settings.bill_prefix.strip() else "DLY")
    prefix = f"{pfx}{today_str}"
    last_invoice = db.query(Invoice).filter(Invoice.bill_number.like(f"{prefix}%")).order_by(desc(Invoice.id)).first()
    if last_invoice and last_invoice.bill_number.startswith(prefix):
        suffix = last_invoice.bill_number[len(prefix):]
        seq = (int(suffix) + 1) if suffix.isdigit() else 1
    else:
        seq = 1
    candidate = f"{prefix}{seq:04d}"
    while db.query(Invoice).filter(Invoice.bill_number == candidate).first():
        seq += 1
        candidate = f"{prefix}{seq:04d}"
    return candidate

@router.get("/by-number/{bill_number}")
def get_invoice_by_bill_number(bill_number: str, db: Session = Depends(get_db)):
    clean_no = bill_number.strip()
    inv = db.query(Invoice).options(
        joinedload(Invoice.items),
        joinedload(Invoice.payments)
    ).filter(Invoice.bill_number.ilike(clean_no)).first()

    if not inv:
        # Fallback: if user omitted prefix (e.g. entered 20260929-0001 or 29-0001)
        inv = db.query(Invoice).options(
            joinedload(Invoice.items),
            joinedload(Invoice.payments)
        ).filter(Invoice.bill_number.ilike(f"%{clean_no}%")).order_by(desc(Invoice.id)).first()

    if not inv:
        raise HTTPException(status_code=404, detail=f"Bill '{bill_number}' not found")
    return inv

@router.post("/checkout", response_model=InvoiceOut)
def create_invoice(
    invoice_in: InvoiceCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    bill_no = generate_bill_number(db)
    
    # 1. Resolve / Create Customer - Auto-register even if only phone is provided
    customer_id = None
    customer = None
    clean_phone = invoice_in.customer_phone.strip() if (invoice_in.customer_phone and invoice_in.customer_phone.strip()) else None
    clean_name = invoice_in.customer_name.strip() if (invoice_in.customer_name and invoice_in.customer_name.strip()) else None

    if clean_phone:
        customer = db.query(Customer).filter(Customer.phone == clean_phone).first()
        if not customer:
            customer = Customer(
                name=clean_name or "Customer",
                phone=clean_phone,
                city="Dhule",
                created_at=datetime.utcnow(),
                last_visit_at=datetime.utcnow()
            )
            db.add(customer)
            db.flush()
        else:
            if clean_name and (customer.name == "Customer" or customer.name.startswith("Customer (") or not customer.name):
                customer.name = clean_name
            customer.last_visit_at = datetime.utcnow()
            db.flush()
    elif clean_name and (invoice_in.due_amount > 0 or invoice_in.payment_mode == PaymentMode.CREDIT_KHATA):
        # Credit sale with Name only - save customer with phone=None (no fake phone)
        customer = db.query(Customer).filter(Customer.name.ilike(clean_name)).first()
        if not customer:
            customer = Customer(
                name=clean_name,
                phone=None,
                city="Dhule",
                created_at=datetime.utcnow(),
                last_visit_at=datetime.utcnow()
            )
            db.add(customer)
            db.flush()
        else:
            customer.last_visit_at = datetime.utcnow()
            db.flush()

    if customer:
        customer_id = customer.id
        final_customer_name = clean_name or customer.name or "Customer"
        final_customer_phone = clean_phone or customer.phone
    else:
        final_customer_name = clean_name or ("Customer" if clean_phone else None)
        final_customer_phone = clean_phone

    # Resolve invoice-level CGST and SGST
    calc_cgst_amount = getattr(invoice_in, 'cgst_amount', 0.0) or 0.0
    calc_sgst_amount = getattr(invoice_in, 'sgst_amount', 0.0) or 0.0
    if (calc_cgst_amount == 0.0 and calc_sgst_amount == 0.0) and invoice_in.tax_amount > 0:
        calc_cgst_amount = round(invoice_in.tax_amount / 2.0, 2)
        calc_sgst_amount = round(invoice_in.tax_amount - calc_cgst_amount, 2)

    invoice = Invoice(
        bill_number=bill_no,
        customer_id=customer_id,
        cashier_id=current_user.id,
        customer_name=final_customer_name,
        customer_phone=final_customer_phone,
        subtotal=invoice_in.subtotal,
        discount_amount=invoice_in.discount_amount,
        discount_type=invoice_in.discount_type,
        tax_amount=invoice_in.tax_amount,
        cgst_amount=calc_cgst_amount,
        sgst_amount=calc_sgst_amount,
        extra_charges_amount=invoice_in.extra_charges_amount,
        extra_charges_breakdown=invoice_in.extra_charges_breakdown,
        round_off=invoice_in.round_off,
        grand_total=invoice_in.grand_total,
        paid_amount=invoice_in.paid_amount,
        change_amount=invoice_in.change_amount,
        due_amount=invoice_in.due_amount,
        payment_mode=invoice_in.payment_mode,
        payment_status=invoice_in.payment_status,
        is_held=False,
        is_cancelled=False,
        is_gift_receipt=invoice_in.is_gift_receipt,
        notes=invoice_in.notes
    )
    db.add(invoice)
    db.flush()

    # 2. Process Items & Deduct Stock
    sum_items_cgst = 0.0
    sum_items_sgst = 0.0
    for item in invoice_in.items:
        i_cgst_pct = getattr(item, 'cgst_percent', 0.0) or (item.tax_percent / 2.0 if item.tax_percent else 0.0)
        i_sgst_pct = getattr(item, 'sgst_percent', 0.0) or (item.tax_percent / 2.0 if item.tax_percent else 0.0)
        i_cgst_amt = getattr(item, 'cgst_amount', 0.0) or 0.0
        i_sgst_amt = getattr(item, 'sgst_amount', 0.0) or 0.0

        if (i_cgst_amt == 0.0 and i_sgst_amt == 0.0) and item.tax_amount > 0:
            i_cgst_amt = round((item.unit_price * i_cgst_pct / 100.0) * item.quantity, 2)
            i_sgst_amt = round((item.unit_price * i_sgst_pct / 100.0) * item.quantity, 2)

        sum_items_cgst += i_cgst_amt
        sum_items_sgst += i_sgst_amt

        clean_item_name = re.sub(r'\{[^}]*\}', '', item.item_name or '')
        clean_item_name = re.sub(r'\s+', ' ', clean_item_name).strip() or item.item_name

        inv_item = InvoiceItem(
            invoice_id=invoice.id,
            product_id=item.product_id,
            item_name=clean_item_name,
            barcode=item.barcode,
            sku=item.sku,
            size=item.size,
            color=item.color,
            quantity=item.quantity,
            unit_price=item.unit_price,
            cost_price=item.cost_price,
            discount_amount=item.discount_amount,
            tax_percent=item.tax_percent,
            tax_amount=round(item.tax_amount or 0.0, 2),
            cgst_percent=round(i_cgst_pct or 0.0, 2),
            cgst_amount=round(i_cgst_amt or 0.0, 2),
            sgst_percent=round(i_sgst_pct or 0.0, 2),
            sgst_amount=round(i_sgst_amt or 0.0, 2),
            total_price=item.total_price,
            is_unlisted=item.is_unlisted
        )
        db.add(inv_item)

        prod = None
        if item.product_id and not item.is_unlisted:
            prod = db.query(Product).filter(Product.id == item.product_id).first()
        elif item.barcode and not item.is_unlisted:
            prod = find_product_by_any_barcode(db, item.barcode, active_only=False)

        if prod:
            cost_snapshot, mov = inventory_ledger_service.record_sale_deduction(
                db=db,
                product=prod,
                quantity=item.quantity,
                invoice_id=invoice.id,
                bill_number=invoice.bill_number,
                user_id=current_user.id
            )
            # Snapshot the mathematically verified AVCO cost onto the invoice line item
            inv_item.cost_price = float(cost_snapshot)
            inv_item.product_id = prod.id

    if sum_items_cgst > 0 or sum_items_sgst > 0:
        invoice.cgst_amount = round(sum_items_cgst, 2)
        invoice.sgst_amount = round(sum_items_sgst, 2)
        invoice.tax_amount = round(sum_items_cgst + sum_items_sgst, 2)
    else:
        invoice.tax_amount = round(invoice.tax_amount or 0.0, 2)
        invoice.cgst_amount = round(calc_cgst_amount, 2)
        invoice.sgst_amount = round(calc_sgst_amount, 2)

    # 3. Process Payments (Single mode or multi-tender SPLIT)
    if invoice_in.payments and len(invoice_in.payments) > 0:
        for p in invoice_in.payments:
            if p.amount > 0:
                payment = Payment(
                    invoice_id=invoice.id,
                    payment_mode=p.payment_mode,
                    amount=p.amount,
                    transaction_ref=p.transaction_ref
                )
                db.add(payment)
    elif invoice_in.paid_amount > 0:
        payment = Payment(
            invoice_id=invoice.id,
            payment_mode=invoice_in.payment_mode,
            amount=invoice_in.paid_amount
        )
        db.add(payment)

    # 4. If Credit Sale (Khata Due), update customer credit ledger
    if invoice_in.due_amount > 0 and customer:
        customer.credit_balance = float(math.floor(customer.credit_balance + invoice_in.due_amount + 0.5))
        customer.total_spend += invoice_in.grand_total
        customer.visit_count += 1
        customer.last_visit_at = datetime.utcnow()

        ledger = CustomerLedger(
            customer_id=customer.id,
            entry_type=CustomerLedgerType.BILL_CREDIT,
            reference_no=bill_no,
            credit_amount=invoice_in.due_amount,
            debit_amount=0.0,
            balance_after=customer.credit_balance,
            payment_mode=str(invoice_in.payment_mode.value),
            notes=f"Bill {bill_no} Credit Purchase (Paid: ₹{invoice_in.paid_amount}, Due: ₹{invoice_in.due_amount})"
        )
        db.add(ledger)
    elif customer:
        customer.total_spend += invoice_in.grand_total
        customer.visit_count += 1
        customer.last_visit_at = datetime.utcnow()

    db.commit()
    db.refresh(invoice)

    log_action(db, user_id=current_user.id, action_type="CREATE_INVOICE", entity="INVOICE", entity_id=str(invoice.id), details={"bill_number": invoice.bill_number, "total": invoice.grand_total})
    trigger_instant_cloud_sync()
    return invoice

@router.post("/hold", response_model=InvoiceOut)
def hold_current_cart(
    invoice_in: InvoiceCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    bill_no = f"HELD-{int(datetime.utcnow().timestamp())}"
    invoice = Invoice(
        bill_number=bill_no,
        customer_name=invoice_in.customer_name,
        customer_phone=invoice_in.customer_phone,
        subtotal=invoice_in.subtotal,
        discount_amount=invoice_in.discount_amount,
        tax_amount=invoice_in.tax_amount,
        grand_total=invoice_in.grand_total,
        paid_amount=0.0,
        due_amount=invoice_in.grand_total,
        payment_mode=PaymentMode.CASH,
        payment_status=PaymentStatus.UNPAID,
        is_held=True,
        is_cancelled=False,
        cashier_id=current_user.id
    )
    db.add(invoice)
    db.flush()

    for item in invoice_in.items:
        inv_item = InvoiceItem(
            invoice_id=invoice.id,
            product_id=item.product_id,
            item_name=item.item_name,
            barcode=item.barcode,
            sku=item.sku,
            size=item.size,
            color=item.color,
            quantity=item.quantity,
            unit_price=item.unit_price,
            cost_price=item.cost_price,
            total_price=item.total_price,
            is_unlisted=item.is_unlisted
        )
        db.add(inv_item)

    db.commit()
    db.refresh(invoice)
    return invoice

@router.get("/held-bills", response_model=List[HeldBillSummary])
def get_held_bills(db: Session = Depends(get_db)):
    held_invoices = db.query(Invoice).options(joinedload(Invoice.items)).filter(Invoice.is_held == True).order_by(desc(Invoice.created_at)).all()
    results = []
    for inv in held_invoices:
        results.append(HeldBillSummary(
            id=inv.id,
            bill_number=inv.bill_number,
            customer_name=inv.customer_name,
            customer_phone=inv.customer_phone,
            item_count=len(inv.items),
            grand_total=inv.grand_total,
            created_at=inv.created_at
        ))
    return results

@router.post("/held-bills/{bill_id}/resume", response_model=InvoiceOut)
def resume_held_bill(bill_id: int, db: Session = Depends(get_db)):
    inv = db.query(Invoice).options(
        joinedload(Invoice.items),
        joinedload(Invoice.payments)
    ).filter(Invoice.id == bill_id, Invoice.is_held == True).first()
    
    if not inv:
        raise HTTPException(status_code=404, detail="Held bill not found")
    return inv

@router.delete("/held-bills/{bill_id}")
def discard_held_bill(bill_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    inv = db.query(Invoice).filter(Invoice.id == bill_id, Invoice.is_held == True).first()
    if not inv:
        raise HTTPException(status_code=404, detail="Held bill not found")
    db.delete(inv)
    db.commit()
    return {"message": "Held bill discarded"}

@router.get("/receipt/{invoice_id}")
def get_thermal_receipt_payload(
    invoice_id: int,
    is_gift: bool = False,
    db: Session = Depends(get_db)
):
    invoice = db.query(Invoice).options(joinedload(Invoice.items)).filter(Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    
    settings = db.query(StoreSettings).first()
    return receipt_service.build_thermal_receipt_data(invoice, settings, is_gift_receipt=is_gift, db=db)

@router.get("/dynamic-upi-qr")
def get_dynamic_upi_qr(
    amount: float = Query(..., gt=0),
    bill_number: str = Query(...),
    db: Session = Depends(get_db)
):
    settings = db.query(StoreSettings).first()
    upi_id = settings.upi_id if settings and settings.upi_id else "7972558842@upi"
    shop_name = settings.shop_name if settings else "Dolly Toys and Kids Wear"
    
    return upi_service.generate_upi_qr_base64(
        upi_id=upi_id,
        merchant_name=shop_name,
        amount=amount,
        bill_number=bill_number
    )

@router.get("/history", response_model=List[InvoiceOut])
def get_invoice_history(
    limit: int = 100,
    search: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    import re
    from app.models.return_order import ReturnOrder
    query = db.query(Invoice).options(
        joinedload(Invoice.items),
        joinedload(Invoice.payments),
        joinedload(Invoice.returns)
    ).filter(Invoice.is_held == False)

    if start_date and start_date.strip():
        try:
            from app.core.timezone import get_ist_day_bounds_in_utc
            s_date = datetime.strptime(start_date.strip(), "%Y-%m-%d").date()
            e_str = end_date.strip() if (end_date and end_date.strip()) else start_date.strip()
            e_date = datetime.strptime(e_str, "%Y-%m-%d").date()
            s_dt, _ = get_ist_day_bounds_in_utc(s_date)
            _, e_dt = get_ist_day_bounds_in_utc(e_date)
            query = query.filter(Invoice.created_at >= s_dt, Invoice.created_at <= e_dt)
        except Exception:
            pass

    clean_search = (search or "").strip()
    if clean_search:
        s = f"%{clean_search}%"
        norm_q = re.sub(r"[^a-zA-Z0-9]", "", clean_search).lower()
        norm_s = f"%{norm_q}%" if norm_q else s
        filters = [
            Invoice.bill_number.ilike(s),
            func.replace(Invoice.bill_number, "-", "").ilike(norm_s),
            Invoice.customer_phone.ilike(s),
            func.replace(func.replace(Invoice.customer_phone, "-", ""), " ", "").ilike(norm_s),
            Invoice.customer_name.ilike(s),
            Invoice.returns.any(ReturnOrder.return_number.ilike(s)),
        ]
        if norm_q:
            filters.append(Invoice.returns.any(func.replace(ReturnOrder.return_number, "-", "").ilike(norm_s)))
        query = query.filter(or_(*filters))

        candidate_limit = max(limit * 3, 300)
        candidates = query.order_by(desc(Invoice.created_at)).limit(candidate_limit).all()

        q_lower = clean_search.lower()
        def _rank_invoice(inv: Invoice):
            raw_bill = (inv.bill_number or "").lower()
            norm_bill = re.sub(r"[^a-z0-9]", "", raw_bill)
            raw_phone = (inv.customer_phone or "").lower()
            norm_phone = re.sub(r"[^0-9]", "", raw_phone)
            raw_name = (inv.customer_name or "").lower()
            ret_nos = [re.sub(r"[^a-z0-9]", "", (r.return_number or "").lower()) for r in (inv.returns or [])]

            tier = 5
            tie_score = 999
            if norm_q and (norm_bill == norm_q or raw_bill == q_lower or (norm_phone and norm_phone == norm_q) or raw_name == q_lower or norm_q in ret_nos):
                tier = 0
                tie_score = 0
            elif norm_q and (norm_bill.endswith(norm_q) or raw_bill.endswith(q_lower) or (norm_phone and norm_phone.endswith(norm_q))):
                tier = 1
                tie_score = len(norm_bill) - len(norm_q) if norm_bill.endswith(norm_q) else 0
            elif (norm_q and (norm_bill.startswith(norm_q) or norm_phone.startswith(norm_q))) or raw_name.startswith(q_lower):
                tier = 2
                tie_score = 0
            elif raw_name and any(tok.startswith(q_lower) for tok in raw_name.split()):
                tier = 3
                tie_score = 0
            else:
                tier = 4
                idx_bill = norm_bill.find(norm_q) if norm_q else -1
                idx_phone = norm_phone.find(norm_q) if norm_q else -1
                idx_name = raw_name.find(q_lower)
                positives = [x for x in (idx_bill, idx_phone, idx_name) if x >= 0]
                tie_score = min(positives) if positives else 500

            ts = inv.created_at.timestamp() if inv.created_at else 0.0
            return (tier, tie_score, -ts)

        candidates.sort(key=_rank_invoice)
        invoices = candidates[:limit]
    else:
        invoices = query.order_by(desc(Invoice.created_at)).limit(limit).all()

    results = []
    for inv in invoices:
        ret_vouchers = [r.return_number for r in inv.returns] if inv.returns else []

        ex_ret_no = None
        ex_orig_bill = None
        if inv.discount_type == "RETURN_EXCHANGE" or (inv.notes and "Exchange for Return" in inv.notes):
            m_ret = re.search(r"Return\s+(RET-?[0-9\-]+)", inv.notes or "")
            if m_ret:
                ex_ret_no = m_ret.group(1)
            m_orig = re.search(r"Orig Bill:\s*([^)\s|]+)", inv.notes or "")
            if m_orig:
                ex_orig_bill = m_orig.group(1).strip()

        inv_dict = {c.name: getattr(inv, c.name) for c in inv.__table__.columns}
        inv_dict["items"] = inv.items
        inv_dict["payments"] = inv.payments
        inv_dict["return_vouchers"] = ret_vouchers
        inv_dict["exchange_return_number"] = ex_ret_no
        inv_dict["exchange_orig_bill_number"] = ex_orig_bill
        results.append(InvoiceOut(**inv_dict))

    return results

@router.put("/{invoice_id}/payment-mode")
def update_invoice_payment_mode(
    invoice_id: int,
    req: UpdatePaymentModeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Allows cashiers to switch payment tender (Cash <-> UPI <-> Card) if customer changes their mind."""
    invoice = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if invoice.is_cancelled:
        raise HTTPException(status_code=400, detail="Cannot change payment mode on cancelled bill")

    old_mode = invoice.payment_mode
    invoice.payment_mode = req.payment_mode
    if req.notes:
        invoice.notes = f"{invoice.notes or ''} | Changed mode: {old_mode} -> {req.payment_mode} ({req.notes})".strip()

    db.commit()
    db.refresh(invoice)
    log_action(db, user_id=current_user.id, action_type="UPDATE_PAYMENT_MODE", entity="INVOICE", entity_id=str(invoice.id), details={"old": str(old_mode), "new": str(req.payment_mode)})
    return {"message": f"Payment mode for {invoice.bill_number} updated to {req.payment_mode}", "payment_mode": invoice.payment_mode}

@router.patch("/{invoice_id}/adjust-settlement")
def adjust_invoice_settlement(
    invoice_id: int,
    req: AdjustSettlementRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Records a post-print bargain concession, short settlement, or late customer details update."""
    invoice = db.query(Invoice).options(joinedload(Invoice.payments)).filter(Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if invoice.is_cancelled:
        raise HTTPException(status_code=400, detail="Cannot adjust a cancelled bill")
    if invoice.is_held:
        raise HTTPException(status_code=400, detail="Cannot adjust a held bill")

    old_total = round(float(invoice.grand_total or 0.0), 2)
    new_total = round(float(req.settled_amount or 0.0), 2)
    if new_total < 0:
        raise HTTPException(status_code=400, detail="Settled amount cannot be negative")
    if new_total > old_total:
        raise HTTPException(status_code=400, detail=f"Settled amount (₹{new_total:.2f}) cannot exceed billed total (₹{old_total:.2f})")

    concession = round(old_total - new_total, 2)
    old_due = round(float(invoice.due_amount or 0.0), 2)
    old_customer_id = invoice.customer_id

    if req.payment_mode is not None:
        invoice.payment_mode = req.payment_mode

    invoice.discount_amount = round(float(invoice.discount_amount or 0.0) + concession, 2)
    invoice.grand_total = new_total
    invoice.paid_amount = new_total
    invoice.change_amount = 0.0
    invoice.due_amount = 0.0
    invoice.payment_status = PaymentStatus.PAID

    # Reconcile Payment tender rows so Cash/UPI drawer totals stay exact
    existing_payments = list(invoice.payments or [])
    if len(existing_payments) == 1:
        existing_payments[0].amount = new_total
        if req.payment_mode is not None:
            existing_payments[0].payment_mode = req.payment_mode
    elif len(existing_payments) > 1:
        if req.payment_mode is not None and req.payment_mode != PaymentMode.SPLIT:
            for p_row in existing_payments:
                db.delete(p_row)
            if new_total > 0:
                db.add(Payment(invoice_id=invoice.id, payment_mode=req.payment_mode, amount=new_total))
        else:
            rem = concession
            cash_rows = [p_row for p_row in existing_payments if p_row.payment_mode == PaymentMode.CASH]
            other_rows = [p_row for p_row in existing_payments if p_row.payment_mode != PaymentMode.CASH]
            for p_row in cash_rows + other_rows:
                if rem <= 0:
                    break
                ded = min(float(p_row.amount or 0.0), rem)
                p_row.amount = round(float(p_row.amount or 0.0) - ded, 2)
                rem = round(rem - ded, 2)
    elif new_total > 0:
        db.add(Payment(invoice_id=invoice.id, payment_mode=invoice.payment_mode, amount=new_total))

    # Optional Customer Name / Mobile Number linking or update
    customer_updated = False
    if req.customer_name is not None or req.customer_phone is not None:
        clean_name = req.customer_name.strip() if (req.customer_name and req.customer_name.strip()) else None
        clean_phone = req.customer_phone.strip() if (req.customer_phone and req.customer_phone.strip()) else None

        if clean_name != invoice.customer_name or clean_phone != invoice.customer_phone:
            customer_updated = True

        target_customer = None
        if clean_phone:
            target_customer = db.query(Customer).filter(Customer.phone == clean_phone).first()
            if not target_customer:
                target_customer = Customer(
                    name=clean_name or "Customer",
                    phone=clean_phone,
                    city="Dhule",
                    created_at=datetime.utcnow(),
                    last_visit_at=datetime.utcnow()
                )
                db.add(target_customer)
                db.flush()
            else:
                if clean_name and (not target_customer.name or target_customer.name == "Customer" or target_customer.name.startswith("Customer (")):
                    target_customer.name = clean_name
                target_customer.last_visit_at = datetime.utcnow()
                db.flush()
        elif invoice.customer_id:
            target_customer = db.query(Customer).filter(Customer.id == invoice.customer_id).first()
            if target_customer and clean_name:
                target_customer.name = clean_name

        if target_customer and target_customer.id != old_customer_id:
            if old_customer_id:
                prev_cust = db.query(Customer).filter(Customer.id == old_customer_id).first()
                if prev_cust:
                    prev_cust.total_spend = max(0.0, round(float(prev_cust.total_spend or 0.0) - old_total, 2))
                    if old_due > 0:
                        prev_cust.credit_balance = max(0.0, round(float(prev_cust.credit_balance or 0.0) - old_due, 2))
            target_customer.total_spend = round(float(target_customer.total_spend or 0.0) + new_total, 2)
            target_customer.visit_count = int(target_customer.visit_count or 0) + 1
            invoice.customer_id = target_customer.id
        elif target_customer:
            if concession > 0:
                target_customer.total_spend = max(0.0, round(float(target_customer.total_spend or 0.0) - concession, 2))
            if old_due > 0:
                target_customer.credit_balance = max(0.0, round(float(target_customer.credit_balance or 0.0) - old_due, 2))
                db.add(CustomerLedger(
                    customer_id=target_customer.id,
                    entry_type=CustomerLedgerType.ADJUSTMENT,
                    reference_no=invoice.bill_number,
                    debit_amount=old_due,
                    credit_amount=0.0,
                    balance_after=target_customer.credit_balance,
                    payment_mode=str(invoice.payment_mode.value if hasattr(invoice.payment_mode, 'value') else invoice.payment_mode),
                    notes=f"Post-bill settlement adjustment on {invoice.bill_number} (Paid ₹{new_total:.2f}, Concession ₹{concession:.2f})"
                ))

        invoice.customer_name = clean_name if clean_name is not None else (target_customer.name if target_customer else None)
        invoice.customer_phone = clean_phone if clean_phone is not None else (target_customer.phone if target_customer else None)
    elif invoice.customer_id:
        customer = db.query(Customer).filter(Customer.id == invoice.customer_id).first()
        if customer:
            if concession > 0:
                customer.total_spend = max(0.0, round(float(customer.total_spend or 0.0) - concession, 2))
            if old_due > 0:
                customer.credit_balance = max(0.0, round(float(customer.credit_balance or 0.0) - old_due, 2))
                db.add(CustomerLedger(
                    customer_id=customer.id,
                    entry_type=CustomerLedgerType.ADJUSTMENT,
                    reference_no=invoice.bill_number,
                    debit_amount=old_due,
                    credit_amount=0.0,
                    balance_after=customer.credit_balance,
                    payment_mode=str(invoice.payment_mode.value if hasattr(invoice.payment_mode, 'value') else invoice.payment_mode),
                    notes=f"Post-bill settlement adjustment on {invoice.bill_number} (Paid ₹{new_total:.2f}, Concession ₹{concession:.2f})"
                ))

    reason_txt = (req.reason or "").strip()
    if concession > 0:
        final_reason = reason_txt or "Counter bargain / rounding"
        audit_note = f"[Post-Bill Adjust: ₹{old_total:.2f} -> ₹{new_total:.2f} (-₹{concession:.2f}) | {final_reason}]"
        invoice.notes = f"{invoice.notes or ''} {audit_note}".strip()
    elif reason_txt and reason_txt.lower() != "customer bargain / counter concession":
        audit_note = f"[Bill Updated: {reason_txt}]"
        invoice.notes = f"{invoice.notes or ''} {audit_note}".strip()
    elif customer_updated:
        audit_note = f"[Customer Updated: {invoice.customer_name or 'Customer'}{f' ({invoice.customer_phone})' if invoice.customer_phone else ''}]"
        invoice.notes = f"{invoice.notes or ''} {audit_note}".strip()

    db.commit()
    db.refresh(invoice)
    log_action(
        db,
        user_id=current_user.id,
        action_type="POST_BILL_SETTLEMENT_ADJUST",
        entity="INVOICE",
        entity_id=str(invoice.id),
        details={
            "bill_number": invoice.bill_number,
            "old_total": old_total,
            "settled_amount": new_total,
            "concession": concession,
            "customer_name": invoice.customer_name,
            "customer_phone": invoice.customer_phone,
            "reason": reason_txt or "Counter bargain / update"
        }
    )
    trigger_instant_cloud_sync()
    return {
        "message": f"Bill {invoice.bill_number} updated cleanly (Paid ₹{new_total:.2f})",
        "id": invoice.id,
        "grand_total": invoice.grand_total,
        "paid_amount": invoice.paid_amount,
        "due_amount": invoice.due_amount,
        "discount_amount": invoice.discount_amount,
        "payment_mode": invoice.payment_mode.value if hasattr(invoice.payment_mode, 'value') else str(invoice.payment_mode),
        "payment_status": invoice.payment_status.value if hasattr(invoice.payment_status, 'value') else str(invoice.payment_status),
        "customer_id": invoice.customer_id,
        "customer_name": invoice.customer_name,
        "customer_phone": invoice.customer_phone,
        "notes": invoice.notes
    }

@router.post("/cancel/{invoice_id}")
def cancel_invoice(
    invoice_id: int,
    current_user: User = Depends(require_owner),
    db: Session = Depends(get_db)
):
    invoice = db.query(Invoice).options(joinedload(Invoice.items)).filter(Invoice.id == invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if invoice.is_cancelled:
        raise HTTPException(status_code=400, detail="Bill is already cancelled")

    for item in invoice.items:
        if item.product_id:
            prod = db.query(Product).filter(Product.id == item.product_id).first()
            if prod:
                prod.stock_quantity += item.quantity

    invoice.is_cancelled = True
    db.commit()
    log_action(db, user_id=current_user.id, action_type="CANCEL_BILL", entity="INVOICE", entity_id=str(invoice.id), details={"bill_number": invoice.bill_number})
    trigger_instant_cloud_sync()
    return {"message": f"Bill {invoice.bill_number} cancelled and items restocked."}

@router.get("/export-excel")
def export_invoices_excel(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    all_time: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Exports historical invoices to Excel (.xlsx) with full financial breakdown,
    supporting specific date ranges or high-speed streaming for all-time bills history.
    Includes bill categorization (REGULAR vs EXCHANGE), return linkages, return exchange credits,
    CGST/SGST tax breakdown, and items count.
    """
    import openpyxl
    import re
    from sqlalchemy import text

    params = {}
    where_clauses = ["i.is_held = FALSE"]

    if not all_time and start_date and end_date:
        try:
            from app.core.timezone import get_ist_day_bounds_in_utc
            s_date = datetime.strptime(start_date.strip(), "%Y-%m-%d").date()
            e_date = datetime.strptime(end_date.strip(), "%Y-%m-%d").date()
            s_dt, _ = get_ist_day_bounds_in_utc(s_date)
            _, e_dt = get_ist_day_bounds_in_utc(e_date)
            where_clauses.append("i.created_at >= :s_dt AND i.created_at <= :e_dt")
            params["s_dt"] = s_dt
            params["e_dt"] = e_dt
        except Exception:
            pass

    where_sql = " AND ".join(where_clauses)
    sql = text(f"""
        SELECT 
            i.bill_number,
            i.created_at,
            COALESCE(i.customer_name, 'Walk-in Customer') AS customer_name,
            COALESCE(i.customer_phone, '') AS customer_phone,
            i.subtotal,
            i.discount_amount,
            i.discount_type,
            i.tax_amount,
            COALESCE(i.cgst_amount, i.tax_amount / 2.0, 0.0) AS cgst_amount,
            COALESCE(i.sgst_amount, i.tax_amount / 2.0, 0.0) AS sgst_amount,
            i.grand_total,
            i.paid_amount,
            i.due_amount,
            i.payment_mode,
            i.payment_status,
            CASE WHEN i.is_cancelled THEN 'Yes' ELSE 'No' END AS is_cancelled,
            i.notes,
            (SELECT COALESCE(SUM(ii.quantity), 0) FROM invoice_items ii WHERE ii.invoice_id = i.id) AS total_qty,
            (SELECT string_agg(ro.return_number, ', ') FROM returns ro WHERE ro.invoice_id = i.id) AS return_vouchers
        FROM invoices i
        WHERE {where_sql}
        ORDER BY i.created_at DESC
    """)

    results = db.execute(sql, params).fetchall()

    wb = openpyxl.Workbook(write_only=True)
    ws = wb.create_sheet(title="Sales Invoices")

    headers = [
        "Bill Number", "Bill Type", "Has Returns (RTN)", "Linked Return Voucher",
        "Exchange Orig Bill", "Date & Time (IST)", "Customer Name", "Customer Mobile",
        "Total Qty (pcs)", "Subtotal (Rs.)", "Trade Discount (Rs.)", "Exchange Credit Applied (Rs.)",
        "CGST (Rs.)", "SGST (Rs.)", "Total GST (Rs.)", "Grand Total (Rs.)",
        "Paid Amount (Rs.)", "Due Amount (Rs.)", "Payment Mode", "Payment Status",
        "Is Cancelled", "Bill Notes"
    ]
    ws.append(headers)

    ist_offset = timedelta(hours=5, minutes=30)
    for r in results:
        ist_time = (r[1] + ist_offset) if r[1] else None
        date_str = ist_time.strftime("%d-%m-%Y %I:%M %p") if ist_time else ""

        is_exchange = (r[6] == "RETURN_EXCHANGE") or (r[16] and "Exchange for Return" in str(r[16]))
        bill_type = "EXCHANGE" if is_exchange else "REGULAR"

        ex_ret_no = ""
        ex_orig_bill = ""
        if is_exchange and r[16]:
            notes_str = str(r[16])
            m_ret = re.search(r"Return\s+(RET-?[0-9\-]+)", notes_str)
            if m_ret:
                ex_ret_no = m_ret.group(1)
            m_orig = re.search(r"Orig Bill:\s*([^)\s|]+)", notes_str)
            if m_orig:
                ex_orig_bill = m_orig.group(1).strip()

        has_returns = f"Yes ({r[18]})" if r[18] else "No"
        trade_discount = 0.0 if is_exchange else float(r[5] or 0.0)
        exchange_credit = float(r[5] or 0.0) if is_exchange else 0.0

        ws.append([
            r[0],                                       # Bill Number
            bill_type,                                  # Bill Type (REGULAR / EXCHANGE)
            has_returns,                                # Has Returns (RTN)
            ex_ret_no or (r[18] or ""),                 # Linked Return Voucher
            ex_orig_bill,                               # Exchange Orig Bill
            date_str,                                   # Date & Time (IST)
            r[2],                                       # Customer Name
            r[3],                                       # Customer Mobile
            int(r[17] or 0),                            # Total Qty (pcs)
            float(r[4] or 0.0),                         # Subtotal (Rs.)
            round(trade_discount, 2),                   # Trade Discount (Rs.)
            round(exchange_credit, 2),                  # Exchange Credit Applied (Rs.)
            round(float(r[8] or 0.0), 2),               # CGST (Rs.)
            round(float(r[9] or 0.0), 2),               # SGST (Rs.)
            round(float(r[7] or 0.0), 2),               # Total GST (Rs.)
            round(float(r[10] or 0.0), 2),              # Grand Total (Rs.)
            round(float(r[11] or 0.0), 2),              # Paid Amount (Rs.)
            round(float(r[12] or 0.0), 2),              # Due Amount (Rs.)
            str(r[13] or ""),                           # Payment Mode
            str(r[14] or ""),                           # Payment Status
            r[15],                                      # Is Cancelled
            str(r[16] or "")                            # Bill Notes
        ])

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    filename = f"DollyToys_Bills_{start_date or 'All'}_to_{end_date or 'Time'}.xlsx"
    return Response(
        content=output.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )
