import React, { useState, useEffect, useMemo } from 'react';
import api from '../../utils/api';
import { formatINR } from '../../utils/formatters';
import {
  X,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Download,
  Package,
  Layers,
  TrendingUp,
  Tag,
  Shirt,
  DollarSign,
  Percent,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Ruler,
  RotateCcw
} from 'lucide-react';

interface SubcategoryProductsModalProps {
  isOpen: boolean;
  onClose: () => void;
  categoryId: number;
  categoryName: string;
  subcategoryId: number;
  subcategoryName: string;
  defaultPeriod?: string;
}

export const SubcategoryProductsModal: React.FC<SubcategoryProductsModalProps> = ({
  isOpen,
  onClose,
  categoryId,
  categoryName,
  subcategoryId,
  subcategoryName,
  defaultPeriod = 'this_month'
}) => {
  const [period, setPeriod] = useState<string>(defaultPeriod);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<any>(null);

  // Filters & Sorting
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedSleeve, setSelectedSleeve] = useState<string>('ALL');
  const [selectedStyle, setSelectedStyle] = useState<string>('ALL');
  const [selectedSize, setSelectedSize] = useState<string>('ALL');
  const [stockFilter, setStockFilter] = useState<'ALL' | 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK'>('ALL');
  const [sortField, setSortField] = useState<string>('stock_hold_value');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [pageSize, setPageSize] = useState<number>(50);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Sync default period
  useEffect(() => {
    if (defaultPeriod) {
      setPeriod(defaultPeriod);
    }
  }, [defaultPeriod]);

  // Handle ESC key to close
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Fetch subcategory products
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    const fetchProducts = async () => {
      try {
        setLoading(true);
        setError(null);
        const res = await api.get('/bi/subcategory-products', {
          params: {
            category_id: categoryId,
            subcategory_id: subcategoryId,
            period: period
          }
        });
        if (isMounted) {
          setData(res.data);
          setCurrentPage(1);
        }
      } catch (err: any) {
        if (isMounted) {
          setError(err?.response?.data?.detail || 'Failed to load subcategory products');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchProducts();
    return () => {
      isMounted = false;
    };
  }, [isOpen, categoryId, subcategoryId, period]);

  // Sorting helper
  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortOrder(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('desc');
    }
    setCurrentPage(1);
  };

  // Filtered & Sorted products list
  const filteredProducts = useMemo(() => {
    if (!data || !data.products) return [];

    let list = [...data.products];

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter((p: any) =>
        (p.name || '').toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.size || '').toLowerCase().includes(q) ||
        (p.color || '').toLowerCase().includes(q) ||
        (p.sleeve_type || '').toLowerCase().includes(q) ||
        (p.style_pattern || '').toLowerCase().includes(q)
      );
    }

    // Sleeve filter
    if (selectedSleeve !== 'ALL') {
      list = list.filter((p: any) => p.sleeve_type === selectedSleeve);
    }

    // Style filter (exact token match so e.g. 'TP' never partially matches unrelated tags)
    if (selectedStyle !== 'ALL') {
      list = list.filter((p: any) =>
        (p.style_pattern || '')
          .split(',')
          .map((s: string) => s.trim())
          .includes(selectedStyle)
      );
    }

    // Size filter
    if (selectedSize !== 'ALL') {
      list = list.filter((p: any) => {
        const pSize = (p.size && p.size !== '-') ? p.size.trim() : 'No Size';
        return pSize === selectedSize;
      });
    }

    // Stock status filter
    if (stockFilter === 'IN_STOCK') {
      list = list.filter((p: any) => p.stock_quantity > 0);
    } else if (stockFilter === 'LOW_STOCK') {
      list = list.filter((p: any) => p.stock_quantity > 0 && p.stock_quantity <= 3);
    } else if (stockFilter === 'OUT_OF_STOCK') {
      list = list.filter((p: any) => p.stock_quantity <= 0);
    }

    // Sort
    list.sort((a: any, b: any) => {
      let aVal = a[sortField];
      let bVal = b[sortField];

      if (typeof aVal === 'string') {
        aVal = (aVal || '').toLowerCase();
        bVal = (bVal || '').toLowerCase();
        return sortOrder === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }

      aVal = Number(aVal) || 0;
      bVal = Number(bVal) || 0;
      return sortOrder === 'asc' ? aVal - bVal : bVal - aVal;
    });

    return list;
  }, [data, searchQuery, selectedSleeve, selectedStyle, selectedSize, stockFilter, sortField, sortOrder]);

  // Live aggregate totals across all filtered products (not just current page)
  const filteredTotals = useMemo(() => {
    const totalProducts = filteredProducts.length;
    const totalInStock = filteredProducts.reduce((acc: number, p: any) => acc + (p.stock_quantity || 0), 0);
    const totalStockHold = filteredProducts.reduce((acc: number, p: any) => acc + (p.stock_hold_value || 0), 0);
    const totalUnitsSold = filteredProducts.reduce((acc: number, p: any) => acc + (p.units_sold || 0), 0);
    const totalReturnedUnits = filteredProducts.reduce((acc: number, p: any) => acc + (p.returned_units || 0), 0);
    const totalNetUnitsSold = filteredProducts.reduce((acc: number, p: any) => acc + (p.net_units_sold ?? Math.max(0, (p.units_sold || 0) - (p.returned_units || 0))), 0);
    const totalNetSales = filteredProducts.reduce((acc: number, p: any) => acc + (p.net_sales || 0), 0);
    const totalNetProfit = filteredProducts.reduce((acc: number, p: any) => acc + (p.net_profit || 0), 0);
    const marginPct = totalNetSales > 0 ? (totalNetProfit / totalNetSales) * 100 : 0;
    const avail = totalNetUnitsSold + totalInStock;
    const strPct = avail > 0 ? (totalNetUnitsSold / avail) * 100 : 0;

    return {
      totalProducts,
      totalInStock,
      totalStockHold: Math.round(totalStockHold * 100) / 100,
      totalUnitsSold,
      totalReturnedUnits,
      totalNetUnitsSold,
      totalNetSales: Math.round(totalNetSales * 100) / 100,
      totalNetProfit: Math.round(totalNetProfit * 100) / 100,
      marginPct: Math.round(marginPct * 100) / 100,
      strPct: Math.round(strPct * 100) / 100
    };
  }, [filteredProducts]);

  const isFiltered = useMemo(() => {
    return (
      selectedSleeve !== 'ALL' ||
      selectedStyle !== 'ALL' ||
      selectedSize !== 'ALL' ||
      stockFilter !== 'ALL' ||
      searchQuery.trim() !== ''
    );
  }, [selectedSleeve, selectedStyle, selectedSize, stockFilter, searchQuery]);

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedSleeve('ALL');
    setSelectedStyle('ALL');
    setSelectedSize('ALL');
    setStockFilter('ALL');
    setCurrentPage(1);
  };

  // Pagination
  const totalPages = Math.ceil(filteredProducts.length / pageSize) || 1;
  const paginatedProducts = useMemo(() => {
    if (pageSize === 0) return filteredProducts;
    const start = (currentPage - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [filteredProducts, currentPage, pageSize]);

  // Export CSV
  const handleExportCSV = () => {
    if (!filteredProducts.length) return;

    const headers = [
      'Product Name',
      'Barcode',
      'SKU',
      'Sleeve Type',
      'Style Pattern',
      'Size',
      'Color',
      'In-Stock Qty',
      'Landed Cost (INR)',
      'Stock Hold Value (INR)',
      'Selling Price (INR)',
      'Units Sold',
      'Net Sales (INR)',
      'Net Profit (INR)',
      'Margin %',
      'Sell-Through %'
    ];

    const rows = filteredProducts.map((p: any) => [
      `"${p.name.replace(/"/g, '""')}"`,
      `"${p.barcode}"`,
      `"${p.sku}"`,
      `"${p.sleeve_type}"`,
      `"${p.style_pattern}"`,
      `"${p.size}"`,
      `"${p.color}"`,
      p.stock_quantity,
      p.average_landed_cost,
      p.stock_hold_value,
      p.selling_price,
      p.units_sold,
      p.net_sales,
      p.net_profit,
      p.margin_percent,
      p.sell_through_rate_pct
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `${subcategoryName.replace(/\s+/g, '_')}_Products_${period}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-slate-900/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-7xl max-h-[92vh] flex flex-col overflow-hidden">
        
        {/* Modal Top Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-850">
          <div>
            <div className="flex items-center space-x-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span className="uppercase tracking-wider">{categoryName}</span>
              <span>/</span>
              <span className="text-indigo-600 dark:text-indigo-400 font-bold uppercase">{subcategoryName}</span>
            </div>
            <h2 className="text-lg font-black text-slate-900 dark:text-white flex items-center gap-2 mt-0.5">
              <Shirt className="w-5 h-5 text-indigo-600" />
              {subcategoryName} Product Catalog &amp; Performance
              {data && (
                <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                  {data.summary.total_products} Items
                </span>
              )}
            </h2>
          </div>

          <div className="flex items-center space-x-2">
            {/* Period Selector */}
            <div className="inline-flex rounded-xl bg-slate-200/70 dark:bg-slate-800 p-0.5 text-xs font-medium">
              {[
                { key: 'today', label: 'Today' },
                { key: '7days', label: '7 Days' },
                { key: '30days', label: '30 Days' },
                { key: 'this_month', label: 'This Month' },
                { key: 'this_year', label: 'This Year' },
                { key: 'all_time', label: 'All Time' }
              ].map(p => (
                <button
                  key={p.key}
                  onClick={() => setPeriod(p.key)}
                  className={`px-2.5 py-1 rounded-lg transition-all ${
                    period === p.key
                      ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 font-bold shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Export CSV */}
            <button
              onClick={handleExportCSV}
              disabled={!filteredProducts.length}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
              title="Export filtered items to CSV"
            >
              <Download className="w-4 h-4" />
            </button>

            {/* Close Button */}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {loading && (
            <div className="py-24 text-center">
              <div className="w-10 h-10 border-3 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
              <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                Loading all products and sales performance for {subcategoryName}...
              </p>
            </div>
          )}

          {error && (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-center space-x-3">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <div>
                <p className="text-sm font-bold">Failed to load subcategory data</p>
                <p className="text-xs mt-0.5">{error}</p>
              </div>
            </div>
          )}

          {!loading && !error && data && (
            <>
              {/* KPI Summary Cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2.5">
                <div className="bg-slate-50 dark:bg-slate-800/80 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Total SKUs</span>
                  <span className="text-base font-black text-slate-900 dark:text-white block mt-0.5">
                    {data.summary.total_products}
                  </span>
                  <span className="text-[10px] text-slate-500 block">Listed in {subcategoryName}</span>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/80 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">In-Stock Qty</span>
                  <span className="text-base font-black text-slate-900 dark:text-white block mt-0.5">
                    {data.summary.total_in_stock_qty} pcs
                  </span>
                  <span className="text-[10px] text-slate-500 block">Available shelf stock</span>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/80 p-3 rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/30 dark:bg-indigo-950/20">
                  <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider block">Stock Hold Amount</span>
                  <span className="text-base font-black text-indigo-600 dark:text-indigo-400 block mt-0.5">
                    {formatINR(data.summary.total_stock_hold_value)}
                  </span>
                  <span className="text-[10px] text-slate-500 block">Invested purchase cost</span>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/80 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Potential Retail Val.</span>
                  <span className="text-base font-black text-slate-800 dark:text-slate-200 block mt-0.5">
                    {formatINR(data.summary.total_potential_value)}
                  </span>
                  <span className="text-[10px] text-slate-500 block">At current selling price</span>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/80 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Units Sold ({period})</span>
                  <span className="text-base font-black text-slate-900 dark:text-white block mt-0.5">
                    {data.summary.total_net_units_sold ?? data.summary.total_units_sold} pcs
                  </span>
                  <span className="text-[10px] text-slate-500 block">
                    {data.summary.total_returned_units && data.summary.total_returned_units > 0
                      ? `Net (${data.summary.total_units_sold} sold, ${data.summary.total_returned_units} ret)`
                      : 'Net units in period'}
                  </span>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/80 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Net Revenue</span>
                  <span className="text-base font-black text-slate-900 dark:text-white block mt-0.5">
                    {formatINR(data.summary.total_net_sales)}
                  </span>
                  <span className="text-[10px] text-slate-500 block">Pre-tax sales</span>
                </div>

                <div className="bg-slate-50 dark:bg-slate-800/80 p-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/30 dark:bg-emerald-950/20">
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">Net Profit</span>
                  <span className="text-base font-black text-emerald-600 dark:text-emerald-400 block mt-0.5">
                    {formatINR(data.summary.total_net_profit)}
                  </span>
                  <span className="text-[10px] text-emerald-700 dark:text-emerald-300 font-bold block">
                    {data.summary.overall_margin_percent}% Margin
                  </span>
                </div>
              </div>

              {/* Filters Bar: Search, Sleeve Pills, Stock Status */}
              <div className="bg-white dark:bg-slate-850 p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Search Input */}
                  <div className="relative flex-1 min-w-[240px]">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={e => {
                        setSearchQuery(e.target.value);
                        setCurrentPage(1);
                      }}
                      placeholder={`Search in ${data.products.length} products (name, barcode, size, color)...`}
                      className="w-full pl-9 pr-8 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    {searchQuery && (
                      <button
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Stock Status Filter & Reset */}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-slate-500 font-medium mr-1">Stock:</span>
                    {(['ALL', 'IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK'] as const).map(s => (
                      <button
                        key={s}
                        onClick={() => {
                          setStockFilter(s);
                          setCurrentPage(1);
                        }}
                        className={`px-2 py-1 rounded-lg text-xs font-semibold transition-colors ${
                          stockFilter === s
                            ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {s === 'ALL' && 'All'}
                        {s === 'IN_STOCK' && 'In Stock'}
                        {s === 'LOW_STOCK' && 'Low Stock (≤3)'}
                        {s === 'OUT_OF_STOCK' && 'Out of Stock'}
                      </button>
                    ))}

                    {isFiltered && (
                      <button
                        onClick={handleResetFilters}
                        className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg text-xs font-bold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 transition-colors ml-1"
                        title="Reset all filters to default"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset Filters</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Sleeve Filter Pills */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-xs font-bold text-slate-500 flex items-center gap-1 mr-1">
                    <Shirt className="w-3.5 h-3.5" /> Sleeve Type:
                  </span>
                  
                  <button
                    onClick={() => {
                      setSelectedSleeve('ALL');
                      setCurrentPage(1);
                    }}
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold transition-all ${
                      selectedSleeve === 'ALL'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                    }`}
                  >
                    All ({data.products.length})
                  </button>

                  {Object.entries(data.sleeve_breakdown || {}).map(([sleeve, count]: [string, any]) => (
                    <button
                      key={sleeve}
                      onClick={() => {
                        setSelectedSleeve(sleeve);
                        setCurrentPage(1);
                      }}
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold transition-all ${
                        selectedSleeve === sleeve
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                      }`}
                    >
                      {sleeve} ({count})
                    </button>
                  ))}
                </div>

                {/* Style / Pattern Filter Pills */}
                {data.style_breakdown && Object.keys(data.style_breakdown).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-xs font-bold text-slate-500 flex items-center gap-1 mr-1">
                      <Sparkles className="w-3.5 h-3.5 text-amber-500" /> Style:
                    </span>
                    
                    <button
                      onClick={() => {
                        setSelectedStyle('ALL');
                        setCurrentPage(1);
                      }}
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold transition-all ${
                        selectedStyle === 'ALL'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                      }`}
                    >
                      All ({data.products.length})
                    </button>

                    {Object.entries(data.style_breakdown || {}).map(([style, count]: [string, any]) => (
                      <button
                        key={style}
                        onClick={() => {
                          setSelectedStyle(style);
                          setCurrentPage(1);
                        }}
                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold transition-all ${
                          selectedStyle === style
                            ? 'bg-amber-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                        }`}
                      >
                        {style} ({count})
                      </button>
                    ))}
                  </div>
                )}

                {/* Size Filter Pills */}
                {data.size_breakdown && Object.keys(data.size_breakdown).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-xs font-bold text-slate-500 flex items-center gap-1 mr-1">
                      <Ruler className="w-3.5 h-3.5 text-blue-500" /> Size:
                    </span>
                    
                    <button
                      onClick={() => {
                        setSelectedSize('ALL');
                        setCurrentPage(1);
                      }}
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold transition-all ${
                        selectedSize === 'ALL'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                      }`}
                    >
                      All ({data.products.length})
                    </button>

                    {Object.entries(data.size_breakdown || {}).map(([sz, count]: [string, any]) => (
                      <button
                        key={sz}
                        onClick={() => {
                          setSelectedSize(sz);
                          setCurrentPage(1);
                        }}
                        className={`px-2.5 py-0.5 rounded-full text-xs font-bold transition-all ${
                          selectedSize === sz
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                        }`}
                      >
                        {sz} ({count})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Products Table */}
              <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300 uppercase tracking-wider font-bold border-b border-slate-200 dark:border-slate-700 select-none">
                      <tr>
                        <th 
                          onClick={() => handleSort('name')}
                          className="py-2.5 px-3 cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 min-w-[200px]"
                        >
                          <div className="flex items-center space-x-1">
                            <span>Product &amp; SKU</span>
                            {sortField === 'name' ? (
                              sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />
                            ) : (
                              <ArrowUpDown className="w-3 h-3 text-slate-400" />
                            )}
                          </div>
                        </th>

                        <th className="py-2.5 px-2.5 text-center">Sleeve</th>
                        <th className="py-2.5 px-2.5 text-center">Style</th>
                        <th className="py-2.5 px-2.5 text-center">Size / Color</th>

                        <th 
                          onClick={() => handleSort('stock_quantity')}
                          className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <div className="flex items-center justify-end space-x-1">
                            <span>In-Stock</span>
                            {sortField === 'stock_quantity' && (
                              sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />
                            )}
                          </div>
                        </th>

                        <th 
                          onClick={() => handleSort('stock_hold_value')}
                          className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <div className="flex items-center justify-end space-x-1">
                            <span>Stock Hold Val</span>
                            {sortField === 'stock_hold_value' && (
                              sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />
                            )}
                          </div>
                        </th>

                        <th 
                          onClick={() => handleSort('selling_price')}
                          className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <div className="flex items-center justify-end space-x-1">
                            <span>Price</span>
                            {sortField === 'selling_price' && (
                              sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />
                            )}
                          </div>
                        </th>

                        <th 
                          onClick={() => handleSort('units_sold')}
                          className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <div className="flex items-center justify-end space-x-1">
                            <span>Sold ({period})</span>
                            {sortField === 'units_sold' && (
                              sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />
                            )}
                          </div>
                        </th>

                        <th 
                          onClick={() => handleSort('net_sales')}
                          className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <div className="flex items-center justify-end space-x-1">
                            <span>Net Sales</span>
                            {sortField === 'net_sales' && (
                              sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />
                            )}
                          </div>
                        </th>

                        <th 
                          onClick={() => handleSort('net_profit')}
                          className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <div className="flex items-center justify-end space-x-1">
                            <span>Net Profit</span>
                            {sortField === 'net_profit' && (
                              sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />
                            )}
                          </div>
                        </th>

                        <th 
                          onClick={() => handleSort('margin_percent')}
                          className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <div className="flex items-center justify-end space-x-1">
                            <span>Margin %</span>
                            {sortField === 'margin_percent' && (
                              sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />
                            )}
                          </div>
                        </th>

                        <th 
                          onClick={() => handleSort('sell_through_rate_pct')}
                          className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <div className="flex items-center justify-end space-x-1">
                            <span>STR %</span>
                            {sortField === 'sell_through_rate_pct' && (
                              sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />
                            )}
                          </div>
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-200 dark:divide-slate-700 font-medium">
                      {paginatedProducts.length === 0 ? (
                        <tr>
                          <td colSpan={12} className="py-12 text-center text-slate-500">
                            No products match the selected filters.
                          </td>
                        </tr>
                      ) : (
                        paginatedProducts.map((p: any) => {
                          const getSleeveColor = (sleeve: string) => {
                            switch (sleeve) {
                              case 'Half Sleeves':
                                return 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300 border-blue-200 dark:border-blue-800';
                              case 'Full Sleeves':
                                return 'bg-purple-50 text-purple-700 dark:bg-purple-950 dark:text-purple-300 border-purple-200 dark:border-purple-800';
                              case 'Cut Sleeves':
                                return 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border-amber-200 dark:border-amber-800';
                              default:
                                return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700';
                            }
                          };

                          return (
                            <tr key={p.product_id} className="hover:bg-slate-50/80 dark:hover:bg-slate-850/60 transition-colors">
                              <td className="py-2.5 px-3">
                                <span className="font-bold text-slate-900 dark:text-white block truncate max-w-[240px]">
                                  {p.name}
                                </span>
                                <span className="text-[10px] text-slate-400 block font-mono">
                                  {p.barcode !== 'N/A' ? p.barcode : (p.sku !== 'N/A' ? p.sku : `ID: ${p.product_id}`)}
                                </span>
                              </td>

                              <td className="py-2.5 px-2.5 text-center">
                                <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${getSleeveColor(p.sleeve_type)}`}>
                                  {p.sleeve_type}
                                </span>
                              </td>

                              <td className="py-2.5 px-2.5 text-center">
                                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                  {p.style_pattern}
                                </span>
                              </td>

                              <td className="py-2.5 px-2.5 text-center">
                                <span className="text-[11px] text-slate-600 dark:text-slate-300 font-semibold">
                                  {p.size !== '-' ? p.size : ''}
                                  {p.size !== '-' && p.color !== '-' ? ' / ' : ''}
                                  {p.color !== '-' ? p.color : (p.size === '-' ? '-' : '')}
                                </span>
                              </td>

                              <td className="py-2.5 px-3 text-right">
                                <span className={`font-black ${
                                  p.stock_quantity <= 0
                                    ? 'text-rose-500'
                                    : p.stock_quantity <= 3
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-slate-900 dark:text-white'
                                }`}>
                                  {p.stock_quantity} pcs
                                </span>
                              </td>

                              <td className="py-2.5 px-3 text-right font-black text-indigo-600 dark:text-indigo-400">
                                {formatINR(p.stock_hold_value)}
                              </td>

                              <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
                                {formatINR(p.selling_price)}
                              </td>

                              <td className="py-2.5 px-3 text-right font-black text-slate-800 dark:text-white">
                                {p.returned_units && p.returned_units > 0 ? (
                                  <div className="flex flex-col items-end leading-tight">
                                    <span>{p.net_units_sold ?? p.units_sold}</span>
                                    <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                                      ({p.units_sold} sold, {p.returned_units} ret)
                                    </span>
                                  </div>
                                ) : (
                                  p.units_sold
                                )}
                              </td>

                              <td className="py-2.5 px-3 text-right font-bold text-slate-900 dark:text-white">
                                {formatINR(p.net_sales)}
                              </td>

                              <td className={`py-2.5 px-3 text-right font-black ${
                                p.net_profit > 0 ? 'text-emerald-600 dark:text-emerald-400' : (p.net_profit < 0 ? 'text-rose-600' : 'text-slate-400')
                              }`}>
                                {formatINR(p.net_profit)}
                              </td>

                              <td className="py-2.5 px-3 text-right">
                                <span className={`px-1.5 py-0.5 rounded-md font-bold text-[10px] ${
                                  p.margin_percent >= 30
                                    ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400'
                                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                }`}>
                                  {p.margin_percent}%
                                </span>
                              </td>

                              <td className="py-2.5 px-3 text-right font-black text-indigo-600 dark:text-indigo-400">
                                {p.sell_through_rate_pct}%
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>

                    {/* Live Filtered Aggregate Totals */}
                    <tfoot className="bg-slate-100 dark:bg-slate-850 font-black border-t-2 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white select-none sticky bottom-0 z-10 shadow-[0_-2px_10px_rgba(0,0,0,0.05)]">
                      <tr>
                        <td className="py-3 px-3">
                          <div className="font-black text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
                            TOTALS ({filteredTotals.totalProducts} Items)
                          </div>
                          {isFiltered && (
                            <div className="text-[10px] text-indigo-600 dark:text-indigo-400 font-semibold">
                              Filtered selection active
                            </div>
                          )}
                        </td>

                        <td colSpan={3} className="py-3 px-2.5 text-center text-slate-400 font-mono text-[11px]">
                          —
                        </td>

                        <td className="py-3 px-3 text-right font-black text-slate-900 dark:text-white text-xs">
                          {filteredTotals.totalInStock} pcs
                        </td>

                        <td className="py-3 px-3 text-right font-black text-indigo-600 dark:text-indigo-400 text-xs">
                          {formatINR(filteredTotals.totalStockHold)}
                        </td>

                        <td className="py-3 px-3 text-right text-slate-400 text-xs">
                          —
                        </td>

                        <td className="py-3 px-3 text-right font-black text-slate-900 dark:text-white text-xs">
                          {filteredTotals.totalReturnedUnits > 0 ? (
                            <div className="flex flex-col items-end leading-tight">
                              <span>{filteredTotals.totalNetUnitsSold}</span>
                              <span className="text-[9px] text-amber-600 dark:text-amber-400 font-semibold">
                                ({filteredTotals.totalUnitsSold} sold, {filteredTotals.totalReturnedUnits} ret)
                              </span>
                            </div>
                          ) : (
                            filteredTotals.totalUnitsSold
                          )}
                        </td>

                        <td className="py-3 px-3 text-right font-black text-slate-900 dark:text-white text-xs">
                          {formatINR(filteredTotals.totalNetSales)}
                        </td>

                        <td className={`py-3 px-3 text-right font-black text-xs ${
                          filteredTotals.totalNetProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'
                        }`}>
                          {formatINR(filteredTotals.totalNetProfit)}
                        </td>

                        <td className="py-3 px-3 text-right font-black text-slate-900 dark:text-white text-xs">
                          {filteredTotals.marginPct}%
                        </td>

                        <td className="py-3 px-3 text-right font-black text-indigo-600 dark:text-indigo-400 text-xs">
                          {filteredTotals.strPct}%
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Table Footer with Pagination */}
                <div className="p-3 bg-slate-50 dark:bg-slate-850 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500">
                    Showing <span className="font-bold text-slate-800 dark:text-slate-200">{filteredProducts.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}</span> to <span className="font-bold text-slate-800 dark:text-slate-200">{Math.min(currentPage * pageSize, filteredProducts.length)}</span> of <span className="font-bold text-slate-800 dark:text-slate-200">{filteredProducts.length}</span> matching products
                  </span>

                  <div className="flex items-center space-x-2">
                    <span className="text-slate-500">Rows per page:</span>
                    <select
                      value={pageSize}
                      onChange={e => {
                        setPageSize(Number(e.target.value));
                        setCurrentPage(1);
                      }}
                      className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs"
                    >
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                      <option value={250}>250 (All)</option>
                    </select>

                    <div className="flex items-center space-x-1 ml-2">
                      <button
                        onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                        disabled={currentPage <= 1}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Prev
                      </button>
                      <span className="px-2 font-bold text-slate-700 dark:text-slate-300">
                        {currentPage} / {totalPages}
                      </span>
                      <button
                        onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                        disabled={currentPage >= totalPages}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
