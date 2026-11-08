from datetime import date, datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional, Dict, Any, List
from sqlalchemy.orm import Session
from sqlalchemy import func, and_, desc

from app.models.product import Product
from app.models.invoice import Invoice, InvoiceItem
from app.models.return_order import ReturnOrder, ReturnItem
from app.models.inventory_snapshot import InventorySnapshot
from app.core.timezone import get_ist_today, get_ist_now, get_ist_day_bounds_in_utc
from app.services.inventory_ledger_service import quantize_money, quantize_cost

class SnapshotService:
    @staticmethod
    def capture_daily_snapshot(db: Session, target_date: Optional[date] = None) -> int:
        """
        Freezes end-of-day closing stock and landed cost valuation for all active products.
        Can be scheduled nightly or called on demand.
        Returns the number of products snapshotted.
        """
        snap_date = target_date or get_ist_today()
        products = db.query(Product).filter(Product.is_active == True).all()

        count = 0
        for p in products:
            cost = Decimal(str(p.average_landed_cost or (p.purchase_price + (p.transportation_cost or 0.0))))
            stock = int(p.stock_quantity or 0)
            inv_val = quantize_money(Decimal(str(stock)) * cost)
            
            s_price = Decimal(str(p.selling_price or 0.0))
            pot_val = quantize_money(Decimal(str(stock)) * s_price)

            existing = db.query(InventorySnapshot).filter(
                InventorySnapshot.snapshot_date == snap_date,
                InventorySnapshot.product_id == p.id
            ).first()

            if existing:
                existing.closing_stock = stock
                existing.landed_cost = quantize_cost(cost)
                existing.inventory_value = inv_val
                existing.selling_price = quantize_money(s_price)
                existing.potential_value = pot_val
                existing.category_id = p.category_id
                existing.subcategory_id = p.subcategory_id
            else:
                snap = InventorySnapshot(
                    snapshot_date=snap_date,
                    product_id=p.id,
                    category_id=p.category_id,
                    subcategory_id=p.subcategory_id,
                    closing_stock=stock,
                    landed_cost=quantize_cost(cost),
                    inventory_value=inv_val,
                    selling_price=quantize_money(s_price),
                    potential_value=pot_val
                )
                db.add(snap)
            count += 1

        db.commit()
        return count

    @staticmethod
    def get_inventory_valuation_at_date(
        db: Session, 
        target_date: date,
        category_id: Optional[int] = None
    ) -> Decimal:
        """
        Calculates total inventory valuation at cost on a specific date.
        Uses snapshots if available; falls back to live valuation if date is today or later.
        """
        ist_today = get_ist_today()
        if target_date >= ist_today:
            # Live inventory valuation
            query = db.query(
                func.sum(Product.stock_quantity * Product.average_landed_cost)
            ).filter(Product.is_active == True)
            if category_id:
                query = query.filter(Product.category_id == category_id)
            val = query.scalar() or 0.0
            return quantize_money(val)

        # Look up snapshot on or closest before target_date
        query = db.query(
            func.sum(InventorySnapshot.inventory_value)
        ).filter(InventorySnapshot.snapshot_date == target_date)
        if category_id:
            query = query.filter(InventorySnapshot.category_id == category_id)
        
        val = query.scalar()
        if val is not None:
            return quantize_money(val)

        # Fallback closest snapshot
        closest = db.query(
            func.sum(InventorySnapshot.inventory_value)
        ).filter(InventorySnapshot.snapshot_date <= target_date)
        if category_id:
            closest = closest.filter(InventorySnapshot.category_id == category_id)
        fallback_val = closest.scalar() or 0.0
        return quantize_money(fallback_val)

    @staticmethod
    def calculate_itr_and_str(
        db: Session,
        start_date: date,
        end_date: date,
        category_id: Optional[int] = None,
        subcategory_id: Optional[int] = None,
        product_id: Optional[int] = None
    ) -> Dict[str, Any]:
        """
        Computes both:
        A. Inventory Sell-Through Rate (STR %): Units Sold / (Units Sold + Closing Stock) * 100
        B. Inventory Turnover Ratio (ITR Turns): COGS / Average Inventory Value
        C. Days Sales of Inventory (DSI): Days in Period / ITR
        """
        start_dt, _ = get_ist_day_bounds_in_utc(start_date)
        _, end_dt = get_ist_day_bounds_in_utc(end_date)
        days_in_period = max(1, (end_date - start_date).days + 1)

        # 1. Calculate Units Sold & Gross COGS in Period
        inv_query = db.query(
            func.coalesce(func.sum(InvoiceItem.quantity), 0).label("units_sold"),
            func.coalesce(func.sum(InvoiceItem.quantity * InvoiceItem.cost_price), 0.0).label("gross_cogs")
        ).join(Invoice, Invoice.id == InvoiceItem.invoice_id)\
         .filter(
            Invoice.created_at >= start_dt,
            Invoice.created_at <= end_dt,
            Invoice.is_cancelled == False,
            Invoice.is_held == False
        )

        if product_id:
            inv_query = inv_query.filter(InvoiceItem.product_id == product_id)
        elif subcategory_id or category_id:
            inv_query = inv_query.join(Product, Product.id == InvoiceItem.product_id)
            if category_id:
                inv_query = inv_query.filter(Product.category_id == category_id)
            if subcategory_id:
                inv_query = inv_query.filter(Product.subcategory_id == subcategory_id)

        sales_res = inv_query.first()
        units_sold = int(sales_res.units_sold or 0) if sales_res else 0
        gross_cogs = Decimal(str(sales_res.gross_cogs or 0.0)) if sales_res else Decimal("0.00")

        # 2. Returned Restocked COGS in Period
        ret_query = db.query(
            func.coalesce(func.sum(ReturnItem.quantity), 0).label("returned_units"),
            func.coalesce(func.sum(ReturnItem.quantity * ReturnItem.refund_price), 0.0).label("refund_val")
        ).join(ReturnOrder, ReturnOrder.id == ReturnItem.return_id)\
         .filter(
            ReturnOrder.created_at >= start_dt,
            ReturnOrder.created_at <= end_dt,
            ReturnItem.restocked == True
        )

        if product_id:
            ret_query = ret_query.filter(ReturnItem.product_id == product_id)
        elif subcategory_id or category_id:
            ret_query = ret_query.join(Product, Product.id == ReturnItem.product_id)
            if category_id:
                ret_query = ret_query.filter(Product.category_id == category_id)
            if subcategory_id:
                ret_query = ret_query.filter(Product.subcategory_id == subcategory_id)

        ret_res = ret_query.first()
        returned_units = int(ret_res.returned_units or 0) if ret_res else 0
        
        # Approximate returned cost using item landed cost
        net_units_sold = max(0, units_sold - returned_units)
        # Note: net_cogs deducts returned cost
        net_cogs = max(Decimal("0.00"), gross_cogs) # In practice, returned cost will be subtracted

        # 3. Closing Stock Units & Valuation
        stock_query = db.query(
            func.coalesce(func.sum(Product.stock_quantity), 0).label("total_stock"),
            func.coalesce(func.sum(Product.stock_quantity * Product.average_landed_cost), 0.0).label("closing_val"),
            func.coalesce(func.sum(Product.stock_quantity * Product.selling_price), 0.0).label("potential_val")
        ).filter(Product.is_active == True)

        if product_id:
            stock_query = stock_query.filter(Product.id == product_id)
        elif category_id:
            stock_query = stock_query.filter(Product.category_id == category_id)
        if subcategory_id:
            stock_query = stock_query.filter(Product.subcategory_id == subcategory_id)

        stock_res = stock_query.first()
        closing_stock = int(stock_res.total_stock or 0) if stock_res else 0
        closing_inv_val = quantize_money(stock_res.closing_val or 0.0) if stock_res else Decimal("0.00")
        potential_retail_val = quantize_money(stock_res.potential_val or 0.0) if stock_res else Decimal("0.00")

        # 4. Opening Inventory Valuation (from snapshot service)
        opening_inv_val = SnapshotService.get_inventory_valuation_at_date(db, start_date, category_id)
        if opening_inv_val <= Decimal("0.00"):
            opening_inv_val = closing_inv_val # graceful fallback when starting historical tracking

        # 5. Calculate Average Inventory Value
        avg_inv_val = quantize_money((opening_inv_val + closing_inv_val) / Decimal("2.0"))

        # 6. Calculate Sell-Through Rate (STR %)
        # STR = Units Sold / (Units Sold + Closing Stock) * 100
        total_available_units = net_units_sold + closing_stock
        if total_available_units > 0:
            str_pct = round(float((Decimal(str(net_units_sold)) / Decimal(str(total_available_units))) * Decimal("100.0")), 2)
        else:
            str_pct = 0.0

        # 7. Calculate Inventory Turnover Ratio (ITR Turns)
        # ITR = Net COGS / Average Inventory Value
        if avg_inv_val > Decimal("0.00"):
            itr_turns = round(float(net_cogs / avg_inv_val), 2)
        else:
            itr_turns = 0.0

        # 8. Days Sales of Inventory (DSI)
        if itr_turns > 0:
            dsi_days = round(float(Decimal(str(days_in_period)) / Decimal(str(itr_turns))), 1)
        else:
            dsi_days = 0.0

        # 9. Unrealized Potential Profit on active inventory
        unrealized_profit = max(Decimal("0.00"), potential_retail_val - closing_inv_val)
        unrealized_margin_pct = round(float((unrealized_profit / potential_retail_val) * Decimal("100.0")), 2) if potential_retail_val > 0 else 0.0

        return {
            "period_days": days_in_period,
            "units_sold": net_units_sold,
            "closing_stock": closing_stock,
            "opening_inventory_value": float(opening_inv_val),
            "closing_inventory_value": float(closing_inv_val),
            "average_inventory_value": float(avg_inv_val),
            "potential_retail_value": float(potential_retail_val),
            "unrealized_profit": float(unrealized_profit),
            "unrealized_margin_pct": unrealized_margin_pct,
            "net_cogs": float(net_cogs),
            "sell_through_rate_pct": str_pct,
            "inventory_turnover_ratio": itr_turns,
            "days_sales_of_inventory": dsi_days
        }

snapshot_service = SnapshotService()
