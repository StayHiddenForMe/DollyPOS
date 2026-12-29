import { CustomDateRangePicker } from '../components/common/CustomDateRangePicker';
import { DashboardTimelineChart } from '../components/dashboard/DashboardTimelineChart';
import React, { useState, useEffect } from 'react';
import { useAuthStore } from '../store/authStore';
import { useSettingStore } from '../store/settingStore';
import api from '../utils/api';
import {
  TrendingUp,
  ShoppingBag,
  ArrowUpRight,
  ArrowDownRight,
  Clock,
  Zap,
  Package,
  RotateCw,
  Activity,
  PieChart,
} from 'lucide-react';
import { formatINR, formatCompactINR } from '../utils/formatters';

const VELOCITY_TONE_CLASSES: Record<string, string> = {
  emerald: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
  sky: 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300',
  amber: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
  rose: 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300',
  slate: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
};

export const DashboardPage: React.FC = () => {
  const { user, isOwner } = useAuthStore();
  const { settings } = useSettingStore();
  const [metrics, setMetrics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [selectedRange, setSelectedRange] = useState<'1M' | '6M' | '1Y' | '5Y' | 'CUSTOM'>('1M');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [chartMode, setChartMode] = useState<'TIMELINE' | '12M'>('TIMELINE');

  useEffect(() => {
    if (selectedRange !== 'CUSTOM') {
      fetchDashboardMetrics(selectedRange);
    }
    const interval = setInterval(() => {
      if (selectedRange !== 'CUSTOM') {
        fetchDashboardMetrics(selectedRange);
      }
    }, 30000);
    return () => clearInterval(interval);
  }, [selectedRange]);

  const fetchDashboardMetrics = async (
    rangeKey: '1M' | '6M' | '1Y' | '5Y' | 'CUSTOM' = selectedRange,
    sDate: string = customStartDate,
    eDate: string = customEndDate
  ) => {
    setIsRefreshing(true);
    try {
      let url = '/dashboard/metrics';
      if (rangeKey === 'CUSTOM') {
        if (!sDate) return;
        url += `?start_date=${sDate}&end_date=${eDate || ''}`;
      } else {
        const daysMap: Record<string, number> = {
          '1M': 30,
          '6M': 180,
          '1Y': 365,
          '5Y': 1825,
        };
        const d = daysMap[rangeKey] || 30;
        url += `?days=${d}`;
      }
      const res = await api.get(url);
      setMetrics(res.data);
    } catch (e) {
      console.error('Failed to load dashboard metrics', e);
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  const charts = metrics?.charts;
  const dailyTimeline = charts?.daily_timeline || [];
  const previousTimeline = charts?.previous_timeline || [];
  const monthlyGrowth = charts?.monthly_growth || [];
  const financialRatios = charts?.financial_ratios;
  const cashFlow = charts?.cash_flow_summary;
  const velocityToneClass = VELOCITY_TONE_CLASSES[financialRatios?.velocity_tone || 'slate'] || VELOCITY_TONE_CLASSES.slate;

  const formatDelta = (pct: number | null | undefined) => {
    if (pct === null || pct === undefined) return null;
    if (Math.abs(pct) > 999) return `${pct > 0 ? '>' : '<-'}999%`;
    return `${pct > 0 ? '+' : ''}${pct}%`;
  };

  return (
    <div className="h-full flex flex-col p-4 bg-slate-100 dark:bg-slate-950 overflow-y-auto space-y-4 select-none">
      {/* Top Welcome Banner */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-white flex items-center gap-2">
            <span>Welcome back, {user?.full_name?.replace(/\s*\([^)]*\)/g, '').trim() || user?.full_name || 'Somesh'}</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-pink-100 dark:bg-pink-950 text-pink-700 dark:text-pink-300 font-bold">
              {isOwner() ? 'Store Owner' : 'Counter Cashier'}
            </span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {settings?.shop_name || 'Dolly Toys & Kids Wear'} • Live Retail Pulse, Stock Velocity &amp; Growth Cockpit
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <button
            onClick={() => fetchDashboardMetrics(selectedRange)}
            disabled={isRefreshing}
            className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-pink-600 transition-all shadow-xs active:scale-95 disabled:opacity-50 flex items-center gap-1.5 text-xs font-bold"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-pink-500' : ''}`} />
            <span>Refresh</span>
          </button>

          <div className="flex items-center space-x-1 text-xs font-mono bg-white dark:bg-slate-900 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
            <Clock className="w-3.5 h-3.5 text-pink-500" />
            <span>{new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
          </div>
        </div>
      </div>

      {/* 17 Feb Shop Anniversary Celebration Hero Card */}
      {(() => {
        const today = new Date();
        const isFeb17 = today.getMonth() === 1 && today.getDate() === 17;
        const yearsPassed = Math.max(0, today.getFullYear() - 2002);
        if (!isFeb17) return null;
        return (
          <div className="bg-gradient-to-r from-amber-500 via-pink-600 to-purple-600 text-white p-4 rounded-2xl shadow-lg border border-amber-300 flex items-center justify-between animate-in fade-in zoom-in duration-300">
            <div className="flex items-center space-x-3.5">
              <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center text-2xl shadow-inner">
                🎂
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-black tracking-tight">
                    Happy {yearsPassed}th Anniversary, {settings?.shop_name || 'Dolly Toys & Kids Wear'}! 🎉
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full bg-white text-pink-700 text-[10px] font-black uppercase shadow-xs">
                    Est. 17 Feb 2002
                  </span>
                </div>
                <p className="text-xs text-pink-100 font-medium mt-0.5">
                  Celebrating {yearsPassed} glorious years of retail excellence, quality products, and happy families!
                </p>
              </div>
            </div>
            <div className="text-right font-mono hidden md:block">
              <span className="text-[10px] uppercase font-bold text-pink-200 block">Milestone</span>
              <span className="text-xl font-black">{yearsPassed} Years Completed</span>
            </div>
          </div>
        );
      })()}

      {/* Main KPI Row */}
      {metrics && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* Today's Sales */}
          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs relative overflow-hidden min-w-0 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider truncate">Today's Sales</span>
              <div className="p-2 rounded-xl bg-pink-50 dark:bg-pink-950/40 text-pink-600 shrink-0">
                <ShoppingBag className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <span
                title={formatINR(metrics.today_sales)}
                className="text-xl 2xl:text-2xl font-black text-slate-900 dark:text-white font-mono whitespace-nowrap shrink-0"
              >
                {formatCompactINR(metrics.today_sales)}
              </span>
              <span className="flex items-center gap-1.5 whitespace-nowrap shrink-0">
                <span className="text-xs font-bold text-pink-600">{metrics.today_bills_count} bills</span>
                {metrics.today_vs_yesterday_percent !== null && metrics.today_vs_yesterday_percent !== undefined && (
                  <span
                    title={`Yesterday: ${formatINR(metrics.yesterday_sales)} (${metrics.yesterday_bills_count} bills)`}
                    className={`text-[10px] font-bold font-mono px-1.5 py-0.5 rounded flex items-center ${
                      metrics.today_vs_yesterday_percent >= 0
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {metrics.today_vs_yesterday_percent >= 0 ? (
                      <ArrowUpRight className="w-3 h-3" />
                    ) : (
                      <ArrowDownRight className="w-3 h-3" />
                    )}
                    {formatDelta(metrics.today_vs_yesterday_percent)}
                  </span>
                )}
              </span>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
              <span className="whitespace-nowrap">
                Avg Ticket:{' '}
                <strong title={formatINR(metrics.avg_bill_value)} className="text-slate-800 dark:text-slate-200 font-mono">
                  {formatCompactINR(metrics.avg_bill_value)}
                </strong>
              </span>
              <span title={`Net GP after restocked returns & GST: ${formatINR(metrics.today_gross_profit)}`} className="text-emerald-600 font-bold font-mono whitespace-nowrap">
                GP: {formatCompactINR(metrics.today_gross_profit)}
              </span>
            </div>
          </div>

          {/* Monthly Revenue — Real Apples-to-Apples MoM */}
          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs min-w-0 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider truncate">Monthly Revenue</span>
              <div className="p-2 rounded-xl bg-purple-50 dark:bg-purple-950/40 text-purple-600 shrink-0">
                <TrendingUp className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <span
                title={`Gross: ${formatINR(metrics.month_sales)} | Net (after refunds): ${formatINR(metrics.month_net_sales ?? metrics.month_sales)} | ${metrics.month_bills_count ?? 0} bills`}
                className="text-xl 2xl:text-2xl font-black text-slate-900 dark:text-white font-mono whitespace-nowrap shrink-0"
              >
                {formatCompactINR(metrics.month_sales)}
              </span>
              {metrics.mom_growth_percent !== null && metrics.mom_growth_percent !== undefined ? (
                <span
                  title={`Actual MoM (${metrics.mom_comparison_label}): ${formatINR(metrics.prev_month_mtd_sales)} → ${formatINR(metrics.month_sales)} (${metrics.mom_growth_percent > 0 ? '+' : ''}${metrics.mom_growth_percent}%)`}
                  className={`text-xs font-bold flex items-center gap-0.5 whitespace-nowrap shrink-0 font-mono ${
                    metrics.mom_growth_percent >= 0 ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                >
                  {metrics.mom_growth_percent >= 0 ? (
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  ) : (
                    <ArrowDownRight className="w-3.5 h-3.5" />
                  )}
                  {formatDelta(metrics.mom_growth_percent)} MoM
                </span>
              ) : (
                <span className="text-[11px] font-bold text-slate-400 whitespace-nowrap shrink-0">
                  No prior MoM
                </span>
              )}
            </div>
            <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
              <span className="whitespace-nowrap">
                Mo Exp:{' '}
                <strong title={formatINR(metrics.month_expenses)} className="text-rose-600 font-mono">
                  {formatCompactINR(metrics.month_expenses)}
                </strong>
              </span>
              <span
                title={metrics.prev_month_mtd_sales > 0 ? `Prior period ${metrics.mom_comparison_label}: ${formatINR(metrics.prev_month_mtd_sales)} (${metrics.prev_month_mtd_bills} bills)` : 'Current Month'}
                className="text-slate-400 whitespace-nowrap font-mono text-[10px]"
              >
                {metrics.prev_month_mtd_sales > 0
                  ? `${metrics.mom_comparison_label}: ${formatCompactINR(metrics.prev_month_mtd_sales)}`
                  : `${metrics.month_bills_count ?? 0} bills`}
              </span>
            </div>
          </div>

          {/* Today's Net Profit */}
          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs min-w-0 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider truncate">Today's Net Profit</span>
              <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 shrink-0">
                <Activity className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <span
                title={formatINR(metrics.today_net_profit)}
                className={`text-xl 2xl:text-2xl font-black font-mono whitespace-nowrap shrink-0 ${
                  metrics.today_net_profit >= 0 ? 'text-emerald-600' : 'text-rose-600'
                }`}
              >
                {formatCompactINR(metrics.today_net_profit)}
              </span>
              <span
                className={`text-[10px] font-bold font-mono px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 ${
                  metrics.today_net_profit >= 0
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                }`}
              >
                {metrics.today_net_sales > 0
                  ? `${metrics.today_net_profit_margin_percent}% margin`
                  : 'After COGS & Exp'}
              </span>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
              <span className="whitespace-nowrap">
                Exp:{' '}
                <strong title={formatINR(metrics.today_expenses)} className="text-rose-500 font-mono">
                  {formatCompactINR(metrics.today_expenses)}
                </strong>
              </span>
              <span className="whitespace-nowrap">
                Cash:{' '}
                <strong title={`Cash: ${formatINR(metrics.today_cash)} | UPI: ${formatINR(metrics.today_upi)}`} className="font-mono text-slate-800 dark:text-slate-200">
                  {formatCompactINR(metrics.today_cash)}
                </strong>
                {' '}• UPI:{' '}
                <strong className="font-mono text-slate-800 dark:text-slate-200">
                  {formatCompactINR(metrics.today_upi)}
                </strong>
              </span>
            </div>
          </div>

          {/* Inventory Valuation */}
          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs min-w-0 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider truncate">Inventory Valuation</span>
              <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 shrink-0">
                <Package className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <span
                title={formatINR(metrics.inventory_valuation)}
                className="text-xl 2xl:text-2xl font-black text-slate-900 dark:text-white font-mono whitespace-nowrap shrink-0"
              >
                {formatCompactINR(metrics.inventory_valuation)}
              </span>
              <span className="text-xs font-bold text-amber-600 whitespace-nowrap shrink-0">
                {metrics.low_stock_count} Low Stock
              </span>
            </div>
            <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
              <span className="whitespace-nowrap">Wholesale Cost Basis</span>
              <span className="text-pink-600 font-bold font-mono whitespace-nowrap">Live Sync ✓</span>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Chart Card */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4">
        {/* Controls & Mode Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center space-x-2">
            <div className="p-2 bg-gradient-to-tr from-pink-500 to-rose-600 rounded-xl text-white shadow-md shadow-pink-500/20">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-bold text-sm text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                <span>Revenue &amp; Net Profit Velocity</span>
                {financialRatios?.velocity_rating && (
                  <span className={`text-[11px] font-mono px-2 py-0.5 rounded-full font-bold ${velocityToneClass}`}>
                    {financialRatios.velocity_rating}
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-slate-400">
                Toggle Revenue, Gross Profit, Net Profit &amp; Expenses — hover for breakdown, click any point to inspect bills.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Range Selector */}
            {chartMode === 'TIMELINE' && (
              <div className="flex items-center space-x-2 flex-wrap">
                <div className="flex items-center space-x-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-bold">
                  {[
                    { id: '1M', label: '1M' },
                    { id: '6M', label: '6M' },
                    { id: '1Y', label: '1Y' },
                    { id: '5Y', label: '5Y' },
                    { id: 'CUSTOM', label: '📅 Custom' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      onClick={() => {
                        setSelectedRange(item.id as any);
                        if (item.id !== 'CUSTOM') {
                          fetchDashboardMetrics(item.id as any);
                        }
                      }}
                      className={`px-3 py-1 rounded-lg transition-all ${
                        selectedRange === item.id
                          ? 'bg-white dark:bg-slate-700 text-pink-600 shadow-xs'
                          : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {/* Custom Date Range Picker */}
                {selectedRange === 'CUSTOM' && (
                  <div className="animate-in fade-in duration-150">
                    <CustomDateRangePicker
                      startDate={customStartDate}
                      endDate={customEndDate}
                      onChange={(s, e) => {
                        setCustomStartDate(s);
                        setCustomEndDate(e);
                      }}
                      onApply={(s, e) => {
                        const start = s ?? customStartDate;
                        const end = e ?? customEndDate;
                        if (!start) {
                          setSelectedRange('1M');
                          fetchDashboardMetrics('1M');
                        } else {
                          fetchDashboardMetrics('CUSTOM', start, end);
                        }
                      }}
                      loading={loading}
                      showApplyButton={true}
                      compact={true}
                      align="auto"
                    />
                  </div>
                )}
              </div>
            )}

            {/* View Mode Switcher */}
            <div className="flex items-center space-x-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-bold">
              {[
                { id: 'TIMELINE', label: '📈 Timeline Curve' },
                { id: '12M', label: '📊 12-Month Macro' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setChartMode(tab.id as any)}
                  className={`px-3 py-1 rounded-lg transition-all ${
                    chartMode === tab.id
                      ? 'bg-pink-600 text-white shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* UPGRADED TIMELINE VIEW */}
        {chartMode === 'TIMELINE' && (
          <DashboardTimelineChart
            timeline={dailyTimeline}
            previousTimeline={previousTimeline}
            periodComparison={charts?.period_comparison}
            timelineStats={charts?.timeline_stats}
            futureProjections={charts?.future_projections}
            granularity={charts?.granularity || 'DAILY'}
          />
        )}

        {/* 12-MONTH MACRO VIEW (Kept unchanged as requested) */}
        {chartMode === '12M' && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
            {monthlyGrowth.slice(0, 12).map((m: any, idx: number) => (
              <div key={idx} className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-1.5">
                <span className="text-[11px] font-bold text-slate-400 block uppercase">{m.label}</span>
                <div className="text-base font-black font-mono text-slate-900 dark:text-white">
                  {formatINR(m.revenue)}
                </div>
                <div className="flex items-center justify-between text-[10px] font-bold font-mono">
                  <span className="text-emerald-600">GP: {formatINR(m.gross_profit)}</span>
                  <span className={`px-1.5 py-0.5 rounded ${m.mom_growth_percent >= 0 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-rose-100 text-rose-800'}`}>
                    {m.mom_growth_percent > 0 ? '+' : ''}{m.mom_growth_percent}%
                  </span>
                </div>
                <div className="text-[9px] text-slate-400 font-mono">
                  {m.bills_count} bills • Margin: {m.margin_percent}%
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Cash Flow, Liquidity & Financial Ratios Strip (Real Unused Backend Metrics Surfaced!) */}
      {cashFlow && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-1.5 min-w-0">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Total Inflow (Cash + UPI)</span>
            <div
              title={formatINR(cashFlow.total_cash_inflow + cashFlow.total_upi_inflow)}
              className="text-xl font-black font-mono text-emerald-600 whitespace-nowrap"
            >
              {formatCompactINR(cashFlow.total_cash_inflow + cashFlow.total_upi_inflow)}
            </div>
            {(() => {
              const totalPay =
                (cashFlow.total_cash_inflow || 0) +
                (cashFlow.total_upi_inflow || 0) +
                (cashFlow.total_credit_incurred || 0);
              const cPct = totalPay > 0 ? ((cashFlow.total_cash_inflow || 0) / totalPay) * 100 : 0;
              const uPct = totalPay > 0 ? ((cashFlow.total_upi_inflow || 0) / totalPay) * 100 : 0;
              const kPct = totalPay > 0 ? ((cashFlow.total_credit_incurred || 0) / totalPay) * 100 : 0;
              return (
                <>
                  <div className="h-1.5 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
                    {cPct > 0 && <div style={{ width: `${cPct}%` }} className="bg-emerald-500" title={`Cash ${cPct.toFixed(0)}%`} />}
                    {uPct > 0 && <div style={{ width: `${uPct}%` }} className="bg-sky-500" title={`UPI ${uPct.toFixed(0)}%`} />}
                    {kPct > 0 && <div style={{ width: `${kPct}%` }} className="bg-amber-500" title={`Khata ${kPct.toFixed(0)}%`} />}
                  </div>
                  <div className="text-[10px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
                    <span title={formatINR(cashFlow.total_cash_inflow)} className="whitespace-nowrap">
                      Cash: <strong className="text-emerald-600">{formatCompactINR(cashFlow.total_cash_inflow)}</strong>
                    </span>
                    <span title={formatINR(cashFlow.total_upi_inflow)} className="whitespace-nowrap">
                      UPI: <strong className="text-sky-600">{formatCompactINR(cashFlow.total_upi_inflow)}</strong>
                    </span>
                    {(cashFlow.total_credit_incurred || 0) > 0 && (
                      <span title={formatINR(cashFlow.total_credit_incurred)} className="whitespace-nowrap">
                        Khata: <strong className="text-amber-600">{formatCompactINR(cashFlow.total_credit_incurred)}</strong>
                      </span>
                    )}
                  </div>
                </>
              );
            })()}
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-1 min-w-0 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Total Outflow (Shop Expenses)</span>
            <div
              title={formatINR(cashFlow.total_expenses_outflow)}
              className="text-xl font-black font-mono text-rose-600 whitespace-nowrap"
            >
              {formatCompactINR(cashFlow.total_expenses_outflow)}
            </div>
            <div className="text-[10px] text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800 truncate">
              Rent, Staff Salaries, Tea/Snacks, Electricity
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-1 min-w-0 flex flex-col justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Net Liquidity Generated</span>
            <div
              title={formatINR(cashFlow.net_cash_flow)}
              className={`text-xl font-black font-mono whitespace-nowrap ${
                cashFlow.net_cash_flow >= 0 ? 'text-slate-900 dark:text-white' : 'text-rose-600'
              }`}
            >
              {formatCompactINR(cashFlow.net_cash_flow)}
            </div>
            <div className={`text-[10px] font-bold pt-1 border-t border-slate-100 dark:border-slate-800 truncate ${cashFlow.net_cash_flow >= 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
              {cashFlow.net_cash_flow >= 0 ? 'Positive Cash Flow in Period' : 'Outflow Exceeded Inflow'}
            </div>
          </div>

          {/* Period Financial Ratios (Previously computed by backend but hidden!) */}
          {financialRatios && (
            <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-1.5 min-w-0 flex flex-col justify-between">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block truncate">Period Margins &amp; Cost Ratio</span>
              <div className="grid grid-cols-3 gap-1.5 font-mono text-center pt-0.5">
                <div className="p-1.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30">
                  <div className="text-sm font-black text-teal-600 dark:text-teal-400">{financialRatios.gross_margin_percent}%</div>
                  <div className="text-[9px] text-slate-500 font-sans">Gross</div>
                </div>
                <div className={`p-1.5 rounded-xl ${financialRatios.net_profit_margin_percent >= 0 ? 'bg-emerald-50/70 dark:bg-emerald-950/30' : 'bg-rose-50/70 dark:bg-rose-950/30'}`}>
                  <div className={`text-sm font-black ${financialRatios.net_profit_margin_percent >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
                    {financialRatios.net_profit_margin_percent}%
                  </div>
                  <div className="text-[9px] text-slate-500 font-sans">Net</div>
                </div>
                <div className="p-1.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30">
                  <div className="text-sm font-black text-amber-600 dark:text-amber-400">{financialRatios.operating_expense_ratio}%</div>
                  <div className="text-[9px] text-slate-500 font-sans">Expense</div>
                </div>
              </div>
              <div className="text-[10px] text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-800 truncate">
                Exact ratio of Net Revenue in selected range
              </div>
            </div>
          )}
        </div>
      )}

      {/* RETAIL EXPANSION PILLARS: Responsive grid-cols-1 xl:grid-cols-2 */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* PILLAR 1: Average Basket Size & Cross-Sell Multiplier (UPT) */}
        {charts?.basket_metrics && (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
              <div className="flex items-center space-x-2">
                <div className="p-2 bg-gradient-to-tr from-emerald-500 to-teal-600 rounded-xl text-white shadow-md shadow-emerald-500/20">
                  <ShoppingBag className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-xs text-slate-900 dark:text-white uppercase tracking-wider">
                    Basket Multiplier &amp; Units Per Transaction (UPT)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    How many products customers buy per visit &amp; cross-sell velocity.
                  </p>
                </div>
              </div>

              <span className="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold text-[10px] font-mono">
                {charts.basket_metrics.benchmark_rating}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs font-mono">
              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200/70 dark:border-slate-700/70">
                <span className="text-[10px] text-slate-400 font-sans block">Avg Basket Size (UPT)</span>
                <div className="text-xl font-black text-emerald-600 mt-0.5">
                  {charts.basket_metrics.upt} <span className="text-xs font-bold text-slate-500">pcs/bill</span>
                </div>
                <span className="text-[9px] text-slate-400 font-sans">Target: &ge; 2.2 pcs</span>
              </div>

              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200/70 dark:border-slate-700/70">
                <span className="text-[10px] text-slate-400 font-sans block">Multi-Item Bills</span>
                <div className="text-xl font-black text-pink-600 mt-0.5">
                  {charts.basket_metrics.multi_item_rate_percent}%
                </div>
                <span className="text-[9px] text-slate-400 font-sans">
                  {charts.basket_metrics.multi_item_bills_count} of {charts.basket_metrics.total_bills_count} bills
                </span>
              </div>

              <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200/70 dark:border-slate-700/70">
                <span className="text-[10px] text-slate-400 font-sans block">Avg Basket Value</span>
                <div className="text-xl font-black text-slate-800 dark:text-white mt-0.5">
                  {formatINR(charts.basket_metrics.avg_basket_value)}
                </div>
                <span className="text-[9px] text-slate-400 font-sans">Revenue / Bill</span>
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/40 text-[11px] text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
              <Zap className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <span><strong>Counter Cross-Sell Tip:</strong> {charts.basket_metrics.coaching_tip}</span>
            </div>
          </div>
        )}

        {/* PILLAR 2: Category Profit Margin Balancing (The 50/30 Rule) */}
        {charts?.category_50_30_rule && (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
              <div className="flex items-center space-x-2">
                <div className="p-2 bg-gradient-to-tr from-purple-500 to-pink-600 rounded-xl text-white shadow-md shadow-purple-500/20">
                  <PieChart className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-xs text-slate-900 dark:text-white uppercase tracking-wider">
                    Category Margin Balancing (The 50/30 Rule)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    50% Festive/Impulse Margin Zone vs 30% Core Volume Drivers.
                  </p>
                </div>
              </div>

              <span className="px-2.5 py-1 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 font-bold text-[10px] font-mono">
                {charts.category_50_30_rule.status_badge}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {/* 50% High Margin Zone */}
              <div className="p-3 rounded-2xl bg-gradient-to-br from-pink-50/60 to-purple-50/60 dark:from-pink-950/20 dark:to-purple-950/20 border border-pink-200 dark:border-pink-900/40 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-pink-700 dark:text-pink-300 text-[11px]">💎 50% Impulse/Festive Zone</span>
                  <span className="text-[10px] font-mono font-bold text-pink-600">&ge; 45% Margin</span>
                </div>
                <div className="space-y-1 pt-1">
                  {charts.category_50_30_rule.high_margin_50_zone.length > 0 ? (
                    charts.category_50_30_rule.high_margin_50_zone.slice(0, 3).map((c: any, idx: number) => (
                      <div key={idx} className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-slate-700 dark:text-slate-200 truncate">{c.name}</span>
                        <span className="font-mono font-bold text-emerald-600">{c.margin_percent}%</span>
                      </div>
                    ))
                  ) : (
                    <div className="text-[11px] text-slate-400 italic">No categories at &ge;45% avg margin</div>
                  )}
                </div>
              </div>

              {/* 30% Volume Zone */}
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700 dark:text-slate-300 text-[11px]">⚡ 30% Core Volume Zone</span>
                  <span className="text-[10px] font-mono font-bold text-slate-500">25-45% Margin</span>
                </div>
                <div className="space-y-1 pt-1">
                  {charts.category_50_30_rule.core_volume_30_zone.length > 0 ? (
                    charts.category_50_30_rule.core_volume_30_zone.slice(0, 3).map((c: any, idx: number) => (
                      <div key={idx} className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-slate-700 dark:text-slate-200 truncate">{c.name}</span>
                        <span className="font-mono font-bold text-emerald-600">{c.margin_percent}%</span>
                      </div>
                    ))
                  ) : (
                    <div className="text-[11px] text-slate-400 italic">No categories in 25–45% zone</div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono">
              <span className="text-slate-500">
                Blended Realized Margin:{' '}
                <strong className="text-emerald-600 font-bold">{charts.category_50_30_rule.blended_store_margin_percent}%</strong>
              </span>
              <span className="text-slate-400">
                Retail Target: {charts.category_50_30_rule.optimal_target_margin_percent}%
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
