import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { useSettingStore } from '../../store/settingStore';
import api from '../../utils/api';
import { 
  Store, 
  User as UserIcon, 
  LogOut, 
  Bell, 
  AlertTriangle, 
  IndianRupee, 
  Package, 
  X,
  Check,
  Database,
  Sun,
  Moon,
  Power,
  RotateCw
} from 'lucide-react';
import { useThemeStore } from '../../store/themeStore';
import { formatINR } from '../../utils/formatters';
import { AppCloseBackupModal } from './AppCloseBackupModal';
import { QuietLedgerModal } from '../common/QuietLedgerModal';

const getTodayDismissKey = () => {
  const d = new Date();
  return `dollypos_dismissed_alerts_${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const Navbar: React.FC = () => {
  const navigate = useNavigate();
  const { user, logout, isOwner } = useAuthStore();
  const { settings } = useSettingStore();
  const { theme, toggleTheme } = useThemeStore();

  const [alerts, setAlerts] = useState<any>(null);
  const [isAlertsOpen, setIsAlertsOpen] = useState(false);
  const [dismissedAlerts, setDismissedAlerts] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(getTodayDismissKey());
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [isAnniversaryDismissed, setIsAnniversaryDismissed] = useState(false);
  const [isCloseModalOpen, setIsCloseModalOpen] = useState(false);
  const [isQuietModalOpen, setIsQuietModalOpen] = useState(false);

  // Dynamic Shop Anniversary Check from StoreSettings
  const anniversaryData = alerts?.anniversary;
  const isAnniversaryToday = Boolean(anniversaryData?.is_anniversary_today);
  const yearsPassed = anniversaryData?.years_passed || 24;
  const shopName = anniversaryData?.shop_name || settings?.shop_name || 'Dolly Toys & Kids Wear';
  const foundationDate = anniversaryData?.foundation_date || settings?.opening_date || '2002-01-01';

  useEffect(() => {
    fetchAlerts();
    const interval = setInterval(fetchAlerts, 45000);
    return () => clearInterval(interval);
  }, []);

  // Intercept Electron Window (X) close event
  useEffect(() => {
    if ((window as any).electronAPI?.onTriggerCloseBackup) {
      const unsubscribe = (window as any).electronAPI.onTriggerCloseBackup(() => {
        setIsCloseModalOpen(true);
      });
      return () => {
        if (unsubscribe) unsubscribe();
      };
    }
  }, []);

  // Global exit shortcuts (Ctrl + W, Ctrl + Q, Cmd + W)
  useEffect(() => {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'q' || e.key === 'Q' || e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        setIsCloseModalOpen(true);
      }
    };
    window.addEventListener('keydown', handleGlobalShortcuts);
    return () => window.removeEventListener('keydown', handleGlobalShortcuts);
  }, []);


  useEffect(() => {
    if (!isAlertsOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsAlertsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAlertsOpen]);

  const fetchAlerts = async () => {
    try {
      const res = await api.get('/alerts/summary');
      setAlerts(res.data);
    } catch (e) {
      // Ignored if offline
    }
  };

  const persistDismissed = (next: string[]) => {
    setDismissedAlerts(next);
    try {
      localStorage.setItem(getTodayDismissKey(), JSON.stringify(next));
    } catch {}
  };

  const dismissAlert = (alertKey: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    persistDismissed(Array.from(new Set([...dismissedAlerts, alertKey])));
  };

  const dismissAll = () => {
    persistDismissed([
      'out_of_stock', 'low_stock', 'vendor_dues', 'customer_khata',
      'dead_stock', 'mobile_print_queue', 'pending_demand', 'bad_margin', 'held_bills'
    ]);
  };

  const openAlertPage = (path: string) => {
    setIsAlertsOpen(false);
    navigate(path);
  };

  const hasOutOfStock = alerts?.out_of_stock?.count > 0 && !dismissedAlerts.includes('out_of_stock');
  const hasLowStock = alerts?.low_stock?.count > 0 && !dismissedAlerts.includes('low_stock');
  const hasVendorDues = alerts?.vendor_dues?.total_due_amount > 0 && !dismissedAlerts.includes('vendor_dues');
  const hasCustomerKhata = alerts?.customer_khata?.total_due_amount > 0 && !dismissedAlerts.includes('customer_khata');
  const hasDeadStock = alerts?.dead_stock?.trapped_capital > 0 && !dismissedAlerts.includes('dead_stock');
  const hasMobileQueue = alerts?.mobile_print_queue?.item_count > 0 && !dismissedAlerts.includes('mobile_print_queue');
  const hasPendingDemand = alerts?.pending_demand?.total_count > 0 && !dismissedAlerts.includes('pending_demand');
  const hasBadMargin = alerts?.bad_margin?.count > 0 && !dismissedAlerts.includes('bad_margin');
  const hasHeldBills = alerts?.held_bills?.count > 0 && !dismissedAlerts.includes('held_bills');

  const visibleAlertCount =
    (isAnniversaryToday ? 1 : 0) +
    (hasOutOfStock ? 1 : 0) +
    (hasLowStock ? 1 : 0) +
    (hasVendorDues ? 1 : 0) +
    (hasCustomerKhata ? 1 : 0) +
    (hasDeadStock ? 1 : 0) +
    (hasMobileQueue ? 1 : 0) +
    (hasPendingDemand ? 1 : 0) +
    (hasBadMargin ? 1 : 0) +
    (hasHeldBills ? 1 : 0);

  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const handleManualCloudSync = async () => {
    if (isSyncingCloud) return;
    setIsSyncingCloud(true);
    try {
      await api.post('/cloud-sync/trigger');
      window.dispatchEvent(new CustomEvent('dollypos:cloud-synced'));
    } catch (e) {
      console.warn('Manual cloud sync failed:', e);
    } finally {
      setTimeout(() => setIsSyncingCloud(false), 800);
    }
  };

  return (
    <>
      {/* Dynamic Store Anniversary Celebratory Notification Banner */}
      {isAnniversaryToday && !isAnniversaryDismissed && (
        <div className="bg-gradient-to-r from-amber-500 via-pink-600 to-purple-600 text-white px-4 py-1.5 flex items-center justify-between text-xs font-bold shadow-md select-none animate-in slide-in-from-top duration-300 shrink-0 z-40 relative">
          <div className="flex items-center space-x-2 mx-auto">
            <span className="text-base animate-bounce">🎂</span>
            <span>
              🎉 Happy {yearsPassed}th Shop Anniversary to {shopName}! Established {foundationDate} • Celebrating {yearsPassed} glorious years of trust, love & smiles! ✨
            </span>
          </div>
          <button 
            onClick={() => setIsAnniversaryDismissed(true)} 
            className="p-1 hover:bg-white/20 rounded-lg text-white/80 hover:text-white transition-colors ml-2"
            title="Close banner for today"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <header className="h-14 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 flex items-center justify-between select-none z-30 relative shrink-0">
      {/* Brand & Store Name */}
      <div className="flex items-center space-x-3">
        <div
          onDoubleClick={() => { if (isOwner()) setIsQuietModalOpen(true); }}
          className="w-9 h-9 rounded-xl bg-gradient-to-tr from-pink-500 to-rose-600 flex items-center justify-center text-white shadow-md shadow-pink-500/20"
        >
          <Store className="w-5 h-5" />
        </div>
        <div>
          <h1 className="font-bold text-base text-slate-800 dark:text-white leading-tight tracking-tight flex items-center gap-1.5">
            {settings?.shop_name || "Dolly Toys and Kids Wear"}
            <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-pink-100 text-pink-700 dark:bg-pink-900/40 dark:text-pink-300">
              Dhule
            </span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            POS & Inventory System • Offline-First Architecture
          </p>
        </div>
      </div>

      {/* Right controls */}
      <div className="flex items-center space-x-3">
        {/* 1-Click Sync with Mobile / Cloud Hub */}
        <button
          onClick={handleManualCloudSync}
          disabled={isSyncingCloud}
          className={`p-2 rounded-xl transition-all flex items-center justify-center ${
            isSyncingCloud
              ? 'text-pink-600 bg-pink-50 dark:bg-pink-950/40'
              : 'text-slate-500 hover:text-pink-600 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title="Sync with Mobile App & Cloud Hub (Demand logs, Vendors, Sales)"
        >
          <RotateCw className={`w-4 h-4 ${isSyncingCloud ? 'animate-spin text-pink-600' : ''}`} />
        </button>

        {/* Light / Dark Mode Toggle Button */}
        <button
          onClick={toggleTheme}
          className="p-2 rounded-xl text-slate-500 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400 animate-in spin-in-180 duration-200" />
          ) : (
            <Moon className="w-4 h-4 text-slate-600 animate-in spin-in-180 duration-200" />
          )}
        </button>

        {/* Live Alerts Bell */}
        <div className="relative">
          <button
            onClick={() => setIsAlertsOpen(!isAlertsOpen)}
            className="p-2 rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 relative transition-colors"
            title="System Alerts & Notifications"
          >
            <Bell className="w-4 h-4" />
            {visibleAlertCount > 0 && (
              <span className="absolute top-1 right-1 w-4 h-4 bg-rose-500 text-white rounded-full text-[9px] font-bold flex items-center justify-center animate-pulse">
                {visibleAlertCount}
              </span>
            )}
          </button>

          {/* Alerts Dropdown Popover */}
          {isAlertsOpen && (
            <div className="absolute right-0 mt-2 w-[420px] max-w-[92vw] h-[380px] max-h-[75vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 p-4 z-50 animate-in fade-in zoom-in duration-150">
              <div className="shrink-0 flex items-center justify-between border-b pb-2 mb-3">
                <span className="font-bold text-xs text-slate-800 dark:text-white flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                  Live Operational Alerts
                </span>
                <div className="flex items-center space-x-2">
                  {dismissedAlerts.length > 0 && (
                    <button
                      onClick={() => persistDismissed([])}
                      className="text-[10px] text-indigo-600 dark:text-indigo-400 hover:underline font-bold"
                      title="Restore alerts dismissed today"
                    >
                      Restore Alerts
                    </button>
                  )}
                  {visibleAlertCount > 0 && (
                    <button
                      onClick={dismissAll}
                      className="text-[10px] text-slate-400 hover:text-pink-600 font-bold"
                    >
                      Dismiss All
                    </button>
                  )}
                  <button onClick={() => setIsAlertsOpen(false)} className="text-slate-400 hover:text-slate-600">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto pr-1 space-y-2 text-xs">
                {isAnniversaryToday && (
                  <div className="p-3 bg-gradient-to-tr from-pink-500/15 via-amber-500/15 to-purple-500/15 dark:from-pink-950/40 dark:to-amber-950/40 rounded-xl border border-pink-300 dark:border-pink-800/60 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs text-pink-700 dark:text-pink-300 flex items-center gap-1.5">
                        🎂 {anniversaryData?.title || `${yearsPassed}th Shop Anniversary`}
                      </span>
                      <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-pink-100 dark:bg-pink-900/60 text-pink-700 dark:text-pink-300">
                        {yearsPassed} Years ({anniversaryData?.opening_year || 2002}–{new Date().getFullYear()})
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-700 dark:text-slate-300 font-medium leading-relaxed">
                      {anniversaryData?.message || `Celebrating ${yearsPassed} glorious years since foundation on ${foundationDate}!`}
                    </p>
                  </div>
                )}

                {hasOutOfStock && (
                  <div onClick={() => openAlertPage('/procurement')} className="p-2.5 bg-red-50 hover:bg-red-100/80 dark:bg-red-950/40 rounded-xl border border-red-300 dark:border-red-800/60 relative cursor-pointer transition-colors">
                    <button onClick={(e) => dismissAlert('out_of_stock', e)} className="absolute top-2 right-2 text-red-400 hover:text-red-700 text-xs" title="Dismiss for today">✕</button>
                    <span className="font-bold text-red-800 dark:text-red-300 block">{alerts.out_of_stock.count} Out-of-Stock Products</span>
                    <span className="text-[11px] text-red-700/80 dark:text-red-300/80">0 pcs left — tap to open Buying Planner.</span>
                  </div>
                )}

                {hasLowStock && (
                  <div onClick={() => openAlertPage('/procurement')} className="p-2.5 bg-rose-50 hover:bg-rose-100/80 dark:bg-rose-950/30 rounded-xl border border-rose-200 dark:border-rose-900/40 relative cursor-pointer transition-colors">
                    <button onClick={(e) => dismissAlert('low_stock', e)} className="absolute top-2 right-2 text-rose-400 hover:text-rose-700 text-xs" title="Dismiss for today">✕</button>
                    <span className="font-bold text-rose-700 dark:text-rose-300 block">{alerts.low_stock.count} Low Stock Products</span>
                    <span className="text-[11px] text-rose-600/80 dark:text-rose-300/80">Running low — tap to reorder.</span>
                  </div>
                )}

                {hasVendorDues && (
                  <div onClick={() => openAlertPage('/vendors')} className="p-2.5 bg-amber-50 hover:bg-amber-100/80 dark:bg-amber-950/30 rounded-xl border border-amber-200 dark:border-amber-900/40 relative cursor-pointer transition-colors">
                    <button onClick={(e) => dismissAlert('vendor_dues', e)} className="absolute top-2 right-2 text-amber-400 hover:text-amber-700 text-xs" title="Dismiss for today">✕</button>
                    <span className="font-bold text-amber-800 dark:text-amber-300 block">{formatINR(alerts.vendor_dues.total_due_amount)} Supplier Dues</span>
                    <span className="text-[11px] text-amber-700/80 dark:text-amber-300/80">Pending for {alerts.vendor_dues.vendor_count} vendor(s) — tap to open Vendors.</span>
                  </div>
                )}

                {hasCustomerKhata && (
                  <div onClick={() => openAlertPage('/customers')} className="p-2.5 bg-sky-50 hover:bg-sky-100/80 dark:bg-sky-950/30 rounded-xl border border-sky-200 dark:border-sky-900/40 relative cursor-pointer transition-colors">
                    <button onClick={(e) => dismissAlert('customer_khata', e)} className="absolute top-2 right-2 text-sky-400 hover:text-sky-700 text-xs" title="Dismiss for today">✕</button>
                    <span className="font-bold text-sky-800 dark:text-sky-300 block">{formatINR(alerts.customer_khata.total_due_amount)} Customer Khata Due</span>
                    <span className="text-[11px] text-sky-700/80 dark:text-sky-300/80">{alerts.customer_khata.customer_count} customer(s) owe balance — tap to collect.</span>
                  </div>
                )}

                {hasMobileQueue && (
                  <div onClick={() => openAlertPage('/barcode')} className="p-2.5 bg-pink-50 hover:bg-pink-100/80 dark:bg-pink-950/30 rounded-xl border border-pink-200 dark:border-pink-900/40 relative cursor-pointer transition-colors">
                    <button onClick={(e) => dismissAlert('mobile_print_queue', e)} className="absolute top-2 right-2 text-pink-400 hover:text-pink-700 text-xs" title="Dismiss for today">✕</button>
                    <span className="font-bold text-pink-800 dark:text-pink-300 block">{alerts.mobile_print_queue.total_copies} Mobile Stickers Waiting</span>
                    <span className="text-[11px] text-pink-700/80 dark:text-pink-300/80">{alerts.mobile_print_queue.item_count} item(s) queued from phone — tap to print.</span>
                  </div>
                )}

                {hasPendingDemand && (
                  <div onClick={() => openAlertPage('/procurement')} className="p-2.5 bg-indigo-50 hover:bg-indigo-100/80 dark:bg-indigo-950/30 rounded-xl border border-indigo-200 dark:border-indigo-900/40 relative cursor-pointer transition-colors">
                    <button onClick={(e) => dismissAlert('pending_demand', e)} className="absolute top-2 right-2 text-indigo-400 hover:text-indigo-700 text-xs" title="Dismiss for today">✕</button>
                    <span className="font-bold text-indigo-800 dark:text-indigo-300 block">{alerts.pending_demand.total_count} Pending Demand &amp; Buying Notes</span>
                    <span className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80">{alerts.pending_demand.demand_count} demand, {alerts.pending_demand.notes_count} notes — tap to review.</span>
                  </div>
                )}

                {hasBadMargin && (
                  <div onClick={() => openAlertPage('/inventory')} className="p-2.5 bg-orange-50 hover:bg-orange-100/80 dark:bg-orange-950/30 rounded-xl border border-orange-200 dark:border-orange-900/40 relative cursor-pointer transition-colors">
                    <button onClick={(e) => dismissAlert('bad_margin', e)} className="absolute top-2 right-2 text-orange-400 hover:text-orange-700 text-xs" title="Dismiss for today">✕</button>
                    <span className="font-bold text-orange-800 dark:text-orange-300 block">{alerts.bad_margin.count} Zero-Cost / Loss-Margin Items</span>
                    <span className="text-[11px] text-orange-700/80 dark:text-orange-300/80">In stock with Cost = 0 or Selling &le; Cost — fix for accurate P&amp;L.</span>
                  </div>
                )}

                {hasHeldBills && (
                  <div onClick={() => openAlertPage('/')} className="p-2.5 bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 rounded-xl border border-slate-300 dark:border-slate-700 relative cursor-pointer transition-colors">
                    <button onClick={(e) => dismissAlert('held_bills', e)} className="absolute top-2 right-2 text-slate-400 hover:text-slate-700 text-xs" title="Dismiss for today">✕</button>
                    <span className="font-bold text-slate-800 dark:text-slate-200 block">{alerts.held_bills.count} Held Bill(s) Parked</span>
                    <span className="text-[11px] text-slate-600 dark:text-slate-400">Complete or clear before closing shop.</span>
                  </div>
                )}

                {hasDeadStock && (
                  <div onClick={() => openAlertPage('/smart-advisor')} className="p-2.5 bg-purple-50 hover:bg-purple-100/80 dark:bg-purple-950/30 rounded-xl border border-purple-200 dark:border-purple-900/40 relative cursor-pointer transition-colors">
                    <button onClick={(e) => dismissAlert('dead_stock', e)} className="absolute top-2 right-2 text-purple-400 hover:text-purple-700 text-xs" title="Dismiss for today">✕</button>
                    <span className="font-bold text-purple-800 dark:text-purple-300 block">{formatINR(alerts.dead_stock.trapped_capital)} Trapped in Dead Stock</span>
                    <span className="text-[11px] text-purple-700/80 dark:text-purple-300/80">{alerts.dead_stock.item_count} stagnant items unsold in 1+ Year (landed cost).</span>
                  </div>
                )}

                {visibleAlertCount === 0 && (
                  <div className="text-center py-6 text-slate-400 text-xs space-y-2">
                    <div>{dismissedAlerts.length > 0 ? 'All alerts are dismissed for today (auto-resets tomorrow).' : '✓ All inventory and supplier dues are in healthy status!'}</div>
                    {dismissedAlerts.length > 0 && (
                      <button
                        onClick={() => persistDismissed([])}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px] transition-colors"
                      >
                        Show Dismissed Alerts
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Badge */}
        <div className="flex items-center space-x-2 pl-2 border-l border-slate-200 dark:border-slate-800">
          <div className="flex items-center space-x-2 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-medium">
            <UserIcon className="w-3.5 h-3.5 text-slate-500" />
            <span className="font-bold">{user?.full_name?.replace(/\s*\([^)]*\)/g, '').trim() || user?.full_name || user?.username}</span>
            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
              isOwner() 
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300' 
                : 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300'
            }`}>
              {user?.role}
            </span>
          </div>

          <button
            onClick={logout}
            title="Logout User Session"
            className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>

          {/* Exit / Close App Button */}
          <button
            onClick={() => setIsCloseModalOpen(true)}
            title="Close Dolly POS (Auto-Backup & Cloud Sync) [Ctrl+Q]"
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
          >
            <Power className="w-4 h-4 text-rose-500" />
          </button>
        </div>
      </div>
    </header>

    {/* On-Close Backup & Safe Exit Modal */}
    <AppCloseBackupModal
      isOpen={isCloseModalOpen}
      onClose={() => setIsCloseModalOpen(false)}
      googleConnected={settings?.google_drive_connected}
      googleEmail={settings?.google_drive_email}
      destination={settings?.backup_destination || 'BOTH'}
      retentionDays={settings?.backup_retention_days ?? 30}
    />
    {isQuietModalOpen && (
      <QuietLedgerModal
        isOpen={isQuietModalOpen}
        onClose={() => setIsQuietModalOpen(false)}
      />
    )}
    </>
  );
};
