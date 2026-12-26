import os
import sys
import tempfile
import time
import traceback

BOOT_LOG = os.path.join(tempfile.gettempdir(), "dollypos_boot.log")
def log_main(msg):
    try:
        with open(BOOT_LOG, "a", encoding="utf-8") as f:
            f.write(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] [MAIN] {msg}\n")
            f.flush()
    except Exception:
        pass

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
import uvicorn

from sqlalchemy import text
from app.config import settings
from app.core.database import engine, Base, SessionLocal
from app.api import api_router
from app.models.user import User, UserRole
from app.models.settings import StoreSettings
from app.models.category import Category, Subcategory
from app.core.security import get_password_hash


def seed_initial_data():
    """Ensures database has default Owner account, store settings, starter categories, and all required columns."""
    log_main("seed_initial_data() entered")
    db = SessionLocal()
    try:
        log_main("Creating all tables via Base.metadata.create_all...")
        Base.metadata.create_all(bind=engine)
        log_main("Tables created or verified.")

        # 2. Run auto-migrations for newly added columns across tables
        migration_statements = [
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS footer_font_size VARCHAR(20) DEFAULT '10px'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS is_footer_bold BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS power_footer_text VARCHAR(255) DEFAULT 'Software powered by Dolly POS© | Since 2002'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS power_footer_font_size VARCHAR(20) DEFAULT '9px'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS is_power_footer_bold BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS show_upi_qr_on_bill BOOLEAN DEFAULT TRUE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS terms_and_conditions TEXT DEFAULT '1. Goods once sold can be exchanged within 7 days with original tag and bill intact.\n2. No cash refund.'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS show_terms_on_bill BOOLEAN DEFAULT TRUE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS whatsapp_bill_template TEXT",
            "UPDATE users SET full_name = 'Somesh Bang' WHERE username = 'admin'",
            "CREATE TABLE IF NOT EXISTS procurement_notes (id INTEGER PRIMARY KEY, item_name VARCHAR(255) NOT NULL, quantity INTEGER DEFAULT 1, description TEXT, vendor_name VARCHAR(255), estimated_price FLOAT DEFAULT 0.0, priority VARCHAR(50) DEFAULT 'NORMAL', status VARCHAR(50) DEFAULT 'PENDING', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS instagram_handle VARCHAR(100) DEFAULT '@dollytoys_dhule'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS show_instagram_on_bill BOOLEAN DEFAULT TRUE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS facebook_handle VARCHAR(150)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS show_facebook_on_bill BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS threads_handle VARCHAR(100)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS show_threads_on_bill BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS website_url VARCHAR(150)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS show_website_on_bill BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS custom_social_label VARCHAR(50)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS custom_social_handle VARCHAR(150)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS show_custom_social_on_bill BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS custom_social_label2 VARCHAR(50)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS custom_social_handle2 VARCHAR(150)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS show_custom_social_on_bill2 BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS custom_social_label3 VARCHAR(50)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS custom_social_handle3 VARCHAR(150)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS show_custom_social_on_bill3 BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS custom_social_label4 VARCHAR(50)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS custom_social_handle4 VARCHAR(150)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS show_custom_social_on_bill4 BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS custom_social_label5 VARCHAR(50)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS custom_social_handle5 VARCHAR(150)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS show_custom_social_on_bill5 BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS auto_backup BOOLEAN DEFAULT TRUE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS backup_frequency VARCHAR(50) DEFAULT 'MONTHLY'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS backup_path VARCHAR(255) DEFAULT 'C:\\DollyPos_Backups'",
            "ALTER TABLE products ADD COLUMN IF NOT EXISTS vendor_code VARCHAR(50)",
            "ALTER TABLE products ADD COLUMN IF NOT EXISTS season VARCHAR(50)",
            "ALTER TABLE products ADD COLUMN IF NOT EXISTS damaged_quantity INTEGER DEFAULT 0",
            "ALTER TABLE products ADD COLUMN IF NOT EXISTS transportation_cost FLOAT DEFAULT 0.0",
            "CREATE INDEX IF NOT EXISTS idx_products_barcode ON products (barcode);",
            "CREATE INDEX IF NOT EXISTS idx_products_speed_dial ON products (speed_dial_code);",
            "CREATE INDEX IF NOT EXISTS idx_products_name ON products (name);",
            "CREATE INDEX IF NOT EXISTS idx_products_sku ON products (sku);",
            "CREATE INDEX IF NOT EXISTS idx_products_active ON products (is_active);",
            "CREATE INDEX IF NOT EXISTS idx_products_last_sold ON products (last_sold_at);",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS opening_date VARCHAR(50) DEFAULT '2002-01-01';",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS bill_prefix VARCHAR(20) DEFAULT 'DLY';",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_enabled_1 BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_name_1 VARCHAR(100) DEFAULT 'Online / MDR Surcharge'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_condition_1 VARCHAR(50) DEFAULT 'GREATER_THAN'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_threshold_1 FLOAT DEFAULT 2000.0",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_type_1 VARCHAR(20) DEFAULT 'PERCENT'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_value_1 FLOAT DEFAULT 0.04",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_payment_mode_1 VARCHAR(50) DEFAULT 'ONLINE'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_enabled_2 BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_name_2 VARCHAR(100) DEFAULT 'Fixed Convenience Fee'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_condition_2 VARCHAR(50) DEFAULT 'ALWAYS'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_threshold_2 FLOAT DEFAULT 0.0",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_type_2 VARCHAR(20) DEFAULT 'FLAT'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_value_2 FLOAT DEFAULT 10.0",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_payment_mode_2 VARCHAR(50) DEFAULT 'ALL'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_enabled_3 BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_name_3 VARCHAR(100) DEFAULT 'Packaging / Handling Charge'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_condition_3 VARCHAR(50) DEFAULT 'ALWAYS'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_threshold_3 FLOAT DEFAULT 0.0",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_type_3 VARCHAR(20) DEFAULT 'FLAT'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_value_3 FLOAT DEFAULT 5.0",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_payment_mode_3 VARCHAR(50) DEFAULT 'ALL'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_enabled_4 BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_name_4 VARCHAR(100) DEFAULT 'Special Processing Fee'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_condition_4 VARCHAR(50) DEFAULT 'GREATER_EQUAL'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_threshold_4 FLOAT DEFAULT 1000.0",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_type_4 VARCHAR(20) DEFAULT 'PERCENT'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_value_4 FLOAT DEFAULT 1.0",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_payment_mode_4 VARCHAR(50) DEFAULT 'ALL'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_enabled_5 BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_name_5 VARCHAR(100) DEFAULT 'Custom Service Surcharge'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_condition_5 VARCHAR(50) DEFAULT 'ALWAYS'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_threshold_5 FLOAT DEFAULT 0.0",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_type_5 VARCHAR(20) DEFAULT 'FLAT'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_value_5 FLOAT DEFAULT 0.0",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS extra_charge_payment_mode_5 VARCHAR(50) DEFAULT 'ALL'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS custom_festival_items TEXT",
            "ALTER TABLE invoices ADD COLUMN IF NOT EXISTS extra_charges_amount FLOAT DEFAULT 0.0",
            "ALTER TABLE invoices ADD COLUMN IF NOT EXISTS extra_charges_breakdown TEXT",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS google_drive_connected BOOLEAN DEFAULT FALSE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS google_drive_email VARCHAR(150)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS google_drive_folder_id VARCHAR(100)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS google_drive_refresh_token TEXT",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS google_drive_access_token TEXT",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS google_drive_token_expires_at TIMESTAMP",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS google_client_id VARCHAR(255)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS google_client_secret VARCHAR(255)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS backup_destination VARCHAR(50) DEFAULT 'BOTH'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS backup_on_app_close BOOLEAN DEFAULT TRUE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS backup_retention_days INTEGER DEFAULT 30",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS last_cloud_backup_at TIMESTAMP",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS backup_filename_prefix VARCHAR(100) DEFAULT 'DollyToys'",
            "ALTER TABLE purchase_items DROP CONSTRAINT IF EXISTS purchase_items_product_id_fkey, ADD CONSTRAINT purchase_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE;",
            "ALTER TABLE purchases DROP CONSTRAINT IF EXISTS purchases_vendor_id_fkey, ADD CONSTRAINT purchases_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE;",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS store_id VARCHAR(50)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS store_token VARCHAR(30)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS store_secret VARCHAR(100)",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS cloud_sync_enabled BOOLEAN DEFAULT TRUE",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS cloud_hub_url VARCHAR(255) DEFAULT 'https://dollypos-hub.onrender.com'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS last_cloud_sync_at TIMESTAMP",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS cloud_sync_status VARCHAR(50) DEFAULT 'IDLE'",
            "ALTER TABLE store_settings ADD COLUMN IF NOT EXISTS cloud_sync_error TEXT",
            "ALTER TABLE vendors ADD COLUMN IF NOT EXISTS vendor_upi_id VARCHAR(100)",
            "ALTER TABLE vendors ADD COLUMN IF NOT EXISTS outstanding_due FLOAT DEFAULT 0.0",
            "CREATE INDEX IF NOT EXISTS idx_payments_invoice_id ON payments (invoice_id)",
            "ALTER TABLE products ADD COLUMN IF NOT EXISTS cgst_percent FLOAT DEFAULT 0.0",
            "ALTER TABLE products ADD COLUMN IF NOT EXISTS sgst_percent FLOAT DEFAULT 0.0",
            "ALTER TABLE invoices ADD COLUMN IF NOT EXISTS cgst_amount FLOAT DEFAULT 0.0",
            "ALTER TABLE invoices ADD COLUMN IF NOT EXISTS sgst_amount FLOAT DEFAULT 0.0",
            "ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS cgst_percent FLOAT DEFAULT 0.0",
            "ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS cgst_amount FLOAT DEFAULT 0.0",
            "ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS sgst_percent FLOAT DEFAULT 0.0",
            "ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS sgst_amount FLOAT DEFAULT 0.0",
            "ALTER TABLE return_items ADD COLUMN IF NOT EXISTS tax_percent FLOAT DEFAULT 0.0",
            "ALTER TABLE return_items ADD COLUMN IF NOT EXISTS tax_amount FLOAT DEFAULT 0.0",
            "ALTER TABLE return_items ADD COLUMN IF NOT EXISTS cgst_percent FLOAT DEFAULT 0.0",
            "ALTER TABLE return_items ADD COLUMN IF NOT EXISTS cgst_amount FLOAT DEFAULT 0.0",
            "ALTER TABLE return_items ADD COLUMN IF NOT EXISTS sgst_percent FLOAT DEFAULT 0.0",
            "ALTER TABLE return_items ADD COLUMN IF NOT EXISTS sgst_amount FLOAT DEFAULT 0.0",
            "ALTER TABLE products ADD COLUMN IF NOT EXISTS average_landed_cost NUMERIC(14, 4) DEFAULT 0.0",
            "ALTER TABLE products ADD COLUMN IF NOT EXISTS margin_percent FLOAT DEFAULT 0.0",
            "ALTER TABLE products ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP",
            "ALTER TABLE vendors ADD COLUMN IF NOT EXISTS opening_due FLOAT DEFAULT 0.0",
            "ALTER TABLE invoices ADD COLUMN IF NOT EXISTS round_off FLOAT DEFAULT 0.0",
            "ALTER TABLE invoices ADD COLUMN IF NOT EXISTS is_gift_receipt BOOLEAN DEFAULT FALSE",
            "ALTER TABLE invoices ADD COLUMN IF NOT EXISTS exchange_return_number VARCHAR(50)",
            "ALTER TABLE invoices ADD COLUMN IF NOT EXISTS exchange_orig_bill_number VARCHAR(50)",
            "UPDATE products SET average_landed_cost = (purchase_price + COALESCE(transportation_cost, 0.0)) WHERE average_landed_cost IS NULL OR average_landed_cost = 0;",
            "UPDATE products SET cgst_percent = ROUND((gst_percent / 2.0)::numeric, 2), sgst_percent = ROUND((gst_percent / 2.0)::numeric, 2) WHERE gst_percent > 0 AND (cgst_percent IS NULL OR cgst_percent = 0);",
            "CREATE EXTENSION IF NOT EXISTS pg_trgm;",
            "CREATE INDEX IF NOT EXISTS idx_products_name_trgm ON products USING gin (name gin_trgm_ops);",
            "CREATE INDEX IF NOT EXISTS idx_products_barcode_trgm ON products USING gin (barcode gin_trgm_ops);",
            "CREATE INDEX IF NOT EXISTS idx_products_sku_trgm ON products USING gin (sku gin_trgm_ops);",
            "CREATE TABLE IF NOT EXISTS mobile_print_queue (id SERIAL PRIMARY KEY, product_id INTEGER, product_name VARCHAR(200) NOT NULL, barcode VARCHAR(100) NOT NULL, size VARCHAR(50), color VARCHAR(50), fabric VARCHAR(100), mrp FLOAT DEFAULT 0.0 NOT NULL, selling_price FLOAT DEFAULT 0.0 NOT NULL, copies INTEGER DEFAULT 1 NOT NULL, source VARCHAR(20) DEFAULT 'MOBILE' NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);",
            "ALTER TABLE lost_demand_logs ADD COLUMN IF NOT EXISTS source VARCHAR(20) DEFAULT 'DESKTOP';",
            "UPDATE products SET season = 'All Season' WHERE LOWER(TRIM(season)) = 'all-season';",
            "CREATE TABLE IF NOT EXISTS product_barcodes (id SERIAL PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, barcode VARCHAR(50) NOT NULL UNIQUE, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);",
            "CREATE INDEX IF NOT EXISTS idx_product_barcodes_product_id ON product_barcodes (product_id);",
            "CREATE INDEX IF NOT EXISTS idx_product_barcodes_barcode ON product_barcodes (barcode);",
            "CREATE TABLE IF NOT EXISTS private_profit_notes (id SERIAL PRIMARY KEY, note_date VARCHAR(20) NOT NULL, title VARCHAR(200) NOT NULL, period_label VARCHAR(120), net_profit FLOAT DEFAULT 0.0 NOT NULL, percentage FLOAT DEFAULT 0.0 NOT NULL, amount FLOAT DEFAULT 0.0 NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);",
        ]
        log_main(f"Executing {len(migration_statements)} migration statements...")
        for stmt in migration_statements:
            try:
                db.execute(text(stmt))
                db.commit()
            except Exception:
                db.rollback()
        log_main("Migration statements completed.")

        # 3. Check and seed Store Settings
        store_settings = db.query(StoreSettings).first()
        if not store_settings:
            store_settings = StoreSettings(
                shop_name="Dolly Toys and Kids Wear",
                tag_line="Exclusive Kids Wear & Quality Toys",
                address="Agra Road, Near Mahatma Gandhi Statue, Dhule",
                mobile="7972558842",
                upi_id="7972558842@upi",
                bill_header="Tax Invoice / Retail Bill",
                bill_footer="Thank you for shopping at Dolly Toys! No exchange on Sundays.",
                thermal_width="80mm",
                barcode_label_size="50x25mm",
                theme_mode="light"
            )
            db.add(store_settings)
            db.commit()
            db.refresh(store_settings)

        # 3b. Ensure unique Store Token & Identity for Multi-Store Cloud Sync
        import uuid
        import secrets
        changed = False
        if not getattr(store_settings, 'store_id', None):
            store_settings.store_id = str(uuid.uuid4())
            changed = True
        if not getattr(store_settings, 'store_token', None):
            random_part = secrets.token_hex(3).upper()
            store_settings.store_token = f"DLY-STR1-{random_part}"
            changed = True
        if not getattr(store_settings, 'store_secret', None):
            store_settings.store_secret = secrets.token_urlsafe(32)
            changed = True
        if changed:
            db.commit()

        # 3. Check and seed Owner User
        owner_user = db.query(User).filter(User.username == "admin").first()
        if not owner_user:
            owner_user = User(
                username="admin",
                password_hash=get_password_hash("somesh123"),
                full_name="Somesh Bang",
                role=UserRole.OWNER,
                is_active=True
            )
            db.add(owner_user)

        # 4. Check and seed Staff User
        staff_user = db.query(User).filter(User.username == "staff").first()
        if not staff_user:
            staff_user = User(
                username="staff",
                password_hash=get_password_hash("staff123"),
                full_name="Counter Staff",
                role=UserRole.STAFF,
                is_active=True
            )
            db.add(staff_user)

        # 5. Starter categories if empty
        cat_count = db.query(Category).count()
        if cat_count == 0:
            starter_categories = [
                ("Toys & Games", ["Board Games", "Battery Toys", "Soft Toys", "Educational Toys", "Die-Cast Cars"]),
                ("Boys Wear", ["T-Shirts", "Shirts", "Jeans", "Shorts", "Ethnic Wear", "Party Wear Suit"]),
                ("Girls Wear", ["Frocks & Dresses", "Tops & Tees", "Skirts", "Leggings", "Lehenga Choli", "Gowns"]),
                ("Infants & Babies", ["Rompers", "Baby Suits", "Bibs & Mittens", "Swaddles", "Rattles"]),
                ("Kids Footwear", ["Casual Shoes", "Sandals", "Crocs / Clogs", "LED Light Shoes", "Booties"]),
                ("Accessories", ["School Bags", "Water Bottles", "Hair Accessories", "Socks & Caps", "Sunglasses"])
            ]
            for cat_name, subcats in starter_categories:
                cat = Category(name=cat_name)
                db.add(cat)
                db.flush()
                for sub_name in subcats:
                    sub = Subcategory(category_id=cat.id, name=sub_name)
                    db.add(sub)

        db.commit()
        log_main("seed_initial_data() finished successfully.")
    except Exception as e:
        log_main(f"Database bootstrap warning: {e}\n{traceback.format_exc()}")
        db.rollback()
    finally:
        db.close()

@asynccontextmanager
async def lifespan(app: FastAPI):
    log_main("lifespan started")
    # Startup bootstrap
    seed_initial_data()
    log_main("seed_initial_data completed")
    # Automatic check & sync of offline SQLite bills into PostgreSQL
    try:
        from app.services.offline_sync_service import offline_sync_service
        sync_db = SessionLocal()
        try:
            sync_res = offline_sync_service.sync_offline_sqlite_to_postgres(sync_db)
            if sync_res.get("invoices_synced", 0) > 0:
                print(f"[OfflineSync] {sync_res.get('message')}")
        finally:
            sync_db.close()
    except Exception as e:
        print(f"[OfflineSync Warning] Startup offline sync check: {e}")

    # Launch silent background Cloud Sync worker in a dedicated thread (every 3 minutes, non-blocking)
    import asyncio
    import threading

    _sync_lock = threading.Lock()

    def run_background_cloud_sync():
        if not _sync_lock.acquire(blocking=False):
            return  # Previous sync still processing, skip
        try:
            from app.services.cloud_sync_service import cloud_sync_service
            bg_db = SessionLocal()
            try:
                cloud_sync_service.sync_to_cloud(bg_db, force=False)
            finally:
                bg_db.close()
        except Exception:
            pass
        finally:
            _sync_lock.release()

    async def periodic_cloud_sync():
        await asyncio.sleep(5)
        # 1. Initial startup sync to fetch cloud state
        try:
            await asyncio.to_thread(run_background_cloud_sync)
        except Exception:
            pass

        from app.services.cloud_sync_service import check_cloud_has_pending
        seconds_elapsed = 0
        while True:
            await asyncio.sleep(60)
            seconds_elapsed += 60

            has_pending = False
            try:
                has_pending = await asyncio.to_thread(check_cloud_has_pending)
            except Exception:
                has_pending = False

            if has_pending or seconds_elapsed >= 180:
                try:
                    await asyncio.to_thread(run_background_cloud_sync)
                except Exception:
                    pass
                seconds_elapsed = 0

    sync_task = asyncio.create_task(periodic_cloud_sync())
    log_main("lifespan ready, yielding to server...")
    yield
    log_main("lifespan shutdown triggered")
    sync_task.cancel()

from starlette.middleware.gzip import GZipMiddleware

app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    lifespan=lifespan
)

# Enable high-speed gzip compression for JSON payloads > 1KB
app.add_middleware(GZipMiddleware, minimum_size=1000)

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount API routes
app.include_router(api_router, prefix=settings.API_V1_STR)

@app.middleware("http")
async def track_mobile_lan_activity(request: Request, call_next):
    path = request.url.path or ""
    if path.startswith(f"{settings.API_V1_STR}/mobile"):
        client_ip = request.client.host if request.client else ""
        has_mobile_hdr = bool(request.headers.get("x-store-token"))
        if (client_ip and client_ip not in ("127.0.0.1", "::1", "localhost")) or has_mobile_hdr:
            try:
                from app.api.mobile_router import record_mobile_lan_ping
                record_mobile_lan_ping(client_ip or "lan-device", path)
            except Exception:
                pass
    return await call_next(request)

@app.get("/health")
def health_check():
    db_type = "PostgreSQL Live" if "postgresql" in str(engine.url) else "Local SQLite Engine Live"
    mobile_link = None
    try:
        from app.api.mobile_router import get_mobile_link_health
        mobile_link = get_mobile_link_health()
    except Exception:
        mobile_link = None
    return {
        "status": "online",
        "service": "Dolly POS Core API",
        "shop": "Dolly Toys and Kids Wear",
        "location": "Dhule",
        "database": db_type,
        "mobile_link": mobile_link,
    }

@app.get(f"{settings.API_V1_STR}/health")
def api_v1_health():
    return health_check()

@app.post(f"{settings.API_V1_STR}/system/heartbeat")
def client_heartbeat_ping():
    return {"status": "alive"}

import os
import sys
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

# Setup frontend static dist directory (supports frozen exe and dev environment)
if getattr(sys, "frozen", False):
    base_dir = getattr(sys, "_MEIPASS", os.path.dirname(sys.executable))
    frontend_dist_dir = os.path.join(base_dir, "frontend", "dist")
    if not os.path.exists(frontend_dist_dir):
        frontend_dist_dir = os.path.join(os.path.dirname(sys.executable), "_internal", "frontend", "dist")
    if not os.path.exists(frontend_dist_dir):
        frontend_dist_dir = os.path.join(os.path.dirname(sys.executable), "frontend", "dist")
else:
    frontend_dist_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "dist"))

if os.path.exists(frontend_dist_dir):
    assets_dir = os.path.join(frontend_dist_dir, "assets")
    if os.path.exists(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path.startswith("api") or full_path == "health" or full_path.startswith("docs") or full_path.startswith("openapi.json"):
            return None
        file_path = os.path.join(frontend_dist_dir, full_path)
        if os.path.exists(file_path) and os.path.isfile(file_path):
            return FileResponse(file_path)
        return FileResponse(os.path.join(frontend_dist_dir, "index.html"))

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run("app.main:app", host="0.0.0.0", port=port, reload=True)
