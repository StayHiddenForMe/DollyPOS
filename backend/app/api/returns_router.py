from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, joinedload
from sqlalchemy import desc
from typing import List, Optional
from datetime import datetime, timedelta
from pydantic import BaseModel

from app.core.database import get_db
from app.api.auth_router import get_current_user
from app.models.user import User
from app.models.product import Product
from app.services.barcode_service import find_product_by_any_barcode
from app.models.customer import Customer, CustomerLedger, CustomerLedgerType
from app.models.invoice import Invoice, InvoiceItem, Payment, PaymentMode, PaymentStatus
from app.models.return_order import ReturnOrder, ReturnItem, ReturnType
from app.schemas.return_schema import ReturnOrderCreate, ReturnOrderOut, ReturnItemOut, ExchangeItemOut, ReturnItemOut, ExchangeItemOut
from app.core.audit import log_action
from app.api.billing_router import generate_bill_number
from app.services.cloud_sync_service import trigger_instant_cloud_sync
from app.services.inventory_ledger_service import inventory_ledger_service

router = APIRouter(prefix="/returns", tags=["Returns & Exchanges Engine"])

class ExchangeItemPayload(BaseModel):
    product_id: int
    quantity: int = 1
    unit_price: float

class ExchangeProcessRequest(BaseModel):
    original_bill_number: Optional[str] = None
    invoice_id: Optional[int] = None
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    returned_items: List[dict]  # [{"product_id": 1, "item_name": "...", "barcode": "...", "quantity": 1, "refund_price": 799, "is_defective": false}]
    exchange_items: List[ExchangeItemPayload] = [] # New replacement items
    total_returned_value: float
    total_new_items_value: float
    net_difference: float  # >0: Collect from customer, <0: Refund to customer, 0: Even
    settlement_mode: str = "CASH"  # CASH, UPI, CREDIT_KHATA
    reason: Optional[str] = "Exchange / Return"

def generate_return_number(db: Session) -> str:
    from app.core.timezone import get_ist_now
    ist_now = get_ist_now()
    today_str = ist_now.strftime("%y%m%d")
    prefix = f"RET{today_str}"
    last_ret = db.query(ReturnOrder).filter(ReturnOrder.return_number.like(f"{prefix}%")).order_by(desc(ReturnOrder.id)).first()
    if last_ret and last_ret.return_number.startswith(prefix):
        suffix = last_ret.return_number[len(prefix):]
        seq = (int(suffix) + 1) if suffix.isdigit() else 1
    else:
        seq = 1
    candidate = f"{prefix}{seq:04d}"
    while db.query(ReturnOrder).filter(ReturnOrder.return_number == candidate).first():
        seq += 1
        candidate = f"{prefix}{seq:04d}"
    return candidate

@router.post("/process-exchange")
def process_exchange_order(
    req: ExchangeProcessRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Handles full Return & Exchange transaction:
    1. Records return voucher and restocks or marks defective returned items
    2. If new items chosen, deducts stock of new items and generates an exchange bill
    3. Handles cash collection / refund / store credit
    """
    if not req.returned_items and not req.exchange_items:
        raise HTTPException(status_code=400, detail="No return or exchange items provided")

    # 1. Create Return Record
    ret_number = generate_return_number(db)
    return_order = ReturnOrder(
        return_number=ret_number,
        invoice_id=req.invoice_id,
        cashier_id=current_user.id,
        total_refund_amount=req.total_returned_value,
        return_type=ReturnType.EXCHANGE if req.exchange_items else ReturnType.REFUND_CASH,
        reason=req.reason,
        created_at=datetime.utcnow()
    )
    db.add(return_order)
    db.flush()

    for item in req.returned_items:
        prod_id = item.get("product_id")
        if not prod_id and item.get("barcode"):
            p_match = find_product_by_any_barcode(db, item.get("barcode"), active_only=False)
            if p_match:
                prod_id = p_match.id
        qty = item.get("quantity", 1)
        is_def = item.get("is_defective", False)

        r_tax_pct = item.get("tax_percent", 0.0) or 0.0
        r_cgst_pct = item.get("cgst_percent", 0.0) or (r_tax_pct / 2.0 if r_tax_pct else 0.0)
        r_sgst_pct = item.get("sgst_percent", 0.0) or (r_tax_pct / 2.0 if r_tax_pct else 0.0)
        r_refund_price = item.get("refund_price", 0.0)
        r_tax_amt = item.get("tax_amount", 0.0) or round((r_refund_price * r_tax_pct / 100.0) * qty, 2)
        r_cgst_amt = item.get("cgst_amount", 0.0) or round((r_refund_price * r_cgst_pct / 100.0) * qty, 2)
        r_sgst_amt = item.get("sgst_amount", 0.0) or round((r_refund_price * r_sgst_pct / 100.0) * qty, 2)

        ret_item = ReturnItem(
            return_id=return_order.id,
            product_id=prod_id,
            item_name=item.get("item_name", "Returned Item"),
            barcode=item.get("barcode"),
            quantity=qty,
            refund_price=r_refund_price,
            tax_percent=r_tax_pct,
            tax_amount=r_tax_amt,
            cgst_percent=r_cgst_pct,
            cgst_amount=r_cgst_amt,
            sgst_percent=r_sgst_pct,
            sgst_amount=r_sgst_amt,
            is_defective=is_def,
            restocked=not is_def
        )
        db.add(ret_item)

        # Restock / Defective pool with audit ledger
        if prod_id:
            prod = db.query(Product).filter(Product.id == prod_id).first()
            if prod:
                # Find original cost from invoice if available
                cost_found = None
                if req.invoice_id:
                    orig_item = db.query(InvoiceItem).filter(
                        InvoiceItem.invoice_id == req.invoice_id,
                        (InvoiceItem.product_id == prod.id) | (InvoiceItem.barcode == prod.barcode)
                    ).first()
                    if orig_item and orig_item.cost_price is not None:
                        cost_found = orig_item.cost_price

                if is_def:
                    inventory_ledger_service.record_defective_return_quarantine(
                        db=db,
                        product=prod,
                        quantity=qty,
                        invoiced_cost=cost_found,
                        return_id=return_order.id,
                        return_number=ret_number,
                        reason=req.reason,
                        user_id=current_user.id
                    )
                else:
                    inventory_ledger_service.record_return_restock(
                        db=db,
                        product=prod,
                        quantity=qty,
                        invoiced_cost=cost_found,
                        return_id=return_order.id,
                        return_number=ret_number,
                        user_id=current_user.id
                    )

    # 2. If new replacement items chosen, generate Exchange Invoice
    new_bill_number = None
    total_exchange_tax = 0.0
    total_exchange_cgst = 0.0
    total_exchange_sgst = 0.0

    if req.exchange_items:
        new_bill_number = generate_bill_number(db)
        
        # 1. Pre-calculate items subtotal and tax
        total_items_subtotal = 0.0
        total_exchange_tax = 0.0
        total_exchange_cgst = 0.0
        total_exchange_sgst = 0.0
        items_to_create = []

        for ex_item in req.exchange_items:
            p = db.query(Product).filter(Product.id == ex_item.product_id).first()
            if p:
                cgst_pct = getattr(p, 'cgst_percent', 0.0) or (p.gst_percent / 2.0 if p.gst_percent else 0.0)
                sgst_pct = getattr(p, 'sgst_percent', 0.0) or (p.gst_percent / 2.0 if p.gst_percent else 0.0)
                tax_pct = getattr(p, 'gst_percent', 0.0) or (cgst_pct + sgst_pct)

                item_subtotal = round(ex_item.unit_price * ex_item.quantity, 2)
                cgst_amt = round((ex_item.unit_price * cgst_pct / 100.0) * ex_item.quantity, 2)
                sgst_amt = round((ex_item.unit_price * sgst_pct / 100.0) * ex_item.quantity, 2)
                tax_amt = round(cgst_amt + sgst_amt, 2)

                total_items_subtotal += item_subtotal
                total_exchange_cgst += cgst_amt
                total_exchange_sgst += sgst_amt
                total_exchange_tax += tax_amt

                items_to_create.append({
                    "product": p,
                    "quantity": ex_item.quantity,
                    "unit_price": ex_item.unit_price,
                    "item_subtotal": item_subtotal,
                    "tax_pct": tax_pct,
                    "tax_amt": tax_amt,
                    "cgst_pct": cgst_pct,
                    "cgst_amt": cgst_amt,
                    "sgst_pct": sgst_pct,
                    "sgst_amt": sgst_amt
                })

        total_new_gross = round(total_items_subtotal + total_exchange_tax, 2)
        return_credit_applied = round(min(total_new_gross, req.total_returned_value), 2)
        net_difference_calculated = round(total_new_gross - req.total_returned_value, 2)
        final_grand_total = max(0.0, net_difference_calculated)

        exchange_invoice = Invoice(
            bill_number=new_bill_number,
            customer_name=req.customer_name or "Walk-in Exchange",
            customer_phone=req.customer_phone or None,
            cashier_id=current_user.id,
            subtotal=round(total_items_subtotal, 2),
            discount_amount=return_credit_applied,  # Value of returned item applied as credit discount
            discount_type="RETURN_EXCHANGE",
            tax_amount=round(total_exchange_tax, 2),
            cgst_amount=round(total_exchange_cgst, 2),
            sgst_amount=round(total_exchange_sgst, 2),
            round_off=0.0,
            grand_total=final_grand_total,
            paid_amount=final_grand_total,
            change_amount=0.0,
            due_amount=0.0,
            payment_mode=PaymentMode.CASH if req.settlement_mode == "CASH" else PaymentMode.UPI,
            payment_status=PaymentStatus.PAID,
            notes=f"Exchange for Return {ret_number} (Orig Bill: {req.original_bill_number or 'N/A'})",
            created_at=datetime.utcnow()
        )
        db.add(exchange_invoice)
        db.flush()
        return_order.notes = f"Exchange Bill: {new_bill_number}"

        for itm in items_to_create:
            p = itm["product"]
            cost_snap, mov = inventory_ledger_service.record_sale_deduction(
                db=db,
                product=p,
                quantity=itm["quantity"],
                invoice_id=exchange_invoice.id,
                bill_number=exchange_invoice.bill_number,
                user_id=current_user.id
            )
            inv_item = InvoiceItem(
                invoice_id=exchange_invoice.id,
                product_id=p.id,
                item_name=p.name,
                barcode=p.barcode,
                size=p.size,
                color=p.color,
                quantity=itm["quantity"],
                unit_price=itm["unit_price"],
                cost_price=p.purchase_price,
                discount_amount=0.0,
                tax_percent=itm["tax_pct"],
                tax_amount=itm["tax_amt"],
                cgst_percent=itm["cgst_pct"],
                cgst_amount=itm["cgst_amt"],
                sgst_percent=itm["sgst_pct"],
                sgst_amount=itm["sgst_amt"],
                total_price=itm["item_subtotal"],
                is_unlisted=False
            )
            db.add(inv_item)

        if final_grand_total > 0:
            payment = Payment(
                invoice_id=exchange_invoice.id,
                payment_mode=exchange_invoice.payment_mode,
                amount=final_grand_total,
                created_at=datetime.utcnow()
            )
            db.add(payment)

    db.commit()
    db.refresh(return_order)

    log_action(db, user_id=current_user.id, action_type="EXCHANGE_PROCESSED", entity="RETURN", entity_id=str(return_order.id), details={"return_number": ret_number, "net_difference": req.net_difference})
    trigger_instant_cloud_sync()

    return {
        "success": True,
        "return_number": ret_number,
        "new_bill_number": new_bill_number,
        "net_difference": req.net_difference,
        "tax_amount": total_exchange_tax if req.exchange_items else 0.0,
        "cgst_amount": total_exchange_cgst if req.exchange_items else 0.0,
        "sgst_amount": total_exchange_sgst if req.exchange_items else 0.0,
        "action": "COLLECT_DIFFERENCE" if req.net_difference > 0 else ("REFUND_DIFFERENCE" if req.net_difference < 0 else "EVEN_EXCHANGE"),
        "message": "Return / Exchange completed and stock adjusted."
    }

@router.get("/history", response_model=List[ReturnOrderOut])
def get_return_history(limit: int = 50, db: Session = Depends(get_db)):
    return_orders = db.query(ReturnOrder).options(
        joinedload(ReturnOrder.items).joinedload(ReturnItem.product),
        joinedload(ReturnOrder.invoice),
        joinedload(ReturnOrder.customer)
    ).order_by(desc(ReturnOrder.created_at)).limit(limit).all()

    results = []
    for ret in return_orders:
        orig_bill = ret.invoice.bill_number if ret.invoice else None
        cust_name = ret.customer.name if ret.customer else (ret.invoice.customer_name if ret.invoice else "Walk-in Customer")
        cust_phone = ret.customer.phone if ret.customer else (ret.invoice.customer_phone if ret.invoice else None)

        new_bill = None
        ex_items = []
        tot_new_val = 0.0
        net_diff = -ret.total_refund_amount
        tax_amt = 0.0
        cgst_amt = 0.0
        sgst_amt = 0.0
        settle_mode = "CASH"

        if ret.return_type == ReturnType.EXCHANGE:
            ex_inv = db.query(Invoice).options(
                joinedload(Invoice.items)
            ).filter(
                Invoice.notes.like(f"%{ret.return_number}%")
            ).first()

            if ex_inv:
                new_bill = ex_inv.bill_number
                cust_name = ex_inv.customer_name or cust_name
                cust_phone = ex_inv.customer_phone or cust_phone
                tot_new_val = round(float(ex_inv.subtotal or 0.0) + float(ex_inv.tax_amount or 0.0), 2)
                net_diff = round(tot_new_val - float(ret.total_refund_amount), 2)
                tax_amt = float(ex_inv.tax_amount or 0.0)
                cgst_amt = float(ex_inv.cgst_amount or 0.0)
                sgst_amt = float(ex_inv.sgst_amount or 0.0)
                settle_mode = ex_inv.payment_mode.value if ex_inv.payment_mode else "CASH"

                for inv_item in ex_inv.items:
                    ex_items.append(ExchangeItemOut(
                        product_id=inv_item.product_id,
                        item_name=inv_item.item_name,
                        barcode=inv_item.barcode,
                        quantity=inv_item.quantity,
                        unit_price=float(inv_item.unit_price),
                        size=inv_item.size,
                        color=inv_item.color,
                        tax_percent=float(inv_item.tax_percent or 0.0),
                        tax_amount=float(inv_item.tax_amount or 0.0),
                        cgst_percent=float(inv_item.cgst_percent or 0.0),
                        cgst_amount=float(inv_item.cgst_amount or 0.0),
                        sgst_percent=float(inv_item.sgst_percent or 0.0),
                        sgst_amount=float(inv_item.sgst_amount or 0.0),
                        total_price=float(inv_item.total_price)
                    ))
        elif ret.return_type == ReturnType.REFUND_UPI:
            settle_mode = "UPI"
        else:
            settle_mode = "CASH"

        mapped_ret_items = []
        for r_item in ret.items:
            mapped_ret_items.append(ReturnItemOut(
                id=r_item.id,
                product_id=r_item.product_id,
                item_name=r_item.item_name,
                barcode=r_item.barcode,
                quantity=r_item.quantity,
                refund_price=r_item.refund_price,
                size=r_item.product.size if r_item.product else None,
                color=r_item.product.color if r_item.product else None,
                tax_percent=r_item.tax_percent,
                tax_amount=r_item.tax_amount,
                cgst_percent=r_item.cgst_percent,
                cgst_amount=r_item.cgst_amount,
                sgst_percent=r_item.sgst_percent,
                sgst_amount=r_item.sgst_amount,
                is_defective=r_item.is_defective,
                restocked=r_item.restocked
            ))

        results.append(ReturnOrderOut(
            id=ret.id,
            return_number=ret.return_number,
            invoice_id=ret.invoice_id,
            original_bill_number=orig_bill,
            new_bill_number=new_bill,
            customer_name=cust_name,
            customer_phone=cust_phone,
            customer_id=ret.customer_id,
            cashier_id=ret.cashier_id,
            total_refund_amount=ret.total_refund_amount,
            total_new_items_value=tot_new_val,
            net_difference=net_diff,
            tax_amount=tax_amt,
            cgst_amount=cgst_amt,
            sgst_amount=sgst_amt,
            settlement_mode=settle_mode,
            return_type=ret.return_type,
            reason=ret.reason,
            notes=ret.notes,
            created_at=ret.created_at,
            items=mapped_ret_items,
            exchange_items=ex_items
        ))

    return results
