# Dolly POS — Retail Management, Cloud Hub & Mobile Companion

> **High-Speed Desktop POS, Business Intelligence, Accounting & Wireless Mobile Companion System**  
> **Desktop Release:** `v3.0.1` • **Mobile Companion:** `v1.0.3` (Expo SDK 58) • **Location:** Dolly Toys & Kids Wear, Dhule

---

## 1. System Overview & Hybrid Architecture

Dolly POS is a full-stack retail operations platform built for high-volume garment and toy stores. It combines an **offline-first PostgreSQL Windows desktop application** (`http://127.0.0.1:8000`), an **Expo React Native Android/iOS Companion App**, a **24/7 Cloud Hub Relay**, and **Google Drive Cloud Disaster Recovery**.

```mermaid
flowchart LR
    POS["Windows Desktop POS<br/>FastAPI + React SPA (:8000)<br/>Named Mutex + App Mode UI"]
    PG[("PostgreSQL 16<br/>dollytoyskidswear")]
    PRN["Thermal Receipt (80/58mm)<br/>& TSPL 1-Up/2-Up Barcode"]
    GDRIVE["Google Drive Cloud<br/>OAuth 2.0 Backups"]
    HUB["24/7 Cloud Hub Relay<br/>cloud_hub/main.py (Render)"]
    MOB["Mobile Companion App<br/>Expo SDK 58 (v1.0.3)"]

    POS <--> PG
    POS --> PRN
    POS <--> GDRIVE
    POS <-->|"Store Token (DLY-STR1-...)<br/>4G / 5G Remote Sync"| HUB
    MOB <-->|"Shop Wi-Fi LAN (:8000)<br/>10-33ms Direct Sync"| POS
    MOB <-->|"Outside Shop<br/>Remote Cloud Relay"| HUB
```

---

## 2. Technology Stack & Pinned Versions

| Layer | Technology | Version | Purpose |
| :--- | :--- | :--- | :--- |
| **Backend Runtime** | Python (x64) | `3.12+` / `3.14` | Desktop launcher (`desktop_app.py`), FastAPI API & background workers |
| **API Framework** | FastAPI | `0.141.1` | High-throughput REST API (`187` OpenAPI endpoints) & SPA static host |
| **Database Engine** | PostgreSQL (x64) + `pg_trgm` | `16.x` | ACID transactions, GIN trigram fuzzy search, MVCC multi-terminal safety |
| **ORM / Driver** | SQLAlchemy / `psycopg2-binary` | `2.0.52` / `2.9.12` | Pooled database engine (`pool_size=20`, `max_overflow=10`) |
| **Desktop Frontend** | React + TypeScript + Vite | `18.2.0` / `5.2.2` / `5.1.6` | Counter POS UI, BI dashboards & printable studios |
| **UI & State** | Tailwind CSS / Zustand / React Query | `3.4.1` / `4.5.2` / `5.28.9` | Responsive dark/light UI, instant billing cart & cached queries |
| **Mobile App** | React Native + Expo SDK | `0.88.2` / `~58.1.3` | Android/iOS Companion App (`React 19.3.0`, `TypeScript ~6.0.3`) |
| **Mobile Native APIs** | `expo-camera`, `expo-print`, `expo-sharing`, `xlsx` | SDK `58` | Live barcode & UPI QR scanning, PDF/Excel reports, AsyncStorage cache |
| **Cloud Hub Relay** | FastAPI (`cloud_hub/main.py`) | `1.0.0` | Multi-store remote relay (`https://dollypos-hub.onrender.com`) |
| **Packaging & Exports** | PyInstaller / ReportLab / Pandas / OpenPyXL | `6.22.2` / `5.0.1` / `3.0.5` / `3.1.5` | Standalone `.exe` + Windows setup wizard, PDFs & formatted `.xlsx` |

---

## 3. Core System Capabilities

### A. High-Speed Counter POS & Billing (`BillingPage.tsx`, `billing_router.py`)
* **Instant Barcode & Speed Dial Checkout:** Sub-10ms barcode lookup, interactive Speed Dials (`F2`), typo-tolerant `pg_trgm` fuzzy product search, and keyboard-first `Tab` / `Enter` checkout flow.
* **Bunch Quantity Multiplier:** Type `6*` or `12*` before scanning or searching (e.g., `6*L1`) to add wholesale bunches in 1 step, plus 1-tap `3`, `6`, `9`, `12` quantity pills on any cart row.
* **Custom / Unlisted Item (`F3`):** Bill ad-hoc items with optional buying cost capture so P&L COGS stays accurate.
* **Multi-Mode & Split Settlements:** Supports **Cash (`F9`)**, **UPI QR (`F8`)**, **Split (`F10`)**, and **Credit Khata**, plus **Hold / Park Bill (`F5`)** for multitasking at the counter.
* **Thermal Printing & Dynamic UPI QR:** Direct 58mm/80mm receipts with itemized CGST & SGST breakdown, automatically suppressing the UPI QR code on non-UPI (Cash/Khata) receipts.
* **Compact Bills & Exact Precision:** 13-character thermal-friendly bill/return numbers (`DLY2612150001`, `RET2612150001`) with exact 2-decimal paise precision (no forced rounding distortion).
* **Post-Bill Settlement & Customer Linking (`BillsPage.tsx`):** Reconcile post-bill bargains (adjusting trade discount, net revenue, cash/UPI drawer, and Khata) and attach or edit Customer Name/Mobile after billing.

### B. Smart Inventory, Moving AVCO & Barcode Studio (`InventoryPage.tsx`, `BarcodePage.tsx`, `inventory_router.py`, `inventory_ledger_service.py`)
* **12-Digit Smart Barcodes (`890 + YYMMDD + SSS`):** Auto-generated EAN-style daily sequence partitioned safely between **Desktop (`001–500`)** and **Mobile (`501–999`)** to eliminate cross-device collisions.
* **Set Breakdown / Multi-Size Variant Builder (`ProductFormModal.tsx`):** Generate multi-size & color garment bunches with per-variant Speed Dials (live duplicate checking), expanded color swatches, custom GST splits, and persistent field locks (Category, Vendor, Transport, Sizes, Short Codes like `H/S`, `F/S`, `C/S`, `R/N`, `FNY`, `BTN`, `COL`, `HD`, `SKM`, `TP`).
* **Docked / Persistent Add Product Form:** Switching tabs mid-entry (`Alt+B`) pauses and docks open Add Product drafts cleanly without losing typed fields or print queues.
* **Split Live Inventory & Smart Price-Change Guard:** Side-by-side price-aware similar-stock lookup with Quick Restock (`POST /api/v1/inventory/{id}/restock`). Changing Selling Price during restock triggers a 1-click guard to either **Save as New Barcode Batch** (automatically muting old batch low-stock alerts while keeping old shelf tags 100% billable) or **Update Existing & Re-Tag**.
* **Moving Average Landed Cost (AVCO):** Immutable `inventory_movements` and `inventory_snapshots` ledger recalculating weighted landed cost `(purchase_price + allocated_freight)` on every purchase, quick restock, sale, and return.
* **1-Up & 2-Up Barcode Printing + Mobile Print Queue:** Vector Code128 SVG & TSPL label printing (`50x25mm` 1-Up and `100x50mm` 2-Up), displaying live stock, style short codes, and Speed Dials, plus a dedicated **Mobile Print Queue** tab (`mobile_print_queue`) to batch-print stickers queued from the phone app.
* **Soft-Delete Archive & Product ID Card:** Click any item row or billed line item to inspect a full Product ID Card; recover accidentally deleted items via the 1-click Deleted Products Restore modal.

### C. Business Intelligence, Indian Financial Accounting & Reports (`DashboardPage.tsx`, `SmartAdvisorPage.tsx`, `ReportsPage.tsx`, `accounting_service.py`, `bi_router.py`)
* **Indian Financial Year Engine (`01 Apr – 31 Mar`):** Automated opening/closing balance lifecycle and 1-click **31st March Year-End Closing Wizard**.
* **Executive Balance Sheet & 3-Tier Cash Flow:** Real-time double-entry position (`Assets = Liabilities + Owner's Equity`) alongside Operating, Investing, and Financing cash flows, Fixed Store Assets & Depreciation, and Owner Capital/Drawings ledgers.
* **Business Intelligence Matrix:** Department & subcategory performance showing live Revenue, Gross Profit, Stock Hold Value (AVCO), Sell-Through Rate (`STR %`), Inventory Turnover Ratio (`ITR`), Days Sales of Inventory (`DSI`), and multi-filter Catalog Drill-Down (Sleeves, Styles, naturally sorted Sizes) with live aggregate `<tfoot>` totals.
* **All Reports Central Hub & Exports:** 8 automated Excel/PDF reports covering Sales Invoices (with negative return voucher rows for true `SUM()` Net Sales), GST GSTR-1, Category Sales, Customer Khata, Procurement & OPEX, Cash Drawer, Inventory Ageing & Dead Stock, Inventory Valuation PDF/Excel, and `50/30` Margin Balancing.

### D. Buying & Demand Planner, Returns, Vendors, Customers & WhatsApp
* **Buying & Demand Planner (`ProcurementPlannerPage.tsx`):** Top-priority low-stock buying sheet with 1-click Dismiss/Restore alerts, Quick Restock with Moving AVCO, Buying Notes checklist, and Customer Lost Demand tracker (`lost_demand_logs` bridged 2-way with Mobile).
* **Returns & Damaged Stock (`ReturnsPage.tsx`, `DefectiveStockPage.tsx`):** Full return/exchange processing (`REFUND_CASH`, `REFUND_UPI`, `EXCHANGE`) with GST reversals, restockable vs damaged quarantine routing, and fast paginated damaged inventory recovery.
* **Vendors & Customers (`VendorPage.tsx`, `CustomerPage.tsx`):** Wholesale vendor accounts, purchase inward receipts, vendor UPI/bank profiles, customer Khata Udhar ledgers, and birthday alerts.
* **WhatsApp Marketing (`WhatsAppMarketingPage.tsx`):** Digital receipt sharing, Khata Udhar payment reminders, bulk festive campaigns, and birthday greetings.

---

## 4. Mobile Companion App (`mobile/`, v1.0.3) & Cloud Hub (`cloud_hub/`)

The **Dolly POS Companion** app (`com.dollytoys.poscompanion`, Expo SDK `58`, Android/iOS) gives the store owner full real-time visibility and stock management both inside the shop and remotely:

### Hybrid Dual-Transport Networking (`ConnectionContext.tsx`, `services/api.ts`)
1. **Wi-Fi Direct (LAN Mode — Inside Shop):**
   * Talks directly to the laptop backend on `http://<LAPTOP_IP>:8000` (`10–33ms` latency, `0` bytes cloud usage, automatic `20s` refresh).
   * Supports 1-tap pairing via QR code or pairing key (`DLY-192-168-X-X-8000`), plus built-in **Wi-Fi Check** diagnostics in `SettingsScreen.tsx`.
2. **24/7 Cloud Hub Mode (`https://dollypos-hub.onrender.com` — Outside Shop on 4G/5G):**
   * Pairs cleanly via unique Store Access Token (`DLY-STR1-XXXXXX`).
   * The laptop POS pushes multi-period snapshots (`TODAY`, `YESTERDAY`, `WEEK`, `MONTH`, `YEAR`), inventory catalog, Khata balances, vendor ledgers, reports, and notification feeds every `60–180s` (or instantly on mutations), while pulling mobile-created products, vendors, vendor payments, demands, and print-queue stickers (`has-pending` lightweight check).
   * Automatically handles full catalog re-sync recovery (`needs_full_sync`).
3. **Live Header & Settings Telemetry:** Shows active transport (`Wi-Fi Direct (LAN)` vs `Mobile Network / Cloud Hub`), POS online status, exact Last Sync timestamp, and **Multi-Store Switcher** (`StoreSwitcherModal.tsx`).

### Mobile Screens & Capabilities (`mobile/src/screens/`)
| Screen | Capabilities |
| :--- | :--- |
| **`OverviewScreen.tsx`** | Live today/period KPIs, Hourly Velocity bar, Payment Split bar (Cash/UPI/Credit), Expenses & Net Profit. |
| **`InventoryScreen.tsx`** | Full searchable catalog sorted newly-added-first, low-stock badges, **Add/Edit Product Studio** (`ProductFormModal.tsx` with Categories/Subcategories, Style Short Codes, Multi-Size Set Breakdown, Speed Dial validation, Moving AVCO Quick Restock, partitioned `501–999` daily `890` barcodes), **Camera Barcode Scanner** (`BarcodeScannerModal.tsx`), and **1-Tap Queue to Desktop Barcode Studio**. |
| **`VendorsScreen.tsx`** | Supplier list, total dues, 2-way ledger entries (`Amount`, `Date`, `Mode`), **Camera UPI QR Code Scanner** to save & launch GPay/PhonePe/Paytm directly, and editable optional bank/UPI fields. |
| **`KhataScreen.tsx`** | Customer Udhar balances, searchable ledger history, and mobile payment/reminder workflows. |
| **`DemandLogScreen.tsx`** | Customer Lost Demand register synced 2-way with Desktop (`MOBILE`/`DESKTOP` source icons, read-only status badges synced on Desktop updates/deletions). |
| **`ReportsScreen.tsx`** | Date-range picker (`DatePickerModal.tsx`), Sales/P&L/Tax summaries, plus native **PDF (`expo-print`)** and **Excel (`xlsx` + `expo-sharing`)** exports. |
| **`SettingsScreen.tsx`** | Transport diagnostics (`Wi-Fi Direct` vs `Cloud Hub`), Store Token pairing, Wi-Fi Check test, Dark/Light theme switcher, and Multi-Store manager. |
| **`LoginScreen.tsx`** | Store Token + JWT login gate with responsive keyboard-safe layout. |

---

## 5. Disaster Recovery, Backups & Windows Desktop Reliability

* **Google Drive Cloud + Local Backups (`backup_service.py`, `google_drive_service.py`):**
  * Supports `BOTH`, `GOOGLE_DRIVE_ONLY`, and `LOCAL_ONLY` destinations with configurable filename prefixes, automated **Daily / Weekly / Monthly** schedules, retention auto-purging, and 1-click full JSON restore (topological foreign-key ordering).
  * **Safe Exit Prompt (`AppCloseBackupModal.tsx`):** Pressing `Ctrl+Q` or clicking Power/Close triggers local snapshot + Cloud Hub sync + Google Drive upload before closing Chrome & backend cleanly.
* **Emergency Offline SQLite Sync (`offline_sync_service.py`):** Automatically detects and reconciles any offline `dollypos_local.db` bills, payments, stock adjustments, and expenses back into PostgreSQL once connected.
* **Crash-Proof Windows Launcher (`desktop_app.py`):**
  * Protected by an OS-level **Windows Named Mutex** (`Local\DollyPOS_SingleInstance_AppMutex`) right at startup so double-clicking the desktop shortcut twice focuses the existing app window instead of causing port `8000` collisions (`WinError 10048`).
  * Runs permanently on `0.0.0.0:8000` with a dedicated Chrome/Edge `--app=http://127.0.0.1:8000` profile (`%TEMP%\DollyPOS_BrowserProfile`) and startup boot diagnostics in `%TEMP%\dollypos_boot.log`.

---

## 6. Global Keyboard Shortcuts (`GlobalShortcutsHandler.tsx`)

| Shortcut | Action |
| :--- | :--- |
| `Alt + B` / `I` / `L` / `R` | Jump to **Billing**, **Inventory**, **Bills & Invoices**, or **Return & Exchange** |
| `Alt + P` / `D` / `K` / `E` / `M` / `S` | Jump to **Buying Planner**, **Dashboard**, **Customers/Khata**, **Expenses**, **Reports**, or **Settings** |
| `Alt + N` / `Alt + T` | Smart Quick Add on current page / Pin or Unpin left sidebar |
| `Shift + C` / `Shift + M` | Jump directly to **Settings → Categories** or **Settings → Mobile Connect** |
| `/` or `F1` | Focus active page or billing barcode search bar |
| `F2` / `F3` / `F5` | Speed Dials drawer / Unlisted Item (`+COGS`) / Hold Bill |
| `F8` / `F9` / `F10` | Pay via **UPI QR** / **Cash** / **Split** (or Buying Notes in Planner) |
| `6*` / `12*` | Bunch multiplier prefix before scan/search |
| `Shift + ?` / `Ctrl + Q` | Toggle Shortcuts Cheat Sheet / Safe Exit & Backup Modal |

---

## 7. Project Directory Structure

```text
Antigravity DollyPos/
├── README.md                          # Master Technical & Operational Documentation
├── CHANGELOG.md                       # Release changelog
├── LICENSE                            # MIT License
├── Allow_Shop_Wifi_Access.bat         # Opens Firewall TCP 8000 & Expo 8081 for Phone Wi-Fi pairing
├── Build_Mobile_APK.bat               # Expo Go (LAN/Tunnel), Prebuild & EAS Android APK builder
├── Setup_PostgreSQL_Database.bat      # Full PostgreSQL installation & DB provisioning wrapper
├── Initialize_Database.bat            # Creates tables, migrations, indexes & default credentials
├── Change_Database_Connection.bat     # 5-second interactive PostgreSQL DB/credential switcher
├── Heal_and_Restart_PostgreSQL.bat    # Fixes stale PostgreSQL lock files & restarts service
├── Update_Production_App.bat          # Builds frontend -> DollyPOS.exe -> DollyPOS_Setup_v1.0.0.exe
├── DollyPOS_Beta_Launcher.bat         # Runs desktop_app.py directly from source venv for testing
├── dist_app/DollyPOS/                 # Compiled standalone Windows app (DollyPOS.exe + _internal)
├── dist_installer/                    # Single-file setup wizard (DollyPOS_Setup_v1.0.0.exe) + DB helpers
├── docs/                              # User Manual, Technical Handoff & Disaster Recovery PDFs
├── cloud_hub/                         # 24/7 Cloud Hub Relay server (FastAPI + SQLAlchemy + render.yaml)
│   ├── main.py
│   ├── run_hub.py
│   ├── requirements.txt
│   └── render.yaml
├── scripts/                           # PowerShell & Python DB/backup/maintenance automation
│   ├── init_database.py
│   ├── change_database_connection.ps1
│   ├── backup_db.ps1
│   ├── database_optimizer_and_vacuum.ps1
│   └── start_dolly_pos.ps1
├── backend/                           # FastAPI Backend (v3.0.1)
│   ├── desktop_app.py                 # Standalone Windows launcher (Mutex + Uvicorn + App Browser)
│   ├── run_backend.py                 # Dev Uvicorn runner (0.0.0.0:8000 --reload)
│   ├── build_standalone_exe.py        # PyInstaller build script -> dist_app/DollyPOS/
│   ├── package_single_setup_exe.py    # Packages dist_app -> dist_installer/DollyPOS_Setup_v1.0.0.exe
│   ├── requirements.txt
│   └── app/
│       ├── config.py                  # Loads .env; sets PORT=8000, VERSION=3.0.1, DB_NAME=dollytoyskidswear
│       ├── main.py                    # Lifespan, pg_trgm/table migrations, background Cloud Sync worker
│       ├── core/                      # database.py, security.py (JWT/bcrypt), audit.py, timezone.py
│       ├── models/                    # 18 SQLAlchemy models (product, invoice, mobile_print_queue,
│       │                              # inventory_movement, inventory_snapshot, financial_year, etc.)
│       ├── schemas/                   # Pydantic request/response schemas
│       ├── api/                       # 21 API routers (billing, inventory, bi, mobile, cloud_sync,
│       │                              # procurement, returns, vendor, customer, reports, backup,
│       │                              # google_auth, whatsapp, ai, alerts, settings, barcode, etc.)
│       └── services/                  # accounting_service, analytics_service, backup_service,
│                                      # cloud_sync_service, google_drive_service, inventory_ledger_service,
│                                      # offline_sync_service, printer_drivers, receipt_service, upi_service
├── frontend/                          # React 18 + TypeScript Desktop SPA
│   ├── package.json
│   ├── vite.config.ts
│   ├── dist/                          # Production bundle served by FastAPI/DollyPOS.exe
│   └── src/
│       ├── App.tsx                    # Client routes & active heartbeat ping
│       ├── config/version.ts          # Release history (v1.0.0 -> v3.0.1)
│       ├── pages/                     # 18 pages (Billing, Inventory, Bills, Dashboard, SmartAdvisor,
│       │                              # ProcurementPlanner, Barcode, Vendors, Customers, Returns,
│       │                              # DefectiveStock, Expense, Reports, WhatsApp, Settings, Login)
│       ├── components/                # Layout, GlobalShortcutsHandler, Billing, Inventory, BI, Reports modals
│       ├── store/                     # Zustand stores (auth, billing, productForm, advisor, loading, setting, theme)
│       └── utils/                     # api.ts (Axios + JWT interceptors), formatters, thermal & barcode printers
└── mobile/                            # Expo React Native Mobile Companion (v1.0.3, SDK 58)
    ├── App.tsx
    ├── app.json                       # com.dollytoys.poscompanion (versionCode 4)
    ├── eas.json
    ├── package.json
    └── src/
        ├── context/                   # AuthContext, ConnectionContext, NotificationContext, ThemeContext
        ├── screens/                   # Overview, Inventory, Vendors, Khata, DemandLog, Reports, Settings, Login
        ├── components/                # BarcodeScannerModal, ProductFormModal, ResponsiveModalShell,
        │                              # StoreSwitcherModal, DatePickerModal, MetricCard, Header, Charts
        └── services/                  # api.ts (LAN + Cloud Hub client), pdfService.ts, excelService.ts
```

---

## 8. Core Database Schema (ERD)

```mermaid
erDiagram
    USERS ||--o{ INVOICES : creates
    CUSTOMERS ||--o{ INVOICES : billed_to
    CUSTOMERS ||--o{ CUSTOMER_LEDGERS : tracks
    INVOICES ||--|{ INVOICE_ITEMS : contains
    INVOICES ||--o{ PAYMENTS : settles
    PRODUCTS ||--o{ INVOICE_ITEMS : sold_as
    PRODUCTS ||--o{ INVENTORY_MOVEMENTS : avco_ledger
    PRODUCTS ||--o{ PRODUCT_PRICE_HISTORY : tracks_price
    PRODUCTS ||--o{ MOBILE_PRINT_QUEUE : queued_stickers
    CATEGORIES ||--|{ SUBCATEGORIES : classifies
    CATEGORIES ||--o{ PRODUCTS : categorizes
    SUBCATEGORIES ||--o{ PRODUCTS : sub_categorizes
    VENDORS ||--o{ PURCHASES : supplies
    VENDORS ||--o{ VENDOR_LEDGERS : tracks_dues
    PURCHASES ||--|{ PURCHASE_ITEMS : contains
    PRODUCTS ||--o{ PURCHASE_ITEMS : restocked_by
    INVOICES ||--o{ RETURNS : refunded_by
    RETURNS ||--|{ RETURN_ITEMS : items_returned

    PRODUCTS {
        int id PK
        string barcode UK
        string name
        string sku UK
        string speed_dial_code
        float purchase_price
        numeric average_landed_cost
        float selling_price
        float mrp
        int stock_quantity
        int damaged_quantity
        boolean is_active
    }

    INVOICES {
        int id PK
        string bill_number UK
        datetime created_at
        float subtotal
        float discount_amount
        float tax_amount
        float grand_total
        float paid_amount
        float due_amount
        string payment_mode "CASH | UPI | SPLIT | CREDIT_KHATA"
        boolean is_cancelled
    }

    MOBILE_PRINT_QUEUE {
        int id PK
        int product_id
        string product_name
        string barcode
        float mrp
        float selling_price
        int copies
        string source
    }
```

---

## 9. Setup, Deployment & Developer Guide

### End-User Windows Installation
1. **Database Setup (First-Time Laptop):** Run `Setup_PostgreSQL_Database.bat` (or `Initialize_Database.bat`) to provision PostgreSQL `16.x` and database `dollytoyskidswear`.
2. **Install Standalone App:** Run `dist_installer\DollyPOS_Setup_v1.0.0.exe`. It installs `DollyPOS.exe` into `%LOCALAPPDATA%\DollyPOS\`, preserves `.env`, and creates the **Dolly POS** desktop shortcut.
3. **Launch:** Double-click **Dolly POS** on the desktop (opens Chrome/Edge app window at `http://127.0.0.1:8000`).

### Shop Wi-Fi & Mobile App Usage
1. Right-click **`Allow_Shop_Wifi_Access.bat`** and select **Run as Administrator** once so Windows Firewall permits incoming LAN requests on TCP `8000` (POS API) and `8081` (Expo Metro).
2. In Desktop POS **Settings → Mobile Connect**, either:
   * Pair over **Shop Wi-Fi** by scanning the LAN QR / entering `http://<LAPTOP_IP>:8000`, **or**
   * Pair over **4G/5G Anywhere** using your unique **Store Access Token** (`DLY-STR1-XXXXXX`).
3. To test or build the Mobile App (`mobile/`): run **`Build_Mobile_APK.bat`** (`[3]` Expo Go LAN, `[4]` Expo Tunnel, or `[1]` EAS Cloud APK build).

### Developer Commands (From Source)
* **Backend (Port `8000`):**
  ```powershell
  .\backend\venv\Scripts\python.exe .\backend\run_backend.py
  ```
* **Desktop Frontend (Vite `:5173` / Build):**
  ```powershell
  cd frontend
  npm run dev     # Development server
  npm run build   # TypeScript check + production dist/ bundle
  ```
* **Mobile Companion (Expo SDK `58`):**
  ```powershell
  cd mobile
  npx tsc --noEmit
  npx expo start --lan -c
  ```
* **Rebuild Standalone `.exe` & Installer:** Run **`Update_Production_App.bat`** (builds `frontend/dist`, `dist_app\DollyPOS\DollyPOS.exe`, and `dist_installer\DollyPOS_Setup_v1.0.0.exe`).

---

## 10. Sandbox (`v2`) vs Live Production Isolation Policy

When developing in the separate staging sandbox (`Antigravity DollyPos v2`), strict isolation keeps live shop billing safe:
* **Live Production:** Port `8000` • Database `dollytoyskidswear` • Backups `C:\DollyPos_Backups` • Cloud Hub Token `DLY-STR1-...` • Git branch `main`.
* **v2 Sandbox:** Port `8001` (Vite `5174`) • Database `dollytoys_v2_sandbox` • Backups `C:\DollyPos_v2_Sandbox_Backups` • Cloud Sync & Google Drive disabled (`LOCAL_ONLY`) • Separate Named Mutex & browser profile (`DollyPOS_v2_BrowserProfile`).

---

## 11. Version Milestones (`v1.0.0` → `v3.0.1`)

* **`v3.0.1` (2026-12-15):** LAN-First Mobile Companion (`v1.0.3`, Expo SDK 58), partitioned `890` barcodes (`001–500` Desktop / `501–999` Mobile), fast isolated Mobile Product Studio & camera scanner, Vendor UPI QR camera scanner + 2-way ledger sync, Customer Demand Register bridge, Dedicated Mobile Print Queue tab, stable Category/Subcategory ordering.
* **`v2.7.0` (2026-12-14):** Smart Price-Change Batch Guard & Low-Stock Mute/Restore, Buying Planner Moving AVCO quick restock, `6*`/`12*` bunch billing + quick cart pills, global `Alt+`/`F`-key shortcuts + Cheat Sheet (`Shift+?`), docked Add Product draft persistence, inventory scroll preservation.
* **`v2.6.0` (2026-12-11):** Split Live Catalog & Quick Restock AVCO Studio, Set Breakdown auto-sync + 9-color swatches + `BTN`/`COL`/`HD`/`SKM`/`TP` short codes, `pg_trgm` fuzzy catalog search, smart Cash bill UPI QR suppression, Product ID Card, partial bill search, post-bill bargain settlement & customer linking.
* **`v2.5.0` (2026-11-27):** 12-digit `890` smart barcodes, 13-char compact bills, exact 2-decimal paise precision, soft-deleted restore archive, ITR/DSI analytics, streamlined supplier ledger.
* **`v2.4.0` (2026-11-20):** Indian Financial Year (`01 Apr – 31 Mar`), Double-Entry Balance Sheet, 3-Tier Cash Flow, 31st March Closing Wizard, Fixed Assets & Depreciation, Owner Capital/Drawings.
* **`v2.3.0` (2026-11-17):** Benchmarked at `100,000+` SKUs (`7ms` barcode scan, SQL aggregation BI), All Reports Central Hub (8 exports), Non-blocking Global Top Loading Bar, GST return reversals.
* **`v2.1.1 – v2.2.1` (2026-11-08 – 16):** BI Category/Subcategory Matrix, Multi-filter Catalog Drill-Down, Moving AVCO Ledger, Valuation Print/Excel Studio, Wholesale Set-Wise Intake.
* **`v1.0.0 – v1.7.0` (2026-09-01 – 10-13):** Core FastAPI/PostgreSQL POS, Custom CGST/SGST tax engine, 1-Up/2-Up TSPL barcode studio, Google Drive OAuth sync, Offline SQLite sync, PostgreSQL setup & healer utilities, WhatsApp Marketing.

---

## 12. Default Credentials
* **Owner Admin:** `admin` / `somesh123`
* **Counter Staff:** `staff` / `staff123`
* **Master Security PIN:** `9999`
