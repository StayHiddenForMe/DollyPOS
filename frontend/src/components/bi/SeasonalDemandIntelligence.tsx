import React, { useState, useEffect } from 'react';
import api from '../../utils/api';
import { formatINR } from '../../utils/formatters';
import {
  Sparkles,
  Calendar,
  Layers,
  Search,
  RotateCw,
  TrendingUp,
  Package,
  AlertTriangle,
  Flame,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Filter,
  ArrowUpDown,
  Tag
} from 'lucide-react';

interface VariantItem {
  product_id: number;
  barcode: string;
  size: string;
  color: string;
  cost_price: number;
  selling_price: number;
  total_pieces: number;
  units_sold: number;
  remaining_stock: number;
  sell_through_pct: number;
  revenue: number;
  profit: number;
  performance_status: 'SOLD_OUT' | 'BEST_SELLER' | 'BALANCED' | 'SLOW_STOCK';
}

interface ProductGroup {
  group_id: string;
  product_name: string;
  category_name: string;
  subcategory_name: string;
  season: string;
  total_ordered: number;
  total_sold: number;
  remaining_stock: number;
  sell_through_pct: number;
  total_investment: number;
  total_revenue: number;
  realized_profit: number;
  profit_margin_pct: number;
  peak_month: string;
  variants: VariantItem[];
}

interface MonthlyTrendItem {
  month: number;
  month_name: string;
  units_sold: number;
  revenue: number;
  is_peak: boolean;
}

interface SeasonalSummary {
  total_initial_units: number;
  total_sold_units: number;
  total_remaining_stock: number;
  total_investment_cost: number;
  total_revenue: number;
  total_cogs: number;
  realized_gross_profit: number;
  profit_margin_pct: number;
  sell_through_pct: number;
  trapped_capital: number;
  peak_month: string;
  peak_window: string;
}

interface CategoryFilterItem {
  id: number;
  name: string;
  subcategories: { id: number; name: string }[];
}

export const SeasonalDemandIntelligence: React.FC = () => {
  const [loading, setLoading] = useState<boolean>(true);
  const [summary, setSummary] = useState<SeasonalSummary | null>(null);
  const [monthlyTrend, setMonthlyTrend] = useState<MonthlyTrendItem[]>([]);
  const [products, setProducts] = useState<ProductGroup[]>([]);
  const [availableSeasons, setAvailableSeasons] = useState<string[]>([]);
  const [availableCategories, setAvailableCategories] = useState<CategoryFilterItem[]>([]);
  const [availableYears, setAvailableYears] = useState<number[]>([]);

  // Filter states
  const [selectedSeason, setSelectedSeason] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('ALL');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Row expand state
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});

  const toggleRow = (groupId: string) => {
    setExpandedRows(prev => ({
      ...prev,
      [groupId]: !prev[groupId]
    }));
  };

  const expandAll = () => {
    const allExpanded: Record<string, boolean> = {};
    products.forEach(p => {
      allExpanded[p.group_id] = true;
    });
    setExpandedRows(allExpanded);
  };

  const collapseAll = () => {
    setExpandedRows({});
  };

  const fetchData = async () => {
    try {
      setLoading(true);
      const params: Record<string, any> = {};
      if (selectedSeason !== 'ALL') params.season = selectedSeason;
      if (selectedCategory !== 'ALL') params.category_id = parseInt(selectedCategory);
      if (selectedSubcategory !== 'ALL') params.subcategory_id = parseInt(selectedSubcategory);
      if (selectedYear !== 'ALL') params.year = parseInt(selectedYear);
      if (searchQuery.trim()) params.search = searchQuery.trim();

      const res = await api.get('/bi/seasonal-intelligence', { params });
      if (res.data) {
        setSummary(res.data.summary);
        setMonthlyTrend(res.data.monthly_trend || []);
        setProducts(res.data.products || []);
        setAvailableSeasons(res.data.available_seasons || []);
        setAvailableCategories(res.data.available_categories || []);
        setAvailableYears(res.data.available_years || []);
      }
    } catch (err) {
      console.error('Failed to load seasonal intelligence data', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [selectedSeason, selectedCategory, selectedSubcategory, selectedYear]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchData();
  };

  // Find subcategories for selected category
  const activeCategoryObj = availableCategories.find(c => c.id.toString() === selectedCategory);
  const activeSubcategories = activeCategoryObj ? activeCategoryObj.subcategories : [];

  // Find max units sold for bar chart height normalization
  const maxMonthlyUnits = Math.max(1, ...monthlyTrend.map(m => m.units_sold));

  return (
    <div className="space-y-4">
      {/* 1. Header Toolbar & Filters */}
      <div className="bg-white dark:bg-slate-800 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-pink-500" />
              Seasonal, Festival &amp; Peak Demand Cycle Intelligence
            </h2>
            <p className="text-[11px] text-slate-500">
              Track multi-size bunch lifecycle, detect peak sales windows, analyze size clearance, and eliminate slow-moving festival inventory.
            </p>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => fetchData()}
              disabled={loading}
              className="px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 text-xs font-bold flex items-center space-x-1.5 hover:bg-indigo-100 transition-all cursor-pointer"
            >
              <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Analyzing...' : 'Refresh Demand Data'}</span>
            </button>
          </div>
        </div>

        {/* Filter Controls Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-700/60">
          {/* Season Selector */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Festival / Season
            </label>
            <select
              value={selectedSeason}
              onChange={(e) => setSelectedSeason(e.target.value)}
              className="w-full text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 focus:border-indigo-500 focus:outline-none"
            >
              <option value="ALL">🌟 All Seasons &amp; Festivals</option>
              {availableSeasons.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          {/* Category Selector */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Category
            </label>
            <select
              value={selectedCategory}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setSelectedSubcategory('ALL');
              }}
              className="w-full text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 focus:border-indigo-500 focus:outline-none"
            >
              <option value="ALL">All Categories</option>
              {availableCategories.map(c => (
                <option key={c.id} value={c.id.toString()}>{c.name}</option>
              ))}
            </select>
          </div>

          {/* Subcategory Selector */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Subcategory
            </label>
            <select
              value={selectedSubcategory}
              onChange={(e) => setSelectedSubcategory(e.target.value)}
              disabled={selectedCategory === 'ALL'}
              className="w-full text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 focus:border-indigo-500 focus:outline-none disabled:opacity-50"
            >
              <option value="ALL">All Subcategories</option>
              {activeSubcategories.map(sc => (
                <option key={sc.id} value={sc.id.toString()}>{sc.name}</option>
              ))}
            </select>
          </div>

          {/* Year Selector */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Year Horizon
            </label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="w-full text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 focus:border-indigo-500 focus:outline-none"
            >
              <option value="ALL">📅 All-Time Lifecycle</option>
              {availableYears.map(y => (
                <option key={y} value={y.toString()}>{y}</option>
              ))}
            </select>
          </div>

          {/* Search Box */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Search Item / Dress
            </label>
            <form onSubmit={handleSearchSubmit} className="relative">
              <input
                type="text"
                placeholder="e.g. Navratri, Raincoat..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs font-bold bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg pl-7 pr-2.5 py-1.5 focus:border-indigo-500 focus:outline-none"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-2" />
            </form>
          </div>
        </div>

        {/* Quick Season Preset Pills */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[10px] font-bold text-slate-400 mr-1 flex items-center gap-1">
            <Filter className="w-3 h-3" /> Quick Filter:
          </span>
          {['ALL', 'Navratri', 'Winter', 'Monsoon / Rainy', 'Diwali', 'Summer', 'All-Season'].map(preset => (
            <button
              key={preset}
              onClick={() => setSelectedSeason(preset)}
              className={`text-[10.5px] px-2.5 py-0.5 rounded-full font-bold transition-all ${
                selectedSeason.toLowerCase() === preset.toLowerCase()
                  ? 'bg-pink-600 text-white shadow-2xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {preset === 'ALL' ? '🌟 All' : preset}
            </button>
          ))}
        </div>
      </div>

      {/* 2. Executive KPI Summary Cards */}
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {/* Card 1: Total Batch Invested */}
          <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xs">
            <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">
              Total Ordered &amp; Invested
            </span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-black text-slate-800 dark:text-white">
                {formatINR(summary.total_investment_cost)}
              </span>
              <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                {summary.total_initial_units} pcs
              </span>
            </div>
            <span className="text-[10px] text-slate-400 block mt-0.5">Total batch volume</span>
          </div>

          {/* Card 2: Revenue Realized */}
          <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-800/60 shadow-xs">
            <span className="text-[10.5px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider block">
              Revenue Earned
            </span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-black text-indigo-700 dark:text-indigo-300">
                {formatINR(summary.total_revenue)}
              </span>
              <span className="text-xs font-bold text-slate-500">
                {summary.total_sold_units} sold
              </span>
            </div>
            <span className="text-[10px] text-slate-400 block mt-0.5">From completed sales</span>
          </div>

          {/* Card 3: Realized Gross Profit */}
          <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800/60 shadow-xs">
            <span className="text-[10.5px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">
              Realized Profit
            </span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-black text-emerald-600 dark:text-emerald-400">
                {formatINR(summary.realized_gross_profit)}
              </span>
              <span className="text-xs font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.2 rounded">
                {summary.profit_margin_pct}%
              </span>
            </div>
            <span className="text-[10px] text-slate-400 block mt-0.5">Net shelf margin</span>
          </div>

          {/* Card 4: Sell-Through Clearance Rate */}
          <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xs">
            <span className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider block">
              Sell-Through Rate
            </span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-black text-slate-800 dark:text-white">
                {summary.sell_through_pct}%
              </span>
              <span className="text-[10.5px] font-bold text-slate-500">
                {summary.total_sold_units} / {summary.total_initial_units}
              </span>
            </div>
            {/* Progress bar */}
            <div className="w-full bg-slate-100 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden mt-1.5">
              <div
                className="bg-indigo-600 h-full rounded-full transition-all duration-500"
                style={{ width: `${Math.min(100, summary.sell_through_pct)}%` }}
              />
            </div>
          </div>

          {/* Card 5: Trapped Capital / Left Stock */}
          <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-amber-200 dark:border-amber-800/60 shadow-xs">
            <span className="text-[10.5px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider block">
              Unsold Stock Left
            </span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-lg font-black text-amber-600 dark:text-amber-400">
                {formatINR(summary.trapped_capital)}
              </span>
              <span className="text-xs font-bold text-amber-700 dark:text-amber-300">
                {summary.total_remaining_stock} pcs
              </span>
            </div>
            <span className="text-[10px] text-slate-400 block mt-0.5">Trapped working capital</span>
          </div>

          {/* Card 6: Peak Demand Period */}
          <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-rose-200 dark:border-rose-800/60 shadow-xs">
            <span className="text-[10.5px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider block">
              Peak Selling Window
            </span>
            <div className="mt-1">
              <span className="text-base font-black text-rose-600 dark:text-rose-400 flex items-center gap-1">
                <Flame className="w-4 h-4 text-rose-500 shrink-0" />
                <span className="truncate">{summary.peak_window || 'All-Season'}</span>
              </span>
              <span className="text-[10px] text-slate-400 block mt-0.5">Highest sales surge</span>
            </div>
          </div>
        </div>
      )}

      {/* 3. Monthly Sales Velocity Trend (12-Month Bar Chart) */}
      <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <TrendingUp className="w-4 h-4 text-indigo-500" />
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
              12-Month Sales Velocity &amp; Peak Cycle Timeline
            </h3>
          </div>
          <span className="text-[11px] text-slate-400 font-medium">
            Shows monthly units sold and seasonal spikes
          </span>
        </div>

        {/* Bar Chart Container */}
        <div className="grid grid-cols-12 gap-1.5 sm:gap-2 pt-4 pb-2 items-end h-44 border-b border-slate-100 dark:border-slate-700">
          {monthlyTrend.map((m) => {
            const heightPercent = maxMonthlyUnits > 0 ? Math.round((m.units_sold / maxMonthlyUnits) * 100) : 0;
            const barHeight = Math.max(8, heightPercent);

            return (
              <div key={m.month} className="flex flex-col items-center justify-end h-full group relative">
                {/* Tooltip on hover */}
                <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute -top-12 z-20 bg-slate-900 text-white text-[10px] py-1 px-2 rounded-lg pointer-events-none whitespace-nowrap shadow-lg">
                  <div className="font-bold">{m.month_name}</div>
                  <div>Units: {m.units_sold} pcs</div>
                  <div>Sales: {formatINR(m.revenue)}</div>
                </div>

                {/* Peak Tag */}
                {m.is_peak && m.units_sold > 0 && (
                  <span className="text-[9px] font-black uppercase tracking-wider text-pink-600 dark:text-pink-400 mb-1 flex items-center gap-0.5 animate-pulse">
                    <Flame className="w-2.5 h-2.5" /> Peak
                  </span>
                )}

                {/* Bar Value (Units Sold) */}
                <span className={`text-[10px] font-mono font-bold mb-1 ${m.is_peak ? 'text-pink-600 font-black text-[11px]' : 'text-slate-500'}`}>
                  {m.units_sold > 0 ? m.units_sold : ''}
                </span>

                {/* The Bar */}
                <div
                  className={`w-full rounded-t-lg transition-all duration-300 ${
                    m.is_peak && m.units_sold > 0
                      ? 'bg-gradient-to-t from-pink-600 to-indigo-500 shadow-sm shadow-pink-500/30'
                      : m.units_sold > 0
                        ? 'bg-indigo-500 hover:bg-indigo-600'
                        : 'bg-slate-100 dark:bg-slate-800'
                  }`}
                  style={{ height: `${barHeight}%` }}
                />

                {/* Month Name */}
                <span className={`mt-2 text-[10.5px] font-mono font-bold ${m.is_peak ? 'text-pink-600 font-black' : 'text-slate-500'}`}>
                  {m.month_name}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. Products & Size-Wise Breakdown Table */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-xs">
        <div className="p-3.5 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <Package className="w-4 h-4 text-indigo-500" />
              Products &amp; Bunch Breakdown ({products.length} Product Models)
            </h3>
            <p className="text-[11px] text-slate-500">
              Click any product row to expand and inspect the exact size-by-size clearance, best-selling sizes, and slow stock.
            </p>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={expandAll}
              className="text-[11px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100"
            >
              Expand All
            </button>
            <button
              onClick={collapseAll}
              className="text-[11px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100"
            >
              Collapse All
            </button>
          </div>
        </div>

        {/* Main Table */}
        <div className="overflow-x-auto">
          {products.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <Package className="w-10 h-10 mx-auto mb-2 opacity-40" />
              <p className="text-xs font-bold">No products found matching the selected filters.</p>
              <p className="text-[11px] mt-1">Try clearing the search or switching the season filter.</p>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100/70 dark:bg-slate-800 text-slate-500 uppercase tracking-wider font-bold border-b border-slate-200 dark:border-slate-700 text-[10px]">
                <tr>
                  <th className="py-2.5 px-3 w-8"></th>
                  <th className="py-2.5 px-3">Product Name &amp; Category</th>
                  <th className="py-2.5 px-3">Season / Cycle</th>
                  <th className="py-2.5 px-3 text-center">Batch Size (Ordered)</th>
                  <th className="py-2.5 px-3 text-center">Sold Units</th>
                  <th className="py-2.5 px-3 text-center">Remaining Stock</th>
                  <th className="py-2.5 px-3 text-center">Sell-Through Rate</th>
                  <th className="py-2.5 px-3 text-right">Revenue Earned</th>
                  <th className="py-2.5 px-3 text-right">Realized Profit</th>
                  <th className="py-2.5 px-3 text-center">Peak Month</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {products.map((p) => {
                  const isExpanded = !!expandedRows[p.group_id];

                  return (
                    <React.Fragment key={p.group_id}>
                      {/* Product Parent Row */}
                      <tr
                        onClick={() => toggleRow(p.group_id)}
                        className={`cursor-pointer transition-colors ${
                          isExpanded
                            ? 'bg-indigo-50/50 dark:bg-slate-800/80 font-bold'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-2.5 px-3 text-center">
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4 text-indigo-600" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-slate-400" />
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-800 dark:text-white">
                          <div className="flex items-center space-x-1.5">
                            <span>{p.product_name}</span>
                            <span className="text-[10px] text-slate-400 font-normal">
                              ({p.category_name} &gt; {p.subcategory_name})
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-pink-100 dark:bg-pink-950 text-pink-700 dark:text-pink-300">
                            {p.season}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-bold">
                          {p.total_ordered} pcs
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          {p.total_sold} pcs
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-bold text-amber-600 dark:text-amber-400">
                          {p.remaining_stock} pcs
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <div className="flex items-center justify-center space-x-1.5">
                            <span className="font-mono font-bold text-[11px]">{p.sell_through_pct}%</span>
                            <div className="w-12 bg-slate-200 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  p.sell_through_pct >= 75
                                    ? 'bg-emerald-500'
                                    : p.sell_through_pct >= 40
                                      ? 'bg-indigo-500'
                                      : 'bg-amber-500'
                                }`}
                                style={{ width: `${Math.min(100, p.sell_through_pct)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">
                          {formatINR(p.total_revenue)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          {formatINR(p.realized_profit)}
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-rose-600 dark:text-rose-400">
                          {p.peak_month}
                        </td>
                      </tr>

                      {/* Nested Size-Wise Breakdown (Shown when expanded) */}
                      {isExpanded && (
                        <tr>
                          <td colSpan={10} className="p-0 bg-slate-50/90 dark:bg-slate-900/60">
                            <div className="p-3 pl-10 pr-6 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-black text-indigo-900 dark:text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
                                  <Layers className="w-3.5 h-3.5 text-indigo-600" />
                                  Size &amp; Color Variant Matrix for &quot;{p.product_name}&quot; ({p.variants.length} Sizes)
                                </span>
                                <span className="text-[10px] text-slate-500">
                                  Landed Cost: {formatINR(p.variants[0]?.cost_price || 0)} | Selling Price: {formatINR(p.variants[0]?.selling_price || 0)}
                                </span>
                              </div>

                              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-2xs">
                                <table className="w-full text-xs text-left">
                                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold uppercase text-[9.5px]">
                                    <tr>
                                      <th className="py-1.5 px-3 w-16">Size</th>
                                      <th className="py-1.5 px-3">Color</th>
                                      <th className="py-1.5 px-3">Barcode</th>
                                      <th className="py-1.5 px-3 text-center">Total Pcs</th>
                                      <th className="py-1.5 px-3 text-center">Units Sold</th>
                                      <th className="py-1.5 px-3 text-center">In Stock</th>
                                      <th className="py-1.5 px-3 text-center">Clearance %</th>
                                      <th className="py-1.5 px-3 text-right">Revenue</th>
                                      <th className="py-1.5 px-3 text-right">Profit</th>
                                      <th className="py-1.5 px-3 text-center">Performance Status</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                    {p.variants.map((v) => (
                                      <tr key={v.product_id} className="hover:bg-slate-50 dark:hover:bg-slate-700/40">
                                        <td className="py-1.5 px-3 font-mono font-black text-indigo-600 dark:text-indigo-400">
                                          <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 border border-indigo-200 dark:border-indigo-800 text-[11px]">
                                            {v.size}
                                          </span>
                                        </td>
                                        <td className="py-1.5 px-3 font-bold text-slate-700 dark:text-slate-300">
                                          {v.color || 'Standard'}
                                        </td>
                                        <td className="py-1.5 px-3 font-mono text-slate-400 text-[10px]">
                                          {v.barcode}
                                        </td>
                                        <td className="py-1.5 px-3 text-center font-mono font-bold">
                                          {v.total_pieces} pcs
                                        </td>
                                        <td className="py-1.5 px-3 text-center font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                          {v.units_sold} pcs
                                        </td>
                                        <td className="py-1.5 px-3 text-center font-mono font-bold text-amber-600 dark:text-amber-400">
                                          {v.remaining_stock} pcs
                                        </td>
                                        <td className="py-1.5 px-3 text-center">
                                          <span className="font-mono font-bold text-[10.5px]">
                                            {v.sell_through_pct}%
                                          </span>
                                        </td>
                                        <td className="py-1.5 px-3 text-right font-mono font-bold">
                                          {formatINR(v.revenue)}
                                        </td>
                                        <td className="py-1.5 px-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                          {formatINR(v.profit)}
                                        </td>
                                        <td className="py-1.5 px-3 text-center">
                                          {v.performance_status === 'SOLD_OUT' && (
                                            <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 flex items-center justify-center gap-1">
                                              ⚡ 100% Sold Out
                                            </span>
                                          )}
                                          {v.performance_status === 'BEST_SELLER' && (
                                            <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 flex items-center justify-center gap-1">
                                              🔥 Best Seller
                                            </span>
                                          )}
                                          {v.performance_status === 'BALANCED' && (
                                            <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 flex items-center justify-center gap-1">
                                              ✅ Balanced
                                            </span>
                                          )}
                                          {v.performance_status === 'SLOW_STOCK' && (
                                            <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300 flex items-center justify-center gap-1">
                                              ⚠️ Slow Size
                                            </span>
                                          )}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
