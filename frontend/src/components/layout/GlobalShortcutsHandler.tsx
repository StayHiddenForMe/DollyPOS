import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Keyboard, X, Navigation, ShoppingCart, Sparkles, Command } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { useBillingStore } from '../../store/billingStore';
import { useThemeStore } from '../../store/themeStore';

interface ShortcutRow {
  keys: string[];
  label: string;
}

const GLOBAL_NAV_SHORTCUTS: ShortcutRow[] = [
  { keys: ['Alt', 'B'], label: 'Billing / POS' },
  { keys: ['Alt', 'I'], label: 'Inventory Catalog' },
  { keys: ['Alt', 'L'], label: 'Bills & Invoices' },
  { keys: ['Alt', 'R'], label: 'Return & Exchange' },
  { keys: ['Alt', 'P'], label: 'Buying & Demand Planner' },
  { keys: ['Alt', 'D'], label: 'Dashboard Overview' },
  { keys: ['Alt', 'K'], label: 'Customers / Khata' },
  { keys: ['Alt', 'E'], label: 'Daily Expenses' },
  { keys: ['Alt', 'M'], label: 'Reports & P&L' },
  { keys: ['Alt', 'S'], label: 'Store Settings & Admin' },
];

const CONTEXT_SHORTCUTS: ShortcutRow[] = [
  { keys: ['Alt', 'N'], label: 'Smart Add New (Bill Tab / Product / Customer / Expense / Vendor)' },
  { keys: ['Alt', 'T'], label: 'Pin / Unpin Left Sidebar' },
  { keys: ['Shift', 'C'], label: 'Settings: Jump to Categories Tab' },
  { keys: ['Shift', 'M'], label: 'Settings: Jump to Mobile Connect Tab' },
  { keys: ['/'], label: 'Focus Search Bar on Current Page (when not typing)' },
  { keys: ['Shift', '?'], label: 'Open / Close All Shortcuts Cheat Sheet' },
  { keys: ['Esc'], label: 'Close Open Modal / Clear Active Search' },
  { keys: ['Ctrl', 'Q'], label: 'Exit / Close Application Prompt' },
];

const BILLING_SHORTCUTS: ShortcutRow[] = [
  { keys: ['F1'], label: 'Focus Barcode / Search Bar' },
  { keys: ['F2'], label: 'Open / Close Speed Dials' },
  { keys: ['F3'], label: 'Add Custom / Unlisted Item' },
  { keys: ['F5'], label: 'Hold / Park Active Bill' },
  { keys: ['F8'], label: 'Checkout / Switch to UPI QR' },
  { keys: ['F9'], label: 'Checkout / Switch to Cash' },
  { keys: ['F10'], label: 'Checkout / Switch to Split (or Buying Notes in Planner)' },
  { keys: ['6*', '12*'], label: 'Bunch Qty Multiplier before scan/search (e.g. 6*L1)' },
  { keys: ['Tab'], label: 'Fast Jump: Search -> Customer -> Mobile -> Pay' },
  { keys: ['Enter'], label: 'Add Highlighted / Complete Payment / Print Receipt' },
];

function isTypingElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

function focusPageSearchInput(): boolean {
  const candidates = Array.from(
    document.querySelectorAll<HTMLInputElement>(
      'input[data-shortcut-search="true"], input[placeholder*="Search" i], input[placeholder*="Scan barcode" i]'
    )
  ).filter((el) => !el.disabled && el.offsetParent !== null);

  if (candidates.length > 0) {
    const target = candidates[0];
    target.focus();
    target.select();
    return true;
  }
  return false;
}

export const GlobalShortcutsHandler: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isCashier } = useAuthStore();
  const [isCheatSheetOpen, setIsCheatSheetOpen] = useState(false);

  useEffect(() => {
    const handleOpenHelp = () => setIsCheatSheetOpen(true);
    window.addEventListener('dollypos:open-shortcuts-help', handleOpenHelp);
    return () => window.removeEventListener('dollypos:open-shortcuts-help', handleOpenHelp);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Esc closes Cheat Sheet if open
      if (isCheatSheetOpen && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setIsCheatSheetOpen(false);
        return;
      }

      const typing = isTypingElement(e.target);

      // 1. Shift + ? (or Alt + ?) toggles Keyboard Cheat Sheet
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && (!typing || e.altKey)) {
        e.preventDefault();
        e.stopPropagation();
        setIsCheatSheetOpen((prev) => !prev);
        return;
      }

      // 2. '/' focuses Search Bar on current page (when not typing in a field)
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !typing) {
        if (focusPageSearchInput()) {
          e.preventDefault();
        }
        return;
      }

      // 3. Alt + Key Global Navigation & Context Add New
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const k = e.key.toLowerCase();

        if (k === 'n') {
          e.preventDefault();
          if (location.pathname === '/') {
            useBillingStore.getState().addTab();
          } else {
            window.dispatchEvent(new CustomEvent('dollypos:shortcut-new'));
          }
          return;
        }

        if (k === 't' || e.code === 'KeyT') {
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) {
            useThemeStore.getState().toggleSidebarPin();
          }
          return;
        }

        const routeMap: Record<string, { path: string; cashierAllowed: boolean }> = {
          b: { path: '/', cashierAllowed: true },
          r: { path: '/returns', cashierAllowed: true },
          i: { path: '/inventory', cashierAllowed: false },
          l: { path: '/bills', cashierAllowed: false },
          p: { path: '/procurement', cashierAllowed: false },
          d: { path: '/dashboard', cashierAllowed: false },
          k: { path: '/customers', cashierAllowed: false },
          e: { path: '/expenses', cashierAllowed: false },
          m: { path: '/reports', cashierAllowed: false },
          s: { path: '/settings', cashierAllowed: false },
        };

        const targetRoute = routeMap[k];
        if (targetRoute) {
          e.preventDefault();
          if (targetRoute.cashierAllowed || !isCashier()) {
            setIsCheatSheetOpen(false);
            navigate(targetRoute.path);
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [navigate, location.pathname, isCashier, isCheatSheetOpen]);

  if (!isCheatSheetOpen) return null;

  const cashierRestricted = isCashier();

  return (
    <div
      className="fixed inset-0 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center z-[70] p-4 select-none animate-in fade-in duration-150"
      onClick={() => setIsCheatSheetOpen(false)}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-slate-800 to-pink-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-pink-600/90 flex items-center justify-center shadow-sm">
              <Keyboard className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-sm font-black tracking-wide uppercase">
                Dolly POS — Keyboard Shortcuts Cheat Sheet
              </h2>
              <p className="text-[11px] text-slate-300">
                Press <kbd className="px-1.5 py-0.5 rounded bg-white/15 font-mono font-bold">Shift + ?</kbd> anytime to open or <kbd className="px-1.5 py-0.5 rounded bg-white/15 font-mono font-bold">Esc</kbd> to close.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsCheatSheetOpen(false)}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            title="Close (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50/70 dark:bg-slate-950/60">
          {/* Global Page Navigation */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <h3 className="text-xs font-black uppercase tracking-wider text-pink-600 dark:text-pink-400 flex items-center gap-1.5 pb-1.5 border-b border-slate-100 dark:border-slate-800">
              <Navigation className="w-3.5 h-3.5" />
              <span>Global Page Switching (Works Anywhere)</span>
            </h3>
            <div className="space-y-1.5">
              {GLOBAL_NAV_SHORTCUTS.filter((s) => !cashierRestricted || s.keys[1] === 'B' || s.keys[1] === 'R').map((row, idx) => (
                <div key={idx} className="flex items-center justify-between text-xs py-1">
                  <span className="text-slate-700 dark:text-slate-300 font-medium">{row.label}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    {row.keys.map((k, ki) => (
                      <kbd
                        key={ki}
                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[11px] font-bold text-slate-800 dark:text-slate-100 shadow-2xs"
                      >
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Context & Universal Shortcuts */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <h3 className="text-xs font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5 pb-1.5 border-b border-slate-100 dark:border-slate-800">
              <Command className="w-3.5 h-3.5" />
              <span>Universal &amp; Smart Actions</span>
            </h3>
            <div className="space-y-1.5">
              {CONTEXT_SHORTCUTS.map((row, idx) => (
                <div key={idx} className="flex items-center justify-between gap-3 text-xs py-1">
                  <span className="text-slate-700 dark:text-slate-300 font-medium">{row.label}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    {row.keys.map((k, ki) => (
                      <kbd
                        key={ki}
                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[11px] font-bold text-slate-800 dark:text-slate-100 shadow-2xs"
                      >
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Bill Text Formatting Cheat Codes */}
          <div className="md:col-span-2 bg-indigo-50/70 dark:bg-indigo-950/25 rounded-2xl border border-indigo-200 dark:border-indigo-800/70 p-4 space-y-2.5">
            <h3 className="text-xs font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5 pb-1.5 border-b border-indigo-200/70 dark:border-indigo-800/60">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Bill Text Formatting Cheat Codes (Settings → Bill)</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2 py-0.5">
                <span className="text-slate-700 dark:text-slate-300 font-medium">New Line / Line Break</span>
                <div className="flex items-center gap-1 shrink-0">
                  <kbd className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 font-mono text-[10.5px] font-bold">Enter</kbd>
                  <span className="text-[10px] text-slate-400">or</span>
                  <kbd className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 font-mono text-[10.5px] font-bold">&lt;br&gt;</kbd>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 py-0.5">
                <span className="text-slate-700 dark:text-slate-300 font-medium"><strong className="font-black">Bold Text</strong></span>
                <div className="flex items-center gap-1 shrink-0">
                  <kbd className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 font-mono text-[10.5px] font-bold">&lt;b&gt;text&lt;/b&gt;</kbd>
                  <span className="text-[10px] text-slate-400">or</span>
                  <kbd className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 font-mono text-[10.5px] font-bold">**text**</kbd>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 py-0.5">
                <span className="text-slate-700 dark:text-slate-300 font-medium"><em className="italic">Italic Text</em></span>
                <div className="flex items-center gap-1 shrink-0">
                  <kbd className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 font-mono text-[10.5px] font-bold">&lt;i&gt;text&lt;/i&gt;</kbd>
                  <span className="text-[10px] text-slate-400">or</span>
                  <kbd className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 font-mono text-[10.5px] font-bold">*text*</kbd>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 py-0.5">
                <span className="text-slate-700 dark:text-slate-300 font-medium"><span className="underline">Underline Text</span></span>
                <kbd className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 font-mono text-[10.5px] font-bold">&lt;u&gt;text&lt;/u&gt;</kbd>
              </div>
            </div>
            <p className="text-[10.5px] text-indigo-700/80 dark:text-indigo-300/80 pt-1">
              Works inside: <strong>Tagline</strong>, <strong>Address</strong>, <strong>Social Links</strong>, <strong>Terms &amp; Conditions</strong>, and <strong>Bill Footer</strong>. (Combine them freely, e.g. <code className="font-mono bg-white/70 dark:bg-slate-900 px-1 rounded">&lt;b&gt;&lt;i&gt;Offer!&lt;/i&gt;&lt;/b&gt;&lt;br&gt;Visit again</code>)
            </p>
          </div>

          {/* Billing Counter Shortcuts */}
          <div className="md:col-span-2 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <h3 className="text-xs font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 pb-1.5 border-b border-slate-100 dark:border-slate-800">
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>Billing Counter &amp; Checkout</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5">
              {BILLING_SHORTCUTS.map((row, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 text-xs py-1">
                  <span className="text-slate-700 dark:text-slate-300 font-medium flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-pink-500/70 shrink-0" />
                    {row.label}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {row.keys.map((k, ki) => (
                      <kbd
                        key={ki}
                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[11px] font-bold text-slate-800 dark:text-slate-100 shadow-2xs"
                      >
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
