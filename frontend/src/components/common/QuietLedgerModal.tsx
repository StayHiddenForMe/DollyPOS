import React, { useState, useEffect, useCallback } from 'react';
import { X, Calendar, Trash2, Plus, Loader2 } from 'lucide-react';
import api from '../../utils/api';
import { formatINR } from '../../utils/formatters';

interface QuietLedgerModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface PrivateNote {
  id: number;
  note_date: string;
  title: string;
  period_label: string;
  net_profit: number;
  percentage: number;
  amount: number;
  created_at?: string;
}

type PeriodKey = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all' | 'custom';

const PERIOD_OPTIONS: { key: PeriodKey; label: string }[] = [
  { key: 'daily', label: 'Today' },
  { key: 'weekly', label: 'This Week' },
  { key: 'monthly', label: 'This Month' },
  { key: 'yearly', label: 'This Year' },
  { key: 'all', label: 'All Time' },
  { key: 'custom', label: 'Custom' },
];

const getTodayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const QuietLedgerModal: React.FC<QuietLedgerModalProps> = ({ isOpen, onClose }) => {
  const [period, setPeriod] = useState<PeriodKey>('monthly');
  const [startDate, setStartDate] = useState<string>(getTodayStr());
  const [endDate, setEndDate] = useState<string>(getTodayStr());
  const [netProfit, setNetProfit] = useState<number>(0);
  const [loadingProfit, setLoadingProfit] = useState<boolean>(false);

  const [pctInput, setPctInput] = useState<string>('2');
  const [amountInput, setAmountInput] = useState<string>('');
  const [lastEdited, setLastEdited] = useState<'pct' | 'amt'>('pct');

  const [noteDate, setNoteDate] = useState<string>(getTodayStr());
  const [noteTitle, setNoteTitle] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [notes, setNotes] = useState<PrivateNote[]>([]);
  const [loadingNotes, setLoadingNotes] = useState<boolean>(false);

  // Esc closes immediately
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, onClose]);

  const getPeriodLabel = useCallback(() => {
    if (period === 'custom') return `${startDate} to ${endDate}`;
    return PERIOD_OPTIONS.find((p) => p.key === period)?.label || period;
  }, [period, startDate, endDate]);

  const fetchNetProfit = useCallback(async () => {
    if (!isOpen) return;
    if (period === 'custom' && (!startDate || !endDate)) return;
    setLoadingProfit(true);
    try {
      const params: Record<string, string> = { period };
      if (period === 'custom') {
        params.start_date = startDate;
        params.end_date = endDate;
      }
      const res = await api.get('/reports/sales-summary', { params });
      const np = Number(res.data?.take_home_net_profit ?? 0);
      setNetProfit(np);
    } catch {
      setNetProfit(0);
    } finally {
      setLoadingProfit(false);
    }
  }, [isOpen, period, startDate, endDate]);

  const fetchNotes = useCallback(async () => {
    if (!isOpen) return;
    setLoadingNotes(true);
    try {
      const res = await api.get('/reports/private-notes');
      setNotes(Array.isArray(res.data) ? res.data : []);
    } catch {
      setNotes([]);
    } finally {
      setLoadingNotes(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      fetchNetProfit();
      fetchNotes();
    }
  }, [isOpen, fetchNetProfit, fetchNotes]);

  // Keep two-way calculator synchronized when Net Profit changes
  useEffect(() => {
    if (lastEdited === 'pct') {
      const p = parseFloat(pctInput);
      if (isNaN(p) || netProfit <= 0) {
        setAmountInput('');
      } else {
        setAmountInput((Math.round((netProfit * p) / 100 * 100) / 100).toString());
      }
    } else {
      const a = parseFloat(amountInput);
      if (isNaN(a) || netProfit <= 0) {
        setPctInput('');
      } else {
        setPctInput((Math.round((a / netProfit) * 100 * 1000) / 1000).toString());
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [netProfit]);

  const handlePctChange = (val: string) => {
    setLastEdited('pct');
    setPctInput(val);
    const p = parseFloat(val);
    if (isNaN(p) || netProfit <= 0) {
      setAmountInput('');
    } else {
      setAmountInput((Math.round((netProfit * p) / 100 * 100) / 100).toString());
    }
  };

  const handleAmountChange = (val: string) => {
    setLastEdited('amt');
    setAmountInput(val);
    const a = parseFloat(val);
    if (isNaN(a) || netProfit <= 0) {
      setPctInput('');
    } else {
      setPctInput((Math.round((a / netProfit) * 100 * 1000) / 1000).toString());
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim()) return;
    setSaving(true);
    try {
      await api.post('/reports/private-notes', {
        note_date: noteDate || getTodayStr(),
        title: noteTitle.trim(),
        period_label: getPeriodLabel(),
        net_profit: netProfit,
        percentage: parseFloat(pctInput) || 0,
        amount: parseFloat(amountInput) || 0,
      });
      setNoteTitle('');
      fetchNotes();
    } catch {
      alert('Could not save entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteNote = async (id: number) => {
    try {
      await api.delete(`/reports/private-notes/${id}`);
      setNotes((prev) => prev.filter((n) => n.id !== id));
    } catch {}
  };

  if (!isOpen) return null;

  const totalLogged = notes.reduce((s, n) => s + (Number(n.amount) || 0), 0);

  return (
    <div
      className="fixed inset-0 bg-slate-900/70 backdrop-blur-xs z-[90] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-amber-200/80 dark:border-amber-900/60 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-slate-900 border-b border-amber-200/70 dark:border-amber-900/50 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-sm font-black text-amber-900 dark:text-amber-200 tracking-wide">
              Personal Contribution Log
            </h2>
            <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80">
              Private Net Profit percentage calculator &amp; note ledger • Esc to close
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-amber-700/70 hover:bg-amber-200/50 dark:hover:bg-amber-900/40"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto flex-1 space-y-4 text-xs">
          {/* Date Range + Net Profit */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setPeriod(opt.key)}
                  className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-colors ${
                    period === opt.key
                      ? 'bg-amber-600 text-white shadow-2xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-amber-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {period === 'custom' && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="h-8 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono"
                  />
                </div>
                <span className="text-slate-400 font-bold">to</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="h-8 px-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono"
                />
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
              <span className="font-bold text-slate-600 dark:text-slate-300">
                Net Profit ({getPeriodLabel()}):
              </span>
              <span className={`text-lg font-black font-mono flex items-center gap-1.5 ${netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
                {loadingProfit ? <Loader2 className="w-4 h-4 animate-spin" /> : formatINR(netProfit)}
              </span>
            </div>
          </div>

          {/* Two-Way % <-> Amount Calculator */}
          <div className="p-3.5 rounded-xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 space-y-2.5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="font-bold text-amber-900 dark:text-amber-200">
                Percentage ↔ Amount Calculator
              </span>
              <div className="flex items-center gap-1">
                {['1', '2', '2.5', '5', '10'].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handlePctChange(p)}
                    className={`px-2 py-0.5 rounded text-[10.5px] font-bold border ${
                      pctInput === p
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-800 hover:bg-amber-100'
                    }`}
                  >
                    {p}%
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Percentage (%)
                </label>
                <input
                  type="number"
                  step="any"
                  value={pctInput}
                  onChange={(e) => handlePctChange(e.target.value)}
                  placeholder="e.g. 2"
                  className="w-full h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 font-mono font-bold text-sm focus:outline-none focus:border-amber-600"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 dark:text-slate-300 mb-1">
                  Amount (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  value={amountInput}
                  onChange={(e) => handleAmountChange(e.target.value)}
                  placeholder="e.g. 20000"
                  className="w-full h-9 px-3 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 font-mono font-bold text-sm focus:outline-none focus:border-amber-600"
                />
              </div>
            </div>
            {netProfit <= 0 && (
              <p className="text-[10.5px] text-rose-600 dark:text-rose-400 font-medium">
                Net profit for this range is ₹0 or negative — percentage auto-calc applies when Net Profit &gt; 0.
              </p>
            )}
          </div>

          {/* Add Entry / Log Note */}
          <form onSubmit={handleSaveNote} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
            <div className="font-bold text-slate-700 dark:text-slate-200">Add New Entry</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Date</label>
                <input
                  type="date"
                  value={noteDate}
                  onChange={(e) => setNoteDate(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono"
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">Title / Note *</label>
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="e.g. Monthly offering / Temple donation"
                  className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-semibold"
                  required
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                Logging: <strong className="text-slate-800 dark:text-white">{formatINR(parseFloat(amountInput) || 0)}</strong> ({pctInput || 0}% of {formatINR(netProfit)} • {getPeriodLabel()})
              </span>
              <button
                type="submit"
                disabled={saving || !noteTitle.trim()}
                className="px-4 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save Entry'}</span>
              </button>
            </div>
          </form>

          {/* Saved Log List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-700 dark:text-slate-200">
                Saved Entries ({notes.length})
              </span>
              {notes.length > 0 && (
                <span className="text-[11px] font-mono font-bold text-amber-700 dark:text-amber-300">
                  Total Logged: {formatINR(totalLogged)}
                </span>
              )}
            </div>

            {loadingNotes ? (
              <div className="text-center py-4 text-slate-400">Loading...</div>
            ) : notes.length === 0 ? (
              <div className="text-center py-5 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-slate-400">
                No entries logged yet.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                {notes.map((n) => (
                  <div
                    key={n.id}
                    className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-800 dark:text-white truncate">{n.title}</span>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">{n.note_date}</span>
                      </div>
                      <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {n.period_label || '—'} • Net Profit: {formatINR(n.net_profit)} • {n.percentage}%
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono font-black text-amber-700 dark:text-amber-300">
                        {formatINR(n.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteNote(n.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded"
                        title="Delete entry"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
