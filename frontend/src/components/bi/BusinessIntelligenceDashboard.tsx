import React, { useState } from 'react';
import { useAdvisorStore, BISubTab } from '../../store/advisorStore';
import { formatINR } from '../../utils/formatters';
import {
  Layers,
  BarChart3,
  TrendingUp,
  AlertTriangle,
  RotateCw,
  Package,
  ChevronDown,
  ChevronRight,
  Flame,
  Award,
  Sparkles,
  FolderTree,
  Printer,
  Download
} from 'lucide-react';
import { SubcategoryProductsModal } from './SubcategoryProductsModal';
import { printValuationReport } from '../../utils/printValuationReport';

export const BusinessIntelligenceDashboard: React.FC = () => {
  const {
    biPeriod,
    setBiPeriod,
    biActiveSubTab,
    setBiActiveSubTab,
    biValuation,
    biCategoryMatrix,
    biProductPerformance,
    biLoading,
    fetchBIData
  } = useAdvisorStore();

  const [expandedValuationCategories, setExpandedValuationCategories] = useState<Record<number, boolean>>({});
  const [expandedMatrixCategories, setExpandedMatrixCategories] = useState<Record<number, boolean>>({});
  const [productRankView, setProductRankView] = useState<'REVENUE' | 'UNITS' | 'DEAD_STOCK' | 'OUT_OF_STOCK'>('REVENUE');
  const [selectedSubcategory, setSelectedSubcategory] = useState<{
    categoryId: number;
    categoryName: string;
    subcategoryId: number;
    subcategoryName: string;
  } | null>(null);

  const toggleValuationExpand = (catId: number) => {
    setExpandedValuationCategories(prev => ({
      ...prev,
      [catId]: !prev[catId]
    }));
  };

  const toggleMatrixExpand = (catId: number) => {
    setExpandedMatrixCategories(prev => ({
      ...prev,
      [catId]: !prev[catId]
    }));
  };

  const periodOptions = [
    { id: 'today', label: 'Today' },
    { id: '7days', label: 'Last 7 Days' },
    { id: '30days', label: 'Last 30 Days' },
    { id: 'this_month', label: 'This Month' },
    { id: 'this_year', label: 'This Year' },
  ];

  // Only 3 sub-tabs with single clean icon and no emojis in label
  const subTabs = [
    { id: 'VALUATION', label: 'Inventory Asset Valuation', icon: Layers },
    { id: 'CATEGORIES', label: 'Category & Subcategory Matrix', icon: BarChart3 },
    { id: 'PERFORMANCE', label: 'Product Performance & Movement', icon: TrendingUp },
  ];

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4 overflow-hidden">
      {/* Top Header & Sub-Tabs Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        {/* Navigation Pills (Single icon + clean text) */}
        <div className="flex items-center space-x-1.5 overflow-x-auto max-w-full">
          {subTabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => setBiActiveSubTab(tab.id as BISubTab)}
              className={`flex items-center space-x-2 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap active:scale-95 ${
                biActiveSubTab === tab.id
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 border border-slate-200 dark:border-slate-700'
              }`}
            >
              <tab.icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* Period Selector (for period-based tabs) */}
        {biActiveSubTab !== 'VALUATION' && (
          <div className="flex items-center space-x-1.5 bg-white dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold">
            {periodOptions.map(p => (
              <button
                key={p.id}
                onClick={() => setBiPeriod(p.id)}
                className={`px-2.5 py-1 rounded-lg transition-all ${
                  biPeriod === p.id
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}

        <button
          onClick={() => fetchBIData(true)}
          disabled={biLoading}
          className="px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 text-xs font-bold flex items-center space-x-1.5 hover:bg-indigo-100 transition-all active:scale-95 disabled:opacity-60"
        >
          <RotateCw className={`w-3.5 h-3.5 ${biLoading ? 'animate-spin' : ''}`} />
          <span>{biLoading ? 'Calculating...' : 'Recalculate BI'}</span>
        </button>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto pr-1">
        {biLoading && !biValuation && !biCategoryMatrix && !biProductPerformance ? (
          <div className="h-64 flex flex-col items-center justify-center space-y-3">
            <RotateCw className="w-8 h-8 text-indigo-500 animate-spin" />
            <p className="text-xs font-bold text-slate-500">Calculating Business Intelligence metrics across database...</p>
          </div>
        ) : (
          <>
            {/* 1. INVENTORY ASSET VALUATION VIEW */}
            {biActiveSubTab === 'VALUATION' && biValuation && (
              <div className="space-y-4">
                {/* Executive Valuation Cards */}
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Total SKUs &amp; Units</span>
                    <div className="mt-1 flex items-baseline justify-between">
                      <span className="text-xl font-black text-slate-800 dark:text-white">{biValuation.summary.total_skus}</span>
                      <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">{biValuation.summary.total_stock_units} pcs</span>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-800/60 shadow-xs">
                    <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider block">Invested Valuation (Cost)</span>
                    <div className="mt-1">
                      <span className="text-xl font-black text-indigo-700 dark:text-indigo-300">
                        {formatINR(biValuation.summary.total_invested_valuation)}
                      </span>
                      <span className="text-[10px] text-slate-500 block mt-0.5">At Landed Cost (AVCO)</span>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-xs">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Potential Retail Value</span>
                    <div className="mt-1">
                      <span className="text-xl font-black text-slate-800 dark:text-white">
                        {formatINR(biValuation.summary.total_potential_retail_value)}
                      </span>
                      <span className="text-[10px] text-slate-500 block mt-0.5">At Marked Selling Price</span>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-800/60 shadow-xs">
                    <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">Unrealized Gross Profit</span>
                    <div className="mt-1 flex items-baseline justify-between">
                      <span className="text-xl font-black text-emerald-600 dark:text-emerald-400">
                        {formatINR(biValuation.summary.unrealized_gross_profit)}
                      </span>
                      <span className="text-xs font-bold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded-md">
                        {biValuation.summary.unrealized_margin_pct}%
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500 block mt-0.5">Potential shelf margin</span>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-amber-200 dark:border-amber-800/60 shadow-xs">
                    <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider block">Dead Stock Trapped</span>
                    <div className="mt-1 flex items-baseline justify-between">
                      <span className="text-lg font-black text-amber-600 dark:text-amber-400">
                        {formatINR(biValuation.summary.dead_stock_trapped_capital)}
                      </span>
                      <span className="text-xs font-bold text-amber-700 dark:text-amber-300">
                        {biValuation.summary.dead_stock_count} items
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500 block mt-0.5">Unsold &gt; 180 days</span>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-rose-200 dark:border-rose-800/60 shadow-xs">
                    <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider block">Damaged Inventory Loss</span>
                    <div className="mt-1 flex items-baseline justify-between">
                      <span className="text-lg font-black text-rose-600 dark:text-rose-400">
                        {formatINR(biValuation.summary.damaged_inventory_loss_val)}
                      </span>
                      <span className="text-xs font-bold text-rose-700 dark:text-rose-300">
                        {biValuation.summary.damaged_units_count} pcs
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500 block mt-0.5">Quarantined unsellable</span>
                  </div>
                </div>

                {/* Category Valuation Breakdown Table */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-xs">
                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                        <Layers className="w-4 h-4 text-indigo-500" />
                        Category-wise Inventory Asset Valuation Breakdown
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Click on any category row to expand and view its subcategories. Subcategories are indented clearly underneath.
                      </p>
                    </div>
                    <div className="flex items-center space-x-3">
                      <button
                        onClick={() => printValuationReport(biValuation)}
                        className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
                        title="Download or Print complete Inventory Asset Valuation PDF report"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Download Valuation PDF</span>
                      </button>
                      <span className="text-xs font-bold text-slate-500 hidden sm:inline">
                        {biValuation.category_breakdown.length} Categories
                      </span>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-slate-100/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300 uppercase tracking-wider font-bold border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="py-2.5 px-3 w-[260px]">Category / Subcategory</th>
                          <th className="py-2.5 px-3 text-right">SKUs</th>
                          <th className="py-2.5 px-3 text-right">In-Stock Qty</th>
                          <th className="py-2.5 px-3 text-right">Invested Value (Cost)</th>
                          <th className="py-2.5 px-3 text-right">Potential Retail Value</th>
                          <th className="py-2.5 px-3 text-right">Unrealized Profit</th>
                          <th className="py-2.5 px-3 text-right">Expected Margin</th>
                          <th className="py-2.5 px-3 text-right">Inventory Share</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                        {biValuation.category_breakdown.map((cat: any) => {
                          const isExpanded = expandedValuationCategories[cat.category_id];
                          const hasSubs = cat.subcategories && cat.subcategories.length > 0;

                          return (
                            <React.Fragment key={cat.category_id}>
                              {/* Main Category Row */}
                              <tr 
                                onClick={() => hasSubs && toggleValuationExpand(cat.category_id)}
                                className={`transition-colors select-none ${
                                  hasSubs ? 'cursor-pointer hover:bg-indigo-50/50 dark:hover:bg-indigo-950/20' : ''
                                } ${isExpanded ? 'bg-indigo-50/40 dark:bg-indigo-950/30 border-b-0' : 'bg-white dark:bg-slate-800'}`}
                              >
                                <td className="py-2.5 px-3">
                                  <div className="flex items-center space-x-2 text-slate-900 dark:text-white font-extrabold">
                                    {hasSubs ? (
                                      <span className="p-0.5 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700">
                                        {isExpanded ? <ChevronDown className="w-4 h-4 text-indigo-600" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                                      </span>
                                    ) : (
                                      <span className="w-4" />
                                    )}
                                    <span className="text-xs uppercase tracking-wide">{cat.category_name}</span>
                                    {hasSubs && (
                                      <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500">
                                        ({cat.subcategories.length} sub)
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-right font-bold text-slate-700 dark:text-slate-300">{cat.sku_count}</td>
                                <td className="py-2.5 px-3 text-right font-black text-slate-900 dark:text-white">{cat.total_units} pcs</td>
                                <td className="py-2.5 px-3 text-right font-black text-indigo-600 dark:text-indigo-400">{formatINR(cat.invested_valuation)}</td>
                                <td className="py-2.5 px-3 text-right font-bold text-slate-800 dark:text-slate-200">{formatINR(cat.potential_retail_value)}</td>
                                <td className="py-2.5 px-3 text-right font-black text-emerald-600 dark:text-emerald-400">{formatINR(cat.unrealized_profit)}</td>
                                <td className="py-2.5 px-3 text-right">
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
                                    {cat.unrealized_margin_pct}%
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right font-bold text-slate-500">{cat.inventory_share_pct}%</td>
                              </tr>

                              {/* Nested Subcategory Rows */}
                              {isExpanded && cat.subcategories && cat.subcategories.map((sub: any) => (
                                <tr 
                                  key={sub.subcategory_id} 
                                  onClick={() => setSelectedSubcategory({
                                    categoryId: cat.category_id,
                                    categoryName: cat.category_name,
                                    subcategoryId: sub.subcategory_id,
                                    subcategoryName: sub.subcategory_name
                                  })}
                                  className="bg-slate-50/80 dark:bg-slate-850/60 text-slate-600 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 hover:bg-indigo-50/80 dark:hover:bg-indigo-950/50 cursor-pointer transition-colors group"
                                  title="Click to view all products under this subcategory"
                                >
                                  <td className="py-2 pl-9 pr-3">
                                    <div className="flex items-center space-x-1.5 font-medium">
                                      <span className="text-indigo-400 font-bold">↳</span>
                                      <span className="text-slate-700 dark:text-slate-300 font-semibold group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                                        {sub.subcategory_name}
                                      </span>
                                      <span className="opacity-0 group-hover:opacity-100 transition-opacity ml-1.5 px-1.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold">
                                        View Products ↗
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 text-right">{sub.sku_count}</td>
                                  <td className="py-2 px-3 text-right font-bold text-slate-700 dark:text-slate-300">{sub.total_units} pcs</td>
                                  <td className="py-2 px-3 text-right font-medium text-indigo-600/90 dark:text-indigo-400/90">{formatINR(sub.invested_valuation)}</td>
                                  <td className="py-2 px-3 text-right">{formatINR(sub.potential_retail_value)}</td>
                                  <td className="py-2 px-3 text-right font-bold text-emerald-600/90">{formatINR(sub.unrealized_profit)}</td>
                                  <td className="py-2 px-3 text-right font-bold">{sub.unrealized_margin_pct}%</td>
                                  <td className="py-2 px-3 text-right text-slate-400">-</td>
                                </tr>
                              ))}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* 2. CATEGORY & SUBCATEGORY PROFITABILITY MATRIX VIEW */}
            {biActiveSubTab === 'CATEGORIES' && biCategoryMatrix && (
              <div className="space-y-4">
                {/* Executive Highlights Cards (Clean single icon) */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center space-x-3 shadow-xs">
                    <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
                      <Award className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Highest Revenue</span>
                      <span className="text-sm font-black text-slate-800 dark:text-white block mt-0.5 truncate max-w-[130px]">
                        {biCategoryMatrix.executive_insights.highest_revenue_category}
                      </span>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center space-x-3 shadow-xs">
                    <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
                      <Flame className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Highest Units Sold</span>
                      <span className="text-sm font-black text-slate-800 dark:text-white block mt-0.5 truncate max-w-[130px]">
                        {biCategoryMatrix.executive_insights.highest_units_sold_category}
                      </span>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center space-x-3 shadow-xs">
                    <div className="p-2.5 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400">
                      <Sparkles className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Highest Profit Margin</span>
                      <span className="text-sm font-black text-slate-800 dark:text-white block mt-0.5 truncate max-w-[130px]">
                        {biCategoryMatrix.executive_insights.highest_margin_category}
                      </span>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center space-x-3 shadow-xs">
                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Highest Unsold Stock</span>
                      <span className="text-sm font-black text-slate-800 dark:text-white block mt-0.5 truncate max-w-[130px]">
                        {biCategoryMatrix.executive_insights.highest_unsold_inventory_category}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Matrix Table with Clean Nested Hierarchy */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-xs">
                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                        <BarChart3 className="w-4 h-4 text-indigo-500" />
                        Complete Category &amp; Subcategory Profitability Matrix
                      </h3>
                      <p className="text-[11px] text-slate-500">
                        Sales strictly exclude Output GST. Realized Profit = Net Sales - Landed COGS. STR = Sell-Through Rate. ITR = Inventory Turnover Ratio.
                      </p>
                    </div>
                    <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                      Total Net Sales: {formatINR(biCategoryMatrix.total_store_net_sales)}
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-slate-100/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300 uppercase tracking-wider font-bold border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="py-2.5 px-3 w-[260px]">Category / Subcategory</th>
                          <th className="py-2.5 px-3 text-right">In-Stock Qty</th>
                          <th className="py-2.5 px-3 text-right">Landed Val.</th>
                          <th className="py-2.5 px-3 text-right">Units Sold</th>
                          <th className="py-2.5 px-3 text-right">Net Sales (Excl GST)</th>
                          <th className="py-2.5 px-3 text-right">Net COGS</th>
                          <th className="py-2.5 px-3 text-right">Realized Profit</th>
                          <th className="py-2.5 px-3 text-right">Margin %</th>
                          <th className="py-2.5 px-3 text-right">Sell-Through (STR)</th>
                          <th className="py-2.5 px-3 text-right">Turnover (ITR)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
                        {biCategoryMatrix.categories.map((cat: any) => {
                          const isExpanded = expandedMatrixCategories[cat.category_id];
                          const hasSubs = cat.subcategories && cat.subcategories.length > 0;

                          return (
                            <React.Fragment key={cat.category_id}>
                              {/* Main Category Row */}
                              <tr 
                                onClick={() => hasSubs && toggleMatrixExpand(cat.category_id)}
                                className={`transition-colors select-none ${
                                  hasSubs ? 'cursor-pointer hover:bg-indigo-50/50 dark:hover:bg-indigo-950/20' : ''
                                } ${isExpanded ? 'bg-indigo-50/40 dark:bg-indigo-950/30 border-b-0' : 'bg-white dark:bg-slate-800'}`}
                              >
                                <td className="py-2.5 px-3">
                                  <div className="flex items-center space-x-2 text-slate-900 dark:text-white font-extrabold">
                                    {hasSubs ? (
                                      <span className="p-0.5 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700">
                                        {isExpanded ? <ChevronDown className="w-4 h-4 text-indigo-600" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                                      </span>
                                    ) : (
                                      <span className="w-4" />
                                    )}
                                    <span className="text-xs uppercase tracking-wide">{cat.category_name}</span>
                                    {hasSubs && (
                                      <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500">
                                        ({cat.subcategories.length} subcategories)
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-right font-black text-slate-800 dark:text-white">{cat.in_stock_qty} pcs</td>
                                <td className="py-2.5 px-3 text-right font-black text-indigo-600 dark:text-indigo-400">{formatINR(cat.invested_valuation)}</td>
                                <td className="py-2.5 px-3 text-right font-black text-slate-800 dark:text-white">{cat.units_sold}</td>
                                <td className="py-2.5 px-3 text-right font-black text-slate-900 dark:text-white">{formatINR(cat.net_sales)}</td>
                                <td className="py-2.5 px-3 text-right font-medium text-slate-500">{formatINR(cat.net_cogs)}</td>
                                <td className={`py-2.5 px-3 text-right font-black ${cat.gross_profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
                                  {formatINR(cat.gross_profit)}
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <span className={`px-2 py-0.5 rounded-md font-bold text-[11px] ${
                                    cat.gross_margin_percent >= 30 ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                  }`}>
                                    {cat.gross_margin_percent}%
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right font-black text-indigo-600 dark:text-indigo-400">
                                  {cat.sell_through_rate_pct}%
                                </td>
                                <td className="py-2.5 px-3 text-right font-bold text-slate-700 dark:text-slate-300">
                                  {cat.inventory_turnover_ratio}x
                                </td>
                              </tr>

                              {/* Nested Subcategory Rows */}
                              {isExpanded && cat.subcategories && cat.subcategories.map((sub: any) => (
                                <tr 
                                  key={sub.subcategory_id} 
                                  onClick={() => setSelectedSubcategory({
                                    categoryId: cat.category_id,
                                    categoryName: cat.category_name,
                                    subcategoryId: sub.subcategory_id,
                                    subcategoryName: sub.subcategory_name
                                  })}
                                  className="bg-slate-50/80 dark:bg-slate-850/60 text-slate-600 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 hover:bg-indigo-50/80 dark:hover:bg-indigo-950/50 cursor-pointer transition-colors group"
                                  title="Click to view all products under this subcategory"
                                >
                                  <td className="py-2 pl-9 pr-3">
                                    <div className="flex items-center space-x-1.5 font-medium">
                                      <span className="text-indigo-400 font-bold">↳</span>
                                      <span className="text-slate-700 dark:text-slate-300 font-semibold group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                                        {sub.subcategory_name}
                                      </span>
                                      <span className="opacity-0 group-hover:opacity-100 transition-opacity ml-1.5 px-1.5 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-300 text-[10px] font-bold">
                                        View Products ↗
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 text-right font-bold text-slate-700 dark:text-slate-300">{sub.in_stock_qty} pcs</td>
                                  <td className="py-2 px-3 text-right font-medium text-indigo-600/90">{formatINR(sub.invested_valuation)}</td>
                                  <td className="py-2 px-3 text-right font-bold text-slate-700 dark:text-slate-300">{sub.units_sold}</td>
                                  <td className="py-2 px-3 text-right font-bold text-slate-800 dark:text-white">{formatINR(sub.net_sales)}</td>
                                  <td className="py-2 px-3 text-right">{formatINR(sub.net_cogs)}</td>
                                  <td className="py-2 px-3 text-right font-bold text-emerald-600/90">{formatINR(sub.gross_profit)}</td>
                                  <td className="py-2 px-3 text-right font-bold">{sub.margin_percent}%</td>
                                  <td className="py-2 px-3 text-right font-bold text-indigo-600/90">{sub.sell_through_rate_pct}%</td>
                                  <td className="py-2 px-3 text-right text-slate-400">-</td>
                                </tr>
                              ))}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* 3. PRODUCT PERFORMANCE & MOVEMENT VIEW */}
            {biActiveSubTab === 'PERFORMANCE' && biProductPerformance && (
              <div className="space-y-4">
                {/* Product Quadrants Selector (Clean single icon + text) */}
                <div className="flex items-center space-x-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                  <button
                    onClick={() => setProductRankView('REVENUE')}
                    className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                      productRankView === 'REVENUE'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Award className="w-3.5 h-3.5" />
                    <span>Top 20 by Revenue</span>
                  </button>

                  <button
                    onClick={() => setProductRankView('UNITS')}
                    className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                      productRankView === 'UNITS'
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Flame className="w-3.5 h-3.5" />
                    <span>Top 20 by Units Sold</span>
                  </button>

                  <button
                    onClick={() => setProductRankView('DEAD_STOCK')}
                    className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                      productRankView === 'DEAD_STOCK'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Dead Stock (Unsold &gt; 180 Days)</span>
                  </button>

                  <button
                    onClick={() => setProductRankView('OUT_OF_STOCK')}
                    className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                      productRankView === 'OUT_OF_STOCK'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>Out of Stock</span>
                  </button>
                </div>

                {/* Table Feed */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-xs">
                  {productRankView === 'REVENUE' || productRankView === 'UNITS' ? (
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100/70 dark:bg-slate-800 text-slate-500 uppercase tracking-wider font-bold border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="py-2.5 px-3">Rank</th>
                          <th className="py-2.5 px-3">Product Name</th>
                          <th className="py-2.5 px-3">Barcode</th>
                          <th className="py-2.5 px-3 text-right">Units Sold</th>
                          <th className="py-2.5 px-3 text-right">Gross Revenue</th>
                          <th className="py-2.5 px-3 text-right">Gross Profit</th>
                          <th className="py-2.5 px-3 text-right">Margin %</th>
                          <th className="py-2.5 px-3 text-right">In Stock</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                        {(productRankView === 'REVENUE' ? biProductPerformance.top_by_revenue : biProductPerformance.top_by_units).map((p: any, idx: number) => (
                          <tr key={p.barcode || idx} className="hover:bg-slate-50 dark:hover:bg-slate-750 font-bold">
                            <td className="py-2.5 px-3 text-indigo-600 dark:text-indigo-400">#{idx + 1}</td>
                            <td className="py-2.5 px-3 text-slate-800 dark:text-white">{p.product_name}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-500 text-[11px]">{p.barcode || 'N/A'}</td>
                            <td className="py-2.5 px-3 text-right text-slate-900 dark:text-white">{p.units_sold} pcs</td>
                            <td className="py-2.5 px-3 text-right font-black text-slate-900 dark:text-white">{formatINR(p.gross_revenue)}</td>
                            <td className="py-2.5 px-3 text-right font-black text-emerald-600 dark:text-emerald-400">{formatINR(p.gross_profit)}</td>
                            <td className="py-2.5 px-3 text-right">{p.margin_percent}%</td>
                            <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">{p.current_stock}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : productRankView === 'DEAD_STOCK' ? (
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100/70 dark:bg-slate-800 text-slate-500 uppercase tracking-wider font-bold border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="py-2.5 px-3">Product Name</th>
                          <th className="py-2.5 px-3">Category</th>
                          <th className="py-2.5 px-3 text-right">Unsold Stock</th>
                          <th className="py-2.5 px-3 text-right">Landed Cost (AVCO)</th>
                          <th className="py-2.5 px-3 text-right">Trapped Capital</th>
                          <th className="py-2.5 px-3 text-right">Last Sold Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                        {biProductPerformance.dead_stock.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-8 text-center text-slate-500 font-bold">
                              Zero dead stock detected. All inventory has moved within the last 180 days.
                            </td>
                          </tr>
                        ) : (
                          biProductPerformance.dead_stock.map((p: any) => (
                            <tr key={p.product_id} className="hover:bg-slate-50 dark:hover:bg-slate-750 font-bold">
                              <td className="py-2.5 px-3 text-slate-800 dark:text-white">{p.name}</td>
                              <td className="py-2.5 px-3 text-slate-500">{p.category}</td>
                              <td className="py-2.5 px-3 text-right text-amber-600">{p.stock_quantity} pcs</td>
                              <td className="py-2.5 px-3 text-right text-slate-600">{formatINR(p.average_landed_cost)}</td>
                              <td className="py-2.5 px-3 text-right font-black text-rose-600">{formatINR(p.trapped_capital)}</td>
                              <td className="py-2.5 px-3 text-right text-slate-500 font-mono text-[11px]">{p.last_sold_at}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100/70 dark:bg-slate-800 text-slate-500 uppercase tracking-wider font-bold border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="py-2.5 px-3">Product Name</th>
                          <th className="py-2.5 px-3">Category</th>
                          <th className="py-2.5 px-3">Barcode</th>
                          <th className="py-2.5 px-3 text-right">Selling Price</th>
                          <th className="py-2.5 px-3 text-right">Last Sold Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700/50">
                        {biProductPerformance.out_of_stock.map((p: any) => (
                          <tr key={p.product_id} className="hover:bg-slate-50 dark:hover:bg-slate-750 font-bold">
                            <td className="py-2.5 px-3 text-slate-800 dark:text-white">{p.name}</td>
                            <td className="py-2.5 px-3 text-slate-500">{p.category}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-500 text-[11px]">{p.barcode || 'N/A'}</td>
                            <td className="py-2.5 px-3 text-right text-slate-900 dark:text-white">{formatINR(p.selling_price)}</td>
                            <td className="py-2.5 px-3 text-right text-slate-500 font-mono text-[11px]">{p.last_sold_at}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Subcategory Product Drill-Down Modal */}
      {selectedSubcategory && (
        <SubcategoryProductsModal
          isOpen={!!selectedSubcategory}
          onClose={() => setSelectedSubcategory(null)}
          categoryId={selectedSubcategory.categoryId}
          categoryName={selectedSubcategory.categoryName}
          subcategoryId={selectedSubcategory.subcategoryId}
          subcategoryName={selectedSubcategory.subcategoryName}
          defaultPeriod={biPeriod}
        />
      )}
    </div>
  );
};


