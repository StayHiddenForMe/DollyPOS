import React, { useEffect, useMemo } from 'react';
import { useAdvisorStore, AdvisorTab, BISubTab } from '../store/advisorStore';
import { BusinessIntelligenceDashboard } from '../components/bi/BusinessIntelligenceDashboard';
import { 
  BarChart3,
  TrendingUp, 
  Package, 
  Users, 
  Calendar, 
  AlertTriangle, 
  ArrowUpRight, 
  Layers, 
  Zap, 
  BadgePercent,
  DollarSign,
  PieChart,
  Clock,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
  Award,
  Flame,
  RotateCw,
  Send,
  Sparkles,
  Boxes,
  ChevronDown,
  ChevronUp,
  FolderTree,
  Search,
  ArrowUpDown,
  ArrowDown,
  ArrowUp,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight
} from 'lucide-react';
import { formatINR } from '../utils/formatters';

export const SmartAdvisorPage: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    deadStockDays,
    setDeadStockDays,
    deadStock,
    deadStockSummary,
    customerSegments,
    loading,
    fetchData,
    biActiveSubTab,
    setBiActiveSubTab
  } = useAdvisorStore();

  useEffect(() => {
    fetchData(activeTab, false);
  }, [activeTab, deadStockDays]);

  return (
    <div className="h-full flex flex-col p-4 bg-slate-100 dark:bg-slate-950 overflow-hidden space-y-3 select-none">
      {/* Top Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-pink-500" />
            Smart Retail Advisor & Growth Decision Engine
          </h1>
          <p className="text-xs text-slate-500">
            Automated retail audits: Trapped Working Capital, Pricing Optimization, Customer VIP Segments, and Category Margins.
          </p>
        </div>

        <button
          onClick={() => fetchData(activeTab, true)}
          disabled={loading}
          className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold hover:text-pink-600 flex items-center gap-1.5 transition-all shadow-xs active:scale-95 disabled:opacity-60"
        >
          <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-pink-500' : ''}`} />
          <span>{loading ? 'Analyzing...' : 'Refresh Audit'}</span>
        </button>
      </div>

      {/* Unified Single-Row Tabs Switcher */}
      <div className="flex items-center space-x-1.5 bg-white dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-200 dark:border-slate-800 w-fit text-xs font-bold overflow-x-auto max-w-full">
        {[
          { id: 'VALUATION', label: 'Inventory Asset Valuation', icon: Layers },
          { id: 'CATEGORIES', label: 'Category & Subcategory Matrix', icon: BarChart3 },
          { id: 'SEASONAL', label: 'Seasonal & Peak Demand Intelligence', icon: Sparkles },
          { id: 'PERFORMANCE', label: 'Product Performance & Movement', icon: TrendingUp },
          { id: 'DEADSTOCK', label: 'Dead Stock & Trapped Capital', icon: AlertTriangle },
          { id: 'CUSTOMERS', label: 'Customer VIP & Retention Cohorts', icon: Users },
        ].map((tab) => {
          const isSelected =
            activeTab === 'DEADSTOCK'
              ? tab.id === 'DEADSTOCK'
              : activeTab === 'CUSTOMERS'
                ? tab.id === 'CUSTOMERS'
                : biActiveSubTab === tab.id;

          const handleTabSelect = () => {
            if (tab.id === 'DEADSTOCK') {
              setActiveTab('DEADSTOCK');
            } else if (tab.id === 'CUSTOMERS') {
              setActiveTab('CUSTOMERS');
            } else {
              setActiveTab('BI_DASHBOARD');
              setBiActiveSubTab(tab.id as BISubTab);
            }
          };

          return (
            <button
              key={tab.id}
              onClick={handleTabSelect}
              className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-xl transition-all whitespace-nowrap active:scale-95 ${
                isSelected
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <tab.icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Content Area */}
      <div className="flex-1 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden flex flex-col p-4 relative">
        {activeTab === 'BI_DASHBOARD' ? (
          <BusinessIntelligenceDashboard />
        ) : loading ? (
          <div className="h-full w-full flex flex-col items-center justify-center space-y-4 py-16 animate-in fade-in duration-300">
            <div className="relative flex items-center justify-center">
              <div className="w-14 h-14 rounded-full border-4 border-pink-200 dark:border-pink-900/40 border-t-pink-600 animate-spin" />
              <div className="absolute inset-0 flex items-center justify-center">
                <Sparkles className="w-6 h-6 text-pink-500 animate-pulse" />
              </div>
            </div>
            <div className="text-center space-y-1">
              <p className="text-sm font-bold text-slate-800 dark:text-white">
                Generating Smart Retail Intelligence...
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Auditing inventory, profit margins, sales velocity & customer patterns
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* TAB 1: DEAD STOCK RECOVERY */}
        {activeTab === 'DEADSTOCK' && (
          <div className="h-full flex flex-col space-y-3 overflow-y-auto">
            {/* Timeline Filter Pills Bar */}
            <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs">
              <div className="flex items-center space-x-1.5">
                <span className="font-bold text-slate-500 text-[11px] uppercase tracking-wider flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-pink-500" />
                  Filter Unsold Duration:
                </span>
                {[
                  { label: '3 Months', days: 90 },
                  { label: '6 Months', days: 180 },
                  { label: '1 Year (Default)', days: 365 },
                  { label: '3 Years', days: 1095 },
                  { label: '5 Years', days: 1800 },
                ].map((item) => (
                  <button
                    key={item.days}
                    onClick={() => setDeadStockDays(item.days)}
                    className={`px-3 py-1.5 rounded-xl font-bold transition-all text-xs ${
                      deadStockDays === item.days
                        ? 'bg-rose-600 text-white shadow-md shadow-rose-600/30'
                        : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-rose-600'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="text-[11px] font-mono text-slate-400">
                {deadStockSummary?.total_products_count ? `${deadStockSummary.total_products_count} Total Products in DB` : ''}
              </div>
            </div>

            {(() => {
              const totalDeadStockValue = deadStockSummary?.total_trapped_capital ?? deadStock.reduce((acc, p) => acc + ((p.stock_quantity || 0) * (p.purchase_price || (p.selling_price ? p.selling_price * 0.7 : 0))), 0);
              const totalDeadUnits = deadStockSummary?.total_idle_units ?? deadStock.reduce((acc, p) => acc + (p.stock_quantity || 0), 0);
              const totalItemsCount = deadStockSummary?.total_products_count ?? deadStock.length;
              const filterLabel = deadStockDays >= 365 
                ? `${Math.round(deadStockDays / 365)} Year${deadStockDays > 365 ? 's' : ''}` 
                : `${Math.round(deadStockDays / 30)} Months`;

              return (
                <div className="flex items-center justify-between bg-rose-50/50 dark:bg-rose-950/20 p-3.5 rounded-2xl border border-rose-200 dark:border-rose-900/40">
                  <div>
                    <h3 className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2">
                      <span>Dead Stocks & Trapped Working Capital Liquidation</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300 font-mono font-black text-xs">
                        {formatINR(totalDeadStockValue)}
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {totalItemsCount} stagnant product lines ({totalDeadUnits} total idle units) with zero sales in {filterLabel}+.
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-400 font-bold uppercase block">Total Trapped Capital ({filterLabel}+)</span>
                    <span className="text-base font-black font-mono text-rose-600">{formatINR(totalDeadStockValue)}</span>
                  </div>
                </div>
              );
            })()}

            <div className="space-y-2">
              {deadStock.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs">
                  ✓ Excellent inventory turnover! No dead stock detected.
                </div>
              ) : (
                deadStock.map((p, idx) => (
                  <div key={idx} className="flex items-center justify-between p-3 rounded-xl border bg-slate-50 dark:bg-slate-800/40 text-xs">
                    <div className="space-y-0.5">
                      <span className="font-bold text-slate-800 dark:text-white block">{p.name}</span>
                      <span className="text-[11px] text-slate-400 font-mono">
                        Size: {p.size || 'N/A'} • Barcode: {p.barcode} • Selling: {formatINR(p.selling_price)}
                      </span>
                    </div>

                    <div className="flex items-center space-x-6">
                      <div className="text-right">
                        <span className="text-[10px] text-slate-400 block">Idle Stock</span>
                        <span className="font-bold text-amber-600 font-mono">{p.stock_quantity} pcs</span>
                      </div>

                      <div className="text-right">
                        <span className="text-[10px] text-slate-400 block">Trapped Cost</span>
                        <span className="font-bold text-rose-600 font-mono">
                          {formatINR((p.stock_quantity || 0) * (p.purchase_price || (p.selling_price ? p.selling_price * 0.7 : 0)))}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}


        {/* TAB 3: CUSTOMER SEGMENTS & RETENTION */}
        {activeTab === 'CUSTOMERS' && (
          <div className="h-full flex flex-col space-y-4 overflow-y-auto">
            <div>
              <h3 className="font-bold text-sm text-slate-800 dark:text-white">
                RFM Customer Segmentation & High-Value Retention
              </h3>
              <p className="text-xs text-slate-500">
                Segment your shoppers into VIP Champions, At-Risk Customers, and Active Khata accounts.
              </p>
            </div>

            {/* Metric Cards */}
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3.5 rounded-2xl border bg-emerald-50/40 dark:bg-emerald-950/20 space-y-1">
                <span className="font-bold text-xs text-emerald-800 dark:text-emerald-300 block">🏆 VIP Champions</span>
                <div className="text-2xl font-black font-mono text-emerald-600">
                  {customerSegments?.counts?.champions || customerSegments?.vip_count || 0}
                </div>
                <p className="text-[11px] text-slate-500">Top spenders with high repeat visit rates.</p>
              </div>

              <div className="p-3.5 rounded-2xl border bg-amber-50/40 dark:bg-amber-950/20 space-y-1">
                <span className="font-bold text-xs text-amber-800 dark:text-amber-300 block">⚠️ At-Risk Inactive</span>
                <div className="text-2xl font-black font-mono text-amber-600">
                  {customerSegments?.counts?.at_risk || customerSegments?.at_risk_count || 0}
                </div>
                <p className="text-[11px] text-slate-500">No purchases in 30+ days. Ideal for WhatsApp greetings.</p>
              </div>

              <div className="p-3.5 rounded-2xl border bg-purple-50/40 dark:bg-purple-950/20 space-y-1">
                <span className="font-bold text-xs text-purple-800 dark:text-purple-300 block">💳 Credit Khata Active</span>
                <div className="text-2xl font-black font-mono text-purple-600">
                  {customerSegments?.counts?.khata_due || customerSegments?.khata_active_count || 0}
                </div>
                <p className="text-[11px] text-slate-500">Customers with outstanding running balance.</p>
              </div>
            </div>

            {/* Cohort Customer Table - Scrollable Container */}
            <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/80 border-b font-bold text-xs text-slate-700 dark:text-slate-200 flex items-center justify-between">
                <span>Top High-Value VIP Customers</span>
                <span className="text-[11px] text-slate-400">Scrollable list ({customerSegments?.champions?.length || 0} customers)</span>
              </div>
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase border-b border-slate-200 dark:border-slate-700 sticky top-0 z-20 shadow-xs">
                    <tr>
                      <th className="py-2 px-3">Customer Name</th>
                      <th className="py-2 px-2 text-center">Mobile</th>
                      <th className="py-2 px-2 text-center">Visit Count</th>
                      <th className="py-2 px-2 text-right">Lifetime Spend</th>
                      <th className="py-2 px-2 text-right">Khata Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                    {(customerSegments?.champions || []).map((c: any, idx: number) => (
                      <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3 font-bold text-slate-800 dark:text-white">
                          {c.name}
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono text-slate-500">
                          {c.phone}
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono font-bold">
                          {c.visit_count}x
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-black text-emerald-600">
                          {formatINR(c.total_spend)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-bold text-rose-600">
                          {c.credit_balance > 0 ? formatINR(c.credit_balance) : '✓ Paid'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

          </>
        )}
      </div>
    </div>
  );
};
