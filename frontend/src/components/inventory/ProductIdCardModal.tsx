import React, { useState, useEffect } from 'react';
import {
  X,
  Copy,
  Check,
  Barcode as BarcodeIcon,
  Edit3,
  History,
  Tag,
  Package,
  IndianRupee,
  Zap,
  Layers,
  AlertTriangle,
  Receipt
} from 'lucide-react';
import { Product } from '../../types';
import { formatINR, formatISTDate, formatDisplayName } from '../../utils/formatters';

interface SoldContextInfo {
  billNumber?: string;
  soldUnitPrice: number;
  soldQuantity: number;
  soldDiscount: number;
  soldTotalPrice: number;
}

interface ProductIdCardModalProps {
  isOpen: boolean;
  product: Product | null;
  onClose: () => void;
  soldContext?: SoldContextInfo | null;
  onEdit?: (product: Product) => void;
  onPrintLabel?: (product: Product) => void;
  onViewHistory?: (product: Product) => void;
}

export const ProductIdCardModal: React.FC<ProductIdCardModalProps> = ({
  isOpen,
  product,
  onClose,
  soldContext,
  onEdit,
  onPrintLabel,
  onViewHistory,
}) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [isOpen, onClose]);

  if (!isOpen || !product) return null;

  const landedCost =
    product.average_landed_cost && product.average_landed_cost > 0
      ? product.average_landed_cost
      : (product.purchase_price || 0) + (product.transportation_cost || 0);

  const profitPerUnit = (product.selling_price || 0) - landedCost;
  const effectiveMarginPct =
    product.selling_price > 0
      ? (profitPerUnit / product.selling_price) * 100
      : product.margin_percent || 0;

  const isLowStock = (product.min_stock_alert ?? 3) >= 0 && product.stock_quantity <= (product.min_stock_alert ?? 3);
  const tagList = (product.tags || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const handleCopyBarcode = () => {
    if (!product.barcode) return;
    navigator.clipboard.writeText(product.barcode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center z-[60] p-4 select-none animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top ID Card Header Strip */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-pink-600 via-rose-600 to-amber-500 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center">
              <Tag className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-white/80">
                Dolly POS • Product Identity Card
              </div>
              <div className="text-xs font-mono font-bold text-white/95">
                ID #{product.id} {product.sku ? `• SKU: ${product.sku}` : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!product.is_active ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-950/70 text-rose-200 border border-rose-300/30">
                ARCHIVED
              </span>
            ) : isLowStock ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-950/60 text-amber-200 border border-amber-300/40 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" />
                LOW STOCK
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-950/50 text-emerald-100 border border-emerald-200/30">
                IN STOCK
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
              title="Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Sold Price Context Banner when opened from View Bill */}
          {soldContext && (
            <div className="p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Receipt className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <div className="text-xs">
                  <div className="font-bold text-indigo-900 dark:text-indigo-200">
                    Sold on Bill {soldContext.billNumber || ''}
                  </div>
                  <div className="text-[11px] text-indigo-700 dark:text-indigo-300 font-mono">
                    {soldContext.soldQuantity} pc{soldContext.soldQuantity > 1 ? 's' : ''} × {formatINR(soldContext.soldUnitPrice)}
                    {soldContext.soldDiscount > 0 ? ` (−Disc ${formatINR(soldContext.soldDiscount)})` : ''}
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase font-bold text-indigo-500">Billed Line Total</div>
                <div className="text-sm font-black font-mono text-indigo-700 dark:text-indigo-300">
                  {formatINR(soldContext.soldTotalPrice)}
                </div>
              </div>
            </div>
          )}

          {/* Primary Name & Barcode Badge */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">
                Product Name & Tags
              </div>
              <h2 className="text-lg font-black text-slate-900 dark:text-white leading-snug select-text">
                {formatDisplayName(product.name)}
              </h2>
              {tagList.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {tagList.map((tag, i) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Barcode Bar */}
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
              <div className="flex items-center gap-2 min-w-0">
                <BarcodeIcon className="w-4 h-4 text-pink-600 shrink-0" />
                <div className="min-w-0">
                  <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                    Barcode
                  </div>
                  <div className="font-mono font-black text-sm text-slate-900 dark:text-white select-text truncate">
                    {product.barcode}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopyBarcode}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-pink-50 dark:bg-slate-800 dark:hover:bg-pink-950/40 text-slate-700 dark:text-slate-200 hover:text-pink-600 text-[11px] font-bold flex items-center gap-1 transition-colors shrink-0 cursor-pointer"
                title="Copy Barcode"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>

          {/* 4-Card KPI Grid: Stock, Selling Price, Cost/Margin, GST */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className={`p-3 rounded-2xl border ${
              isLowStock
                ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900'
                : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900'
            }`}>
              <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                <Package className="w-3 h-3" />
                <span>Stock Left</span>
              </div>
              <div className={`text-lg font-black font-mono mt-0.5 ${
                isLowStock ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'
              }`}>
                {product.stock_quantity} <span className="text-[11px] font-bold">pcs</span>
              </div>
              <div className="text-[10px] text-slate-500 font-mono">
                {product.min_stock_alert < 0 ? 'Alerts Off' : `Alert ≤ ${product.min_stock_alert || 0}`}
                {product.damaged_quantity > 0 ? ` • Dmg ${product.damaged_quantity}` : ''}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-pink-50/70 dark:bg-pink-950/30 border border-pink-200 dark:border-pink-900">
              <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
                <IndianRupee className="w-3 h-3" />
                <span>Sell Price</span>
              </div>
              <div className="text-lg font-black font-mono text-pink-700 dark:text-pink-300 mt-0.5">
                {formatINR(product.selling_price)}
              </div>
              <div className="text-[10px] text-slate-500 font-mono">
                {product.mrp && product.mrp > product.selling_price
                  ? `MRP ${formatINR(product.mrp)}`
                  : 'Retail Rate'}
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-bold uppercase text-slate-500">
                Landed Cost
              </div>
              <div className="text-base font-black font-mono text-slate-800 dark:text-slate-100 mt-0.5">
                {formatINR(landedCost)}
              </div>
              <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-bold">
                Margin {effectiveMarginPct.toFixed(1)}%
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div className="text-[10px] font-bold uppercase text-slate-500">
                GST Slab
              </div>
              <div className="text-base font-black font-mono text-slate-800 dark:text-slate-100 mt-0.5">
                {product.gst_percent || 0}%
              </div>
              <div className="text-[10px] text-slate-500 font-mono">
                {product.gst_percent > 0
                  ? `${product.cgst_percent ?? product.gst_percent / 2}% + ${product.sgst_percent ?? product.gst_percent / 2}%`
                  : 'Exempt / 0%'}
              </div>
            </div>
          </div>

          {/* Specifications Grid */}
          <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">Size</div>
              <div className="font-bold text-slate-800 dark:text-white mt-0.5 font-mono">
                {product.size || '-'}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">Color</div>
              <div className="font-bold text-slate-800 dark:text-white mt-0.5">
                {product.color || '-'}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                <Layers className="w-3 h-3" />
                <span>Category</span>
              </div>
              <div className="font-bold text-slate-800 dark:text-white mt-0.5 truncate" title={`${product.category_name || '-'} ${product.subcategory_name ? '/ ' + product.subcategory_name : ''}`}>
                {product.category_name || '-'}
                {product.subcategory_name ? ` / ${product.subcategory_name}` : ''}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">Vendor Code</div>
              <div className="font-bold font-mono text-pink-600 dark:text-pink-400 mt-0.5">
                {product.vendor_code || '-'}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400">Season / Tag</div>
              <div className="font-bold text-slate-800 dark:text-white mt-0.5">
                {product.season || '-'}
              </div>
            </div>

            <div>
              <div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                <Zap className="w-3 h-3 text-amber-500" />
                <span>Speed Dial</span>
              </div>
              <div className="font-bold font-mono text-amber-700 dark:text-amber-300 mt-0.5">
                {product.is_speed_dial && product.speed_dial_code ? `⚡ ${product.speed_dial_code}` : '-'}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono px-1">
            <span>Added: {formatISTDate(product.created_at)}</span>
            <span>Updated: {formatISTDate(product.updated_at)}</span>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {onPrintLabel && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onPrintLabel(product);
                }}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-pink-400 text-slate-700 dark:text-slate-200 hover:text-pink-600 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <BarcodeIcon className="w-3.5 h-3.5" />
                <span>Barcode Label</span>
              </button>
            )}
            {onViewHistory && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onViewHistory(product);
                }}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-400 text-slate-700 dark:text-slate-200 hover:text-blue-600 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                <span>Price History</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {onEdit && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(product);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit Product</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-900 text-xs font-bold transition-all cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
