"""
Database Migration Script for Dolly POS v2 Business Intelligence & Inventory Costing Engine.
Target: dollytoys_v2_sandbox (PostgreSQL localhost:5432)
Strictly Isolated: Never affects dollytoyskidswear (v1 production).
"""
import sys
from decimal import Decimal
from sqlalchemy import text, inspect
from app.core.database import engine, SessionLocal, Base
from app.models import Product, PurchaseItem, InventoryMovement, MovementType, InventorySnapshot

def run_migration():
    print("=" * 60)
    print("STARTING DOLLY POS v2 BI SCHEMA MIGRATION")
    print(f"Target Database Engine: {engine.url}")
    print("=" * 60)

    # 1. Inspect existing columns
    inspector = inspect(engine)
    product_cols = [c["name"] for c in inspector.get_columns("products")]
    purchase_item_cols = [c["name"] for c in inspector.get_columns("purchase_items")]

    with engine.begin() as conn:
        # A. products.transportation_cost
        if "transportation_cost" not in product_cols:
            print("Adding 'transportation_cost' to 'products' table...")
            conn.execute(text("ALTER TABLE products ADD COLUMN transportation_cost FLOAT NOT NULL DEFAULT 0.0;"))
            if "extra_charges" in product_cols:
                print("Copying existing 'extra_charges' into 'transportation_cost'...")
                conn.execute(text("UPDATE products SET transportation_cost = COALESCE(extra_charges, 0.0);"))
        else:
            print("'transportation_cost' already exists on 'products'.")

        # B. products.average_landed_cost
        if "average_landed_cost" not in product_cols:
            print("Adding 'average_landed_cost' to 'products' table...")
            conn.execute(text("ALTER TABLE products ADD COLUMN average_landed_cost NUMERIC(14, 4) NOT NULL DEFAULT 0.0000;"))
            print("Populating initial average_landed_cost from (purchase_price + transportation_cost)...")
            conn.execute(text("UPDATE products SET average_landed_cost = ROUND(CAST((purchase_price + COALESCE(transportation_cost, 0.0)) AS NUMERIC), 4);"))
        else:
            print("'average_landed_cost' already exists on 'products'.")

        # B. purchase_items.allocated_freight
        if "allocated_freight" not in purchase_item_cols:
            print("Adding 'allocated_freight' to 'purchase_items' table...")
            conn.execute(text("ALTER TABLE purchase_items ADD COLUMN allocated_freight NUMERIC(14, 4) NOT NULL DEFAULT 0.0000;"))
        else:
            print("'allocated_freight' already exists on 'purchase_items'.")

        # C. purchase_items.landed_cost
        if "landed_cost" not in purchase_item_cols:
            print("Adding 'landed_cost' to 'purchase_items' table...")
            conn.execute(text("ALTER TABLE purchase_items ADD COLUMN landed_cost NUMERIC(14, 4) NOT NULL DEFAULT 0.0000;"))
            conn.execute(text("UPDATE purchase_items SET landed_cost = ROUND(CAST(cost_price AS NUMERIC), 4);"))
        else:
            print("'landed_cost' already exists on 'purchase_items'.")

    # 2. Create tables inventory_movements & inventory_snapshots
    print("Creating new tables: 'inventory_movements' and 'inventory_snapshots'...")
    Base.metadata.create_all(bind=engine)
    print("Tables verified/created successfully.")

    # 3. Baseline Ledger Initialization: Create opening baseline movement for products with existing stock
    db = SessionLocal()
    try:
        existing_movements_count = db.query(InventoryMovement).count()
        if existing_movements_count == 0:
            print("Populating initial baseline movements in 'inventory_movements' for products with active stock...")
            products = db.query(Product).filter(Product.is_active == True, Product.stock_quantity > 0).all()
            for p in products:
                cost = Decimal(str(p.average_landed_cost or (p.purchase_price + (p.transportation_cost or 0.0))))
                total_val = Decimal(str(p.stock_quantity)) * cost
                movement = InventoryMovement(
                    product_id=p.id,
                    movement_type=MovementType.MANUAL_CORRECTION,
                    reference_type="BASELINE_SETUP",
                    reference_number="INITIAL_CATALOG",
                    quantity_change=p.stock_quantity,
                    balance_after=p.stock_quantity,
                    unit_cost=cost,
                    total_cost=total_val,
                    reason="Initial stock baseline on v2 BI module setup",
                    notes="Baseline inventory opening balance",
                    created_at=p.created_at
                )
                db.add(movement)
            db.commit()
            print(f"Created baseline movement records for {len(products)} products.")
        else:
            print(f"'inventory_movements' already has {existing_movements_count} records. Skipping baseline seed.")
    finally:
        db.close()

    print("=" * 60)
    print("MIGRATION COMPLETED SUCCESSFULLY WITH ZERO ERRORS.")
    print("=" * 60)

if __name__ == "__main__":
    run_migration()
