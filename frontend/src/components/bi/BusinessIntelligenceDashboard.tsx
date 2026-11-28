import React, { useState } from 'react';
import { useAdvisorStore, BISubTab } from '../../store/advisorStore';
import { formatINR } from '../../utils/formatters';
import api from '../../utils/api';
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
  Download,
  FileSpreadsheet
} from 'lucide-react';
import { SubcategoryProductsModal } from './SubcategoryProductsModal';
import { printValuationReport } from '../../utils/printValuationReport';
import { SeasonalDemandIntelligence } from './SeasonalDemandIntelligence';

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
  const [isExportingValuationExcel, setIsExportingValuationExcel] = useState(false);

  const handleExportValuationExcel = async () => {
    try {
      setIsExportingValuationExcel(true);
      const res = await api.get('/bi/inventory-valuation/export-excel', {
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      const now = new Date();
      const dateStr = now.toISOString().slice(0, 10);
      link.setAttribute('download', `DollyToys_Inventory_Valuation_${dateStr}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      console.error('Failed to export valuation excel', err);
      alert('Failed to generate valuation Excel report.');
    } finally {
      setIsExportingValuationExcel(false);
    }
  };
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



  return (
    <div className="flex-1 flex flex-col min-h-0 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4 overflow-hidden">
      {/* Compact View Control Strip (Sub-tabs unified into top single row) */}
      {biActiveSubTab !== 'SEASONAL' && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-2.5">
          <div className="flex items-center space-x-2">
            <span className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-300">
              {biActiveSubTab === 'VALUATION' && '📦 Inventory Asset Valuation'}
              {biActiveSubTab === 'CATEGORIES' && '📊 Category & Subcategory Profitability Matrix'}
              {biActiveSubTab === 'PERFORMANCE' && '⚡ Product Movement & Performance Quadrants'}
            </span>
          </div>

          <div className="flex items-center space-x-2">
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
        </div>
      )}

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
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {/* Card 1: SKUs & Physical Stock */}
                  <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs flex flex-col justify-between space-y-2">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Total Catalog SKUs &amp; Units</span>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-2xl font-black font-mono text-slate-900 dark:text-white truncate" title={`${biValuation.summary.total_skus} SKUs`}>
                        {Number(biValuation.summary.total_skus).toLocaleString('en-IN')} <span className="text-xs font-bold text-slate-400 font-sans">SKUs</span>
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-mono font-bold text-xs shrink-0">
                        {Number(biValuation.summary.total_stock_units).toLocaleString('en-IN')} pcs
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400 block">Total physical stock in store</span>
                  </div>

                  {/* Card 2: Invested Valuation */}
                  <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-indigo-200 dark:border-indigo-800/60 shadow-xs flex flex-col justify-between space-y-2">
                    <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider block">Invested Valuation (Cost)</span>
                    <div className="text-2xl font-black font-mono text-indigo-700 dark:text-indigo-300 truncate" title={formatINR(biValuation.summary.total_invested_valuation)}>
                      {formatINR(biValuation.summary.total_invested_valuation)}
                    </div>
                    <span className="text-[10px] text-indigo-500/80 font-medium block">At Landed Wholesale Cost (AVCO)</span>
                  </div>

                  {/* Card 3: Potential Retail Value */}
                  <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-xs flex flex-col justify-between space-y-2">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">Potential Retail Value</span>
                    <div className="text-2xl font-black font-mono text-slate-900 dark:text-white truncate" title={formatINR(biValuation.summary.total_potential_retail_value)}>
                      {formatINR(biValuation.summary.total_potential_retail_value)}
                    </div>
                    <span className="text-[10px] text-slate-400 block">At Marked Selling Price</span>
                  </div>

                  {/* Card 4: Unrealized Gross Profit */}
                  <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-emerald-200 dark:border-emerald-800/60 shadow-xs flex flex-col justify-between space-y-2">
                    <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">Unrealized Gross Margin</span>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-2xl font-black font-mono text-emerald-600 dark:text-emerald-400 truncate" title={formatINR(biValuation.summary.unrealized_gross_profit)}>
                        {formatINR(biValuation.summary.unrealized_gross_profit)}
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-mono font-bold text-xs shrink-0">
                        {biValuation.summary.unrealized_margin_pct}%
                      </span>
                    </div>
                    <span className="text-[10px] text-emerald-600/80 font-medium block">Potential store shelf margin</span>
                  </div>

                  {/* Card 5: Dead Stock Trapped Capital */}
                  <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-amber-200 dark:border-amber-800/60 shadow-xs flex flex-col justify-between space-y-2">
                    <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider block">Dead Stock Trapped Capital</span>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xl font-black font-mono text-amber-600 dark:text-amber-400 truncate" title={formatINR(biValuation.summary.dead_stock_trapped_capital)}>
                        {formatINR(biValuation.summary.dead_stock_trapped_capital)}
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-mono font-bold text-xs shrink-0">
                        {Number(biValuation.summary.dead_stock_count).toLocaleString('en-IN')} items
                      </span>
                    </div>
                    <span className="text-[10px] text-amber-600/80 font-medium block">Unsold for &gt; 180 days</span>
                  </div>

                  {/* Card 6: Damaged Inventory Loss */}
                  <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-rose-200 dark:border-rose-800/60 shadow-xs flex flex-col justify-between space-y-2">
                    <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider block">Damaged Inventory Loss</span>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xl font-black font-mono text-rose-600 dark:text-rose-400 truncate" title={formatINR(biValuation.summary.damaged_inventory_loss_val)}>
                        {formatINR(biValuation.summary.damaged_inventory_loss_val)}
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-mono font-bold text-xs shrink-0">
                        {Number(biValuation.summary.damaged_units_count).toLocaleString('en-IN')} pcs
                      </span>
                    </div>
                    <span className="text-[10px] text-rose-600/80 font-medium block">Quarantined unsellable stock</span>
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
                    <div className="flex items-center space-x-2">
                      <button
                        onClick={() => printValuationReport(biValuation)}
                        className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
                        title="Download or Print complete Inventory Asset Valuation PDF report"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Download PDF</span>
                      </button>
                      <button
                        onClick={handleExportValuationExcel}
                        disabled={isExportingValuationExcel}
                        className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-all cursor-pointer disabled:opacity-50"
                        title="Download complete Inventory Asset Valuation in Excel format (.xlsx)"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        <span>{isExportingValuationExcel ? 'Exporting...' : 'Export Excel (.xlsx)'}</span>
                      </button>
                      <span className="text-xs font-bold text-slate-500 hidden sm:inline ml-1">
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
                                <td className="py-2.5 px-3 text-right font-black text-slate-800 dark:text-white">
                                  {cat.returned_units && cat.returned_units > 0 ? (
                                    <div className="flex flex-col items-end leading-tight">
                                      <span>{cat.net_units_sold ?? cat.units_sold}</span>
                                      <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                                        ({cat.units_sold} sold, {cat.returned_units} ret)
                                      </span>
                                    </div>
                                  ) : (
                                    cat.units_sold
                                  )}
                                </td>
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
                                  <td className="py-2 px-3 text-right font-bold text-slate-700 dark:text-slate-300">
                                    {sub.returned_units && sub.returned_units > 0 ? (
                                      <div className="flex flex-col items-end leading-tight">
                                        <span>{sub.net_units_sold ?? sub.units_sold}</span>
                                        <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                                          ({sub.units_sold} sold, {sub.returned_units} ret)
                                        </span>
                                      </div>
                                    ) : (
                                      sub.units_sold
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-right font-bold text-slate-800 dark:text-white">{formatINR(sub.net_sales)}</td>
                                  <td className="py-2 px-3 text-right">{formatINR(sub.net_cogs)}</td>
                                  <td className={`py-2 px-3 text-right font-bold ${sub.gross_profit >= 0 ? 'text-emerald-600/90 dark:text-emerald-400' : 'text-rose-600'}`}>
                                    {formatINR(sub.gross_profit)}
                                  </td>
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

            {/* 3. SEASONAL, FESTIVAL & PEAK DEMAND INTELLIGENCE VIEW */}
            {biActiveSubTab === 'SEASONAL' && (
              <SeasonalDemandIntelligence />
            )}

            {/* 4. PRODUCT PERFORMANCE & MOVEMENT VIEW */}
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


