import React, { useState, useEffect, useMemo } from 'react';
import api from '../../utils/api';
import { Category } from '../../types';
import { formatINR } from '../../utils/formatters';
import { CustomDateRangePicker } from './CustomDateRangePicker';
import {
  Search,
  Download,
  Loader2,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Package,
  Layers,
  Calendar,
} from 'lucide-react';

interface ProductSalesRow {
  product_id: number | null;
  product_name: string;
  barcode: string;
  size: string;
  color: string;
  category_id: number;
  category_name: string;
  subcategory_id: number;
  subcategory_name: string;
  season: string;
  bill_count: number;
  qty_sold: number;
  returned_qty: number;
  net_qty: number;
  avg_rate: number;
  gross_sales: number;
  returns_amount: number;
  tax_amount: number;
  net_sales: number;
  cogs: number;
  gross_profit: number;
  margin_percent: number;
  current_stock: number;
}

interface SeasonSummaryRow {
  season: string;
  sku_count: number;
  bill_count: number;
  qty_sold: number;
  returned_qty: number;
  net_qty: number;
  gross_sales: number;
  returns_amount: number;
  tax_amount: number;
  net_sales: number;
  cogs: number;
  gross_profit: number;
  margin_percent: number;
  sales_share_pct: number;
}

type SortField = 'net_sales' | 'qty_sold' | 'net_qty' | 'cogs' | 'gross_profit' | 'margin_percent';

interface ProductSalesTabProps {
  categories: Category[];
}

function getSeasonBadgeClass(season: string): string {
  const s = (season || '').toLowerCase();
  if (s.includes('sankranti') || s.includes('kite') || s.includes('uttarayan')) {
    return 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70';
  }
  if (s.includes('winter')) {
    return 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/70';
  }
  if (s.includes('summer')) {
    return 'bg-orange-50 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800/70';
  }
  if (s.includes('monsoon') || s.includes('rain')) {
    return 'bg-cyan-50 dark:bg-cyan-950/60 text-cyan-700 dark:text-cyan-300 border-cyan-200 dark:border-cyan-800/70';
  }
  if (s.includes('diwali') || s.includes('navratri') || s.includes('festive') || s.includes('rakhi') || s.includes('holi')) {
    return 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/70';
  }
  return 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700';
}

export const ProductSalesTab: React.FC<ProductSalesTabProps> = ({ categories }) => {
  const [period, setPeriod] = useState<'daily' | 'monthly' | 'yearly' | 'all' | 'custom'>('monthly');
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split('T')[0];
  });
  const [customEndDate, setCustomEndDate] = useState<string>(() => new Date().toISOString().split('T')[0]);

  const [items, setItems] = useState<ProductSalesRow[]>([]);
  const [seasons, setSeasons] = useState<SeasonSummaryRow[]>([]);
  const [availableSeasons, setAvailableSeasons] = useState<string[]>([]);
  const [dateLabel, setDateLabel] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('');
  const [selectedSeason, setSelectedSeason] = useState<string>('');
  const [sortField, setSortField] = useState<SortField>('net_sales');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [exportingType, setExportingType] = useState<'PRODUCT' | 'CATEGORY' | null>(null);

  const buildPeriodQuery = () => {
    if (period === 'custom' && customStartDate) {
      return `period=custom&start_date=${customStartDate}&end_date=${customEndDate || customStartDate}`;
    }
    return `period=${period}`;
  };

  const fetchProductSales = async () => {
    setLoading(true);
    try {
      const res = await api.get(`/reports/product-sales?${buildPeriodQuery()}`);
      setItems(Array.isArray(res.data?.items) ? res.data.items : []);
      setSeasons(Array.isArray(res.data?.seasons) ? res.data.seasons : []);
      setAvailableSeasons(Array.isArray(res.data?.available_seasons) ? res.data.available_seasons : []);
      setDateLabel(res.data?.date_label || '');
    } catch (err) {
      console.error('Failed to fetch product sales report:', err);
      setItems([]);
      setSeasons([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProductSales();
  }, [period]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('desc');
    }
  };

  const filteredItems = useMemo(() => {
    const cleanQ = searchQuery.trim().toLowerCase();
    const catFilter = selectedCategoryId ? Number(selectedCategoryId) : null;
    const seasonFilter = selectedSeason.trim().toLowerCase();

    const list = items.filter((it) => {
      if (catFilter !== null && it.category_id !== catFilter) return false;
      if (seasonFilter && (it.season || 'Unassigned').toLowerCase() !== seasonFilter) return false;
      if (!cleanQ) return true;
      return (
        (it.product_name || '').toLowerCase().includes(cleanQ) ||
        (it.barcode || '').toLowerCase().includes(cleanQ) ||
        (it.size || '').toLowerCase().includes(cleanQ) ||
        (it.color || '').toLowerCase().includes(cleanQ) ||
        (it.category_name || '').toLowerCase().includes(cleanQ) ||
        (it.subcategory_name || '').toLowerCase().includes(cleanQ) ||
        (it.season || '').toLowerCase().includes(cleanQ)
      );
    });

    list.sort((a, b) => {
      const av = Number(a[sortField] || 0);
      const bv = Number(b[sortField] || 0);
      return sortOrder === 'asc' ? av - bv : bv - av;
    });

    return list;
  }, [items, searchQuery, selectedCategoryId, selectedSeason, sortField, sortOrder]);

  const summary = useMemo(() => {
    const qty_sold = filteredItems.reduce((s, r) => s + (r.qty_sold || 0), 0);
    const returned_qty = filteredItems.reduce((s, r) => s + (r.returned_qty || 0), 0);
    const net_qty = filteredItems.reduce((s, r) => s + (r.net_qty || 0), 0);
    const net_sales = Math.round(filteredItems.reduce((s, r) => s + (r.net_sales || 0), 0) * 100) / 100;
    const cogs = Math.round(filteredItems.reduce((s, r) => s + (r.cogs || 0), 0) * 100) / 100;
    const gross_profit = Math.round(filteredItems.reduce((s, r) => s + (r.gross_profit || 0), 0) * 100) / 100;
    const margin_percent = net_sales > 0 ? Math.round((gross_profit / net_sales) * 10000) / 100 : 0;
    return { count: filteredItems.length, qty_sold, returned_qty, net_qty, net_sales, cogs, gross_profit, margin_percent };
  }, [filteredItems]);

  const handleDownloadExcel = async (type: 'PRODUCT' | 'CATEGORY') => {
    setExportingType(type);
    try {
      let url =
        type === 'PRODUCT'
          ? `/reports/export/product-sales-excel?${buildPeriodQuery()}`
          : `/reports/export/category-sales-excel?${buildPeriodQuery()}`;
      if (type === 'PRODUCT') {
        if (searchQuery.trim()) url += `&q=${encodeURIComponent(searchQuery.trim())}`;
        if (selectedCategoryId) url += `&category_id=${selectedCategoryId}`;
        if (selectedSeason) url += `&season=${encodeURIComponent(selectedSeason)}`;
      }
      const res = await api.get(url, { responseType: 'blob', timeout: 180000 });
      const blobUrl = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = blobUrl;
      const prefix = type === 'PRODUCT' ? 'DollyToys_ProductSales' : 'DollyToys_CategorySubcategorySales';
      link.setAttribute('download', `${prefix}_${period}_${new Date().toISOString().slice(0, 10)}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      console.error('Excel export failed:', err);
      alert('Failed to download Excel report. Please retry.');
    } finally {
      setExportingType(null);
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown className="w-3 h-3 opacity-40 inline ml-1" />;
    return sortOrder === 'asc'
      ? <ArrowUp className="w-3 h-3 text-pink-600 inline ml-1" />
      : <ArrowDown className="w-3 h-3 text-pink-600 inline ml-1" />;
  };

  return (
    <div className="flex-1 flex flex-col space-y-3 overflow-hidden">
      {/* Controls Bar */}
      <div className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs text-xs space-y-2.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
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
                className={`px-3 py-1.5 rounded-lg font-bold transition-all text-xs ${
                  period === p.id
                    ? 'bg-pink-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {period === 'custom' && (
            <CustomDateRangePicker
              startDate={customStartDate}
              endDate={customEndDate}
              onChange={(s, e) => {
                setCustomStartDate(s);
                setCustomEndDate(e);
              }}
              onApply={fetchProductSales}
              loading={loading}
            />
          )}

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => handleDownloadExcel('PRODUCT')}
              disabled={exportingType !== null}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl flex items-center space-x-1.5 text-xs shadow-xs transition-all disabled:opacity-50"
            >
              {exportingType === 'PRODUCT' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>Product Sales Excel (.xlsx)</span>
            </button>

            <button
              onClick={() => handleDownloadExcel('CATEGORY')}
              disabled={exportingType !== null}
              title="Includes Category, Subcategory & Season/Event Sales sheets"
              className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl flex items-center space-x-1.5 text-xs shadow-xs transition-all disabled:opacity-50"
            >
              {exportingType === 'CATEGORY' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Layers className="w-3.5 h-3.5" />}
              <span>Category / Season Excel (.xlsx)</span>
            </button>
          </div>
        </div>

        {/* Search, Category & Season/Event Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[200px] max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search product, barcode, size, color, subcategory, or season..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium focus:outline-none focus:border-pink-500"
              />
            </div>

            <select
              value={selectedCategoryId}
              onChange={(e) => setSelectedCategoryId(e.target.value)}
              className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-pink-500"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
              <option value="0">Unassigned / Custom</option>
            </select>

            <select
              value={selectedSeason}
              onChange={(e) => setSelectedSeason(e.target.value)}
              className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none focus:border-pink-500"
            >
              <option value="">All Seasons / Events</option>
              {availableSeasons.map((se) => (
                <option key={se} value={se}>{se}</option>
              ))}
            </select>

            {(searchQuery || selectedCategoryId || selectedSeason) && (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategoryId('');
                  setSelectedSeason('');
                }}
                className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-xs hover:text-pink-600"
              >
                Reset
              </button>
            )}
          </div>

          {dateLabel && (
            <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">
              Range: {dateLabel}
            </span>
          )}
        </div>
      </div>

      {/* Live Totals Bar for Filtered/All Sold Products */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 shrink-0">
        <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
          <span className="text-[10px] font-bold text-slate-400 uppercase block">Products</span>
          <span className="text-base font-black font-mono text-slate-800 dark:text-white">{summary.count}</span>
        </div>
        <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
          <span className="text-[10px] font-bold text-slate-400 uppercase block">Qty Sold</span>
          <span className="text-base font-black font-mono text-slate-800 dark:text-white">{summary.qty_sold} pcs</span>
        </div>
        <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
          <span className="text-[10px] font-bold text-amber-600 uppercase block">Returned</span>
          <span className="text-base font-black font-mono text-amber-600">{summary.returned_qty} pcs</span>
        </div>
        <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
          <span className="text-[10px] font-bold text-indigo-600 uppercase block">Net Qty</span>
          <span className="text-base font-black font-mono text-indigo-600">{summary.net_qty} pcs</span>
        </div>
        <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
          <span className="text-[10px] font-bold text-emerald-600 uppercase block">Total Net Sales</span>
          <span className="text-base font-black font-mono text-emerald-600">{formatINR(summary.net_sales)}</span>
        </div>
        <div className="p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
          <span className="text-[10px] font-bold text-slate-500 uppercase block">Net COGS</span>
          <span className="text-base font-black font-mono text-slate-700 dark:text-slate-300">{formatINR(summary.cogs)}</span>
        </div>
        <div className="p-2.5 bg-gradient-to-tr from-pink-600 to-purple-600 text-white rounded-xl shadow-xs">
          <span className="text-[10px] font-bold text-pink-100 uppercase block">Gross Profit ({summary.margin_percent}%)</span>
          <span className="text-base font-black font-mono">{formatINR(summary.gross_profit)}</span>
        </div>
      </div>

      {/* Season / Event Earnings Quick Breakdown Chips (Click to Filter) */}
      {seasons.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5 shrink-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1 shrink-0 pl-1">
            <Calendar className="w-3 h-3 text-pink-500" />
            Season Earnings:
          </span>
          {seasons.map((se) => {
            const active = selectedSeason.toLowerCase() === se.season.toLowerCase();
            return (
              <button
                key={se.season}
                onClick={() => setSelectedSeason((prev) => (prev.toLowerCase() === se.season.toLowerCase() ? '' : se.season))}
                title={`Click to filter by ${se.season} • ${se.bill_count} bills • ${se.net_qty} pcs net • Margin ${se.margin_percent}%`}
                className={`px-3 py-1.5 rounded-xl border text-left transition-all shrink-0 flex items-center gap-2.5 ${
                  active
                    ? 'bg-pink-600 text-white border-pink-600 shadow-xs'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-pink-400 text-slate-700 dark:text-slate-200'
                }`}
              >
                <div>
                  <div className="text-[11px] font-bold leading-tight">{se.season}</div>
                  <div className={`text-[9.5px] font-mono ${active ? 'text-pink-100' : 'text-slate-400'}`}>
                    {se.net_qty} pcs • {se.sales_share_pct}% share
                  </div>
                </div>
                <div className="text-right font-mono leading-tight border-l pl-2.5 border-current/20">
                  <div className="text-[11px] font-black">{formatINR(se.net_sales)}</div>
                  <div className={`text-[9.5px] font-bold ${active ? 'text-emerald-200' : se.gross_profit >= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                    Pft {formatINR(se.gross_profit)} ({se.margin_percent}%)
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Full Item-Wise Sold Products Table */}
      <div className="flex-1 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
        <div className="flex-1 overflow-auto">
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400 text-xs space-y-2">
              <Loader2 className="w-6 h-6 animate-spin text-pink-500" />
              <span>Loading all sold products...</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400 text-xs space-y-2">
              <Package className="w-8 h-8 opacity-40" />
              <span>No sold products found for this period or filter.</span>
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/95 border-b border-slate-200 dark:border-slate-700 text-[10.5px] uppercase tracking-wider text-slate-500 z-10">
                <tr>
                  <th className="py-2.5 px-3 font-bold">Product</th>
                  <th className="py-2.5 px-2 font-bold">Size / Color</th>
                  <th className="py-2.5 px-2 font-bold">Category / Season</th>
                  <th className="py-2.5 px-2 font-bold text-right cursor-pointer hover:text-pink-600" onClick={() => handleSort('qty_sold')}>
                    Sold {renderSortIcon('qty_sold')}
                  </th>
                  <th className="py-2.5 px-2 font-bold text-right">Ret</th>
                  <th className="py-2.5 px-2 font-bold text-right cursor-pointer hover:text-pink-600" onClick={() => handleSort('net_qty')}>
                    Net Qty {renderSortIcon('net_qty')}
                  </th>
                  <th className="py-2.5 px-2 font-bold text-right">Avg Rate</th>
                  <th className="py-2.5 px-2 font-bold text-right cursor-pointer hover:text-pink-600" onClick={() => handleSort('net_sales')}>
                    Net Sales {renderSortIcon('net_sales')}
                  </th>
                  <th className="py-2.5 px-2 font-bold text-right cursor-pointer hover:text-pink-600" onClick={() => handleSort('cogs')}>
                    COGS {renderSortIcon('cogs')}
                  </th>
                  <th className="py-2.5 px-2 font-bold text-right cursor-pointer hover:text-pink-600" onClick={() => handleSort('gross_profit')}>
                    Profit {renderSortIcon('gross_profit')}
                  </th>
                  <th className="py-2.5 px-2 font-bold text-right cursor-pointer hover:text-pink-600" onClick={() => handleSort('margin_percent')}>
                    Margin {renderSortIcon('margin_percent')}
                  </th>
                  <th className="py-2.5 px-3 font-bold text-right">Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredItems.map((it, idx) => (
                  <tr key={`${it.product_id || it.barcode}_${idx}`} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="py-2 px-3">
                      <div className="font-bold text-slate-800 dark:text-white">{it.product_name}</div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {it.barcode} • {it.bill_count} bill{it.bill_count === 1 ? '' : 's'}
                      </div>
                    </td>
                    <td className="py-2 px-2">
                      {(it.size || it.color) ? (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                          {[it.size, it.color].filter(Boolean).join(':')}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                    <td className="py-2 px-2">
                      <div className="font-semibold text-slate-700 dark:text-slate-200">{it.category_name}</div>
                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                        <span className="text-[10px] text-slate-400">{it.subcategory_name}</span>
                        {it.season && it.season !== 'Unassigned' && (
                          <span className={`px-1.5 py-0 rounded border text-[9.5px] font-bold ${getSeasonBadgeClass(it.season)}`}>
                            {it.season}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right font-mono font-bold text-slate-700 dark:text-slate-200">{it.qty_sold}</td>
                    <td className="py-2 px-2 text-right font-mono text-amber-600">{it.returned_qty > 0 ? it.returned_qty : '-'}</td>
                    <td className="py-2 px-2 text-right font-mono font-black text-indigo-600">{it.net_qty}</td>
                    <td className="py-2 px-2 text-right font-mono text-slate-500">{formatINR(it.avg_rate)}</td>
                    <td className="py-2 px-2 text-right font-mono font-bold text-emerald-600">{formatINR(it.net_sales)}</td>
                    <td className="py-2 px-2 text-right font-mono text-slate-500">{formatINR(it.cogs)}</td>
                    <td className={`py-2 px-2 text-right font-mono font-bold ${it.gross_profit >= 0 ? 'text-pink-600' : 'text-rose-600'}`}>
                      {formatINR(it.gross_profit)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-slate-600 dark:text-slate-300">{it.margin_percent}%</td>
                    <td className="py-2 px-3 text-right font-mono text-slate-500">{it.current_stock}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
