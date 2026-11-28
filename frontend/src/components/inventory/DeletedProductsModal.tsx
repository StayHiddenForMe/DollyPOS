import React, { useState, useEffect } from 'react';
import { Product } from '../../types';
import api from '../../utils/api';
import { X, Search, RotateCcw, Archive, CheckCircle2, AlertCircle } from 'lucide-react';

interface DeletedProductsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRestoreSuccess?: () => void;
}

export const DeletedProductsModal: React.FC<DeletedProductsModalProps> = ({
  isOpen,
  onClose,
  onRestoreSuccess,
}) => {
  const [deletedProducts, setDeletedProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [search, setSearch] = useState<string>('');
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const fetchDeleted = async () => {
    setLoading(true);
    try {
      const res = await api.get('/inventory/deleted-products');
      setDeletedProducts(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Failed to load deleted products:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchDeleted();
      setSearch('');
      setSuccessBanner(null);
      setErrorBanner(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleRestore = async (p: Product) => {
    if (!confirm(`Are you sure you want to restore "${p.name}" back to active inventory?`)) {
      return;
    }
    setRestoringId(p.id);
    setSuccessBanner(null);
    setErrorBanner(null);
    try {
      await api.put(`/inventory/${p.id}/restore`);
      setSuccessBanner(`✓ Product "${p.name}" has been restored to active inventory.`);
      setDeletedProducts(prev => prev.filter(item => item.id !== p.id));
      if (onRestoreSuccess) {
        onRestoreSuccess();
      }
    } catch (err: any) {
      setErrorBanner(err.response?.data?.detail || 'Failed to restore product.');
    } finally {
      setRestoringId(null);
    }
  };

  const filtered = deletedProducts.filter(p => {
    if (!search.trim()) return true;
    const s = search.toLowerCase().trim();
    return (
      (p.name || '').toLowerCase().includes(s) ||
      (p.barcode || '').toLowerCase().includes(s) ||
      (p.category_name || '').toLowerCase().includes(s) ||
      (p.size || '').toLowerCase().includes(s) ||
      (p.color || '').toLowerCase().includes(s)
    );
  });

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[88vh] animate-in fade-in zoom-in-95 duration-150">
        
        {/* Header */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-slate-900 to-slate-800 text-white flex items-center justify-between border-b border-slate-700">
          <div className="flex items-center space-x-2.5">
            <Archive className="w-5 h-5 text-amber-400" />
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                Deleted Products Archive
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30">
                  {deletedProducts.length} {deletedProducts.length === 1 ? 'item' : 'items'}
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                Products soft-deleted to preserve transaction & accounting history. Click Restore to re-activate.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Notifications */}
        {successBanner && (
          <div className="px-4 py-2 bg-emerald-50 dark:bg-emerald-950/80 border-b border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successBanner}</span>
          </div>
        )}
        {errorBanner && (
          <div className="px-4 py-2 bg-rose-50 dark:bg-rose-950/80 border-b border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300 text-xs font-semibold flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
        )}

        {/* Search Bar */}
        <div className="p-3 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search deleted products by name, barcode, size, color, or category..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:border-amber-500 font-medium text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {/* Table Body */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="py-16 text-center text-xs text-slate-400">Loading deleted products...</div>
          ) : filtered.length === 0 ? (
            <div className="py-16 text-center">
              <Archive className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-700 mb-2" />
              <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">
                {deletedProducts.length === 0 ? 'No deleted products found' : 'No items match your search'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                {deletedProducts.length === 0 ? 'All catalog items are currently active.' : 'Try adjusting your search keywords.'}
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-700 z-10">
                <tr>
                  <th className="py-2 px-3">Product Name</th>
                  <th className="py-2 px-3">Barcode</th>
                  <th className="py-2 px-2 text-center">Size / Color</th>
                  <th className="py-2 px-3">Category</th>
                  <th className="py-2 px-3 text-right">Sell (₹)</th>
                  <th className="py-2 px-2 text-center">Stock</th>
                  <th className="py-2 px-3 text-center w-28">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                {filtered.map(p => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors">
                    <td className="py-2 px-3">
                      <div className="font-bold text-slate-900 dark:text-white">{p.name}</div>
                      {p.sku && <div className="text-[10px] text-slate-400 font-mono">{p.sku}</div>}
                    </td>
                    <td className="py-2 px-3 font-mono font-semibold text-slate-600 dark:text-slate-400">
                      {p.barcode}
                    </td>
                    <td className="py-2 px-2 text-center">
                      <div className="flex items-center justify-center gap-1">
                        {p.size && (
                          <span className="px-1.5 py-0.2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-[10.5px] font-bold">
                            {p.size}
                          </span>
                        )}
                        {p.color && (
                          <span className="px-1.5 py-0.2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded text-[10.5px] text-slate-500">
                            {p.color}
                          </span>
                        )}
                        {!p.size && !p.color && <span className="text-slate-400">-</span>}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-400">
                      {p.category_name || '-'}
                    </td>
                    <td className="py-2 px-3 text-right font-bold text-slate-900 dark:text-white font-mono">
                      ₹{Number(p.selling_price || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2 px-2 text-center font-mono font-bold">
                      {p.stock_quantity ?? 0}
                    </td>
                    <td className="py-2 px-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleRestore(p)}
                        disabled={restoringId === p.id}
                        className="inline-flex items-center justify-center space-x-1 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition disabled:opacity-50 cursor-pointer"
                        title="Restore product back to active catalog"
                      >
                        <RotateCcw className={`w-3 h-3 ${restoringId === p.id ? 'animate-spin' : ''}`} />
                        <span>{restoringId === p.id ? 'Restoring...' : 'Restore'}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-xs text-slate-500">
          <span>
            Showing {filtered.length} of {deletedProducts.length} deleted {deletedProducts.length === 1 ? 'item' : 'items'}
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg font-bold transition cursor-pointer"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
};
