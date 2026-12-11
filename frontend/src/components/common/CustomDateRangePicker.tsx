import React, { useState, useEffect, useRef } from 'react';
import { 
  Calendar as CalendarIcon, 
  ChevronLeft, 
  ChevronRight, 
  ChevronsLeft,
  ChevronsRight,
  Check, 
  X, 
  Sparkles,
  ArrowRight,
  RotateCcw,
  Loader2
} from 'lucide-react';

export interface CustomDateRangePickerProps {
  startDate: string; // 'YYYY-MM-DD'
  endDate: string;   // 'YYYY-MM-DD'
  onChange: (startDate: string, endDate: string) => void;
  onApply?: (startDate?: string, endDate?: string) => void;
  loading?: boolean;
  align?: 'left' | 'right' | 'auto';
  showApplyButton?: boolean;
  compact?: boolean;
  className?: string;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const DAY_NAMES = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

// Formats YYYY-MM-DD into "DD MMM YYYY" (e.g. "01 Nov 2026")
function formatDisplayDate(dateStr: string): string {
  if (!dateStr || dateStr.length < 10) return '--';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  const shortMonth = MONTH_NAMES[m]?.slice(0, 3) || '';
  return `${String(d).padStart(2, '0')} ${shortMonth} ${y}`;
}

// Helper to format Date object into YYYY-MM-DD in local time
function toIsoDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const CustomDateRangePicker: React.FC<CustomDateRangePickerProps> = ({
  startDate,
  endDate,
  onChange,
  onApply,
  loading = false,
  align = 'auto',
  showApplyButton = true,
  compact = false,
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [tempStart, setTempStart] = useState(startDate);
  const [tempEnd, setTempEnd] = useState(endDate);
  const [hoverDate, setHoverDate] = useState<string | null>(null);
  const [resolvedAlign, setResolvedAlign] = useState<'left' | 'right'>('left');

  // Month currently displayed in calendar view
  const [viewYear, setViewYear] = useState<number>(() => {
    return startDate ? parseInt(startDate.slice(0, 4), 10) : new Date().getFullYear();
  });
  const [viewMonth, setViewMonth] = useState<number>(() => {
    return startDate ? parseInt(startDate.slice(5, 7), 10) - 1 : new Date().getMonth();
  });

  const containerRef = useRef<HTMLDivElement>(null);

  // Synchronize when external props change
  useEffect(() => {
    setTempStart(startDate);
    setTempEnd(endDate);
    if (startDate && startDate.length >= 7) {
      setViewYear(parseInt(startDate.slice(0, 4), 10));
      setViewMonth(parseInt(startDate.slice(5, 7), 10) - 1);
    }
  }, [startDate, endDate]);

  // Smart Popover Positioning: Calculate boundary to prevent right-edge screen clipping
  useEffect(() => {
    if (isOpen && containerRef.current) {
      if (align === 'left' || align === 'right') {
        setResolvedAlign(align);
      } else {
        const rect = containerRef.current.getBoundingClientRect();
        // If remaining space on the right is less than 480px, align to the right edge
        if (window.innerWidth - rect.left < 480) {
          setResolvedAlign('right');
        } else {
          setResolvedAlign('left');
        }
      }
    }
  }, [isOpen, align]);

  // Close on outside click
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isOpen]);

  // Days count helper
  const getDaysCount = (s: string, e: string) => {
    if (!s || !e) return 0;
    const d1 = new Date(s);
    const d2 = new Date(e);
    const diffTime = d2.getTime() - d1.getTime();
    if (diffTime < 0) return 0;
    return Math.round(diffTime / (1000 * 60 * 60 * 24)) + 1;
  };

  const daysSelected = getDaysCount(tempStart, tempEnd);

  // Month & Year navigation
  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((prev) => prev - 1);
    } else {
      setViewMonth((prev) => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((prev) => prev + 1);
    } else {
      setViewMonth((prev) => prev + 1);
    }
  };

  const handlePrevYear = () => {
    setViewYear((prev) => Math.max(2000, prev - 1));
  };

  const handleNextYear = () => {
    setViewYear((prev) => Math.min(2050, prev + 1));
  };

  // Preset Selection Handlers
  const handleSelectPreset = (presetKey: string) => {
    const now = new Date();
    let s = new Date();
    let e = new Date();

    switch (presetKey) {
      case 'today':
        s = new Date(now);
        e = new Date(now);
        break;
      case 'yesterday':
        s = new Date(now);
        s.setDate(now.getDate() - 1);
        e = new Date(s);
        break;
      case 'last7':
        s = new Date(now);
        s.setDate(now.getDate() - 6);
        e = new Date(now);
        break;
      case 'last15':
        s = new Date(now);
        s.setDate(now.getDate() - 14);
        e = new Date(now);
        break;
      case 'last30':
        s = new Date(now);
        s.setDate(now.getDate() - 29);
        e = new Date(now);
        break;
      case 'this_month':
        s = new Date(now.getFullYear(), now.getMonth(), 1);
        e = new Date(now);
        break;
      case 'last_month':
        s = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        e = new Date(now.getFullYear(), now.getMonth(), 0);
        break;
      case 'this_quarter': {
        const qMonth = Math.floor(now.getMonth() / 3) * 3;
        s = new Date(now.getFullYear(), qMonth, 1);
        e = new Date(now);
        break;
      }
      case 'last90':
        s = new Date(now);
        s.setDate(now.getDate() - 89);
        e = new Date(now);
        break;
      default:
        break;
    }

    const isoS = toIsoDate(s);
    const isoE = toIsoDate(e);
    setTempStart(isoS);
    setTempEnd(isoE);
    setViewYear(s.getFullYear());
    setViewMonth(s.getMonth());
  };

  // Day Click Handler in Calendar
  const handleDayClick = (dateStr: string) => {
    if (!tempStart || (tempStart && tempEnd)) {
      // Starting fresh selection
      setTempStart(dateStr);
      setTempEnd('');
    } else if (tempStart && !tempEnd) {
      // Completing selection
      if (dateStr < tempStart) {
        // Clicked date is earlier than start: swap them
        setTempEnd(tempStart);
        setTempStart(dateStr);
      } else {
        setTempEnd(dateStr);
      }
    }
  };

  const handleApply = () => {
    if (!tempStart) return;
    const finalEnd = tempEnd || tempStart;
    onChange(tempStart, finalEnd);
    setIsOpen(false);
    if (onApply) {
      setTimeout(() => onApply(tempStart, finalEnd), 50);
    }
  };

  const handleClearAndApply = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setTempStart('');
    setTempEnd('');
    onChange('', '');
    setIsOpen(false);
    if (onApply) {
      setTimeout(() => onApply('', ''), 50);
    }
  };

  // Generate days matrix for viewMonth / viewYear
  const generateMonthDays = () => {
    const firstDayIndex = new Date(viewYear, viewMonth, 1).getDay(); // 0 is Sunday
    const totalDays = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

    const days = [];

    // Trailing days from previous month
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      const prevM = viewMonth === 0 ? 11 : viewMonth - 1;
      const prevY = viewMonth === 0 ? viewYear - 1 : viewYear;
      const dateStr = `${prevY}-${String(prevM + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({
        dateStr,
        dayNumber: d,
        isCurrentMonth: false,
      });
    }

    // Days of current month
    for (let d = 1; d <= totalDays; d++) {
      const dateStr = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({
        dateStr,
        dayNumber: d,
        isCurrentMonth: true,
      });
    }

    // Leading days of next month to complete 35 or 42 grid cells
    const remaining = (7 - (days.length % 7)) % 7;
    for (let d = 1; d <= remaining; d++) {
      const nextM = viewMonth === 11 ? 0 : viewMonth + 1;
      const nextY = viewMonth === 11 ? viewYear + 1 : viewYear;
      const dateStr = `${nextY}-${String(nextM + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({
        dateStr,
        dayNumber: d,
        isCurrentMonth: false,
      });
    }

    return days;
  };

  const calendarDays = generateMonthDays();
  const todayStr = toIsoDate(new Date());

  // Determine active visual range for styling
  const activeEffectiveEnd = tempEnd || (hoverDate && hoverDate >= tempStart ? hoverDate : tempStart);

  return (
    <div className={`relative inline-block ${className}`} ref={containerRef}>
      {/* 1. COMPACT TRIGGER PILL */}
      <div className="flex items-center space-x-1.5">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className={`flex items-center space-x-1.5 ${
            compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
          } rounded-xl border font-medium transition-all shadow-xs cursor-pointer ${
            isOpen
              ? 'bg-pink-50 dark:bg-pink-950/40 border-pink-500 text-pink-600 dark:text-pink-300 ring-2 ring-pink-500/20'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-pink-300 dark:hover:border-pink-800'
          }`}
        >
          <CalendarIcon className="w-3.5 h-3.5 text-pink-600 dark:text-pink-400 shrink-0" />
          <span className="font-semibold font-mono">
            {formatDisplayDate(startDate)}
          </span>
          <ArrowRight className="w-3 h-3 text-slate-400" />
          <span className="font-semibold font-mono">
            {formatDisplayDate(endDate)}
          </span>
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-pink-100 dark:bg-pink-950/70 text-pink-700 dark:text-pink-300 font-mono">
            {daysSelected}d
          </span>
          {(startDate || endDate) && (
            <span
              role="button"
              tabIndex={-1}
              onClick={handleClearAndApply}
              title="Clear date filter"
              className="ml-0.5 p-0.5 rounded-full hover:bg-rose-100 dark:hover:bg-rose-900/50 text-slate-400 hover:text-rose-600 transition-colors"
            >
              <X className="w-3 h-3" />
            </span>
          )}
        </button>

        {/* Optional Instant Apply Button right next to trigger */}
        {showApplyButton && (
          <button
            type="button"
            onClick={() => onApply && onApply(startDate, endDate)}
            disabled={loading}
            className={`px-3 py-1.5 bg-pink-600 hover:bg-pink-500 active:scale-95 text-white font-bold rounded-xl ${
              compact ? 'text-[11px]' : 'text-xs'
            } shadow-xs flex items-center space-x-1.5 transition-all disabled:opacity-50 cursor-pointer`}
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Loading...</span>
              </>
            ) : (
              <span>Apply</span>
            )}
          </button>
        )}
      </div>

      {/* 2. FLOATING POPOVER CALENDAR */}
      {isOpen && (
        <div 
          className={`absolute z-50 mt-2 w-[460px] max-w-[calc(100vw-24px)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden animate-in fade-in zoom-in-95 duration-150 ${
            resolvedAlign === 'right' ? 'right-0' : 'left-0'
          }`}
          style={{ transformOrigin: resolvedAlign === 'right' ? 'top right' : 'top left' }}
        >
          {/* Header Bar */}
          <div className="flex items-center justify-between px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center space-x-2">
              <Sparkles className="w-4 h-4 text-pink-600" />
              <span className="font-bold text-xs text-slate-800 dark:text-white">
                Select Date Range
              </span>
            </div>
            <div className="flex items-center space-x-2">
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-pink-100 dark:bg-pink-950 text-pink-700 dark:text-pink-300 font-bold border border-pink-200 dark:border-pink-900">
                {daysSelected} {daysSelected === 1 ? 'day' : 'days'}
              </span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/50 dark:hover:bg-slate-800 transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-12 divide-x divide-slate-100 dark:divide-slate-800">
            {/* LEFT COLUMN: 1-CLICK QUICK PRESETS */}
            <div className="col-span-4 p-2 bg-slate-50/50 dark:bg-slate-900/50 space-y-0.5">
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Quick Presets
              </div>
              {[
                { key: 'today', label: '⚡ Today' },
                { key: 'yesterday', label: '⏮️ Yesterday' },
                { key: 'last7', label: '📅 Last 7 Days' },
                { key: 'last15', label: '📆 Last 15 Days' },
                { key: 'last30', label: '🗓️ Last 30 Days' },
                { key: 'this_month', label: '📊 This Month' },
                { key: 'last_month', label: '🏛️ Last Month' },
                { key: 'this_quarter', label: '📈 This Quarter' },
                { key: 'last90', label: '🪔 Last 90 Days' },
              ].map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => handleSelectPreset(p.key)}
                  className="w-full text-left px-2 py-1.5 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-pink-50 dark:hover:bg-slate-800 hover:text-pink-600 dark:hover:text-pink-400 transition-all cursor-pointer flex items-center justify-between"
                >
                  <span>{p.label}</span>
                </button>
              ))}
            </div>

            {/* RIGHT COLUMN: MONTH CALENDAR GRID */}
            <div className="col-span-8 p-3 flex flex-col justify-between">
              <div>
                {/* Month/Year Navigation with Year Skip Arrows and 2000-2050 Scrollable Dropdown */}
                <div className="flex items-center justify-between mb-2.5">
                  <div className="flex items-center space-x-0.5">
                    <button
                      type="button"
                      onClick={handlePrevYear}
                      title="Previous Year (-1 yr)"
                      className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
                    >
                      <ChevronsLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handlePrevMonth}
                      title="Previous Month"
                      className="p-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Dropdown Jumpers for Month & Year (Expanded 2000 to 2050) */}
                  <div className="flex items-center space-x-1">
                    <select
                      value={viewMonth}
                      onChange={(e) => setViewMonth(parseInt(e.target.value, 10))}
                      className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-200 border-0 focus:outline-none cursor-pointer py-0.5"
                    >
                      {MONTH_NAMES.map((m, idx) => (
                        <option key={m} value={idx} className="bg-white dark:bg-slate-900 text-slate-800 dark:text-white">
                          {m}
                        </option>
                      ))}
                    </select>

                    <select
                      value={viewYear}
                      onChange={(e) => setViewYear(parseInt(e.target.value, 10))}
                      className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-200 border-0 focus:outline-none cursor-pointer py-0.5"
                    >
                      {Array.from({ length: 51 }, (_, i) => 2000 + i).map((yr) => (
                        <option key={yr} value={yr} className="bg-white dark:bg-slate-900 text-slate-800 dark:text-white">
                          {yr}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center space-x-0.5">
                    <button
                      type="button"
                      onClick={handleNextMonth}
                      title="Next Month"
                      className="p-1 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleNextYear}
                      title="Next Year (+1 yr)"
                      className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
                    >
                      <ChevronsRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Day-of-Week Headers */}
                <div className="grid grid-cols-7 gap-1 text-center mb-1">
                  {DAY_NAMES.map((d) => (
                    <span key={d} className="text-[10px] font-bold text-slate-400">
                      {d}
                    </span>
                  ))}
                </div>

                {/* Days Grid */}
                <div className="grid grid-cols-7 gap-0.5 text-center">
                  {calendarDays.map((item) => {
                    const isStart = tempStart === item.dateStr;
                    const isEnd = tempEnd === item.dateStr;
                    const isInRange = 
                      tempStart && 
                      activeEffectiveEnd && 
                      item.dateStr > tempStart && 
                      item.dateStr < activeEffectiveEnd;
                    const isToday = item.dateStr === todayStr;

                    return (
                      <button
                        key={item.dateStr}
                        type="button"
                        onClick={() => handleDayClick(item.dateStr)}
                        onMouseEnter={() => {
                          if (tempStart && !tempEnd) {
                            setHoverDate(item.dateStr);
                          }
                        }}
                        className={`h-7 text-xs font-medium rounded-md transition-all flex items-center justify-center relative cursor-pointer ${
                          !item.isCurrentMonth
                            ? 'text-slate-300 dark:text-slate-600'
                            : 'text-slate-700 dark:text-slate-200'
                        } ${
                          isStart || isEnd
                            ? 'bg-pink-600 text-white font-bold shadow-xs z-10 scale-105'
                            : isInRange
                            ? 'bg-pink-100 dark:bg-pink-950/70 text-pink-700 dark:text-pink-300 rounded-none'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                        } ${
                          isToday && !isStart && !isEnd ? 'ring-1 ring-pink-500/50' : ''
                        }`}
                      >
                        {item.dayNumber}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Range Hint */}
              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  {!tempStart
                    ? 'Click Start Date'
                    : !tempEnd
                    ? 'Now click End Date'
                    : `${formatDisplayDate(tempStart)} - ${formatDisplayDate(tempEnd)}`}
                </span>
                <button
                  type="button"
                  onClick={handleClearAndApply}
                  className="px-2 py-0.5 rounded-md bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-300 font-bold flex items-center space-x-1 cursor-pointer text-[11px] transition-colors border border-rose-200/80 dark:border-rose-800/60"
                  title="Clear selected date and apply immediately"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Clear Date</span>
                </button>
              </div>
            </div>
          </div>

          {/* Clean, Non-Overflowing Footer Bar */}
          <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            {/* Clean Date Display Strip */}
            <div className="flex items-center space-x-1.5 text-xs">
              <span className="font-mono font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px]">
                {tempStart ? formatDisplayDate(tempStart) : 'Start'}
              </span>
              <span className="text-slate-400 font-bold text-[10px]">➔</span>
              <span className="font-mono font-bold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px]">
                {tempEnd ? formatDisplayDate(tempEnd) : 'End'}
              </span>
            </div>

            {/* Actions: Cancel & Apply */}
            <div className="flex items-center space-x-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="px-2.5 py-1 text-slate-600 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-700 rounded-lg text-xs font-medium transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApply}
                disabled={!tempStart}
                className="px-3.5 py-1 bg-pink-600 hover:bg-pink-500 active:scale-95 text-white rounded-lg text-xs font-bold shadow-xs transition-all flex items-center space-x-1 disabled:opacity-50 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Apply Range</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
