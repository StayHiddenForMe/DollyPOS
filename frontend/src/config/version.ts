export interface VersionRelease {
  version: string;
  date: string;
  title: string;
  highlights: string[];
}

export const APP_VERSION = 'v2.1.1';
export const RELEASE_DATE = '2026-11-08';

export const VERSION_HISTORY: VersionRelease[] = [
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
