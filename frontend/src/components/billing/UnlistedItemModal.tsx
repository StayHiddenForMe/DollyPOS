import React, { useState, useEffect, useRef } from 'react';
import { useBillingStore } from '../../store/billingStore';
import { Plus, X } from 'lucide-react';

interface UnlistedItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialName?: string;
  initialQuantity?: number;
}

export const UnlistedItemModal: React.FC<UnlistedItemModalProps> = ({
  isOpen,
  onClose,
  initialName = '',
  initialQuantity = 1
}) => {
  const [name, setName] = useState('');
  const [price, setPrice] = useState<string>('');
  const [costPrice, setCostPrice] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(1);
  const { addUnlistedItem } = useBillingStore();

  const nameInputRef = useRef<HTMLInputElement>(null);
  const priceInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      const cleanInit = (initialName || '').trim();
      setName(cleanInit);
      setPrice('');
      setCostPrice('');
      setQuantity(initialQuantity && initialQuantity >= 1 ? initialQuantity : 1);

      setTimeout(() => {
        if (cleanInit) {
          priceInputRef.current?.focus();
        } else {
          nameInputRef.current?.focus();
        }
      }, 20);
    }
  }, [isOpen, initialName, initialQuantity]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numPrice = parseFloat(price);
    if (!numPrice || numPrice <= 0) return;
    const parsedCost = parseFloat(costPrice);
    const numCost = Number.isFinite(parsedCost) && parsedCost > 0 ? parsedCost : 0;

    addUnlistedItem(name.trim() || 'Custom Item', numPrice, quantity, numCost);
    onClose();
  };

  if (!isOpen) return null;

  const numSell = parseFloat(price) || 0;
  const numBuy = parseFloat(costPrice) || 0;
  const hasMarginPreview = numSell > 0 && costPrice.trim() !== '';

  return (
    <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md overflow-hidden animate-in fade-in zoom-in duration-150">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="p-1.5 rounded-lg bg-pink-100 dark:bg-pink-950/40 text-pink-600">
              <Plus className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm text-slate-800 dark:text-white">
              Add Unlisted / Custom Item (F3)
            </h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
              Item Name / Description
            </label>
            <input
              ref={nameInputRef}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Balloon Set, Hair Clip, Small Toy"
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:border-pink-500 focus:outline-none text-slate-900 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Selling Price (₹) *
              </label>
              <input
                ref={priceInputRef}
                type="number"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
                className="w-full px-3 py-2 text-base font-bold font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:border-pink-500 focus:outline-none text-slate-900 dark:text-white"
                required
                min="1"
                step="any"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Buying Price (₹)
              </label>
              <input
                type="number"
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                placeholder="Optional"
                className="w-full px-3 py-2 text-base font-bold font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:border-emerald-500 focus:outline-none text-slate-900 dark:text-white"
                min="0"
                step="any"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Quantity
              </label>
              <input
                type="number"
                value={quantity}
                onChange={(e) => setQuantity(parseInt(e.target.value) || 1)}
                className="w-full px-3 py-2 text-base font-bold font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus:border-pink-500 focus:outline-none text-slate-900 dark:text-white"
                min="1"
              />
            </div>
          </div>

          {hasMarginPreview && (
            <div className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold flex items-center justify-between border ${
              numSell - numBuy >= 0
                ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
                : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900'
            }`}>
              <span>Est. Profit ({quantity} pc{quantity > 1 ? 's' : ''}): ₹{((numSell - numBuy) * quantity).toFixed(2)}</span>
              <span className="font-mono font-bold">
                {numSell > 0 ? `${(((numSell - numBuy) / numSell) * 100).toFixed(1)}% margin` : ''}
              </span>
            </div>
          )}

          <div className="pt-3 flex items-center justify-end space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-6 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs shadow-md transition-all active:scale-95"
            >
              Add to Bill (Enter)
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
