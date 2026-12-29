import React, { useState, useEffect, useRef } from 'react';
import api from '../utils/api';
import { Invoice, Product, PaymentMode } from '../types';
import { useAuthStore } from '../store/authStore';
import {
  Receipt,
  Search,
  Eye,
  XCircle,
  ArrowUpDown,
  FileSpreadsheet,
  RotateCcw,
  CreditCard,
  Banknote,
  Smartphone,
  Loader2,
  X,
  Copy,
  Check,
  Tag,
  IndianRupee,
  BadgePercent,
  ExternalLink
} from 'lucide-react';
import { formatINR, formatISTDate, formatBillItemName } from '../utils/formatters';
import { ThermalReceiptView } from '../components/billing/ThermalReceiptView';
import { CustomDateRangePicker } from '../components/common/CustomDateRangePicker';
import { ProductIdCardModal } from '../components/inventory/ProductIdCardModal';

export const BillsPage: React.FC = () => {
  const { isOwner } = useAuthStore();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(100);

  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [receiptData, setReceiptData] = useState<any>(null);
  const [isReceiptLoading, setIsReceiptLoading] = useState(false);
  const [updatingInvoiceId, setUpdatingInvoiceId] = useState<number | null>(null);

  // Date Range & Export State
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [exportingType, setExportingType] = useState<'RANGE' | 'ALL' | null>(null);
  const [billTypeFilter, setBillTypeFilter] = useState<'ALL' | 'REGULAR' | 'EXCHANGE' | 'HAS_RETURNS'>('ALL');

  // Product ID Card Modal state (from View Bill items)
  const [inspectingProduct, setInspectingProduct] = useState<Product | null>(null);
  const [inspectingSoldContext, setInspectingSoldContext] = useState<{
    billNumber?: string;
    soldUnitPrice: number;
    soldQuantity: number;
    soldDiscount: number;
    soldTotalPrice: number;
  } | null>(null);
  const [loadingProductKey, setLoadingProductKey] = useState<string | null>(null);
  const [copiedBarcode, setCopiedBarcode] = useState<string | null>(null);

  // Post-Bill Bargain / Settlement & Customer Update Modal state
  const [adjustingInvoice, setAdjustingInvoice] = useState<Invoice | null>(null);
  const [settledInput, setSettledInput] = useState<string>('');
  const [adjustMode, setAdjustMode] = useState<PaymentMode>('CASH');
  const [adjustReason, setAdjustReason] = useState<string>('');
  const [adjustCustomerName, setAdjustCustomerName] = useState<string>('');
  const [adjustCustomerPhone, setAdjustCustomerPhone] = useState<string>('');
  const [isAdjustSaving, setIsAdjustSaving] = useState(false);

  const searchAbortRef = useRef<number>(0);

  const fetchInvoices = async (
    customSearch: string = search,
    customStart: string = filterStartDate,
    customEnd: string = filterEndDate,
    customLimit: number = limit
  ) => {
    const reqId = ++searchAbortRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('limit', String(customLimit));
      if (customSearch.trim()) {
        params.set('search', customSearch.trim());
      }
      if (customStart) {
        params.set('start_date', customStart);
        params.set('end_date', customEnd || customStart);
      }
      const res = await api.get(`/billing/history?${params.toString()}`);
      if (reqId === searchAbortRef.current) {
        setInvoices(res.data);
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (reqId === searchAbortRef.current) {
        setLoading(false);
      }
    }
  };

  // Live debounced search + immediate refresh on date/limit change (No Enter needed)
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchInvoices(search, filterStartDate, filterEndDate, limit);
    }, search.trim() ? 180 : 0);
    return () => clearTimeout(timer);
  }, [search, limit, filterStartDate, filterEndDate]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchInvoices(search, filterStartDate, filterEndDate, limit);
  };

  const handleExportExcel = async (allTime: boolean = false) => {
    if (exportingType) return;
    try {
      let url = `/billing/export-excel?all_time=${allTime}`;
      if (!allTime) {
        if (!filterStartDate || !filterEndDate) {
          alert('Please select both "From" and "To" dates to export a specific date range. Or click "All-Time Excel" to export complete sales history.');
          return;
        }
        url += `&start_date=${filterStartDate}&end_date=${filterEndDate}`;
      }

      setExportingType(allTime ? 'ALL' : 'RANGE');
      const res = await api.get(url, { responseType: 'blob', timeout: 180000 });
      const blob = new Blob([res.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const downloadUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.setAttribute('download', `DollyToys_Bills_${allTime ? 'All_Time_Full_History' : `${filterStartDate}_to_${filterEndDate}`}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (e: any) {
      alert(e.response?.data?.detail || 'Failed to export invoices to Excel. Please retry.');
    } finally {
      setExportingType(null);
    }
  };

  const regularCount = invoices.filter(
    (i) => i.discount_type !== 'RETURN_EXCHANGE' && (!i.return_vouchers || i.return_vouchers.length === 0)
  ).length;
  const exchangeCount = invoices.filter((i) => i.discount_type === 'RETURN_EXCHANGE').length;
  const hasReturnsCount = invoices.filter((i) => i.return_vouchers && i.return_vouchers.length > 0).length;

  const filteredInvoices = invoices.filter((inv) => {
    if (billTypeFilter === 'REGULAR') {
      return inv.discount_type !== 'RETURN_EXCHANGE' && (!inv.return_vouchers || inv.return_vouchers.length === 0);
    }
    if (billTypeFilter === 'EXCHANGE') {
      return inv.discount_type === 'RETURN_EXCHANGE';
    }
    if (billTypeFilter === 'HAS_RETURNS') {
      return inv.return_vouchers && inv.return_vouchers.length > 0;
    }
    return true;
  });

  const handleViewReceipt = async (inv: Invoice) => {
    setSelectedInvoice(inv);
    setReceiptData(null);
    setIsReceiptLoading(true);
    try {
      const res = await api.get(`/billing/receipt/${inv.id}`);
      setReceiptData(res.data);
    } catch (e) {
      alert('Failed to load bill receipt details');
    } finally {
      setIsReceiptLoading(false);
    }
  };

  const handleInspectSoldItem = async (item: any, idxKey: string) => {
    if (item.is_unlisted) return;
    if (!item.product_id && !item.barcode) {
      alert('No inventory product link or barcode available for this item.');
      return;
    }
    setLoadingProductKey(idxKey);
    try {
      let prod: Product | null = null;
      if (item.product_id) {
        const res = await api.get(`/inventory/item/${item.product_id}`);
        prod = res.data;
      } else if (item.barcode) {
        const res = await api.get(`/inventory/barcode/${encodeURIComponent(item.barcode)}`);
        prod = res.data;
      }
      if (prod) {
        setInspectingProduct(prod);
        setInspectingSoldContext({
          billNumber: selectedInvoice?.bill_number,
          soldUnitPrice: Number(item.unit_price || 0),
          soldQuantity: Number(item.quantity || 1),
          soldDiscount: Number(item.discount_amount || 0),
          soldTotalPrice: Number(item.total_price || 0),
        });
      }
    } catch (err: any) {
      if (item.barcode) {
        try {
          const fallback = await api.get(`/inventory/barcode/${encodeURIComponent(item.barcode)}`);
          setInspectingProduct(fallback.data);
          setInspectingSoldContext({
            billNumber: selectedInvoice?.bill_number,
            soldUnitPrice: Number(item.unit_price || 0),
            soldQuantity: Number(item.quantity || 1),
            soldDiscount: Number(item.discount_amount || 0),
            soldTotalPrice: Number(item.total_price || 0),
          });
          return;
        } catch {
          // ignore
        }
      }
      alert(err.response?.data?.detail || 'Product record could not be loaded from catalog.');
    } finally {
      setLoadingProductKey(null);
    }
  };

  const handleCopyItemBarcode = (barcode: string) => {
    if (!barcode) return;
    navigator.clipboard.writeText(barcode);
    setCopiedBarcode(barcode);
    setTimeout(() => setCopiedBarcode(null), 1500);
  };

  const handleChangePaymentMode = async (inv: Invoice, newMode: string) => {
    if (inv.is_cancelled) return;
    try {
      setUpdatingInvoiceId(inv.id);
      await api.put(`/billing/${inv.id}/payment-mode`, {
        payment_mode: newMode,
        notes: 'Mode adjusted by cashier'
      });
      setInvoices(prev => prev.map(i => i.id === inv.id ? { ...i, payment_mode: newMode as any } : i));
      if (selectedInvoice?.id === inv.id) {
        handleViewReceipt({ ...inv, payment_mode: newMode as any });
      }
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to update payment mode');
    } finally {
      setUpdatingInvoiceId(null);
    }
  };

  const openAdjustSettlementModal = (inv: Invoice) => {
    if (inv.is_cancelled) return;
    setAdjustingInvoice(inv);
    setSettledInput(String(Number(inv.grand_total || 0)));
    setAdjustMode(inv.payment_mode === 'CREDIT_KHATA' ? 'CASH' : inv.payment_mode);
    setAdjustReason('');
    setAdjustCustomerName(inv.customer_name || '');
    setAdjustCustomerPhone(inv.customer_phone || '');
  };

  const handleSaveSettlementAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingInvoice || isAdjustSaving) return;
    const parsed = parseFloat(settledInput);
    if (isNaN(parsed) || parsed < 0) {
      alert('Please enter a valid non-negative received amount.');
      return;
    }
    if (parsed > adjustingInvoice.grand_total) {
      alert(`Received amount cannot exceed current bill total (${formatINR(adjustingInvoice.grand_total)}).`);
      return;
    }

    setIsAdjustSaving(true);
    try {
      const res = await api.patch(`/billing/${adjustingInvoice.id}/adjust-settlement`, {
        settled_amount: parsed,
        payment_mode: adjustMode,
        reason: adjustReason.trim() || undefined,
        customer_name: adjustCustomerName.trim(),
        customer_phone: adjustCustomerPhone.trim()
      });
      const updated = res.data;
      setInvoices(prev =>
        prev.map(i =>
          i.id === adjustingInvoice.id
            ? {
                ...i,
                grand_total: updated.grand_total,
                paid_amount: updated.paid_amount,
                due_amount: updated.due_amount,
                discount_amount: updated.discount_amount,
                payment_mode: updated.payment_mode,
                payment_status: updated.payment_status,
                customer_id: updated.customer_id,
                customer_name: updated.customer_name,
                customer_phone: updated.customer_phone,
                notes: updated.notes
              }
            : i
        )
      );
      if (selectedInvoice?.id === adjustingInvoice.id) {
        const refreshedInv = {
          ...selectedInvoice,
          grand_total: updated.grand_total,
          paid_amount: updated.paid_amount,
          due_amount: updated.due_amount,
          discount_amount: updated.discount_amount,
          payment_mode: updated.payment_mode,
          payment_status: updated.payment_status,
          customer_id: updated.customer_id,
          customer_name: updated.customer_name,
          customer_phone: updated.customer_phone,
          notes: updated.notes
        };
        handleViewReceipt(refreshedInv);
      }
      setAdjustingInvoice(null);
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to adjust bill settlement');
    } finally {
      setIsAdjustSaving(false);
    }
  };

  const handleCancelBill = async (inv: Invoice) => {
    if (!isOwner()) {
      alert('Only store owner can cancel generated bills.');
      return;
    }
    const confirmCancel = window.confirm(`Are you sure you want to CANCEL bill "${inv.bill_number}"? This will automatically restock items.`);
    if (!confirmCancel) return;

    try {
      await api.post(`/billing/cancel/${inv.id}`);
      alert(`Bill ${inv.bill_number} cancelled and items restocked!`);
      fetchInvoices(search, filterStartDate, filterEndDate, limit);
      if (selectedInvoice?.id === inv.id) {
        setSelectedInvoice(null);
      }
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to cancel bill');
    }
  };

  const receiptItems = (receiptData?.items && receiptData.items.length > 0)
    ? receiptData.items
    : (selectedInvoice?.items || []);

  const currentAdjustVal = parseFloat(settledInput);
  const concessionAmount = adjustingInvoice && !isNaN(currentAdjustVal)
    ? Math.max(0, Math.round((adjustingInvoice.grand_total - currentAdjustVal) * 100) / 100)
    : 0;

  return (
    <div className="flex-1 flex flex-col h-full bg-slate-100 dark:bg-slate-950 overflow-hidden select-none">
      {/* Top Header */}
      <div className="p-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-2xl bg-pink-100 dark:bg-pink-950/60 text-pink-600 flex items-center justify-center">
            <Receipt className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2">
              Bills & Invoices Ledger
              <span className="text-xs px-2 py-0.5 rounded-full bg-pink-100 dark:bg-pink-900/40 text-pink-700 dark:text-pink-300 font-mono">
                {invoices.length} Bills
              </span>
            </h1>
            <p className="text-xs text-slate-400">
              Live partial search (001, 1207, Name, Phone), switch modes (Cash ⇄ UPI), adjust short pays & inspect sold item cards.
            </p>
          </div>
        </div>

        {/* Search, Date Range & Export Controls */}
        <div className="flex items-center space-x-2">
          <form onSubmit={handleSearchSubmit} className="relative">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              data-shortcut-search="true"
              placeholder="Search 001 / 1207 / Phone / Name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 pr-7 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold focus:outline-none focus:border-pink-500 w-60 text-slate-800 dark:text-white"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-2 p-0.5 rounded-full text-slate-400 hover:text-rose-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </form>

          {/* Custom Date Range Picker */}
          <CustomDateRangePicker
            startDate={filterStartDate}
            endDate={filterEndDate}
            onChange={(s, e) => {
              setFilterStartDate(s);
              setFilterEndDate(e);
            }}
            onApply={(s, e) => fetchInvoices(search, s ?? filterStartDate, e ?? filterEndDate, limit)}
            loading={loading}
            showApplyButton={false}
            align="auto"
          />

          <select
            value={limit}
            onChange={(e) => setLimit(parseInt(e.target.value))}
            className="px-2.5 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300"
          >
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={200}>200</option>
            <option value={500}>500</option>
          </select>

          {/* Export Buttons */}
          <button
            onClick={() => handleExportExcel(false)}
            disabled={exportingType !== null}
            className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-300 rounded-xl text-xs font-bold flex items-center space-x-1 shadow-xs transition-all active:scale-95"
            title="Export bills matching current date range or recent 500"
          >
            {exportingType === 'RANGE' ? (
              <Loader2 className="w-3.5 h-3.5 text-emerald-600 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            )}
            <span>{exportingType === 'RANGE' ? 'Generating Excel...' : 'Export Excel'}</span>
          </button>

          <button
            onClick={() => handleExportExcel(true)}
            disabled={exportingType !== null}
            className="px-3 py-2 bg-pink-50 hover:bg-pink-100 disabled:opacity-50 text-pink-800 dark:bg-pink-950/40 dark:text-pink-300 border border-pink-300 rounded-xl text-xs font-bold flex items-center space-x-1 shadow-xs transition-all active:scale-95"
            title="Export all-time historical bills from inception"
          >
            {exportingType === 'ALL' ? (
              <Loader2 className="w-3.5 h-3.5 text-pink-600 animate-spin" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 text-pink-600" />
            )}
            <span>{exportingType === 'ALL' ? 'Generating 90,000+ Records...' : 'All-Time Excel'}</span>
          </button>
        </div>
      </div>

      {/* Subheader: Quick Filter Tabs */}
      <div className="px-4 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs shrink-0">
        <div className="flex items-center space-x-2">
          <span className="font-bold text-slate-400 uppercase text-[10px] tracking-wider mr-1">Filter Bills:</span>

          <button
            onClick={() => setBillTypeFilter('ALL')}
            className={`px-3 py-1.5 rounded-xl font-bold transition-all flex items-center space-x-1.5 ${
              billTypeFilter === 'ALL'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
            }`}
          >
            <span>All Bills</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-mono">
              {invoices.length}
            </span>
          </button>

          <button
            onClick={() => setBillTypeFilter('REGULAR')}
            className={`px-3 py-1.5 rounded-xl font-bold transition-all flex items-center space-x-1.5 ${
              billTypeFilter === 'REGULAR'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
            }`}
          >
            <span>Regular</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 font-mono">
              {regularCount}
            </span>
          </button>

          <button
            onClick={() => setBillTypeFilter('EXCHANGE')}
            className={`px-3 py-1.5 rounded-xl font-bold transition-all flex items-center space-x-1.5 ${
              billTypeFilter === 'EXCHANGE'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-600/30'
                : 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 hover:bg-purple-100'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>EXC</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-purple-200 dark:bg-purple-900/60 text-purple-800 dark:text-purple-200 font-mono">
              {exchangeCount}
            </span>
          </button>

          <button
            onClick={() => setBillTypeFilter('HAS_RETURNS')}
            className={`px-3 py-1.5 rounded-xl font-bold transition-all flex items-center space-x-1.5 ${
              billTypeFilter === 'HAS_RETURNS'
                ? 'bg-amber-600 text-white shadow-md shadow-amber-600/30'
                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 hover:bg-amber-100'
            }`}
          >
            <ArrowUpDown className="w-3.5 h-3.5" />
            <span>RTN</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-amber-200 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 font-mono">
              {hasReturnsCount}
            </span>
          </button>
        </div>
      </div>

      {/* Main Table Container */}
      <div className="flex-1 overflow-y-auto p-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xs border border-slate-200 dark:border-slate-800 overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/50 text-[11px] font-bold text-slate-400 uppercase sticky top-0 z-10">
              <tr>
                <th className="py-3 px-4">Bill Number</th>
                <th className="py-3 px-3">Date & Time (IST)</th>
                <th className="py-3 px-3">Customer Details</th>
                <th className="py-3 px-2 text-center">Items</th>
                <th className="py-3 px-3 text-right">Grand Total</th>
                <th className="py-3 px-3 text-center">Payment Tender (Click to Switch)</th>
                <th className="py-3 px-3 text-center">Status</th>
                <th className="py-3 px-4 text-center w-32">Actions</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={8} className="text-center py-12 text-slate-400">Loading bills...</td>
                </tr>
              ) : filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-12 text-slate-400">No invoices found matching criteria</td>
                </tr>
              ) : (
                filteredInvoices.map((inv) => {
                  const hasPostAdjust = Boolean(inv.notes && inv.notes.includes('[Post-Bill Adjust:'));
                  return (
                    <tr
                      key={inv.id}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                        inv.is_cancelled ? 'opacity-60 bg-rose-50/10 line-through' : ''
                      }`}
                    >
                      {/* Bill No with clean compact (exc / rtn / adj) tags */}
                      <td className="py-3 px-4 font-mono font-bold text-slate-800 dark:text-white">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleViewReceipt(inv)}
                            className="hover:text-pink-600 dark:hover:text-pink-400 transition-colors cursor-pointer text-left"
                            title="View Bill & Sold Product Cards"
                          >
                            {inv.bill_number}
                          </button>
                          {inv.discount_type === 'RETURN_EXCHANGE' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-black uppercase bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                              EXC
                            </span>
                          )}
                          {inv.return_vouchers && inv.return_vouchers.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-black uppercase bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              RTN
                            </span>
                          )}
                          {hasPostAdjust && (
                            <span
                              className="px-1.5 py-0.5 rounded text-[9.5px] font-black uppercase bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300 border border-sky-200 dark:border-sky-800"
                              title={inv.notes || 'Post-bill settlement adjusted'}
                            >
                              ADJ
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Date & Time in IST */}
                      <td className="py-3 px-3 text-slate-500 font-mono text-[11px]">
                        {formatISTDate(inv.created_at)}
                      </td>

                      {/* Customer */}
                      <td className="py-3 px-3 font-semibold text-slate-700 dark:text-slate-200">
                        <div>{inv.customer_name || 'Walk-in Customer'}</div>
                        {inv.customer_phone && (
                          <div className="text-[10px] text-slate-400 font-mono">{inv.customer_phone}</div>
                        )}
                      </td>

                      {/* Items count */}
                      <td className="py-3 px-2 text-center font-mono font-bold text-slate-600 dark:text-slate-300">
                        {inv.items?.length || 0}
                      </td>

                      {/* Grand Total */}
                      <td className="py-3 px-3 text-right font-mono font-bold text-sm text-pink-600 dark:text-pink-400">
                        <div>{formatINR(inv.grand_total)}</div>
                        {inv.discount_amount > 0 && (() => {
                          const isExch = inv.discount_type === 'RETURN_EXCHANGE' || (inv.notes && String(inv.notes).includes('Exchange for Return'));
                          return (
                            <div className={`text-[10px] font-semibold ${isExch ? 'text-purple-600 dark:text-purple-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                              {isExch ? 'Exch Cr' : 'Disc'}: -{formatINR(inv.discount_amount)}
                            </div>
                          );
                        })()}
                      </td>

                      {/* Payment Mode with 1-Click Switcher */}
                      <td className="py-3 px-3 text-center">
                        <div className="inline-flex items-center space-x-1">
                          <button
                            disabled={inv.is_cancelled || updatingInvoiceId === inv.id}
                            onClick={() => handleChangePaymentMode(inv, inv.payment_mode === 'CASH' ? 'UPI' : 'CASH')}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold font-mono transition-all flex items-center space-x-1 ${
                              inv.payment_mode === 'CASH'
                                ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200 border border-emerald-300'
                                : inv.payment_mode === 'UPI'
                                  ? 'bg-blue-100 text-blue-800 hover:bg-blue-200 border border-blue-300'
                                  : 'bg-purple-100 text-purple-800 hover:bg-purple-200 border border-purple-300'
                            }`}
                            title="Click to Switch Payment Mode (Cash ⇄ UPI)"
                          >
                            {inv.payment_mode === 'CASH' && <Banknote className="w-3 h-3" />}
                            {inv.payment_mode === 'UPI' && <Smartphone className="w-3 h-3" />}
                            {inv.payment_mode === 'CARD' && <CreditCard className="w-3 h-3" />}
                            <span>{inv.payment_mode}</span>
                            <span className="text-[9px] text-slate-400 ml-0.5">⇄</span>
                          </button>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-3 px-3 text-center">
                        {inv.is_cancelled ? (
                          <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold">
                            CANCELLED
                          </span>
                        ) : inv.due_amount > 0 ? (
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                            KHATA DUE: {formatINR(inv.due_amount)}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 text-[10px] font-bold">
                            PAID
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center space-x-1">
                          <button
                            onClick={() => handleViewReceipt(inv)}
                            className="p-1.5 text-slate-400 hover:text-pink-600 hover:bg-pink-50 rounded-lg transition-colors"
                            title="View Bill, Reprint & Sold Item Cards"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {!inv.is_cancelled && (
                            <button
                              onClick={() => openAdjustSettlementModal(inv)}
                              className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                              title="Post-Bill Bargain / Adjust Settled ₹"
                            >
                              <BadgePercent className="w-4 h-4" />
                            </button>
                          )}

                          {isOwner() && !inv.is_cancelled && (
                            <button
                              onClick={() => handleCancelBill(inv)}
                              className="p-1.5 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                              title="Cancel Bill & Restock Products"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2-Column Bill View, Thermal Reprint & Sold Item Product ID Lookup Modal */}
      {selectedInvoice && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none"
          onClick={() => setSelectedInvoice(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-5xl overflow-hidden flex flex-col max-h-[92vh] animate-in fade-in zoom-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-800/60">
              <div>
                <h3 className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-pink-500" />
                  <span>Bill Details: {selectedInvoice.bill_number}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300">
                    {selectedInvoice.payment_mode}
                  </span>
                </h3>
                <p className="text-[11px] text-slate-500 font-mono">
                  {formatISTDate(selectedInvoice.created_at)} • {selectedInvoice.customer_name || 'Walk-in Customer'}
                  {selectedInvoice.customer_phone ? ` (${selectedInvoice.customer_phone})` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!selectedInvoice.is_cancelled && (
                  <button
                    type="button"
                    onClick={() => openAdjustSettlementModal(selectedInvoice)}
                    className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <BadgePercent className="w-3.5 h-3.5" />
                    <span>Bargain / Settle ₹</span>
                  </button>
                )}
                <button
                  onClick={() => setSelectedInvoice(null)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 dark:hover:bg-slate-800"
                  title="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* 2-Column Body */}
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
              {/* Left Column: Thermal Receipt Preview */}
              <div className="lg:col-span-6 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col min-h-0 bg-slate-100 dark:bg-slate-950">
                {isReceiptLoading && !receiptData ? (
                  <div className="flex-1 flex flex-col items-center justify-center p-8 text-slate-400 gap-2">
                    <Loader2 className="w-6 h-6 animate-spin text-pink-500" />
                    <span className="text-xs font-semibold">Loading thermal receipt...</span>
                  </div>
                ) : receiptData ? (
                  <ThermalReceiptView
                    receiptData={receiptData}
                    embedded={true}
                    disableHotkeys={Boolean(inspectingProduct || adjustingInvoice)}
                    onClose={() => setSelectedInvoice(null)}
                  />
                ) : null}
              </div>

              {/* Right Column: Sold Items & Lost-Tag Product ID Lookup */}
              <div className="lg:col-span-6 flex flex-col min-h-0 bg-white dark:bg-slate-900">
                <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-900">
                  <div>
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-pink-600" />
                      <span>Sold Items Breakdown ({receiptItems.length})</span>
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Lost barcode tag? Copy original barcode or open live Product ID Card for returns/exchanges.
                    </p>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Net Billed</div>
                    <div className="text-sm font-black font-mono text-pink-600 dark:text-pink-400">
                      {formatINR(selectedInvoice.grand_total)}
                    </div>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                  {receiptItems.map((item: any, idx: number) => {
                    const rowKey = `${idx}-${item.barcode || item.item_name}`;
                    const hasInventoryLink = !item.is_unlisted && Boolean(item.product_id || item.barcode);
                    return (
                      <div
                        key={rowKey}
                        className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 hover:border-pink-300 dark:hover:border-pink-800 transition-colors space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-slate-900 dark:text-white leading-snug">
                              {formatBillItemName(item.item_name)}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] font-mono">
                              {item.size && (
                                <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 font-bold">
                                  Sz: {item.size}
                                </span>
                              )}
                              {item.color && (
                                <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 font-bold">
                                  Col: {item.color}
                                </span>
                              )}
                              {item.is_unlisted && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-bold">
                                  CUSTOM ITEM
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="text-xs font-black font-mono text-slate-900 dark:text-white">
                              {formatINR(item.total_price)}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              {item.quantity} × {formatINR(item.unit_price)}
                              {Number(item.discount_amount || 0) > 0 ? ` (−${formatINR(item.discount_amount)})` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-700/70">
                          {item.barcode ? (
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[10px] text-slate-400 font-bold">Barcode:</span>
                              <span className="font-mono text-[11px] font-bold text-slate-700 dark:text-slate-200 select-text truncate">
                                {item.barcode}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyItemBarcode(item.barcode)}
                                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-400 hover:text-pink-600 transition-colors cursor-pointer"
                                title="Copy Barcode"
                              >
                                {copiedBarcode === item.barcode ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400 italic">No barcode stored</span>
                          )}

                          {hasInventoryLink && (
                            <button
                              type="button"
                              disabled={loadingProductKey === rowKey}
                              onClick={() => handleInspectSoldItem(item, rowKey)}
                              className="px-2.5 py-1 rounded-lg bg-pink-50 hover:bg-pink-100 dark:bg-pink-950/50 dark:hover:bg-pink-900 text-pink-700 dark:text-pink-300 border border-pink-200 dark:border-pink-800 text-[10.5px] font-bold flex items-center gap-1 transition-colors shrink-0 cursor-pointer"
                            >
                              {loadingProductKey === rowKey ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <ExternalLink className="w-3 h-3" />
                              )}
                              <span>View Product Card</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Returned Items section if exchange bill */}
                  {receiptData?.is_exchange && receiptData?.returned_items?.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <div className="text-[10px] font-black uppercase tracking-wider text-purple-600 dark:text-purple-400">
                        Returned Items Credited on Exchange ({receiptData.returned_items.length})
                      </div>
                      {receiptData.returned_items.map((r: any, idx: number) => (
                        <div
                          key={`ret-card-${idx}`}
                          className="p-2.5 rounded-xl border border-purple-200 dark:border-purple-900 bg-purple-50/50 dark:bg-purple-950/30 flex items-center justify-between text-xs"
                        >
                          <div>
                            <div className="font-bold text-slate-800 dark:text-white">
                              {formatBillItemName(r.item_name)}
                            </div>
                            <div className="text-[10px] font-mono text-slate-500">
                              {r.size ? `Sz: ${r.size} ` : ''}{r.color ? `• ${r.color} ` : ''}{r.barcode ? `• ${r.barcode}` : ''}
                            </div>
                          </div>
                          <div className="font-mono font-black text-purple-700 dark:text-purple-300">
                            -{formatINR((r.gross_unit_price || r.refund_price || 0) * (r.quantity || 1))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {selectedInvoice.notes && (
                    <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/50 space-y-1.5">
                      <div className="text-[10px] font-black uppercase tracking-wider text-amber-800 dark:text-amber-300">
                        Bill Adjustment & Audit History
                      </div>
                      <div className="space-y-1">
                        {selectedInvoice.notes
                          .replace(/\?(\d)/g, '₹$1')
                          .split(/(?=\[)/)
                          .map((part) => part.trim())
                          .filter(Boolean)
                          .map((entry, idx) => (
                            <div
                              key={idx}
                              className="text-[11px] font-mono text-slate-700 dark:text-slate-200 bg-white/80 dark:bg-slate-900/60 px-2.5 py-1 rounded-lg border border-amber-200/60 dark:border-amber-900/40"
                            >
                              {entry.replace(/^\[|\]$/g, '')}
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Post-Bill Bargain, Short Settlement & Customer Details Modal */}
      {adjustingInvoice && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center z-[55] p-4 select-none"
          onClick={() => setAdjustingInvoice(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-indigo-50/70 dark:bg-indigo-950/40">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
                  <BadgePercent className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                    Adjust Bill & Customer Details
                  </h3>
                  <p className="text-[11px] text-slate-500 font-mono">
                    {adjustingInvoice.bill_number} • Printed Total: {formatINR(adjustingInvoice.grand_total)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdjustingInvoice(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-white/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSettlementAdjustment} className="p-6 space-y-4">
              {/* Customer Details Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                    Customer Name
                  </label>
                  <input
                    type="text"
                    value={adjustCustomerName}
                    onChange={(e) => setAdjustCustomerName(e.target.value)}
                    placeholder="Walk-in / Customer Name"
                    className="w-full h-10 px-3 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 focus:outline-none text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                    Mobile Number
                  </label>
                  <input
                    type="tel"
                    maxLength={15}
                    value={adjustCustomerPhone}
                    onChange={(e) => setAdjustCustomerPhone(e.target.value.replace(/[^\d+\-\s]/g, ''))}
                    placeholder="10-digit mobile number"
                    className="w-full h-10 px-3 text-xs font-mono font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 focus:outline-none text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Settlement Amount Row */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold">Current Bill Total</span>
                  <span className="font-mono font-black text-sm text-slate-900 dark:text-white">
                    {formatINR(adjustingInvoice.grand_total)}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                    Actual Amount Received (₹) *
                  </label>
                  <div className="relative">
                    <IndianRupee className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                    <input
                      type="number"
                      autoFocus
                      min="0"
                      max={adjustingInvoice.grand_total}
                      step="any"
                      value={settledInput}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => setSettledInput(e.target.value)}
                      className="w-full h-10 pl-9 pr-3 text-base font-black font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none text-slate-900 dark:text-white"
                      required
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 5, 10, 20, 50].map((cut) => {
                    const targetVal = Math.max(0, Math.round((adjustingInvoice.grand_total - cut) * 100) / 100);
                    return (
                      <button
                        key={cut}
                        type="button"
                        onClick={() => setSettledInput(String(targetVal))}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-50 dark:bg-slate-900 dark:hover:bg-indigo-900/50 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-[10.5px] font-mono font-bold transition-colors cursor-pointer"
                      >
                        -₹{cut} ({formatINR(targetVal)})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Payment Mode & Concession Aligned 2-Col Grid */}
              <div className="grid grid-cols-2 gap-3 items-stretch">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                    Payment Mode
                  </label>
                  <select
                    value={adjustMode}
                    onChange={(e) => setAdjustMode(e.target.value as PaymentMode)}
                    className="w-full h-11 px-3 text-xs font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:border-indigo-500 text-slate-800 dark:text-white"
                  >
                    <option value="CASH">CASH</option>
                    <option value="UPI">UPI</option>
                    <option value="CARD">CARD</option>
                    <option value="SPLIT">SPLIT</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                    Concession Applied
                  </label>
                  <div className="w-full h-11 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Discount</span>
                    <span className="text-sm font-black font-mono text-emerald-700 dark:text-emerald-300">
                      -{formatINR(concessionAmount)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Reason / Note */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                  Reason / Remark (Optional)
                </label>
                <input
                  type="text"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="e.g. Customer paid ₹100 on ₹110 bill"
                  className="w-full h-10 px-3 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 focus:outline-none text-slate-900 dark:text-white"
                />
              </div>

              {/* Footer */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                <p className="text-[10.5px] text-slate-400 leading-snug">
                  Syncs Net Revenue, Cash/UPI drawer & Customer ledger automatically.
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAdjustingInvoice(null)}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isAdjustSaving}
                    className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold shadow-md flex items-center gap-1.5 cursor-pointer transition-all active:scale-95"
                  >
                    {isAdjustSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Save Changes</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Linked Product ID Card Modal from View Bill */}
      <ProductIdCardModal
        isOpen={!!inspectingProduct}
        product={inspectingProduct}
        soldContext={inspectingSoldContext}
        onClose={() => {
          setInspectingProduct(null);
          setInspectingSoldContext(null);
        }}
      />
    </div>
  );
};
