export interface VersionRelease {
  version: string;
  date: string;
  title: string;
  highlights: string[];
}

export const APP_VERSION = 'v3.1.1';
export const RELEASE_DATE = '2026-12-26';

export const VERSION_HISTORY: VersionRelease[] = [
  {
    version: 'v3.1.1',
    date: '2026-12-26',
    title: 'Multiple Barcodes per Product, Non-Blocking Scan Check & Printed Queue Alert',
    highlights: [
      'Multiple / Alias Barcodes per Product (product_barcodes table): Link multiple pre-printed manufacturer barcodes to the same single product SKU & shared stock pool with <1ms B-Tree index lookups across Billing, Inventory Search, Returns, Mobile, Cloud Sync, and Offline Sync',
      'Smart Multi-Barcode Scanner Modes: Choose between Scan & Count (+1 from 0 for scanning all pieces accurately) or Add Barcodes Only (keep manual Qty intact when sampling a few pieces), with Enter-key trapping, instant 0ms UI chip add, background uniqueness check, and batch Save verification',
      'Printed Barcode Queue Highlight: Clicking Print Barcodes marks queued items light red with a pulsing PRINTED badge and adds a Clear Printed button while keeping newly added items white and resetting items if copy qty is edited',
      'Mobile Multi-Barcode Support: Scan or add extra alias barcodes in Mobile Product Studio with live LAN uniqueness checks'
    ]
  },
  {
    version: 'v3.0.1',
    date: '2026-12-15',
    title: 'LAN-First Mobile Companion, Fast Product Studio, Vendors UPI QR, Demand Bridge & Desktop Polish',
    highlights: [
      'LAN-First Mobile Companion & Live Transport Telemetry: Inside shop Wi-Fi, the phone talks directly to Laptop POS (10–33ms, 0 bytes cloud usage, 20s auto-refresh); outside shop on 4G/5G, Cloud Hub auto-recovers snapshots (`needs_full_sync`) while Settings & Header clearly show `Wi-Fi Direct (LAN)` vs `Mobile Network / Cloud Hub`, exact Last Sync timestamp, and Wi-Fi Check diagnostics',
      'Partitioned Daily 890 Barcodes (001–500 Laptop / 501–999 Mobile): Prevents barcode collisions between simultaneous desktop and mobile stock entries with automatic overflow & uniqueness guards',
      'Fast Isolated Mobile Product Studio & Camera Scanner: Lag-free Add/Edit Product modal with Category, Subcategory, Style Short Codes (H/S, R/N, BTN, COL, HD, SKM, TP), Multi-Size Set Breakdown, Color, Season, GST %, Transport Cost, Speed Dial duplicate checks, Moving AVCO restocks, camera barcode scanning, and newly-added-first catalog order',
      'Vendors & Dues Entry + Camera UPI QR Scanner: Record Vendor payments or bill dues (`Amount`, `Date`, `Mode`) syncing 2-way with Laptop ledgers, scan Vendor UPI QR codes directly via camera to save & launch GPay/PhonePe/Paytm, and cleanly clear/edit optional UPI & bank details',
      'Customer Demand Register Bridge: Add demand logs from Mobile with Mobile/Laptop origin icons, clean formatted timestamps, and read-only status badges synced 2-way with Laptop POS updates and deletions',
      'Responsive Keyboard Modals & Dedicated Mobile Print Queue: Smooth keyboard-aware modal sheets with hidden bottom tabs while typing; queue barcode stickers from Mobile and refresh/print inside the dedicated Mobile Print Queue tab in Desktop Barcode Studio (with Refresh Mobile Queue shown exclusively on that tab)',
      'Stable Category & Subcategory Ordering: Preserved deterministic Subcategory ordering on PostgreSQL queries and updates in Settings → Categories so adding or editing items never shuffles existing subcategories'
    ]
  },
  {
    version: 'v2.7.0',
    date: '2026-12-14',
    title: 'Smart Price-Change Guard, Bunch Billing, Global Shortcuts & Workflow Polish',
    highlights: [
      'Smart Price-Change Guard in Quick Restock (Inventory & Buying Planner): Automatically detects when Selling Price changes on restock and warns about old shelf barcode tags, offering 1-click "Save as New Barcode Batch" (fresh 890 barcode keeping old price batch untouched) or "Update Existing & Re-Tag Shelf Stock"',
      'Moving AVCO Ledger Integration in Buying & Demand Planner Quick Restock: Quick restocks from Low Stock Buying Sheet & Buying Notes now update Moving AVCO cost and inventory movement logs automatically',
      'Removed MRP Input Clutter in Buying Planner Quick Restock: Simplified modal down to Cost Price (₹) and Selling Price (₹) while keeping MRP synced automatically for barcode sticker printing',
      'Smart Low-Stock Dismissal & Muted Alerts Manager: Saving a New Barcode Batch automatically hides the old price batch from Low Stock alerts while keeping old barcodes 100% billable; Buying & Demand Planner also supports 1-click Dismiss and Restore Alerts anytime',
      'Fast Bunch Quantity Billing (N*Code Multiplier & 3/6/9/12 Pills): Type 6* or 12* before scanning barcodes, speed dials, or searching items to add whole bunches directly in 1 step, plus tap 3, 6, 9, or 12 quick quantity pills directly on any cart row',
      'Global Navigation & Counter Shortcuts: Swapped F8 (UPI QR) and F9 (Cash), added instant Alt+B/I/L/R/P/D/K/E/M/S page switching, Alt+T Sidebar Pin/Unpin, Settings Shift+C (Categories) & Shift+M (Mobile Connect), Alt+N context Quick Add, "/" page search focus, and Shift+? Shortcuts Cheat Sheet modal',
      'Persistent Paused Add Product & Compact Cart Rows: Switching to Billing (Alt+B) auto-docks open Add Product forms cleanly without losing typed fields, locks, Set Breakdown rows, or sticker queues until you click Resume Form; tightened billing cart row height for more visible items',
      'Inventory Scroll Preservation & Barcode Studio Badges: Updating or editing a product in Inventory now refreshes in place without resetting scroll position; Barcode Studio now displays Stock Qty, Style Short Codes (e.g. H/S, R/N), and Speed Dial codes directly in both catalog selector and print queue'
    ]
  },
  {
    version: 'v2.6.0',
    date: '2026-12-11',
    title: 'Live Product Workspace, Fuzzy Search, Product ID Cards, 2-Column Bill Lookup & Post-Bill Settlement Engine',
    highlights: [
      'Split Live Inventory & Quick Restock AVCO Studio: Side-by-side Live Catalog & Similar Stocks panel inside Add Product with price-aware similarity matching, 1-click barcode tag queueing, style short-code hints, and direct Quick Restock (+Stock) with Moving AVCO recalculation',
      'Compact Set Breakdown & Auto-Synced Quantities: Multi-size builder with per-variant Speed Dials (live duplicate checks), expanded 9-color swatches, Size Reset button, and live sync from upper Quantity (Pcs) while preserving manual row overrides',
      'Field Locks, Fast Tab Navigation & New Short Codes: Icon-only persistent locks (Category, Vendor, Transport, Min Alert, Sizes, Season), text-field Tab jumping across Product Form & Checkout, plus BTN (Button), COL (Collar), HD (Hoodie), SKM (Skirt Midi), and TP (Top Pant) short codes',
      'Typo-Tolerant Fuzzy Catalog Search: Exact and prefix matches rank first followed automatically by PostgreSQL trigram fuzzy suggestions without sacrificing sub-millisecond speed',
      'Smart Cash Bill UPI QR Suppression & Custom Item Margin Engine: Hides UPI QR on Cash/Card/Khata receipts (shown only on UPI & SPLIT); Custom Item (F3) now captures optional Buying Price for exact P&L COGS and auto-fills unfound scan/search text',
      'Product ID Card & 2-Column View Bill Lost-Tag Lookup: Click any product row in Inventory or any sold item inside View Bill to inspect a full Product ID Card (live stock, barcode copy, AVCO cost, GST, sold bill context)',
      'Instant Partial Bill Search & One-Click Clear Date: Live debounced search across partial bill digits (001, 1207), phones, customer names, and returns; Calendar Picker now supports 1-click Clear Date & immediate refresh',
      'Post-Bill Bargain Settlement & Late Customer Linking: Adjust billed vs collected amount cleanly (reconciling Trade Discount, Net Revenue, Cash/UPI drawer, and Khata), attach or update Customer Name & Mobile after billing, and format Bill Audit notes cleanly',
      'Compact Responsive KPI Cards & Sandbox Restore Safety: Auto-compact Indian currency formatting (K, L, Cr) preventing minus-sign wrapping across pinned sidebars, plus sandbox isolation protection during backup restores'
    ]
  },
  {
    version: 'v2.5.0',
    date: '2026-11-27',
    title: '12-Digit Smart Barcodes, Compact Bill Numbers, Zero Round-Off Precision, Restore Archive & Turnover Analytics',
    highlights: [
      '12-Digit Smart Barcode Standard (Variation B): EAN-compliant 890 + YYMMDD + SSS sequence delivering zero collisions, instant auto-generation on new products, and rapid laser scanner reads',
      'Compact Bill & Return Numbers: Streamlined 13-character bill numbers (DLY2611270001 and RET2611270001) that fit cleanly across 58mm and 80mm thermal receipt printers without wrapping',
      'Exact 2-Decimal Paise Financial Precision: Fully removed aggressive integer round-offs across POS checkout, customer returns, and Khata dues (e.g. ₹122.40 preserved exactly as ₹122.40)',
      'Soft-Deleted Products Archive & 1-Click Restore: Dedicated restore modal accessible directly by clicking "Actions" on Inventory, ensuring items deleted by mistake can be restored with 1 click',
      'Standalone Return Vouchers in Sales Register: Excel Sales & Profitability export now merges standalone cash/UPI return orders (RET...) with negative subtotals and taxes, guaranteeing true Net Sales on column SUM()',
      'Inventory Turnover Ratio (ITR) & Days Sales of Inventory (DSI): Automated stock velocity metrics added to Inventory Asset Valuation Excel for both Store Executive Summary and Category Breakdown',
      'Streamlined Suppliers & Dues Ledger: Single-screen vendor management with fast purchase bill note logging (+ Record Purchase Bill) and 1-click Pay Due settlement modal',
      'Dynamic Health Check & Port Isolation: Auto-detecting health statusbar derived directly from API base URL, guaranteeing zero port collisions between v2 (Port 8001) and v1 (Port 8000)'
    ]
  },
  {
    version: 'v2.4.0',
    date: '2026-11-20',
    title: 'Indian Financial Year Architecture, Executive Balance Sheet, 3-Tier Cash Flow & Year-End Closing Engine',
    highlights: [
      'Automated Indian Financial Year Lifecycle (01 April - 31 March): Dynamic annual accounting calendar with automated opening/closing balance ledgers, status tracking, and 100% code-free rollover year after year',
      'Executive Double-Entry Balance Sheet: Real-time financial position balancing (Total Assets = Total Liabilities + Owner\'s Equity) with live Current Assets (Inventory AVCO, Khata Receivables, Cash & Bank) and Fixed Store Assets',
      '3-Tier Cash Flow Engine: Clear separation of Operating Activities (Sales, Khata collections, refunds, vendor payments, OPEX), Investing Activities (Store infrastructure & assets), and Financing Activities (Capital introduced, borrowings, drawings)',
      'Cash Flow vs Profitability Intelligence: High-impact analytical distinction clarifying the difference between liquid cash flow changes and true accounting P&L net profit',
      'Automated 31st March Year-End Closing Wizard: One-click annual closing transferring net profit/loss into owner\'s capital, computing closing balances, and generating the next financial year with opening balance snapshots',
      'Fixed Store Assets Registry & Depreciation Engine: Direct management of shop furniture, counters, POS computers, laser barcode scanners, thermal printers, and inverter/batteries with category-specific depreciation rates',
      'Owner\'s Capital & Drawings Ledger: Dedicated tracking of additional personal investments, personal drawing withdrawals, and store borrowings',
      'Clean 6-Period Navigation Switcher: Removed obsolete Calendar Year in favor of high-precision Indian retail periods (Today, This Month, Current FY, Previous FY, All Time, Custom Range) with dynamic FY badges'
    ]
  },
  {
    version: 'v2.3.0',
    date: '2026-11-17',
    title: '100,000+ Scale Engine, All Reports Central Hub, Trigram Search & Production Readiness',
    highlights: [
      '100,000+ Products Ultra-High Throughput: Stress-tested and benchmarked with 100,017 unique SKUs; POS barcode lookup delivers in 7ms, catalog pagination in 30ms, and checkout in 149ms',
      'High-Speed SQL Aggregation Smart Advisor: Converted inventory asset valuation and category matrices from heavy in-memory loops to server-side SQL GROUP BY queries, cutting response times from 6.8s to 380ms with 0MB RAM leakage',
      'Spacious 2-Row Responsive Valuation Layout & Unclipped P&L KPI Cards: Eliminated cramped tile collisions and text overflow across large crore/lakh balances; removed line truncation on P&L cards so GST and formula breakdowns are 100% visible',
      'Non-Blocking Global Top Loading Bar (with Live Progress %): Integrated glowing top progress bar with dynamic pill indicator (15% -> 50% -> 85% -> 100%) that never locks mouse clicks or freezes sidebar navigation',
      '134x Faster Damaged Stock & Procurement Buying Sheets: Added server-side SQL pagination to /inventory/damaged-products (26ms vs 31s) and top-priority reorder filtering to low stock buying sheets (198ms vs 10s)',
      'PostgreSQL Trigram & Composite Indexing: Deployed pg_trgm GIN search indexes alongside fast-path B-Tree lookups for barcodes, speed dials (SD1..SD999), and SKU codes',
      'All Reports Central Hub: Consolidated 8 automated operational export channels (Sales Invoices, GST GSTR-1, Category Sales, Khata Ledger, Procurement Expenses, Cash Drawer, Inventory Ageing & Dead Stock, and Inventory Catalog)',
      'GST Accounting on Returns & Executive P&L PDF: Automated GST liability reversals on customer returns, gross item exchange crediting, dynamic Net GST liability tile, and vector-printed executive P&L statement'
    ]
  },
  {
    version: 'v2.2.1',
    date: '2026-11-16',
    title: 'Bunch / Set-Wise Variant Generator, Live Midnight Statusbar Clock & Valuation Excel Studio',
    highlights: [
      'Wholesale Bunch & Set-Wise Intake (Option B): Interactive breakdown strip inside Add Product modal enabling seamless creation of garment sets with individual colors, quantities, and sizes (e.g. 16: Red, 18: Blue, 20: Green)',
      'Live Date Clock with Midnight Transition: Statusbar now displays short localized date (DD/MM/YY) alongside real-time seconds clock with automatic midnight rollover',
      'Free Size Barcode Optimization: Replaced long "Free Size" label with compact "F SZ" on 50x25mm garment barcode stickers to prevent style code truncation',
      'Clean Blank Size Standards: Purged all legacy "Standard" placeholder fallbacks across catalog, reports, and procurement, keeping unassigned sizes completely clean',
      'Multi-Tab Inventory Asset Valuation Excel (.xlsx): High-fidelity spreadsheet export for business intelligence asset valuation with executive summary and department/subcategory breakdown'
    ]
  },
  {
    version: 'v2.1.2',
    date: '2026-11-12',
    title: 'BI Engine Profit Calculation Accuracy, Net Returns Balancing & Single-Item Sandbox Verification',
    highlights: [
      'Zero Double-Tax Bug Elimination: Pre-tax item total prices are now preserved accurately without redundant GST re-subtraction, restoring true profit margins and realized earnings',
      'Net Units Sold & Returns Harmonization: Category & Subcategory matrix along with product drill-down modals now display net units sold and highlight returned units (X sold, Y ret), eliminating confusing "sold units with zero profit" discrepancies',
      'Landed Cost (AVCO) Fallback Engine: Real-time fallback to product average landed cost (or purchase price + transport) on historical or newly billed items missing inline line-item costs',
      'Active & Non-Cancelled Invoice Guard: Subcategory product drill-down query synchronized to strictly exclude held or cancelled bills from product unit metrics',
      'Lean Sandbox Oral-Math Baseline: Sandbox database purged of legacy test clutter down to 3 pristine products for instant mental math verification'
    ]
  },
  {
    version: 'v2.1.1',
    date: '2026-11-08',
    title: 'Business Intelligence Matrix, Real-Time AVCO Ledger, Multi-Filter Catalog Drill-Down & Valuation Print Studio',
    highlights: [
      'Business Intelligence Hub: Interactive Category & Subcategory Performance Matrix showing live revenue, gross profit, stock hold value, and Sell-Through Rate (STR %)',
      'Multi-Dimensional Catalog Drill-Down: In-depth product modal with instant AND-filtering across Sleeve Types (Half, Full, Cut), Styles (Fancy, Button, Collar, Round Neck, Jacket), and naturally sorted Sizes (0, 00, 1, 2, 16..XXL)',
      'Live Aggregate Totals Footer (<tfoot>): Sticky bottom summary calculating matching products, total in-stock units, invested purchase cost (AVCO), units sold, net revenue, net profit, and blended margin live',
      'Inventory Asset Valuation & Print Studio: Dedicated printable and PDF valuation report with store branding, category breakdowns, and total investment summaries',
      'AVCO & Immutable Movement Ledger: Real-time Weighted Average Cost tracking with landed freight allocation, billing checkout cost snapshots, defective return quarantine, and damage write-offs with zero double-counting',
      'Excel Catalog Barcode Data Integrity: Strict text-mode (@) openpyxl export and automated .0 float artifact stripping preventing duplicate barcode generation on re-import',
      'Smart Attribute Extraction: Automatic detection of sleeves (H/S, F/S, C/S), styles (FNY, BTN, COL/COLLAR, RN), and jacket variants directly from item names and short codes',
      'One-Click Reset Filters: Instant reset pill to restore all table filters and search query back to default with a single tap'
    ]
  },
  {
    version: 'v1.7.0',
    date: '2026-10-13',
    title: 'Fast Continuous Inventory, Live Barcode Print Queue, Short Code Memory & High-Contrast 2-UP Labels',
    highlights: [
      'Live Barcode Print Queue panel integrated directly in Add Product modal with AUTO: ON/OFF toggle and +/- quantity adjustments',
      'Locking system for Short Code (F/S, H/S, C/S, R/N, FNY, custom codes) preserved until modal is closed with 1-click lock/unlock toggle',
      'Category, Subcategory, Vendor Code, and Low Stock Alert Limit stay locked across continuous saves for high-speed stock entry',
      'Full support for 0 stock alert threshold and 1-click auto-select all text on Barcode and Low Stock Alert input fields',
      'Automatic title casing / capitalization on the first word of Product Name and Color inputs',
      'Automatic auto-focus on Product Name after saving each item for seamless non-stop keyboard entry',
      'Barcode label layout refined with 14px semi-bold product name, direct size and color (e.g. 0 : Red or XXXL), bold size, normal short code, and prominent bold price',
      'Crisp 6.0mm vector Code128 SVG barcode rendering anchored at bottom with balanced vertical line spacing',
      'Compact fixed-height print queue list with scrollbar and flush bottom-pinned print action footer'
    ]
  },
  {
    version: 'v1.6.0',
    date: '2026-10-06',
    title: 'Custom CGST & SGST Tax Engine, Itemized Thermal Receipts & Returns Tax Preservation',
    highlights: [
      'Interactive CGST & SGST rate configuration in Add/Edit Product & Multi-Size generators',
      'Configurable tax rates (0%, 2%, 5%, 12%, 18%, 28%) with instant 50/50 split or manual custom split',
      'Live item-level GST rate badges (GST X% [C:Y% S:Z%]) across Inventory catalog and Billing cart',
      'Real-time calculation and financial breakdown of CGST, SGST, and Total Tax in Billing checkout',
      'Full itemized CGST & SGST breakdown printed on 80mm/58mm thermal receipts',
      'Accurate tax preservation and calculation for Return items and Exchange replacement bills',
      'Zero-hang application exit with automated background process and browser synchronization',
      'Automated installer process-terminator preventing locked file permission issues on upgrades'
    ]
  },
  {
    version: 'v1.5.0',
    date: '2026-09-27',
    title: 'Google Drive Cloud Sync, 1-Click Cloud Restore & Unified Backups Studio',
    highlights: [
      'Single consolidated "Sync to Google Drive" button inside the Google Drive Studio card',
      '1-Click Direct "Restore from Google Drive" for all cloud snapshots with instant table restore',
      'Unified Scrollable Backups Hub merging Cloud and Local snapshots with Location & Method badges',
      'Windows (X) button & Ctrl+W/Q shortcut interception triggering the On-Close Safety Backup modal',
      'Clean background process termination eliminating Vite zombie processes and dev port hangs',
      'Complete CSS and UX redesign of the Backup & Disaster Recovery Studio'
    ]
  },
  {
    version: 'v1.4.0',
    date: '2026-09-26',
    title: 'Interactive Database Configuration, Service Healer & Offline Emergency Sync Engine',
    highlights: [
      'Interactive PostgreSQL Setup Wizard with custom database name, password, port, and summary confirmation',
      '1-Click PostgreSQL Service Doctor (Heal_and_Restart_PostgreSQL.bat) fixing stale lock files & zombie processes in 3s',
      '1-Click Database Switcher (Change_Database_Connection.bat) to connect to existing databases (e.g. database1) in 5s',
      'Emergency Offline Billing & Sync Engine automatically syncing offline SQLite bills, payments, customers & stock into PostgreSQL',
      'URL encoding for complex database passwords containing special characters (@, #, $, %, &)',
      'Master System File & Utility Dictionary PDF Manual generated in docs/ and dist_installer/'
    ]
  },
  {
    version: 'v1.3.0',
    date: '2026-09-23',
    title: 'Custom Inventory Headings, Dynamic Store Branding & Schedule Persistence',
    highlights: [
      'Interactive Changelog modal accessible directly from the Statusbar',
      'Inline Click-to-Edit Inventory Catalog Title with instant local persistence',
      'Fully Dynamic Shop Name across all pages, layouts, and receipts (100% white-label)',
      'Configurable Automatic Backup Schedule (Daily, Weekly, Monthly) with permanent DB persistence',
      'Editable WhatsApp Store Phone in marketing settings with auto-sync to Store Settings'
    ]
  },
  {
    version: 'v1.2.4',
    date: '2026-09-20',
    title: 'Custom Bill Footers, UPI QR Toggle & Staff Display Fixes',
    highlights: [
      'Editable Power Footer 2 for secondary bill notes and return policies',
      'UPI QR Code visibility toggle on thermal receipts',
      'Dynamic Login page branding loaded directly from database settings',
      'Category Boom Radar filtered to only categories with actual recorded sales',
      'Cleaned up Staff Name rendering to avoid duplicate (Owner) tags'
    ]
  },
  {
    version: 'v1.2.0',
    date: '2026-09-15',
    title: 'WhatsApp Marketing & Automated Backup System',
    highlights: [
      'WhatsApp Marketing campaigns, direct quick chat, and order alerts',
      'Full Database Backup downloads and automated background scheduling',
      'Dual Screen POS support for customer-facing display',
      'Custom GST rate configuration and calculation'
    ]
  },
  {
    version: 'v1.0.0',
    date: '2026-09-01',
    title: 'Initial Production Release',
    highlights: [
      'Point of Sale (POS) Billing with barcode scanning and thermal print',
      'Real-time Inventory & Stock Tracking with low-stock alerts',
      'Customer & Vendor Khata Ledger management',
      'Comprehensive P&L and Sales Analytics'
    ]
  }
];
