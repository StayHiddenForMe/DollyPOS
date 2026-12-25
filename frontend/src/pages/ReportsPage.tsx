import { CustomDateRangePicker } from '../components/reports/CustomDateRangePicker';
import { ProductSalesTab } from '../components/reports/ProductSalesTab';
import React, { useState, useEffect } from 'react';
import api from '../utils/api';
import { Category } from '../types';
import { 
  BarChart3, 
  TrendingUp, 
  Download, 
  Calendar, 
  DollarSign, 
  ShoppingBag, 
  Flame, 
  Clock, 
  Package, 
  Layers, 
  ArrowUpRight,
  Filter,
  Check,
  Search,
  Zap,
  Sparkles,
  ArrowRight,
  Send,
  Share2,
  CalendarDays,
  Activity,
  AlertCircle,
  Plus,
  Tag,
  Loader2,
  FileSpreadsheet,
  Receipt,
  Users,
  Boxes,
  CreditCard,
  ArrowDownToLine,
  CheckCircle2,
  Wallet,
  FileText,
  Printer
} from 'lucide-react';
import { formatINR } from '../utils/formatters';
import { printPnlReport } from '../utils/printPnlReport';

export const ReportsPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'FINANCIAL' | 'ITEM_SALES' | 'ALL_REPORTS' | 'CALENDAR'>('FINANCIAL');

  // All Reports Hub State
  const [hubPeriod, setHubPeriod] = useState<'all' | 'daily' | 'monthly' | 'yearly' | 'custom'>('all');
  const [hubCustomStartDate, setHubCustomStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split('T')[0];
  });
  const [hubCustomEndDate, setHubCustomEndDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [hubYear, setHubYear] = useState<number>(new Date().getFullYear());
  const [hubSearchQuery, setHubSearchQuery] = useState<string>('');
  const [downloadingHubReport, setDownloadingHubReport] = useState<string | null>(null);

  const handlePrintPnlPdf = async () => {
    try {
      let url = `/reports/sales-summary?period=${hubPeriod}`;
      if (hubPeriod === 'custom' && hubCustomStartDate) {
        url += `&start_date=${hubCustomStartDate}&end_date=${hubCustomEndDate}`;
      }
      const res = await api.get(url);
      const periodLabel = hubPeriod === 'custom'
        ? `${hubCustomStartDate} to ${hubCustomEndDate}`
        : hubPeriod.toUpperCase();
      printPnlReport(res.data, periodLabel);
    } catch (err) {
      console.error('Failed to generate P&L PDF', err);
      alert('Failed to generate P&L PDF. Please retry.');
    }
  };

  const handleDownloadHubReport = async (reportKey: string, url: string, defaultFilename: string) => {
    setDownloadingHubReport(reportKey);
    try {
      const res = await api.get(url, { responseType: 'blob', timeout: 180000 });
      let filename = defaultFilename;
      const contentDisposition = res.headers['content-disposition'] || res.headers['Content-Disposition'];
      if (contentDisposition) {
        const match = contentDisposition.match(/filename=(.+)/);
        if (match && match[1]) {
          filename = match[1].replace(/["';]/g, '').trim();
        }
      }
      const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = blobUrl;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (err: any) {
      console.error(`Download failed for ${reportKey}:`, err);
      alert(`Failed to download report. Please check server connectivity and retry.`);
    } finally {
      setDownloadingHubReport(null);
    }
  };

  const buildHubPeriodUrl = (baseEndpoint: string) => {
    if (hubPeriod === 'custom') {
      return `${baseEndpoint}?period=custom&start_date=${hubCustomStartDate}&end_date=${hubCustomEndDate}`;
    }
    return `${baseEndpoint}?period=${hubPeriod}`;
  };

  const hubReports = [
    {
      id: 'sales_register',
      title: 'Sales & Gross Profitability Register',
      badge: 'Tax & Sales Audit',
      badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800',
      icon: Receipt,
      iconColor: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800',
      format: 'Excel Spreadsheet (.xlsx)',
      summary: 'Comprehensive transaction ledger including wholesale landed COGS, realized gross profit, taxable turnover, CGST/SGST splits, and customer payment reconciliation.',
      keyMetrics: [
        'Bill No & Time (IST)',
        'Customer & Mode',
        'Taxable Value (₹)',
        'CGST & SGST (₹)',
        'Landed COGS (₹)',
        'Realized Gross Profit (₹)',
        'Gross Margin %',
        'Paid vs Due Balance'
      ],
      accountingRule: 'Revenue excluding GST liabilities minus actual landed wholesale product cost gives true Gross Trading Profit.',
      getUrl: () => buildHubPeriodUrl('/reports/export/sales-excel'),
      filename: `DollyToys_SalesProfitRegister_${hubPeriod}.xlsx`
    },
    {
      id: 'pnl_statement',
      title: 'Executive Profit & Loss (P&L) Statement',
      badge: 'Income & Operations Audit',
      badgeClass: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800',
      icon: DollarSign,
      iconColor: 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800',
      format: 'Excel Spreadsheet (.xlsx)',
      summary: '4-Section formal income statement auditing Gross Turnover, Customer Cash Refunds, Net Operating Sales, Landed COGS, Itemized Store Expenses, and Take-Home Net Profit.',
      keyMetrics: [
        'Gross Sales Turnover',
        'Returns & Cash Refunds',
        'Net Sales Revenue',
        'Wholesale COGS (₹)',
        'Gross Trading Profit',
        'Operating Overheads (OPEX)',
        'Take-Home Net Profit & Margin %'
      ],
      accountingRule: 'Operating Profit = Gross Trading Margin − Store OPEX (Rent, Electricity, Logistics, Packaging, Staff food, Repairs).',
      getUrl: () => buildHubPeriodUrl('/reports/export/pnl-excel'),
      filename: `DollyToys_PNL_Statement_${hubPeriod}.xlsx`
    },
    {
      id: 'product_sales_excel',
      title: 'Item-Wise Product Sales Register',
      badge: 'Every Product Sold',
      badgeClass: 'bg-pink-100 text-pink-800 dark:bg-pink-950/70 dark:text-pink-300 border border-pink-300 dark:border-pink-800',
      icon: ShoppingBag,
      iconColor: 'text-pink-600 dark:text-pink-400 bg-pink-50 dark:bg-pink-950/50 border border-pink-200 dark:border-pink-800',
      format: 'Excel Spreadsheet (.xlsx)',
      summary: 'Complete item-by-item list of every product sold and returned in the selected period with Qty Sold, Returns, Net Qty, Net Sales, COGS, Gross Profit, and Remaining Stock.',
      keyMetrics: [
        'Product Name & Variant',
        'Barcode & Category',
        'Qty Sold & Returned',
        'Net Qty Sold',
        'Avg Selling Rate',
        'Net Sales (?)',
        'COGS & Gross Profit (?)',
        'Current Stock'
      ],
      accountingRule: 'Aggregates every billed SKU with return quantity & restocked COGS deducted cleanly.',
      getUrl: () => buildHubPeriodUrl('/reports/export/product-sales-excel'),
      filename: `DollyToys_ProductSales_${hubPeriod}.xlsx`
    },
    {
      id: 'category_sales_excel',
      title: 'Category & Subcategory Sales Breakdown',
      badge: 'Department & Subcat Excel',
      badgeClass: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300 border border-blue-300 dark:border-blue-800',
      icon: Layers,
      iconColor: 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800',
      format: '2-Sheet Excel (.xlsx)',
      summary: 'Multi-sheet department sales audit with Sheet 1 (Category Summary) and Sheet 2 (Category & Subcategory Breakdown) including SKU counts, Net Qty, Revenue Share %, COGS, and Margin %.',
      keyMetrics: [
        'Category Summary Sheet',
        'Category -> Subcategory Sheet',
        'Unique SKUs Sold',
        'Qty Sold & Net Qty',
        'Net Sales (?)',
        'COGS & Profit (?)',
        'Margin % & Sales Share %'
      ],
      accountingRule: 'Sales Share % measures each Category and Subcategory contribution to total store Net Sales.',
      getUrl: () => buildHubPeriodUrl('/reports/export/category-sales-excel'),
      filename: `DollyToys_CategorySubcategorySales_${hubPeriod}.xlsx`
    },
    {
      id: 'inventory_valuation',
      title: 'Inventory Asset Valuation & Stock Matrix',
      badge: 'Asset & Capital Valuation',
      badgeClass: 'bg-violet-100 text-violet-800 dark:bg-violet-950/70 dark:text-violet-300 border border-violet-300 dark:border-violet-800',
      icon: Boxes,
      iconColor: 'text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-950/50 border border-violet-200 dark:border-violet-800',
      format: 'Excel Spreadsheet (.xlsx)',
      summary: 'Store-wide valuation matrix across all categories and departments. Reports total invested capital at landed cost, expected retail value, potential profit, and markup on cost.',
      keyMetrics: [
        'Total Stocked SKUs',
        'Physical Stock Units',
        'Invested Valuation (Cost)',
        'Potential Retail Value',
        'Potential Gross Profit',
        'Potential Store Margin %',
        'Markup on Cost %',
        'Quarantined Damaged Stock'
      ],
      accountingRule: 'Fixed audit formula: Potential Margin = Profit ÷ Retail Value; Markup on Cost = Profit ÷ Wholesale Cost (with safe zero guards).',
      getUrl: () => '/bi/inventory-valuation/export-excel',
      filename: `DollyToys_InventoryValuation_${new Date().toISOString().slice(0, 10)}.xlsx`
    },
    {
      id: 'inventory_ageing',
      title: 'Inventory Ageing & Dead Stock Audit',
      badge: 'Stock Velocity & Trapped Capital',
      badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300 dark:border-amber-800',
      icon: Clock,
      iconColor: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800',
      format: 'Excel Spreadsheet (.xlsx)',
      summary: 'Classifies every inventory item into 5 ageing holding buckets: 0-30 days, 31-60 days, 61-90 days, 91-180 days, and >180 days dead stock with trapped capital totals.',
      keyMetrics: [
        '0–30 Days Fresh Stock',
        '31–60 Days Active',
        '61–90 Days Normal',
        '91–180 Days Slow-Moving',
        '>180 Days Dead Stock',
        'Days Held in Shop',
        'Clearance Action Recommendations'
      ],
      accountingRule: 'Pinpoints idle working capital trapped in aging products so you can trigger clearance sales or discount schemes.',
      getUrl: () => '/reports/export/inventory-ageing-excel',
      filename: `DollyToys_InventoryAgeing_DeadStock_${new Date().toISOString().slice(0, 10)}.xlsx`
    },
    {
      id: 'expense_register',
      title: 'Itemized Expense Register & OPEX Audit',
      badge: 'Operating Overheads',
      badgeClass: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 border border-rose-300 dark:border-rose-800',
      icon: CreditCard,
      iconColor: 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800',
      format: 'Excel Spreadsheet (.xlsx)',
      summary: 'Detailed ledger of daily store operating expenditures: Shop Rent, Electricity Bills, Transportation, Packaging & Carry bags, Staff Tea & Food, Repairs, and Marketing.',
      keyMetrics: [
        'Expense Date (IST)',
        'Expense Category',
        'Item Description & Notes',
        'Payment Mode (Cash/UPI/Bank)',
        'Amount (₹)',
        'Recorded By'
      ],
      accountingRule: 'Tracks business overheads separately from inventory purchases to prevent overstating or understating product margins.',
      getUrl: () => buildHubPeriodUrl('/reports/export/expenses-excel'),
      filename: `DollyToys_ExpenseRegister_${hubPeriod}.xlsx`
    },
    {
      id: 'customer_khata',
      title: 'Customer Khata & Outstanding Dues Ledger',
      badge: 'Credit Book & Debt Collection',
      badgeClass: 'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300 border border-teal-300 dark:border-teal-800',
      icon: Users,
      iconColor: 'text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800',
      format: 'Excel Spreadsheet (.xlsx)',
      summary: 'Customer credit ledger identifying all buyers with pending balance dues, total historical purchases, phone numbers, and visit counts for follow-ups.',
      keyMetrics: [
        'Customer Full Name',
        'Mobile Phone Number',
        'Current Outstanding Khata (₹)',
        'Lifetime Purchases (₹)',
        'Store Visits Count',
        'Last Visit Date',
        'Khata Follow-up Status'
      ],
      accountingRule: 'Tracks customer debt to prevent cash leakage and enable fast WhatsApp payment reminders.',
      getUrl: () => '/reports/export/customer-khata-excel',
      filename: `DollyToys_CustomerKhataDues_${new Date().toISOString().slice(0, 10)}.xlsx`
    },
    {
      id: 'seasonal_performance',
      title: 'Seasonal Demand & Festival Performance Matrix',
      badge: 'Festival & Seasonal Batches',
      badgeClass: 'bg-orange-100 text-orange-800 dark:bg-orange-950/70 dark:text-orange-300 border border-orange-300 dark:border-orange-800',
      icon: Flame,
      iconColor: 'text-orange-600 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/50 border border-orange-200 dark:border-orange-800',
      format: 'Excel Spreadsheet (.xlsx)',
      summary: 'Season-by-season batch performance matrix for Raincoats, Navratri Chaniya Choli, Diwali Wear, Winter Sweaters, and School Items. Tracks sizes, sell-through %, and peak month.',
      keyMetrics: [
        'Seasonal Department & Batch',
        'Sizes Stocked vs Sold',
        'Sell-Through Clearance %',
        'Gross Sales Revenue (₹)',
        'Wholesale Cost (₹)',
        'Earned Trading Margin (₹)',
        'Peak Sales Month'
      ],
      accountingRule: 'Identifies which sizes sold out and exact peak calendar months to optimize advance booking orders with suppliers.',
      getUrl: () => `/reports/export/seasonal-performance-excel?year=${hubYear}`,
      filename: `DollyToys_SeasonalPerformance_${hubYear}.xlsx`
    }
  ];

  const filteredHubReports = hubReports.filter(r => 
    !hubSearchQuery.trim() ||
    r.title.toLowerCase().includes(hubSearchQuery.toLowerCase()) ||
    r.summary.toLowerCase().includes(hubSearchQuery.toLowerCase()) ||
    r.badge.toLowerCase().includes(hubSearchQuery.toLowerCase()) ||
    r.keyMetrics.some(m => m.toLowerCase().includes(hubSearchQuery.toLowerCase()))
  );


  // Financial P&L Period State
  const [period, setPeriod] = useState<'daily' | 'monthly' | 'yearly' | 'all' | 'custom'>('monthly');
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split('T')[0];
  });
  const [customEndDate, setCustomEndDate] = useState<string>(() => new Date().toISOString().split('T')[0]);

  const [report, setReport] = useState<any | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(false);
  const [exportingSales, setExportingSales] = useState(false);
  const [exportingInv, setExportingInv] = useState(false);

  // Export Filters State
  const [salesExportPeriod, setSalesExportPeriod] = useState<string>('monthly');
  const [invExportCategory, setInvExportCategory] = useState<string>('');

  // Category Boom State
  const [categoryBoomData, setCategoryBoomData] = useState<any[]>([]);
  const [loadingBoom, setLoadingBoom] = useState<boolean>(false);
  const [boomMode, setBoomMode] = useState<'rolling_30' | 'calendar_mtd'>('rolling_30');

  // Festival & Event Calendar State
  const [selectedCalendarYear, setSelectedCalendarYear] = useState<number>(new Date().getFullYear());
  const [calendarData, setCalendarData] = useState<any | null>(null);
  const [loadingCalendar, setLoadingCalendar] = useState<boolean>(false);

  // Custom Festival Stock Lead Items State
  const [isAddFestivalItemModalOpen, setIsAddFestivalItemModalOpen] = useState(false);
  const [targetFestivalName, setTargetFestivalName] = useState<string>('');
  const [newFestItemName, setNewFestItemName] = useState<string>('');
  const [newFestItemScope, setNewFestItemScope] = useState<'THIS_YEAR' | 'ALL_YEARS'>('ALL_YEARS');
  const [isSubmittingFestItem, setIsSubmittingFestItem] = useState(false);

  useEffect(() => {
    fetchCategories();
  }, []);

  useEffect(() => {
    if (activeTab === 'FINANCIAL') {
      fetchReport();
    } else if (activeTab === 'CALENDAR') {
      fetchCalendarData(selectedCalendarYear);
    }
  }, [activeTab, period, selectedCalendarYear]);

  const fetchCategories = async () => {
    try {
      const res = await api.get('/categories');
      setCategories(res.data);
    } catch (e) {
      console.error(e);
    }
  };

  const fetchReport = async () => {
    setLoading(true);
    try {
      let url = `/reports/sales-summary?period=${period}`;
      if (period === 'custom' && customStartDate) {
        url += `&start_date=${customStartDate}&end_date=${customEndDate}`;
      }
      const res = await api.get(url);
      setReport(res.data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };


  const fetchCategoryBoom = async (mode = boomMode) => {
    setLoadingBoom(true);
    try {
      const res = await api.get(`/reports/category-boom?mode=${mode}`);
      setCategoryBoomData(res.data);
    } catch (e) {
      console.error('Failed to fetch category boom data', e);
    } finally {
      setLoadingBoom(false);
    }
  };

  const fetchCalendarData = async (year: number) => {
    setLoadingCalendar(true);
    try {
      const res = await api.get(`/reports/seasonal-calendar?year=${year}`);
      setCalendarData(res.data);
    } catch (e) {
      console.error('Failed to fetch festival calendar data', e);
    } finally {
      setLoadingCalendar(false);
    }
  };

  const handleOpenAddFestItem = (festivalName: string) => {
    setTargetFestivalName(festivalName);
    setNewFestItemName('');
    setNewFestItemScope('ALL_YEARS');
    setIsAddFestivalItemModalOpen(true);
  };

  const handleSaveCustomFestItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFestItemName.trim() || !targetFestivalName) return;
    setIsSubmittingFestItem(true);
    try {
      await api.post('/reports/festival-custom-item', {
        festival_name: targetFestivalName,
        item_name: newFestItemName.trim(),
        scope: newFestItemScope,
        year: selectedCalendarYear
      });
      setIsAddFestivalItemModalOpen(false);
      setNewFestItemName('');
      fetchCalendarData(selectedCalendarYear);
    } catch (err) {
      console.error('Failed to add custom festival item', err);
      alert('Failed to save festival item.');
    } finally {
      setIsSubmittingFestItem(false);
    }
  };

  const handleDeleteCustomFestItem = async (itemId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await api.delete(`/reports/festival-custom-item/${itemId}`);
      fetchCalendarData(selectedCalendarYear);
    } catch (err) {
      console.error('Failed to delete custom festival item', err);
      alert('Failed to delete item.');
    }
  };

  const handleExportSalesExcel = async () => {
    setExportingSales(true);
    try {
      let url = `/reports/export/sales-excel?period=${salesExportPeriod}`;
      if (period === 'custom' && customStartDate) {
        url += `&start_date=${customStartDate}&end_date=${customEndDate}`;
      }
      const response = await api.get(url, { responseType: 'blob', timeout: 180000 });
      const blobUrl = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = blobUrl;
      link.setAttribute('download', `DollyToys_SalesReport_${salesExportPeriod}_${new Date().toISOString().slice(0,10)}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (err: any) {
      alert('Failed to download Sales Excel report. Please retry.');
    } finally {
      setExportingSales(false);
    }
  };

  const handleExportInventoryExcel = async () => {
    setExportingInv(true);
    try {
      let url = '/reports/export/inventory-excel';
      if (invExportCategory) {
        url += `?category_id=${invExportCategory}`;
      }
      const response = await api.get(url, { responseType: 'blob', timeout: 180000 });
      const blobUrl = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = blobUrl;
      link.setAttribute('download', `DollyToys_StockCatalog_${new Date().toISOString().slice(0,10)}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (err: any) {
      alert('Failed to download Inventory Excel catalog.');
    } finally {
      setExportingInv(false);
    }
  };

  const deadStock = report?.dead_stock_summary?.dead_stock_products || report?.dead_stock || [];
  const totalTrapped = report?.dead_stock_summary?.total_trapped_capital ?? report?.dead_stock_trapped ?? 0;

  return (
    <div className="h-full flex flex-col p-4 bg-slate-100 dark:bg-slate-950 overflow-hidden space-y-3 select-none">
      {/* Top Header & Tab Switcher */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-pink-500" />
            Financial Intelligence, YoY Trends & Festival Calendar
          </h1>
          <p className="text-xs text-slate-500">
            P&L Audit • Custom Date Ranges • Raincoat & Festive YoY Growth • Category Boom Radar • Perpetual Indian Festival Planner.
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center space-x-1.5 bg-white dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs font-bold shadow-xs">
          {[
            { id: 'FINANCIAL', label: '📊 Financial P&L', icon: DollarSign },
            { id: 'ITEM_SALES', label: '🛍️ Product Sales', icon: Package },
            { id: 'ALL_REPORTS', label: '📋 All Reports Hub', icon: FileSpreadsheet },
            { id: 'CALENDAR', label: '🪔 Festivals & Seasons', icon: CalendarDays },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl transition-all ${
                activeTab === tab.id
                  ? 'bg-pink-600 text-white shadow-md shadow-pink-600/30'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: FINANCIAL P&L SUMMARY (WITH CUSTOM RANGE) */}
      {activeTab === 'FINANCIAL' && (
        <div className="flex-1 flex flex-col space-y-3 overflow-hidden">
          {/* Controls Bar: Periods + Custom Range Date Pickers + Excel Exports */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs text-xs">
            {/* Period Tabs */}
            <div className="flex items-center space-x-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl flex-wrap">
              {[
                { id: 'daily', label: '⚡ Today' },
                { id: 'monthly', label: '📆 This Month' },
                { id: 'yearly', label: '📅 This Year' },
                { id: 'all', label: '📁 All Time' },
                { id: 'custom', label: '🎯 Custom Range' },
              ].map((p) => (
                <button
                  key={p.id}
                  onClick={() => setPeriod(p.id as any)}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-all text-xs flex items-center space-x-1.5 ${
                    period === p.id
                      ? 'bg-pink-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>{p.label}</span>
                </button>
              ))}
            </div>

            {/* Custom Date Range Picker (Shown when Custom Range is active) */}
            {period === 'custom' && (
              <div className="animate-in fade-in">
                <CustomDateRangePicker
                  startDate={customStartDate}
                  endDate={customEndDate}
                  onChange={(s, e) => {
                    setCustomStartDate(s);
                    setCustomEndDate(e);
                  }}
                  onApply={fetchReport}
                  loading={loading}
                />
              </div>
            )}

            {/* Excel Download Group (Item 24: Week/Month/Year/All Presets) */}
            <div className="flex items-center space-x-2">
              <div className="flex items-center space-x-1 border rounded-xl p-1 bg-slate-50 dark:bg-slate-800">
                <select
                  value={salesExportPeriod}
                  onChange={(e) => setSalesExportPeriod(e.target.value)}
                  className="bg-transparent border-0 text-xs font-bold text-slate-700 dark:text-slate-300 focus:outline-none pr-1"
                >
                  <option value="daily">⚡ Today Only</option>
                  <option value="monthly">📆 This Month</option>
                  <option value="yearly">📅 This Year</option>
                  <option value="all">📁 All-Time Full Archive</option>
                  {period === 'custom' && <option value="custom">🎯 Custom Date Range</option>}
                </select>
                <button
                  onClick={handleExportSalesExcel}
                  disabled={exportingSales}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg flex items-center space-x-1 transition-all disabled:opacity-50 text-xs shadow-xs"
                >
                  {exportingSales ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{exportingSales ? 'Generating Sales Report...' : 'Export Sales Excel (.xlsx)'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Loading Indicator Banner */}
          {loading && (
            <div className="flex items-center justify-center space-x-2 py-2 px-4 bg-pink-50/90 dark:bg-pink-950/40 border border-pink-200 dark:border-pink-900/60 text-pink-700 dark:text-pink-300 rounded-2xl text-xs font-semibold animate-pulse shrink-0">
              <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
              <span>Calculating P&L, wholesale COGS, margins, and sales metrics for selected date range...</span>
            </div>
          )}

          {/* Financial KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-2.5 shrink-0">
            <div className="p-3.5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between space-y-1">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Gross Turnover</span>
              <div className="text-lg sm:text-xl font-black font-mono text-slate-800 dark:text-white truncate" title={formatINR(report?.total_sales ?? 0)}>
                {formatINR(report?.total_sales ?? 0)}
              </div>
              <span className="text-[10px] text-slate-400 block leading-tight min-h-[28px]">
                {report?.bill_count ?? 0} Bills • {report?.total_units_sold ?? 0} Items Sold
              </span>
            </div>

            <div className="p-3.5 bg-white dark:bg-slate-900 rounded-2xl border border-amber-200/60 dark:border-amber-900/40 bg-amber-50/10 dark:bg-amber-950/10 shadow-xs flex flex-col justify-between space-y-1">
              <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider block">Returns & Refunds</span>
              <div className="text-lg sm:text-xl font-black font-mono text-amber-600 dark:text-amber-400 truncate" title={formatINR(report?.total_refunds ?? 0)}>
                {formatINR(report?.total_refunds ?? 0)}
              </div>
              <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 block leading-tight min-h-[28px]">
                {(report?.cash_refunds ?? 0) > 0
                  ? `${formatINR(report?.cash_refunds)} Cash Out • ${report?.refund_count ?? 0} Returns`
                  : (report?.exchange_refunds ?? 0) > 0
                    ? `${report?.refund_count ?? 0} Exchanges (${formatINR(report?.exchange_refunds)})`
                    : `${report?.refund_count ?? 0} Return Vouchers`}
              </span>
            </div>

            <div className="p-3.5 bg-white dark:bg-slate-900 rounded-2xl border border-purple-200/60 dark:border-purple-900/40 bg-purple-50/20 dark:bg-purple-950/10 shadow-xs flex flex-col justify-between space-y-1">
              <span className="text-[11px] font-bold text-purple-600 dark:text-purple-400 uppercase tracking-wider block">Net GST Liability</span>
              <div className="text-lg sm:text-xl font-black font-mono text-purple-600 dark:text-purple-400 truncate" title={formatINR(report?.net_tax ?? report?.total_tax ?? 0)}>
                {formatINR(report?.net_tax ?? report?.total_tax ?? 0)}
              </div>
              <span className="text-[10px] font-bold text-purple-600 dark:text-purple-400 block leading-tight min-h-[28px]">
                {(report?.returned_tax ?? 0) > 0
                  ? `Collected ${formatINR(report?.gross_tax ?? 0)} − Refunded ${formatINR(report?.returned_tax ?? 0)}`
                  : 'CGST + SGST (Tax Reserve)'}
              </span>
            </div>

            <div className="p-3.5 bg-white dark:bg-slate-900 rounded-2xl border border-blue-200/60 dark:border-blue-900/40 bg-blue-50/20 dark:bg-blue-950/10 shadow-xs flex flex-col justify-between space-y-1">
              <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider block">COGS (Wholesale Cost)</span>
              <div className="text-lg sm:text-xl font-black font-mono text-blue-600 dark:text-blue-400 truncate" title={formatINR(report?.total_cogs ?? 0)}>
                {formatINR(report?.total_cogs ?? 0)}
              </div>
              <span className="text-[10px] text-slate-400 block leading-tight min-h-[28px]">
                {(report?.returned_cogs ?? 0) > 0
                  ? `Net (Gross ${formatINR(report?.gross_cogs ?? 0)} − Restocked ${formatINR(report?.returned_cogs ?? 0)})`
                  : 'Wholesale Cost of Sold Items'}
              </span>
            </div>

            <div className="p-3.5 bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200/60 dark:border-emerald-900/40 bg-emerald-50/20 dark:bg-emerald-950/10 shadow-xs flex flex-col justify-between space-y-1">
              <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">Trading Gross Margin</span>
              <div className="text-lg sm:text-xl font-black font-mono text-emerald-600 dark:text-emerald-400 truncate" title={formatINR(report?.gross_profit ?? 0)}>
                {formatINR(report?.gross_profit ?? 0)}
              </div>
              <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 block leading-tight min-h-[28px]">
                Margin: {report?.gross_margin_percent ?? 0}% (Net Sales − COGS)
              </span>
            </div>

            <div className="p-3.5 bg-white dark:bg-slate-900 rounded-2xl border border-rose-200/60 dark:border-rose-900/40 shadow-xs flex flex-col justify-between space-y-1">
              <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider block">Operating Expenses</span>
              <div className="text-lg sm:text-xl font-black font-mono text-rose-600 dark:text-rose-400 truncate" title={formatINR(report?.expenses_total ?? 0)}>
                {formatINR(report?.expenses_total ?? 0)}
              </div>
              <span className="text-[10px] text-slate-400 block leading-tight min-h-[28px]">
                Shop Rent, Staff, Electricity & Misc
              </span>
            </div>

            <div className="p-3.5 bg-gradient-to-tr from-pink-600 to-purple-600 text-white rounded-2xl shadow-md flex flex-col justify-between space-y-1">
              <span className="text-[11px] font-bold text-pink-200 uppercase tracking-wider block">Take-Home Net Profit</span>
              <div className="text-lg sm:text-xl font-black font-mono truncate" title={formatINR(report?.take_home_net_profit ?? 0)}>
                {formatINR(report?.take_home_net_profit ?? 0)}
              </div>
              <span className="text-[10px] text-pink-100 block leading-tight min-h-[28px]">
                Turnover − Refunds − GST − COGS − OPEX
              </span>
            </div>
          </div>

          {/* P&L Formula Helper Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-slate-100/70 dark:bg-slate-800/50 rounded-xl text-[11px] text-slate-500 dark:text-slate-400 border border-slate-200/50 dark:border-slate-700/50 shrink-0">
            <div className="flex items-center space-x-1.5 flex-wrap">
              <span className="font-semibold text-slate-700 dark:text-slate-300">📊 P&L Accounting Math:</span>
              <span>Turnover ({formatINR(report?.total_sales ?? 0)})</span>
              <span>−</span>
              <span>Cash Refunds ({formatINR(report?.cash_refunds ?? 0)})</span>
              <span>−</span>
              <span className="font-bold text-purple-600 dark:text-purple-400">
                Net GST ({formatINR(report?.net_tax ?? report?.total_tax ?? 0)}
                {(report?.returned_tax ?? 0) > 0 ? ` [Collected ${formatINR(report?.gross_tax ?? 0)} − Refunded ${formatINR(report?.returned_tax ?? 0)}]` : ''})
              </span>
              <span>−</span>
              <span>Net COGS ({formatINR(report?.total_cogs ?? 0)})</span>
              <span>−</span>
              <span>Expenses ({formatINR(report?.expenses_total ?? 0)})</span>
              <span>=</span>
              <span className="font-bold text-pink-600 dark:text-pink-400 font-mono">Net Profit {formatINR(report?.take_home_net_profit ?? 0)}</span>
            </div>
          </div>

          {/* Fast Moving & Dead Stock Row */}
          <div className="flex-1 grid grid-cols-12 gap-3 overflow-hidden">
            {/* Fast Movers */}
            <div className="col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col overflow-hidden">
              <h3 className="font-bold text-xs uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-orange-500" />
                Fast-Moving Velocity Products
              </h3>
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {report?.fast_moving_products?.length === 0 ? (
                  <div className="text-center py-12 text-slate-400 text-xs">No sales recorded for this period</div>
                ) : (
                  report?.fast_moving_products?.map((p: any, idx: number) => (
                    <div key={idx} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-slate-800 dark:text-white block">{p.name}</span>
                        <span className="text-[10px] text-slate-400 font-mono">Barcode: {p.barcode}</span>
                      </div>
                      <div className="text-right">
                        <span className="font-bold text-pink-600 block">{p.quantity_sold} pcs sold</span>
                        <span className="text-[10px] font-mono text-slate-500">{formatINR(p.revenue)}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Dead Stock Watchlist */}
            <div className="col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col overflow-hidden">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-xs uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-amber-500" />
                  Dead Stock Watchlist (&gt;1 Year Unsold)
                </h3>
                <span className="text-[10px] font-bold text-rose-600 font-mono">
                  Trapped Capital: {formatINR(totalTrapped)}
                </span>
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {deadStock.length === 0 ? (
                  <div className="text-center py-12 text-slate-400 text-xs">Zero dead stock! Catalog moving efficiently.</div>
                ) : (
                  deadStock.slice(0, 15).map((d: any, idx: number) => (
                    <div key={idx} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-slate-800 dark:text-white block">{d.name}</span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {d.size ? `Size: ${d.size} • ` : ''}{d.stock_quantity} pcs in stock
                        </span>
                      </div>
                      <span className="font-bold font-mono text-rose-600">
                        {formatINR(d.trapped_capital ?? d.capital_trapped ?? (d.stock_quantity * d.purchase_price))}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* TAB 2: ITEM-WISE PRODUCT SALES & SEARCH */}
      {activeTab === 'ITEM_SALES' && (
        <ProductSalesTab categories={categories} />
      )}

      {/* TAB 3: ALL REPORTS HUB (CENTRALIZED DOWNLOAD CENTER) */}
      {activeTab === 'ALL_REPORTS' && (
        <div className="flex-1 flex flex-col space-y-3 overflow-hidden">
          {/* Universal Controls Bar: Period Filter + Custom Range + Year + Search */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs text-xs shrink-0">
            {/* Period Filters */}
            <div className="flex items-center space-x-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl flex-wrap">
              {[
                { id: 'daily', label: '⚡ Today' },
                { id: 'monthly', label: '📆 This Month' },
                { id: 'yearly', label: '📅 This Year' },
                { id: 'all', label: '📁 All Time' },
                { id: 'custom', label: '🎯 Custom Range' },
              ].map((p) => (
                <button
                  key={p.id}
                  onClick={() => setHubPeriod(p.id as any)}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-all text-xs ${
                    hubPeriod === p.id
                      ? 'bg-pink-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Custom Range Picker */}
            {hubPeriod === 'custom' && (
              <div className="animate-in fade-in">
                <CustomDateRangePicker
                  startDate={hubCustomStartDate}
                  endDate={hubCustomEndDate}
                  onChange={(s, e) => {
                    setHubCustomStartDate(s);
                    setHubCustomEndDate(e);
                  }}
                  showApplyButton={false}
                  align="auto"
                />
              </div>
            )}

            {/* Right side: Seasonal Year Selector + Search Box */}
            <div className="flex items-center space-x-2 flex-1 sm:flex-initial justify-end">
              <div className="flex items-center space-x-1.5 bg-slate-50 dark:bg-slate-800/80 px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700">
                <span className="text-[11px] font-bold text-slate-500">Seasonal Year:</span>
                <select
                  value={hubYear}
                  onChange={(e) => setHubYear(Number(e.target.value))}
                  className="bg-transparent border-0 font-bold text-xs text-pink-600 focus:outline-none"
                >
                  {[2024, 2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032].map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>

              <div className="relative w-48 sm:w-60">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filter reports by keyword..."
                  value={hubSearchQuery}
                  onChange={(e) => setHubSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:outline-none focus:border-pink-500"
                />
              </div>
            </div>
          </div>

          {/* Subheader Banner */}
          <div className="px-4 py-2.5 bg-gradient-to-r from-pink-50 via-purple-50 to-indigo-50 dark:from-slate-900 dark:via-purple-950/20 dark:to-slate-900 border border-pink-100 dark:border-slate-800 rounded-2xl flex items-center justify-between shrink-0 text-xs">
            <div className="flex items-center space-x-2">
              <FileSpreadsheet className="w-4 h-4 text-pink-600" />
              <span className="font-bold text-slate-700 dark:text-slate-200">
                Centralized Business Audit & Financial Download Center
              </span>
              <span className="text-slate-400">•</span>
              <span className="text-slate-500 dark:text-slate-400 text-[11px]">
                Showing {filteredHubReports.length} of {hubReports.length} Official Registers • Formatted with Landed COGS, Realized Gross Margins, and Tax Liabilities
              </span>
            </div>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
              Active Range: {hubPeriod === 'custom' ? `${hubCustomStartDate} to ${hubCustomEndDate}` : hubPeriod.toUpperCase()}
            </span>
          </div>

          {/* Reports Grid (2 columns on lg screens, scrollable) */}
          <div className="flex-1 overflow-y-auto pr-1">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pb-2">
              {filteredHubReports.map((item) => {
                const IconComponent = item.icon;
                const isDownloading = downloadingHubReport === item.id;

                return (
                  <div
                    key={item.id}
                    className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs hover:border-pink-300 dark:hover:border-pink-900/60 transition-all flex flex-col justify-between space-y-3"
                  >
                    <div>
                      {/* Top Header: Badge, Format, Icon, Title */}
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="flex items-center space-x-2.5">
                          <div className={`p-2 rounded-xl shrink-0 ${item.iconColor}`}>
                            <IconComponent className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="flex items-center space-x-1.5 flex-wrap gap-y-1">
                              <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-md ${item.badgeClass}`}>
                                {item.badge}
                              </span>
                              <span className="text-[9px] font-mono font-bold text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                                {item.format}
                              </span>
                            </div>
                            <h3 className="font-bold text-sm text-slate-900 dark:text-white mt-1">
                              {item.title}
                            </h3>
                          </div>
                        </div>
                      </div>

                      {/* Summary */}
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {item.summary}
                      </p>

                      {/* Key Parameters Chips */}
                      <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                          Audited Parameters & Columns:
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {item.keyMetrics.map((metric, mIdx) => (
                            <span
                              key={mIdx}
                              className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium"
                            >
                              {metric}
                            </span>
                          ))}
                        </div>
                      </div>

                      {/* Accounting Note */}
                      <div className="mt-2.5 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/60 dark:border-slate-700/60 text-[10px] text-slate-500 dark:text-slate-400 flex items-start space-x-1.5">
                        <span className="font-bold text-slate-600 dark:text-slate-300 shrink-0">💡 Math Note:</span>
                        <span>{item.accountingRule}</span>
                      </div>
                    </div>

                    {/* Bottom Action Button */}
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                      <span className="text-[10px] text-slate-400 font-mono">
                        Instant Excel Export (.xlsx)
                      </span>
                      <div className="flex items-center space-x-2">
                        {item.id === 'pnl_statement' && (
                          <button
                            onClick={handlePrintPnlPdf}
                            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl flex items-center space-x-1.5 text-xs shadow-xs transition-all cursor-pointer"
                            title="Open print dialog to save Executive P&L as PDF with GST collected vs refunded tracking"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Print / Save PDF</span>
                          </button>
                        )}
                        <button
                          onClick={() => handleDownloadHubReport(item.id, item.getUrl(), item.filename)}
                          disabled={isDownloading}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl flex items-center space-x-1.5 text-xs shadow-xs transition-all disabled:opacity-50 cursor-pointer"
                        >
                          {isDownloading ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Generating Report...</span>
                            </>
                          ) : (
                            <>
                              <Download className="w-3.5 h-3.5" />
                              <span>Download Excel (.xlsx)</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredHubReports.length === 0 && (
              <div className="text-center py-16 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
                <Search className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                <h4 className="font-bold text-sm text-slate-700 dark:text-slate-300">No matching reports found</h4>
                <p className="text-xs text-slate-400">Try searching with a different keyword like "sales", "cogs", "tax", "pnl", or "stock".</p>
                <button
                  onClick={() => setHubSearchQuery('')}
                  className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs font-bold text-pink-600 hover:bg-pink-50"
                >
                  Clear Search Filter
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PERPETUAL INDIAN FESTIVAL & SEASONAL CALENDAR */}
      {activeTab === 'CALENDAR' && (
        <div className="flex-1 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 flex flex-col space-y-3 overflow-hidden">
          {/* Calendar Header with Year Selector */}
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-pink-500" />
                Perpetual Indian Festival & Seasonal Retail Planner
              </h2>
              <p className="text-xs text-slate-500">
                Diwali, Holi, Ganesh Chaturthi, Makar Sankranti, Eid, Back to School & Monsoon stocking countdowns.
              </p>
            </div>

            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-slate-500">Year:</span>
              
              <div className="flex items-center space-x-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                <button
                  onClick={() => setSelectedCalendarYear(prev => Math.max(2020, prev - 1))}
                  className="px-2 py-1 rounded-lg text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 shadow-xs"
                  title="Previous Year"
                >
                  ◀
                </button>

                {[2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032].map((yr) => (
                  <button
                    key={yr}
                    onClick={() => setSelectedCalendarYear(yr)}
                    className={`px-2 py-1 rounded-lg text-xs font-bold transition-all ${
                      selectedCalendarYear === yr
                        ? 'bg-pink-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    {yr}
                  </button>
                ))}

                <button
                  onClick={() => setSelectedCalendarYear(prev => Math.min(2075, prev + 1))}
                  className="px-2 py-1 rounded-lg text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 shadow-xs"
                  title="Next Year (2033, 2034, 2035...)"
                >
                  ▶
                </button>
              </div>

              {/* Direct Year Dropdown for 2024-2060+ */}
              <select
                value={selectedCalendarYear}
                onChange={(e) => setSelectedCalendarYear(Number(e.target.value))}
                className="px-2.5 py-1.5 bg-white dark:bg-slate-800 border rounded-xl font-bold text-xs text-pink-600 focus:outline-none"
              >
                {Array.from({ length: 40 }, (_, i) => 2024 + i).map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Today's Active Festival Banner (If today matches a festival) */}
          {calendarData?.has_active_festival_today && (
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-amber-500 via-pink-500 to-rose-500 text-white shadow-md flex items-center justify-between animate-pulse">
              <div className="flex items-center space-x-3">
                <span className="text-2xl">🎉</span>
                <div>
                  <h3 className="font-black text-sm">
                    Today is {calendarData.today_festivals.map((f: any) => f.name).join(', ')}!
                  </h3>
                  <p className="text-xs text-amber-100">Wishing you a high-sales day! Send 1-click WhatsApp festive greetings to your customers.</p>
                </div>
              </div>
              <a
                href="/customers"
                className="px-4 py-2 rounded-xl bg-white text-slate-900 font-bold text-xs shadow-sm hover:bg-amber-50"
              >
                Send Customer WhatsApp Wishes
              </a>
            </div>
          )}

          {/* Festival Cards Grid */}
          <div className="flex-1 overflow-y-auto grid grid-cols-3 gap-3 pr-1">
            {calendarData?.festivals?.map((fest: any, idx: number) => (
              <div
                key={idx}
                className={`p-3.5 rounded-2xl border flex flex-col justify-between space-y-2 transition-all ${
                  fest.is_today
                    ? 'border-2 border-pink-500 bg-pink-50 dark:bg-pink-950/30 shadow-md'
                    : fest.is_upcoming
                    ? 'border-emerald-300 bg-emerald-50/40 dark:bg-emerald-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-lg">{fest.icon}</span>
                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                      fest.is_today ? 'bg-pink-600 text-white animate-bounce' :
                      fest.is_upcoming ? 'bg-emerald-600 text-white font-bold' :
                      'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    }`}>
                      {fest.status_text}
                    </span>
                  </div>

                  <h4 className="font-black text-xs text-slate-900 dark:text-white">{fest.name}</h4>
                  <div className="flex items-center space-x-2 text-[10px] text-slate-500 font-mono mt-0.5">
                    <span>Date: <strong>{fest.date}</strong></span>
                    <span>• {fest.season}</span>
                  </div>
                </div>

                {/* Recommended Stock & Custom Stock Lead Checklist */}
                <div className="space-y-1.5 pt-1.5 border-t border-slate-200 dark:border-slate-700/60">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      Stock Lead: {fest.stock_lead_days}d prior
                    </span>
                    <button
                      onClick={() => handleOpenAddFestItem(fest.name)}
                      className="text-[10px] font-bold text-pink-600 hover:text-pink-700 flex items-center gap-0.5 px-1.5 py-0.5 rounded-md hover:bg-pink-50 dark:hover:bg-pink-950/40 border border-pink-200 dark:border-pink-900/50"
                      title="Add custom stock item for this festival"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Item</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {/* Default Recommended Stock */}
                    {fest.recommended_stock.map((item: string, i: number) => (
                      <span key={i} className="text-[9px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-700 border text-slate-700 dark:text-slate-300 font-medium">
                        {item}
                      </span>
                    ))}

                    {/* Custom Store Owner Stock Lead Items */}
                    {fest.custom_stock?.map((cItem: any) => (
                      <span
                        key={cItem.id}
                        className="text-[9px] px-1.5 py-0.5 rounded bg-pink-100 dark:bg-pink-950/80 border border-pink-300 dark:border-pink-800 text-pink-800 dark:text-pink-200 font-bold flex items-center gap-1 shadow-2xs"
                      >
                        <span>{cItem.item_name}</span>
                        <span className="text-[8px] font-mono opacity-80">
                          ({cItem.scope === 'ALL_YEARS' ? 'All Years' : `${cItem.year}`})
                        </span>
                        <button
                          onClick={(e) => handleDeleteCustomFestItem(cItem.id, e)}
                          className="hover:text-rose-600 text-pink-500 font-black ml-0.5 text-[10px] cursor-pointer"
                          title="Remove this custom item"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal: Add Custom Festival Stock Lead */}
      {isAddFestivalItemModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl p-6 w-full max-w-md space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h2 className="font-black text-sm text-slate-800 dark:text-white flex items-center gap-1.5">
                  <Tag className="w-4 h-4 text-pink-500" />
                  Add Custom Stock Lead Item
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-0.5 truncate max-w-xs">
                  For: <span className="font-bold text-pink-600">{targetFestivalName}</span>
                </p>
              </div>
              <button onClick={() => setIsAddFestivalItemModalOpen(false)} className="text-slate-400 hover:text-slate-600 font-bold text-base">✕</button>
            </div>

            <form onSubmit={handleSaveCustomFestItem} className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Item / Product to Stock *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. Colourful Dhoti kurta, Light Dandiya Sets, Red Santa Frock"
                  value={newFestItemName}
                  onChange={(e) => setNewFestItemName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-800 border-2 border-pink-400 rounded-xl font-bold focus:outline-none focus:border-pink-600 text-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                  Scope / Duration *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNewFestItemScope('THIS_YEAR')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      newFestItemScope === 'THIS_YEAR'
                        ? 'border-pink-500 bg-pink-50 dark:bg-pink-950/40 text-pink-700 dark:text-pink-300 font-bold shadow-xs'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs">📅</span>
                      <span className="font-bold">Only This Year ({selectedCalendarYear})</span>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">Appears only in {selectedCalendarYear} calendar</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setNewFestItemScope('ALL_YEARS')}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      newFestItemScope === 'ALL_YEARS'
                        ? 'border-pink-500 bg-pink-50 dark:bg-pink-950/40 text-pink-700 dark:text-pink-300 font-bold shadow-xs'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs">♾️</span>
                      <span className="font-bold">All Years (Every Year)</span>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">Recurs annually for this festival</p>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end space-x-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setIsAddFestivalItemModalOpen(false)}
                  className="px-4 py-2 rounded-xl border text-slate-600 font-bold text-xs hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingFestItem || !newFestItemName.trim()}
                  className="px-4 py-2 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs shadow-md shadow-pink-600/20 disabled:opacity-50"
                >
                  {isSubmittingFestItem ? 'Saving...' : 'Save Stock Lead'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
