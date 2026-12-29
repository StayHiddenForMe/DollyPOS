import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../utils/api';
import { formatCompactINR, formatINR } from '../../utils/formatters';
import {
  Activity,
  BarChart3,
  Banknote,
  Calendar,
  ExternalLink,
  Loader2,
  Receipt,
  RotateCcw,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';

type SeriesKey = 'revenue' | 'gross_profit' | 'net_profit' | 'expenses';
type ChartType = 'LINE' | 'BAR' | 'PAYMENTS';

interface TimelinePoint {
  date: string;
  end_date?: string;
  label: string;
  full_date: string;
  gross_revenue?: number;
  refunds?: number;
  revenue: number;
  gross_cogs?: number;
  restocked_cogs?: number;
  cogs: number;
  gross_profit: number;
  bills_count: number;
  cash: number;
  upi: number;
  credit: number;
  expenses: number;
  net_profit: number;
}

interface ForecastPoint {
  date: string;
  label: string;
  full_date: string;
  projected_revenue: number;
  projected_gross_profit: number;
  projected_net_profit: number;
}

interface Props {
  timeline: TimelinePoint[];
  previousTimeline: TimelinePoint[];
  periodComparison: any;
  timelineStats: any;
  futureProjections: any;
  granularity: string;
}

const SERIES_META: Record<
  SeriesKey,
  { label: string; color: string; negColor: string; pillActive: string; dotClass: string }
> = {
  revenue: {
    label: 'Revenue',
    color: '#EC4899',
    negColor: '#E11D48',
    pillActive: 'bg-pink-50 dark:bg-pink-950/60 border-pink-300 dark:border-pink-800 text-pink-700 dark:text-pink-300',
    dotClass: 'bg-pink-500',
  },
  gross_profit: {
    label: 'Gross Profit',
    color: '#0D9488',
    negColor: '#E11D48',
    pillActive: 'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-800 text-teal-700 dark:text-teal-300',
    dotClass: 'bg-teal-500',
  },
  net_profit: {
    label: 'Net Profit',
    color: '#10B981',
    negColor: '#E11D48',
    pillActive: 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300',
    dotClass: 'bg-emerald-500',
  },
  expenses: {
    label: 'Expenses',
    color: '#F59E0B',
    negColor: '#F59E0B',
    pillActive: 'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300',
    dotClass: 'bg-amber-500',
  },
};

const SERIES_ORDER: SeriesKey[] = ['revenue', 'gross_profit', 'net_profit', 'expenses'];

function buildSmoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)},${pts[1].y.toFixed(1)}`;
  }
  let d = `M ${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i === 0 ? 0 : i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] || p2;
    const t = 0.18;
    const cp1x = p1.x + (p2.x - p0.x) * t;
    const cp1y = p1.y + (p2.y - p0.y) * t;
    const cp2x = p2.x - (p3.x - p1.x) * t;
    const cp2y = p2.y - (p3.y - p1.y) * t;
    d += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

function buildLinearPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

function niceTicks(minVal: number, maxVal: number, count = 4): number[] {
  const safeMin = minVal > 0 ? 0 : minVal;
  const safeMax = maxVal <= safeMin ? safeMin + 100 : maxVal;
  const span = safeMax - safeMin;
  const roughStep = span / count;
  const pow = Math.pow(10, Math.floor(Math.log10(Math.max(roughStep, 1))));
  const frac = roughStep / pow;
  const niceFrac = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 2.5 ? 2.5 : frac <= 5 ? 5 : 10;
  const step = niceFrac * pow;
  const start = Math.floor(safeMin / step) * step;
  const end = Math.ceil(safeMax / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step * 0.001; v += step) {
    ticks.push(Math.round(v));
  }
  if (!ticks.includes(0) && start < 0 && end > 0) {
    ticks.push(0);
    ticks.sort((a, b) => a - b);
  }
  return ticks;
}

export const DashboardTimelineChart: React.FC<Props> = ({
  timeline,
  previousTimeline,
  periodComparison,
  timelineStats,
  futureProjections,
  granularity,
}) => {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 920, height: 270 });

  const [chartType, setChartType] = useState<ChartType>('LINE');
  const [activeSeries, setActiveSeries] = useState<SeriesKey[]>(['revenue']);
  const [smoothCurve, setSmoothCurve] = useState<boolean>(false);
  const [showPrevPeriod, setShowPrevPeriod] = useState<boolean>(false);
  const [showAverage, setShowAverage] = useState<boolean>(true);
  const [showForecast, setShowForecast] = useState<boolean>(false);

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [drillTarget, setDrillTarget] = useState<{ start: string; end: string; label: string } | null>(null);
  const [drillData, setDrillData] = useState<any>(null);
  const [drillLoading, setDrillLoading] = useState(false);
  const [drillError, setDrillError] = useState<string | null>(null);
  const [drillTab, setDrillTab] = useState<'BILLS' | 'RETURNS' | 'EXPENSES'>('BILLS');

  const forecastPoints: ForecastPoint[] = useMemo(
    () => (Array.isArray(futureProjections?.projected_daily_trend) ? futureProjections.projected_daily_trend : []),
    [futureProjections]
  );
  const canShowForecast =
    granularity === 'DAILY' && chartType === 'LINE' && forecastPoints.length > 0 && activeSeries.some((s) => s !== 'expenses');
  const forecastActive = showForecast && canShowForecast;

  // Measure actual pixel dimensions so SVG circles/text/strokes NEVER stretch
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.max(320, Math.floor(el.clientWidth));
      setSize({ width: w, height: w < 520 ? 230 : 270 });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Esc closes drill-down modal
  useEffect(() => {
    if (!drillTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setDrillTarget(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drillTarget]);

  const toggleSeries = (key: SeriesKey) => {
    setActiveSeries((prev) => {
      if (prev.includes(key)) {
        return prev.length === 1 ? prev : prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const openDrillDown = async (pt: TimelinePoint) => {
    const start = pt.date;
    const end = pt.end_date || pt.date;
    setDrillTarget({ start, end, label: pt.full_date || pt.label });
    setDrillTab('BILLS');
    setDrillError(null);
    setDrillLoading(true);
    try {
      const res = await api.get(`/dashboard/period-details?start_date=${encodeURIComponent(start)}&end_date=${encodeURIComponent(end)}`);
      setDrillData(res.data);
    } catch (e: any) {
      setDrillError(e?.response?.data?.detail || 'Failed to load day details.');
      setDrillData(null);
    } finally {
      setDrillLoading(false);
    }
  };

  const primarySeries: SeriesKey = activeSeries[0] || 'revenue';
  const totalSlots = timeline.length + (forecastActive ? forecastPoints.length : 0);

  const pad = { top: 22, right: forecastActive ? 22 : 18, bottom: 30, left: 62 };
  const plotW = Math.max(100, size.width - pad.left - pad.right);
  const plotH = Math.max(100, size.height - pad.top - pad.bottom);

  // Compute Y domain cleanly (including negative Net Profit + previous period + forecast)
  const { yMin, yMax, ticks } = useMemo(() => {
    let minV = 0;
    let maxV = 0;

    if (chartType === 'PAYMENTS') {
      for (const d of timeline) {
        const tot = (d.cash || 0) + (d.upi || 0) + (d.credit || 0);
        if (tot > maxV) maxV = tot;
      }
    } else {
      for (const d of timeline) {
        for (const s of activeSeries) {
          const val = Number(d[s] || 0);
          if (val < minV) minV = val;
          if (val > maxV) maxV = val;
        }
      }
      if (showPrevPeriod && chartType === 'LINE') {
        for (const p of previousTimeline) {
          const val = Number(p[primarySeries] || 0);
          if (val < minV) minV = val;
          if (val > maxV) maxV = val;
        }
      }
      if (forecastActive) {
        for (const fp of forecastPoints) {
          if (activeSeries.includes('revenue')) maxV = Math.max(maxV, fp.projected_revenue);
          if (activeSeries.includes('gross_profit')) {
            maxV = Math.max(maxV, fp.projected_gross_profit);
            minV = Math.min(minV, fp.projected_gross_profit);
          }
          if (activeSeries.includes('net_profit')) {
            maxV = Math.max(maxV, fp.projected_net_profit);
            minV = Math.min(minV, fp.projected_net_profit);
          }
        }
      }
    }

    if (maxV === 0 && minV === 0) maxV = 1000;
    const t = niceTicks(minV, maxV, 4);
    return { yMin: t[0], yMax: t[t.length - 1], ticks: t };
  }, [timeline, previousTimeline, activeSeries, chartType, showPrevPeriod, primarySeries, forecastActive, forecastPoints]);

  const xForIndex = (idx: number) => {
    if (totalSlots <= 1) return pad.left + plotW / 2;
    if (chartType !== 'LINE') {
      const slotW = plotW / Math.max(1, timeline.length);
      return pad.left + idx * slotW + slotW / 2;
    }
    return pad.left + (idx / Math.max(1, totalSlots - 1)) * plotW;
  };

  const yForValue = (val: number) => {
    const ratio = (val - yMin) / Math.max(1e-6, yMax - yMin);
    return pad.top + (1 - ratio) * plotH;
  };

  const zeroY = yForValue(0);
  const hasNegative = yMin < 0;

  // Compute smoothed Y for a series (only affects visual spline curve, never raw hover dot/value)
  const getSeriesCoords = (s: SeriesKey) => {
    const raw = timeline.map((d, i) => ({ x: xForIndex(i), y: yForValue(Number(d[s] || 0)), val: Number(d[s] || 0) }));
    const display =
      smoothCurve && raw.length > 4
        ? raw.map((pt, i, arr) => {
            const p = arr[Math.max(0, i - 1)].y;
            const c = pt.y;
            const n = arr[Math.min(arr.length - 1, i + 1)].y;
            return { ...pt, y: (p + c * 2 + n) / 4 };
          })
        : raw;
    return { raw, display };
  };

  // Peak / Low pins for primarySeries
  const { peakIdx, lowIdx, avgValue } = useMemo(() => {
    if (timeline.length === 0 || chartType === 'PAYMENTS') {
      return { peakIdx: null as number | null, lowIdx: null as number | null, avgValue: null as number | null };
    }
    const vals = timeline.map((d) => Number(d[primarySeries] || 0));
    const hasNonZero = vals.some((v) => v !== 0);
    if (!hasNonZero) return { peakIdx: null, lowIdx: null, avgValue: 0 };

    let pI = 0;
    for (let i = 1; i < vals.length; i++) {
      if (vals[i] > vals[pI]) pI = i;
    }

    const candidates =
      primarySeries === 'net_profit'
        ? timeline.map((_, i) => i)
        : timeline.map((d, i) => (d.bills_count > 0 || Number(d[primarySeries] || 0) !== 0 ? i : -1)).filter((i) => i >= 0);

    let lI: number | null = candidates.length > 0 ? candidates[0] : null;
    if (lI !== null) {
      for (const i of candidates) {
        if (vals[i] < vals[lI]) lI = i;
      }
      if (lI === pI) lI = null;
    }

    const avg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
    return { peakIdx: pI, lowIdx: lI, avgValue: avg };
  }, [timeline, primarySeries, chartType]);

  // Evenly spaced X-axis ticks (max ~8 so labels never collide)
  const xTickIndices = useMemo(() => {
    if (totalSlots === 0) return [];
    const maxTicks = size.width < 520 ? 4 : size.width < 780 ? 6 : 8;
    if (totalSlots <= maxTicks) return Array.from({ length: totalSlots }, (_, i) => i);
    const step = (totalSlots - 1) / (maxTicks - 1);
    const seen = new Set<number>();
    const out: number[] = [];
    for (let i = 0; i < maxTicks; i++) {
      const idx = Math.round(i * step);
      if (!seen.has(idx)) {
        seen.add(idx);
        out.push(idx);
      }
    }
    return out;
  }, [totalSlots, size.width]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (totalSlots === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    if (mx < pad.left - 8 || mx > size.width - pad.right + 8) {
      setHoverIdx(null);
      return;
    }
    let closest = 0;
    let bestDist = Infinity;
    for (let i = 0; i < totalSlots; i++) {
      const dist = Math.abs(xForIndex(i) - mx);
      if (dist < bestDist) {
        bestDist = dist;
        closest = i;
      }
    }
    setHoverIdx(closest);
  };

  const handleClick = () => {
    if (hoverIdx !== null && hoverIdx < timeline.length) {
      openDrillDown(timeline[hoverIdx]);
    }
  };

  const hoveredActual = hoverIdx !== null && hoverIdx < timeline.length ? timeline[hoverIdx] : null;
  const hoveredPrev =
    hoverIdx !== null && hoverIdx < previousTimeline.length ? previousTimeline[hoverIdx] : null;
  const hoveredForecast =
    hoverIdx !== null && forecastActive && hoverIdx >= timeline.length
      ? forecastPoints[hoverIdx - timeline.length]
      : null;

  const hoverOnLeft = hoverIdx !== null && xForIndex(hoverIdx) < pad.left + plotW / 2;

  const revChangePct: number | null | undefined = periodComparison?.revenue_change_percent;
  const prevLabel: string = periodComparison?.prev_label || 'previous period';

  const barSlotW = plotW / Math.max(1, timeline.length);
  const singleBarW = Math.max(2, Math.min(24, barSlotW * 0.72));

  return (
    <div className="space-y-3">
      {/* Compact Toolbar: Chart Type + Multi-Series + Overlays */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Series Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {chartType !== 'PAYMENTS' ? (
            SERIES_ORDER.map((key) => {
              const meta = SERIES_META[key];
              const on = activeSeries.includes(key);
              return (
                <button
                  key={key}
                  onClick={() => toggleSeries(key)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all flex items-center gap-1.5 ${
                    on
                      ? meta.pillActive + ' shadow-xs'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${on ? meta.dotClass : 'bg-slate-300 dark:bg-slate-600'}`} />
                  <span>{meta.label}</span>
                </button>
              );
            })
          ) : (
            <div className="flex items-center gap-3 text-[11px] font-bold text-slate-500 px-1">
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />Cash</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-sky-500" />UPI</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />Khata</span>
            </div>
          )}
        </div>

        {/* Chart Type & Overlays */}
        <div className="flex flex-wrap items-center gap-1.5">
          {chartType === 'LINE' && (
            <>
              <button
                onClick={() => setSmoothCurve((v) => !v)}
                title="Smooth curve shows a faint raw line behind it so actual peaks stay visible"
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                  smoothCurve
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                    : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-700 hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                {smoothCurve ? 'Smooth + Raw' : 'Exact Line'}
              </button>
              <button
                onClick={() => setShowPrevPeriod((v) => !v)}
                title={`Overlay dashed line from ${prevLabel}`}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                  showPrevPeriod
                    ? 'bg-slate-700 text-white border-slate-700'
                    : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-700 hover:text-slate-800 dark:hover:text-white'
                }`}
              >
                Prev Period
              </button>
              {canShowForecast && (
                <button
                  onClick={() => setShowForecast((v) => !v)}
                  title={`14-day dotted projection (${futureProjections?.method === 'weekday_weighted' ? 'weekday-weighted avg' : 'daily run rate'}, ${futureProjections?.active_days_count} active days)`}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all flex items-center gap-1 ${
                    forecastActive
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-700 hover:text-indigo-600'
                  }`}
                >
                  <TrendingUp className="w-3 h-3" />
                  <span>14d Forecast</span>
                </button>
              )}
            </>
          )}

          {chartType !== 'PAYMENTS' && (
            <button
              onClick={() => setShowAverage((v) => !v)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                showAverage
                  ? 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-white border-slate-300 dark:border-slate-600'
                  : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-700'
              }`}
            >
              Avg Line
            </button>
          )}

          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg text-[11px] font-bold">
            {(
              [
                { id: 'LINE', icon: Activity, label: 'Line' },
                { id: 'BAR', icon: BarChart3, label: 'Bars' },
                { id: 'PAYMENTS', icon: Wallet, label: 'Split' },
              ] as { id: ChartType; icon: any; label: string }[]
            ).map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                onClick={() => setChartType(id)}
                className={`px-2 py-1 rounded-md flex items-center gap-1 transition-all ${
                  chartType === id
                    ? 'bg-white dark:bg-slate-700 text-pink-600 shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Period Summary Ribbon */}
      {periodComparison && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 rounded-xl px-3 py-1.5 font-mono">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              <span className="text-slate-400">Net Rev:</span>{' '}
              <strong className="text-slate-900 dark:text-white">{formatINR(periodComparison.current_revenue)}</strong>
            </span>
            <span>
              <span className="text-slate-400">GP:</span>{' '}
              <strong className="text-teal-600 dark:text-teal-400">{formatINR(periodComparison.current_gross_profit)}</strong>
            </span>
            <span>
              <span className="text-slate-400">Exp:</span>{' '}
              <strong className="text-amber-600 dark:text-amber-400">{formatINR(periodComparison.current_expenses)}</strong>
            </span>
            <span>
              <span className="text-slate-400">Net Profit:</span>{' '}
              <strong className={periodComparison.current_net_profit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}>
                {formatINR(periodComparison.current_net_profit)}
              </strong>
            </span>
            <span className="text-slate-400">
              {periodComparison.current_bills_count} bills
            </span>
          </div>
          <div className="flex items-center gap-2">
            {revChangePct !== null && revChangePct !== undefined ? (
              <span
                title={`Prev period (${prevLabel}): ${formatINR(periodComparison.prev_revenue)}`}
                className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                  revChangePct >= 0
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                    : 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                }`}
              >
                {revChangePct >= 0 ? '+' : ''}{revChangePct}% vs {prevLabel}
              </span>
            ) : (
              <span className="text-[10px] text-slate-400">
                No prior sales ({prevLabel})
              </span>
            )}
            <span className="text-[10px] text-slate-400 hidden sm:inline">Click any point to inspect</span>
          </div>
        </div>
      )}

      {/* Crisp Non-Stretched SVG Chart */}
      <div ref={containerRef} className="relative w-full select-none">
        {/* Hover HUD */}
        {(hoveredActual || hoveredForecast) && (
          <div
            className={`absolute top-2 z-20 pointer-events-none bg-slate-900/95 backdrop-blur-md text-white p-3 rounded-2xl border border-slate-700 shadow-2xl space-y-1.5 text-xs font-mono min-w-[235px] ${
              hoverOnLeft ? 'right-4' : 'left-16'
            }`}
          >
            {hoveredActual ? (
              <>
                <div className="flex items-center justify-between border-b border-slate-700 pb-1 gap-3">
                  <span className="font-bold text-pink-400 text-[11px]">{hoveredActual.full_date}</span>
                  <span className="text-[10px] text-slate-400 shrink-0">{hoveredActual.bills_count} bills</span>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px]">
                  <div>
                    <span className="text-slate-400">Revenue:</span>{' '}
                    <strong className="text-white">{formatINR(hoveredActual.revenue)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">COGS:</span>{' '}
                    <strong className="text-slate-300">{formatINR(hoveredActual.cogs)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Gross Pft:</span>{' '}
                    <strong className={hoveredActual.gross_profit >= 0 ? 'text-teal-300' : 'text-rose-400'}>
                      {formatINR(hoveredActual.gross_profit)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Expenses:</span>{' '}
                    <strong className="text-amber-300">{formatINR(hoveredActual.expenses)}</strong>
                  </div>
                </div>
                {(hoveredActual.refunds || 0) > 0 && (
                  <div className="text-[10px] text-rose-300 flex items-center justify-between">
                    <span>Refunds deducted:</span>
                    <span>-{formatINR(hoveredActual.refunds || 0)}</span>
                  </div>
                )}
                <div className="pt-1 border-t border-slate-700 flex items-center justify-between">
                  <span className="text-slate-400">Net Profit:</span>
                  <strong className={`text-sm font-black ${hoveredActual.net_profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {formatINR(hoveredActual.net_profit)}
                  </strong>
                </div>
                <div className="text-[10px] text-slate-400 flex items-center justify-between pt-0.5">
                  <span>Cash: {formatCompactINR(hoveredActual.cash)}</span>
                  <span>UPI: {formatCompactINR(hoveredActual.upi)}</span>
                  <span>Khata: {formatCompactINR(hoveredActual.credit)}</span>
                </div>
                {showPrevPeriod && hoveredPrev && (
                  <div className="text-[10px] text-slate-300 border-t border-slate-700/80 pt-1 flex items-center justify-between">
                    <span className="text-slate-400">Prev ({hoveredPrev.label}):</span>
                    <strong>{formatINR(Number(hoveredPrev[primarySeries] || 0))}</strong>
                  </div>
                )}
                <div className="text-[9px] text-pink-300/90 text-right pt-0.5">Click to view bills &amp; details →</div>
              </>
            ) : hoveredForecast ? (
              <>
                <div className="border-b border-slate-700 pb-1">
                  <span className="font-bold text-indigo-300 text-[11px]">{hoveredForecast.full_date}</span>
                  <span className="block text-[9px] text-slate-400">
                    {futureProjections?.method === 'weekday_weighted' ? 'Weekday-weighted avg + damped slope' : 'Daily run rate'} • {futureProjections?.active_days_count} active days
                  </span>
                </div>
                <div className="space-y-1 text-[11px]">
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-400">Est. Revenue:</span>
                    <strong className="text-white">{formatINR(hoveredForecast.projected_revenue)}</strong>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-400">Est. Gross Profit:</span>
                    <strong className="text-teal-300">{formatINR(hoveredForecast.projected_gross_profit)}</strong>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-400">Est. Net Profit:</span>
                    <strong className={hoveredForecast.projected_net_profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {formatINR(hoveredForecast.projected_net_profit)}
                    </strong>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        )}

        <svg
          width={size.width}
          height={size.height}
          className={`block ${timeline.length > 0 ? 'cursor-crosshair' : ''}`}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          onClick={handleClick}
        >
          <defs>
            <linearGradient id="dashRevGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#EC4899" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#EC4899" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id="dashGpGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0D9488" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#0D9488" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id="dashNpGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10B981" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#10B981" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id="dashExpGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal Y-axis gridlines & crisp rupee labels */}
          {ticks.map((tVal) => {
            const y = yForValue(tVal);
            const isZero = tVal === 0;
            return (
              <g key={tVal}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={size.width - pad.right}
                  y2={y}
                  stroke="currentColor"
                  strokeDasharray={isZero ? undefined : '3 3'}
                  strokeWidth={isZero && hasNegative ? 1.5 : 1}
                  className={isZero && hasNegative ? 'text-slate-400 dark:text-slate-500' : 'text-slate-200 dark:text-slate-800'}
                />
                <text
                  x={pad.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="10"
                  className="font-mono fill-slate-400 dark:fill-slate-500"
                >
                  {formatCompactINR(tVal)}
                </text>
              </g>
            );
          })}

          {/* Subtle red shade below ₹0 when negative net profit is present */}
          {hasNegative && (
            <rect
              x={pad.left}
              y={zeroY}
              width={plotW}
              height={Math.max(0, pad.top + plotH - zeroY)}
              fill="#F43F5E"
              opacity={0.045}
            />
          )}

          {/* Average Reference Line */}
          {showAverage && avgValue !== null && chartType !== 'PAYMENTS' && timeline.length > 1 && (
            <g>
              <line
                x1={pad.left}
                y1={yForValue(avgValue)}
                x2={size.width - pad.right}
                y2={yForValue(avgValue)}
                stroke={SERIES_META[primarySeries].color}
                strokeOpacity={0.5}
                strokeWidth={1.2}
                strokeDasharray="6 4"
              />
              <text
                x={size.width - pad.right - 2}
                y={yForValue(avgValue) - 5}
                textAnchor="end"
                fontSize="9"
                fill={SERIES_META[primarySeries].color}
                className="font-mono font-bold"
              >
                Avg {formatCompactINR(avgValue)}
              </text>
            </g>
          )}

          {/* Forecast divider */}
          {forecastActive && timeline.length > 0 && (
            <g>
              <rect
                x={xForIndex(timeline.length - 1)}
                y={pad.top}
                width={Math.max(0, size.width - pad.right - xForIndex(timeline.length - 1))}
                height={plotH}
                fill="#6366F1"
                opacity={0.04}
              />
              <line
                x1={xForIndex(timeline.length - 1)}
                y1={pad.top}
                x2={xForIndex(timeline.length - 1)}
                y2={pad.top + plotH}
                stroke="#6366F1"
                strokeDasharray="4 4"
                strokeWidth={1.2}
              />
              <text
                x={xForIndex(timeline.length - 1) + 5}
                y={pad.top + 10}
                fontSize="9"
                fill="#6366F1"
                className="font-mono font-bold"
              >
                Forecast →
              </text>
            </g>
          )}

          {/* === LINE / AREA CHART === */}
          {chartType === 'LINE' && (
            <>
              {/* Previous Period Ghost Line */}
              {showPrevPeriod && previousTimeline.length > 0 && (
                <path
                  d={buildLinearPath(
                    previousTimeline.map((p, i) => ({
                      x: xForIndex(i),
                      y: yForValue(Number(p[primarySeries] || 0)),
                    }))
                  )}
                  fill="none"
                  stroke="#94A3B8"
                  strokeWidth={1.6}
                  strokeDasharray="5 4"
                />
              )}

              {/* Active Series */}
              {activeSeries.map((s) => {
                const { raw, display } = getSeriesCoords(s);
                const meta = SERIES_META[s];
                const gradId =
                  s === 'revenue' ? 'dashRevGrad' : s === 'gross_profit' ? 'dashGpGrad' : s === 'net_profit' ? 'dashNpGrad' : 'dashExpGrad';
                const pathD = smoothCurve ? buildSmoothPath(display) : buildLinearPath(raw);
                const showArea = activeSeries.length === 1 || s === primarySeries;

                return (
                  <g key={s}>
                    {showArea && raw.length > 1 && (
                      <path
                        d={`${pathD} L ${raw[raw.length - 1].x.toFixed(1)},${zeroY.toFixed(1)} L ${raw[0].x.toFixed(1)},${zeroY.toFixed(1)} Z`}
                        fill={`url(#${gradId})`}
                      />
                    )}
                    {/* Faint raw line behind smoothed curve for honest reading */}
                    {smoothCurve && raw.length > 4 && (
                      <path
                        d={buildLinearPath(raw)}
                        fill="none"
                        stroke={meta.color}
                        strokeOpacity={0.28}
                        strokeWidth={1.2}
                        strokeDasharray="2 3"
                      />
                    )}
                    <path
                      d={pathD}
                      fill="none"
                      stroke={meta.color}
                      strokeWidth={s === primarySeries ? 2.4 : 1.9}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {/* Forecast dotted extension */}
                    {forecastActive && s !== 'expenses' && raw.length > 0 && (
                      <path
                        d={buildLinearPath([
                          { x: raw[raw.length - 1].x, y: raw[raw.length - 1].y },
                          ...forecastPoints.map((fp, idx) => ({
                            x: xForIndex(timeline.length + idx),
                            y: yForValue(
                              s === 'revenue'
                                ? fp.projected_revenue
                                : s === 'gross_profit'
                                ? fp.projected_gross_profit
                                : fp.projected_net_profit
                            ),
                          })),
                        ])}
                        fill="none"
                        stroke={s === primarySeries ? '#6366F1' : meta.color}
                        strokeWidth={2}
                        strokeDasharray="4 4"
                      />
                    )}
                    {/* Actual crisp circles (snapped to REAL raw value, colored red if negative net profit) */}
                    {raw.length <= 35 &&
                      raw.map((pt, i) => {
                        const isNeg = pt.val < 0 && s === 'net_profit';
                        const isHovered = hoverIdx === i;
                        return (
                          <circle
                            key={i}
                            cx={pt.x}
                            cy={pt.y}
                            r={isHovered ? 5.5 : 2.8}
                            fill={isNeg ? meta.negColor : meta.color}
                            stroke={isHovered ? '#ffffff' : 'none'}
                            strokeWidth={isHovered ? 2 : 0}
                          />
                        );
                      })}
                  </g>
                );
              })}

              {/* Peak & Low Pins on primarySeries */}
              {peakIdx !== null && timeline[peakIdx] && (
                (() => {
                  const val = Number(timeline[peakIdx][primarySeries] || 0);
                  const px = xForIndex(peakIdx);
                  const py = yForValue(val);
                  return (
                    <g className="pointer-events-none">
                      <circle cx={px} cy={py} r={5} fill={SERIES_META[primarySeries].color} stroke="#fff" strokeWidth={2} />
                      <text
                        x={px}
                        y={Math.max(12, py - 9)}
                        textAnchor={px > size.width - 110 ? 'end' : px < pad.left + 50 ? 'start' : 'middle'}
                        fontSize="9.5"
                        fill={SERIES_META[primarySeries].color}
                        className="font-mono font-black"
                      >
                        Peak {formatCompactINR(val)}
                      </text>
                    </g>
                  );
                })()
              )}
              {lowIdx !== null && timeline[lowIdx] && (
                (() => {
                  const val = Number(timeline[lowIdx][primarySeries] || 0);
                  const lx = xForIndex(lowIdx);
                  const ly = yForValue(val);
                  const fillCol = val < 0 ? '#E11D48' : '#64748B';
                  return (
                    <g className="pointer-events-none">
                      <circle cx={lx} cy={ly} r={4} fill={fillCol} stroke="#fff" strokeWidth={1.5} />
                      <text
                        x={lx}
                        y={Math.min(pad.top + plotH - 4, ly + 14)}
                        textAnchor={lx > size.width - 110 ? 'end' : lx < pad.left + 50 ? 'start' : 'middle'}
                        fontSize="9"
                        fill={fillCol}
                        className="font-mono font-bold"
                      >
                        Low {formatCompactINR(val)}
                      </text>
                    </g>
                  );
                })()
              )}
            </>
          )}

          {/* === DAILY / WEEKLY / MONTHLY BARS === */}
          {chartType === 'BAR' &&
            timeline.map((d, i) => {
              const cx = xForIndex(i);
              const groupCount = activeSeries.length;
              const bw = Math.max(2, Math.min(22, (barSlotW * 0.78) / groupCount));
              const groupW = bw * groupCount;
              return (
                <g key={i}>
                  {hoverIdx === i && (
                    <rect
                      x={pad.left + i * barSlotW}
                      y={pad.top}
                      width={barSlotW}
                      height={plotH}
                      fill="#EC4899"
                      opacity={0.07}
                    />
                  )}
                  {activeSeries.map((s, sIdx) => {
                    const val = Number(d[s] || 0);
                    const yVal = yForValue(val);
                    const top = Math.min(zeroY, yVal);
                    const h = Math.max(val === 0 ? 0 : 1.5, Math.abs(zeroY - yVal));
                    const x = cx - groupW / 2 + sIdx * bw;
                    const fill = val < 0 && s === 'net_profit' ? SERIES_META[s].negColor : SERIES_META[s].color;
                    return (
                      <rect
                        key={s}
                        x={x}
                        y={top}
                        width={Math.max(1.5, bw - (groupCount > 1 ? 1 : 0))}
                        height={h}
                        rx={Math.min(3, bw / 2)}
                        fill={fill}
                        opacity={hoverIdx === null || hoverIdx === i ? 0.92 : 0.45}
                      />
                    );
                  })}
                </g>
              );
            })}

          {/* === STACKED PAYMENTS (CASH / UPI / KHATA) === */}
          {chartType === 'PAYMENTS' &&
            timeline.map((d, i) => {
              const cx = xForIndex(i);
              const x = cx - singleBarW / 2;
              const cash = Math.max(0, d.cash || 0);
              const upi = Math.max(0, d.upi || 0);
              const credit = Math.max(0, d.credit || 0);
              const cashY = yForValue(cash);
              const upiY = yForValue(cash + upi);
              const credY = yForValue(cash + upi + credit);
              return (
                <g key={i} opacity={hoverIdx === null || hoverIdx === i ? 1 : 0.45}>
                  {cash > 0 && <rect x={x} y={cashY} width={singleBarW} height={Math.max(1, zeroY - cashY)} fill="#10B981" rx={1} />}
                  {upi > 0 && <rect x={x} y={upiY} width={singleBarW} height={Math.max(1, cashY - upiY)} fill="#0EA5E9" rx={1} />}
                  {credit > 0 && <rect x={x} y={credY} width={singleBarW} height={Math.max(1, upiY - credY)} fill="#F59E0B" rx={1} />}
                </g>
              );
            })}

          {/* Hover Vertical Crosshair */}
          {hoverIdx !== null && (
            <g className="pointer-events-none">
              <line
                x1={xForIndex(hoverIdx)}
                y1={pad.top}
                x2={xForIndex(hoverIdx)}
                y2={pad.top + plotH}
                stroke={hoveredForecast ? '#6366F1' : '#EC4899'}
                strokeWidth={1.2}
                strokeDasharray="3 3"
              />
              {hoveredForecast && activeSeries.includes('revenue') && (
                <circle
                  cx={xForIndex(hoverIdx)}
                  cy={yForValue(hoveredForecast.projected_revenue)}
                  r={5}
                  fill="#6366F1"
                  stroke="#fff"
                  strokeWidth={2}
                />
              )}
              {hoveredActual && chartType === 'LINE' && timeline.length > 35 && (
                <circle
                  cx={xForIndex(hoverIdx)}
                  cy={yForValue(Number(hoveredActual[primarySeries] || 0))}
                  r={5}
                  fill={SERIES_META[primarySeries].color}
                  stroke="#fff"
                  strokeWidth={2}
                />
              )}
            </g>
          )}

          {/* Crisp X-axis labels */}
          {xTickIndices.map((idx) => {
            const label =
              idx < timeline.length
                ? timeline[idx]?.label
                : forecastActive
                ? forecastPoints[idx - timeline.length]?.label
                : '';
            const isForecastTick = idx >= timeline.length;
            return (
              <text
                key={idx}
                x={xForIndex(idx)}
                y={size.height - 9}
                textAnchor={idx === 0 ? 'start' : idx === totalSlots - 1 ? 'end' : 'middle'}
                fontSize="10"
                className={`font-mono ${isForecastTick ? 'fill-indigo-500 font-bold' : 'fill-slate-400 dark:fill-slate-500'}`}
              >
                {label}
              </text>
            );
          })}
        </svg>

        {/* Honest Forecast Basis Footnote */}
        {forecastActive && futureProjections && (
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-indigo-600 dark:text-indigo-400 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/50 rounded-lg px-3 py-1">
            <span>
              Forecast basis: <strong>{futureProjections.method === 'weekday_weighted' ? 'Weekday-weighted avg' : 'Daily run rate'}</strong>
              {' '}({futureProjections.active_days_count}/{futureProjections.sample_days_count} active days • Data: {futureProjections.reliability_label})
            </span>
            <span>
              30d run rate: <strong>{formatINR(futureProjections.projected_next_30d_revenue)}</strong>
              {' '}• Daily slope: <strong>{futureProjections.trend_slope_per_day >= 0 ? '+' : ''}{formatINR(futureProjections.trend_slope_per_day)}/day</strong>
            </span>
          </div>
        )}
      </div>

      {/* === LIVE DAY / PERIOD DRILL-DOWN MODAL === */}
      {drillTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          onClick={() => setDrillTarget(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-3xl max-h-[85vh] rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-pink-50 dark:bg-pink-950/50 text-pink-600">
                  <Calendar className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-900 dark:text-white">{drillTarget.label}</h3>
                  <p className="text-[11px] text-slate-400">Exact bills, returns/exchanges &amp; expenses reconciliation</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setDrillTarget(null);
                    navigate('/reports');
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-pink-50 dark:hover:bg-pink-950/40 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-pink-600 flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Reports</span>
                </button>
                <button
                  onClick={() => setDrillTarget(null)}
                  className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-800 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {drillLoading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs">
                  <Loader2 className="w-6 h-6 animate-spin text-pink-500" />
                  <span>Loading exact records...</span>
                </div>
              ) : drillError ? (
                <div className="py-8 text-center text-rose-500 text-xs font-bold">{drillError}</div>
              ) : drillData ? (
                <>
                  {/* Reconciliation Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono">
                    <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70">
                      <span className="text-[10px] text-slate-400 font-sans block">Net Revenue</span>
                      <div className="text-base font-black text-slate-900 dark:text-white">{formatINR(drillData.summary.net_revenue)}</div>
                      <span className="text-[9px] text-slate-400">
                        Gross {formatCompactINR(drillData.summary.gross_revenue)}
                        {drillData.summary.cash_upi_refunds > 0 ? ` - ${formatCompactINR(drillData.summary.cash_upi_refunds)} ref` : ''}
                      </span>
                    </div>
                    <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70">
                      <span className="text-[10px] text-slate-400 font-sans block">Net COGS</span>
                      <div className="text-base font-black text-slate-800 dark:text-slate-200">{formatINR(drillData.summary.net_cogs)}</div>
                      <span className="text-[9px] text-slate-400">
                        {drillData.summary.restocked_cogs > 0
                          ? `Restocked -${formatCompactINR(drillData.summary.restocked_cogs)}`
                          : `${drillData.summary.units_sold} pcs sold`}
                      </span>
                    </div>
                    <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70">
                      <span className="text-[10px] text-slate-400 font-sans block">Expenses</span>
                      <div className="text-base font-black text-amber-600">{formatINR(drillData.summary.expenses)}</div>
                      <span className="text-[9px] text-slate-400">{drillData.expenses.length} entries</span>
                    </div>
                    <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70">
                      <span className="text-[10px] text-slate-400 font-sans block">Net Profit</span>
                      <div className={`text-base font-black ${drillData.summary.net_profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {formatINR(drillData.summary.net_profit)}
                      </div>
                      <span className="text-[9px] text-slate-400">GP {formatCompactINR(drillData.summary.gross_profit)}</span>
                    </div>
                  </div>

                  {/* Payment Split Bar */}
                  {(() => {
                    const tot = drillData.summary.cash + drillData.summary.upi + drillData.summary.credit;
                    if (tot <= 0) return null;
                    const cp = (drillData.summary.cash / tot) * 100;
                    const up = (drillData.summary.upi / tot) * 100;
                    const kp = (drillData.summary.credit / tot) * 100;
                    return (
                      <div className="space-y-1">
                        <div className="h-2 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800">
                          {cp > 0 && <div style={{ width: `${cp}%` }} className="bg-emerald-500" />}
                          {up > 0 && <div style={{ width: `${up}%` }} className="bg-sky-500" />}
                          {kp > 0 && <div style={{ width: `${kp}%` }} className="bg-amber-500" />}
                        </div>
                        <div className="flex flex-wrap items-center justify-between text-[10px] font-mono text-slate-500">
                          <span>Cash: <strong className="text-emerald-600">{formatINR(drillData.summary.cash)}</strong></span>
                          <span>UPI: <strong className="text-sky-600">{formatINR(drillData.summary.upi)}</strong></span>
                          <span>Khata: <strong className="text-amber-600">{formatINR(drillData.summary.credit)}</strong></span>
                          {drillData.summary.exchange_value > 0 && (
                            <span>Exchange Value: <strong className="text-purple-600">{formatINR(drillData.summary.exchange_value)}</strong></span>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Tabs */}
                  <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-bold">
                    <button
                      onClick={() => setDrillTab('BILLS')}
                      className={`flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition-all ${drillTab === 'BILLS' ? 'bg-white dark:bg-slate-700 text-pink-600 shadow-xs' : 'text-slate-500'}`}
                    >
                      <Receipt className="w-3.5 h-3.5" /> Bills ({drillData.invoices.length})
                    </button>
                    <button
                      onClick={() => setDrillTab('RETURNS')}
                      className={`flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition-all ${drillTab === 'RETURNS' ? 'bg-white dark:bg-slate-700 text-purple-600 shadow-xs' : 'text-slate-500'}`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Returns ({drillData.returns.length})
                    </button>
                    <button
                      onClick={() => setDrillTab('EXPENSES')}
                      className={`flex-1 py-1.5 rounded-lg flex items-center justify-center gap-1.5 transition-all ${drillTab === 'EXPENSES' ? 'bg-white dark:bg-slate-700 text-amber-600 shadow-xs' : 'text-slate-500'}`}
                    >
                      <Banknote className="w-3.5 h-3.5" /> Expenses ({drillData.expenses.length})
                    </button>
                  </div>

                  {/* Tab Content */}
                  {drillTab === 'BILLS' && (
                    drillData.invoices.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-400">No bills in this period.</div>
                    ) : (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] uppercase text-slate-400 font-bold">
                            <tr>
                              <th className="text-left px-3 py-2">Bill #</th>
                              <th className="text-left px-3 py-2">Customer</th>
                              <th className="text-center px-2 py-2">Mode</th>
                              <th className="text-right px-2 py-2">Qty</th>
                              <th className="text-right px-3 py-2">Total</th>
                              <th className="text-right px-3 py-2">Profit</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                            {drillData.invoices.map((inv: any) => (
                              <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="px-3 py-2">
                                  <div className="font-bold text-slate-800 dark:text-slate-200">{inv.bill_number}</div>
                                  <div className="text-[10px] text-slate-400">{inv.date_ist} • {inv.time_ist}</div>
                                </td>
                                <td className="px-3 py-2 font-sans text-slate-700 dark:text-slate-300">{inv.customer_name}</td>
                                <td className="px-2 py-2 text-center">
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">{inv.payment_mode}</span>
                                </td>
                                <td className="px-2 py-2 text-right">{inv.units}</td>
                                <td className="px-3 py-2 text-right font-bold">{formatINR(inv.grand_total)}</td>
                                <td className={`px-3 py-2 text-right font-bold ${inv.gross_profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                                  {formatINR(inv.gross_profit)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )
                  )}

                  {drillTab === 'RETURNS' && (
                    drillData.returns.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-400">No returns or exchanges in this period.</div>
                    ) : (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] uppercase text-slate-400 font-bold">
                            <tr>
                              <th className="text-left px-3 py-2">Return #</th>
                              <th className="text-left px-3 py-2">Type</th>
                              <th className="text-left px-3 py-2">Orig Bill</th>
                              <th className="text-right px-3 py-2">Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                            {drillData.returns.map((r: any) => (
                              <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="px-3 py-2">
                                  <div className="font-bold text-slate-800 dark:text-slate-200">{r.return_number}</div>
                                  <div className="text-[10px] text-slate-400">{r.date_ist} • {r.time_ist}</div>
                                </td>
                                <td className="px-3 py-2">
                                  <span className="px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 text-[10px] font-bold">
                                    {r.return_type}
                                  </span>
                                  {r.reason && <div className="text-[10px] font-sans text-slate-400 mt-0.5">{r.reason}</div>}
                                </td>
                                <td className="px-3 py-2 text-slate-500">{r.invoice_number || '—'}</td>
                                <td className="px-3 py-2 text-right font-bold text-rose-600">{formatINR(r.total_refund_amount)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )
                  )}

                  {drillTab === 'EXPENSES' && (
                    drillData.expenses.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-400">No expenses logged in this period.</div>
                    ) : (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] uppercase text-slate-400 font-bold">
                            <tr>
                              <th className="text-left px-3 py-2">Title</th>
                              <th className="text-left px-3 py-2">Category</th>
                              <th className="text-left px-3 py-2">Mode</th>
                              <th className="text-right px-3 py-2">Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                            {drillData.expenses.map((ex: any) => (
                              <tr key={ex.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="px-3 py-2 font-sans">
                                  <div className="font-bold text-slate-800 dark:text-slate-200">{ex.title}</div>
                                  <div className="text-[10px] text-slate-400">{ex.date_ist}{ex.paid_to ? ` • To: ${ex.paid_to}` : ''}</div>
                                </td>
                                <td className="px-3 py-2">
                                  <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                                    {ex.category}
                                  </span>
                                </td>
                                <td className="px-3 py-2 text-slate-500">{ex.payment_mode}</td>
                                <td className="px-3 py-2 text-right font-bold text-amber-600">{formatINR(ex.amount)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )
                  )}
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
