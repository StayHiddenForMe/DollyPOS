from decimal import Decimal, ROUND_HALF_UP
from typing import Optional, List, Dict, Any
from sqlalchemy.orm import Session
from datetime import datetime

from app.models.product import Product
from app.models.inventory_movement import InventoryMovement, MovementType
from app.core.audit import log_action

def quantize_money(amount: Any) -> Decimal:
    """Rounds to 2 decimal places for currency fields."""
    if amount is None:
        return Decimal("0.00")
    return Decimal(str(amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

def quantize_cost(amount: Any) -> Decimal:
    """Rounds to 4 decimal places for unit costs to prevent penny drift."""
    if amount is None:
        return Decimal("0.0000")
    return Decimal(str(amount)).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)

class InventoryLedgerService:
    @staticmethod
    def allocate_shipping_charges(
        items: List[Dict[str, Any]], 
        total_shipping: float | Decimal
    ) -> List[Dict[str, Any]]:
        """
        Value-proportional freight allocation across purchase items:
        Item Freight Share = Total Freight * (Item Subtotal / Total Goods Subtotal)
        Unit Freight = Item Freight Share / Item Quantity
        Unit Landed Cost = Unit Cost Price + Unit Freight
        """
        shipping_dec = quantize_money(total_shipping)
        if not items:
            return []
        
        # Calculate total goods subtotal
        goods_subtotal = Decimal("0.00")
        for itm in items:
            qty = Decimal(str(itm.get("quantity", 1)))
            c_price = Decimal(str(itm.get("cost_price", 0.0)))
            goods_subtotal += (qty * c_price)

        allocated_results = []
        if goods_subtotal <= 0 or shipping_dec <= 0:
            for itm in items:
                allocated_results.append({
                    "allocated_freight_per_unit": Decimal("0.0000"),
                    "landed_cost_per_unit": quantize_cost(itm.get("cost_price", 0.0)),
                    "total_allocated_freight": Decimal("0.00")
                })
            return allocated_results

        accumulated_freight = Decimal("0.00")
        for i, itm in enumerate(items):
            qty = Decimal(str(itm.get("quantity", 1)))
            c_price = Decimal(str(itm.get("cost_price", 0.0)))
            line_subtotal = qty * c_price
            
            # Value-proportional share
            if i == len(items) - 1:
                # Last item absorbs any fractional remainder to reconcile total shipping to the penny
                line_freight = shipping_dec - accumulated_freight
            else:
                line_freight = quantize_money(shipping_dec * (line_subtotal / goods_subtotal))
                accumulated_freight += line_freight

            unit_freight = quantize_cost(line_freight / qty) if qty > 0 else Decimal("0.0000")
            landed_cost = quantize_cost(c_price + unit_freight)

            allocated_results.append({
                "allocated_freight_per_unit": unit_freight,
                "landed_cost_per_unit": landed_cost,
                "total_allocated_freight": line_freight
            })

        return allocated_results

    @staticmethod
    def record_purchase_inward(
        db: Session,
        product: Product,
        quantity: int,
        unit_cost_price: float | Decimal,
        allocated_freight: float | Decimal,
        purchase_id: Optional[int] = None,
        purchase_number: Optional[str] = None,
        user_id: Optional[int] = None
    ) -> InventoryMovement:
        """
        Receives goods from a Purchase Order:
        1. Computes unit landed cost (cost_price + allocated_freight).
        2. Updates product.average_landed_cost using Moving AVCO with negative-stock guard.
        3. Updates product.stock_quantity.
        4. Writes an immutable audit row into inventory_movements.
        """
        qty = int(quantity)
        inward_unit_cost = quantize_cost(Decimal(str(unit_cost_price)) + Decimal(str(allocated_freight)))
        inward_val = Decimal(str(qty)) * inward_unit_cost

        current_qty = int(product.stock_quantity or 0)
        current_avco = Decimal(str(product.average_landed_cost or (product.purchase_price + (product.transportation_cost or 0.0))))

        # Safe Negative-Stock Guard:
        # If current stock is zero or negative, incoming cost sets the clean new baseline AVCO.
        if current_qty <= 0:
            new_avco = inward_unit_cost
        else:
            current_val = Decimal(str(current_qty)) * current_avco
            total_qty = Decimal(str(current_qty + qty))
            new_avco = quantize_cost((current_val + inward_val) / total_qty)

        new_stock = current_qty + qty
        product.stock_quantity = new_stock
        product.average_landed_cost = new_avco
        product.purchase_price = float(unit_cost_price)
        product.transportation_cost = float(allocated_freight)
        product.last_purchased_at = datetime.utcnow()

        movement = InventoryMovement(
            product_id=product.id,
            movement_type=MovementType.PURCHASE_INWARD,
            reference_type="PURCHASE",
            reference_id=purchase_id,
            reference_number=purchase_number,
            quantity_change=qty,
            balance_after=new_stock,
            unit_cost=inward_unit_cost,
            total_cost=quantize_money(inward_val),
            reason=f"Inward PO Receipt ({purchase_number or 'N/A'})",
            user_id=user_id
        )
        db.add(movement)
        return movement

    @staticmethod
    def record_sale_deduction(
        db: Session,
        product: Product,
        quantity: int,
        invoice_id: Optional[int] = None,
        bill_number: Optional[str] = None,
        user_id: Optional[int] = None
    ) -> tuple[Decimal, InventoryMovement]:
        """
        Deducts stock when an invoice is finalized:
        1. Snapshots current product.average_landed_cost.
        2. Deducts product.stock_quantity.
        3. Writes immutable row into inventory_movements.
        Returns: (cost_price_snapshot, movement)
        """
        qty = int(quantity)
        cost_snapshot = quantize_cost(product.average_landed_cost or (product.purchase_price + (product.transportation_cost or 0.0)))
        new_stock = (product.stock_quantity or 0) - qty
        product.stock_quantity = new_stock
        product.last_sold_at = datetime.utcnow()

        movement = InventoryMovement(
            product_id=product.id,
            movement_type=MovementType.SALE_DEDUCTION,
            reference_type="INVOICE",
            reference_id=invoice_id,
            reference_number=bill_number,
            quantity_change=-qty,
            balance_after=new_stock,
            unit_cost=cost_snapshot,
            total_cost=quantize_money(Decimal(str(qty)) * cost_snapshot),
            reason=f"POS Sale Invoice ({bill_number or 'N/A'})",
            user_id=user_id
        )
        db.add(movement)
        return cost_snapshot, movement

    @staticmethod
    def record_return_restock(
        db: Session,
        product: Product,
        quantity: int,
        invoiced_cost: Optional[float | Decimal] = None,
        return_id: Optional[int] = None,
        return_number: Optional[str] = None,
        user_id: Optional[int] = None
    ) -> InventoryMovement:
        """
        Restocks a saleable returned item back into active inventory:
        1. Uses invoiced landed cost from original sale (or current AVCO).
        2. Increments stock_quantity.
        3. Writes RETURN_RESTOCK movement.
        """
        qty = int(quantity)
        cost = quantize_cost(invoiced_cost if invoiced_cost is not None else (product.average_landed_cost or (product.purchase_price + (product.transportation_cost or 0.0))))
        new_stock = (product.stock_quantity or 0) + qty
        product.stock_quantity = new_stock

        movement = InventoryMovement(
            product_id=product.id,
            movement_type=MovementType.RETURN_RESTOCK,
            reference_type="RETURN",
            reference_id=return_id,
            reference_number=return_number,
            quantity_change=qty,
            balance_after=new_stock,
            unit_cost=cost,
            total_cost=quantize_money(Decimal(str(qty)) * cost),
            reason=f"Customer Return Restock ({return_number or 'N/A'})",
            user_id=user_id
        )
        db.add(movement)
        return movement

    @staticmethod
    def record_defective_return_quarantine(
        db: Session,
        product: Product,
        quantity: int,
        invoiced_cost: Optional[float | Decimal] = None,
        return_id: Optional[int] = None,
        return_number: Optional[str] = None,
        reason: Optional[str] = None,
        user_id: Optional[int] = None
    ) -> InventoryMovement:
        """
        Handles defective customer returns:
        1. Increments product.damaged_quantity (does NOT add to active sellable stock).
        2. Writes DAMAGE_WRITEOFF movement noting quarantine.
        """
        qty = int(quantity)
        cost = quantize_cost(invoiced_cost if invoiced_cost is not None else (product.average_landed_cost or (product.purchase_price + (product.transportation_cost or 0.0))))
        product.damaged_quantity = (product.damaged_quantity or 0) + qty

        movement = InventoryMovement(
            product_id=product.id,
            movement_type=MovementType.DAMAGE_WRITEOFF,
            reference_type="RETURN",
            reference_id=return_id,
            reference_number=return_number,
            quantity_change=0, # Active stock is unchanged
            balance_after=product.stock_quantity or 0,
            unit_cost=cost,
            total_cost=quantize_money(Decimal(str(qty)) * cost),
            reason=f"Defective Customer Return Quarantine ({reason or 'Damaged Item'})",
            notes=f"Added {qty} units to damaged stock pool from Return {return_number or 'N/A'}",
            user_id=user_id
        )
        db.add(movement)
        return movement

    @staticmethod
    def record_in_store_damage_writeoff(
        db: Session,
        product: Product,
        quantity: int,
        reason: Optional[str] = None,
        user_id: Optional[int] = None
    ) -> InventoryMovement:
        """
        Records in-store shelf damage or breakage:
        1. Decrements product.stock_quantity.
        2. Increments product.damaged_quantity.
        3. Writes DAMAGE_WRITEOFF movement for PnL loss recognition.
        """
        qty = int(quantity)
        cost = quantize_cost(product.average_landed_cost or (product.purchase_price + (product.transportation_cost or 0.0)))
        new_stock = (product.stock_quantity or 0) - qty
        product.stock_quantity = new_stock
        product.damaged_quantity = (product.damaged_quantity or 0) + qty

        movement = InventoryMovement(
            product_id=product.id,
            movement_type=MovementType.DAMAGE_WRITEOFF,
            reference_type="MANUAL",
            quantity_change=-qty,
            balance_after=new_stock,
            unit_cost=cost,
            total_cost=quantize_money(Decimal(str(qty)) * cost),
            reason=reason or "In-Store Shelf Damage Write-Off",
            user_id=user_id
        )
        db.add(movement)
        return movement

    @staticmethod
    def record_manual_stock_adjustment(
        db: Session,
        product: Product,
        new_stock_quantity: int,
        reason: Optional[str] = None,
        user_id: Optional[int] = None
    ) -> InventoryMovement:
        """
        Records physical audit cycle count corrections:
        1. Calculates delta (+ or -).
        2. Updates product.stock_quantity.
        3. Writes MANUAL_CORRECTION movement.
        """
        old_stock = int(product.stock_quantity or 0)
        target_stock = int(new_stock_quantity)
        delta = target_stock - old_stock
        cost = quantize_cost(product.average_landed_cost or (product.purchase_price + (product.transportation_cost or 0.0)))

        product.stock_quantity = target_stock

        movement = InventoryMovement(
            product_id=product.id,
            movement_type=MovementType.MANUAL_CORRECTION,
            reference_type="MANUAL",
            quantity_change=delta,
            balance_after=target_stock,
            unit_cost=cost,
            total_cost=quantize_money(Decimal(str(abs(delta))) * cost),
            reason=reason or f"Physical Stock Audit Adjustment ({old_stock} -> {target_stock})",
            user_id=user_id
        )
        db.add(movement)
        return movement

inventory_ledger_service = InventoryLedgerService()
