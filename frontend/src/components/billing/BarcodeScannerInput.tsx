import React, { useState, useEffect, useRef } from 'react';
import { useBillingStore } from '../../store/billingStore';
import api from '../../utils/api';
import { Product } from '../../types';
import { Scan, Plus, Sparkles } from 'lucide-react';
import { formatINR, formatDisplayName } from '../../utils/formatters';

interface BarcodeScannerInputProps {
  onOpenUnlistedModal: (initialName?: string, initialQty?: number) => void;
  onOpenSpeedDials: () => void;
}

interface ParsedSearchQuery {
  hasMultiplier: boolean;
  multiplier: number;
  term: string;
  preferSize: string;
  preferPrice: number | null;
}

/**
 * Parses smart billing search modifiers:
 *   - Leading qty multiplier:  "2* dress"    -> multiplier=2, term="dress"
 *   - Price priority (..N):    "dress ..140" -> preferPrice=140, term="dress"
 *   - Size priority (.S):      "dress .s"    -> preferSize="s", term="dress"
 *   - Combined in any order:   "2* dress .s ..140" or "2* dress ..140 .s"
 *   - Safe against dots inside product names (e.g. "Dr. Toy", "A.B. Suit")
 */
function parseSearchQuery(raw: string): ParsedSearchQuery {
  let rest = raw.trimStart();
  let hasMultiplier = false;
  let multiplier = 1;

  const multMatch = rest.match(/^([1-9]\d{0,3})\*(.*)$/);
  if (multMatch) {
    hasMultiplier = true;
    multiplier = Math.min(9999, Math.max(1, parseInt(multMatch[1], 10) || 1));
    rest = multMatch[2];
  }

  let preferPrice: number | null = null;
  let preferSize = '';

  // Parse price modifier (..140 or ..140.50) FIRST so ..140 never triggers .size
  rest = rest.replace(/(?:^|\s)\.\.(\d+(?:\.\d+)?)(?=\s|$)/g, (_, numStr) => {
    const val = parseFloat(numStr);
    if (!Number.isNaN(val) && val >= 0) preferPrice = val;
    return ' ';
  });

  // Parse size modifier (.s, .m, .xl, .0, .18, .2-3y) only when preceded by space/start
  rest = rest.replace(/(?:^|\s)\.([a-zA-Z0-9][a-zA-Z0-9\-/]*)(?=\s|$)/g, (_, sz) => {
    preferSize = sz;
    return ' ';
  });

  // Strip trailing incomplete " ." or " .." while cashier is still typing so dropdown stays steady
  rest = rest.replace(/(?:^|\s)\.\.?$/, ' ');

  return {
    hasMultiplier,
    multiplier,
    term: rest.replace(/\s+/g, ' ').trim(),
    preferSize,
    preferPrice,
  };
}

export const BarcodeScannerInput: React.FC<BarcodeScannerInputProps> = ({
  onOpenUnlistedModal,
  onOpenSpeedDials
}) => {
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
  const { addItem } = useBillingStore();

  useEffect(() => {
    inputRef.current?.focus();
    const focusSearchBar = () => {
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 40);
    };
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    window.addEventListener('dollypos:focus-billing-search', focusSearchBar);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      window.removeEventListener('dollypos:focus-billing-search', focusSearchBar);
    };
  }, []);

  // Auto-scroll the dropdown list to keep the highlighted item visible when using arrow keys
  useEffect(() => {
    if (searchResults.length > 0 && itemRefs.current[selectedIndex]) {
      itemRefs.current[selectedIndex]?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [selectedIndex, searchResults]);

  const parsedQuery = parseSearchQuery(query);

  // Debounced search with Exact-Match + Size/Price Priority Sorting (ultra-fast 60ms debounce)
  useEffect(() => {
    const { term, preferSize, preferPrice } = parseSearchQuery(query);
    if (!term && !preferSize && preferPrice === null) {
      setSearchResults([]);
      setSelectedIndex(0);
      itemRefs.current = [];
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const params = new URLSearchParams();
        if (term) params.set('q', term);
        params.set('limit', '15');
        if (preferSize) params.set('prefer_size', preferSize);
        if (preferPrice !== null) params.set('prefer_price', String(preferPrice));

        const res = await api.get(`/inventory/search?${params.toString()}`);
        const items: Product[] = res.data;

        const cleanTermUpper = term.toUpperCase();
        const szLow = preferSize.toLowerCase();

        // Preserve Exact Speed Dial / Bracketed Code / Barcode at index 0, then honor size & price hints
        items.sort((a, b) => {
          if (cleanTermUpper) {
            const aExact =
              (a.speed_dial_code || '').toUpperCase() === cleanTermUpper ||
              (a.name || '').toUpperCase().includes(`{${cleanTermUpper}}`) ||
              a.barcode === term ||
              (a.extra_barcodes || []).includes(term);
            const bExact =
              (b.speed_dial_code || '').toUpperCase() === cleanTermUpper ||
              (b.name || '').toUpperCase().includes(`{${cleanTermUpper}}`) ||
              b.barcode === term ||
              (b.extra_barcodes || []).includes(term);
            if (aExact && !bExact) return -1;
            if (bExact && !aExact) return 1;
          }

          if (szLow) {
            const rankSize = (p: Product) => {
              const s = (p.size || '').trim().toLowerCase();
              if (!s) return 3;
              if (s === szLow) return 0;
              if (s.startsWith(szLow)) return 1;
              if (s.includes(szLow)) return 2;
              return 3;
            };
            const diff = rankSize(a) - rankSize(b);
            if (diff !== 0) return diff;
          }

          if (preferPrice !== null) {
            const aPrice = Math.abs(Number(a.selling_price || 0) - preferPrice) < 0.01 ? 0 : 1;
            const bPrice = Math.abs(Number(b.selling_price || 0) - preferPrice) < 0.01 ? 0 : 1;
            if (aPrice !== bPrice) return aPrice - bPrice;
          }

          return 0;
        });

        setSearchResults(items);
        setSelectedIndex(0);
        itemRefs.current = [];
      } catch (e) {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 60);

    return () => clearTimeout(timer);
  }, [query]);

  const handleKeyDown = async (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const { multiplier, term, preferSize, preferPrice } = parseSearchQuery(query);
      if (!term && !preferSize && preferPrice === null) return;

      // 1. If dropdown search results exist, STRICTLY pick the currently highlighted item (searchResults[selectedIndex])
      if (searchResults.length > 0 && selectedIndex >= 0 && selectedIndex < searchResults.length) {
        const selected = searchResults[selectedIndex];
        addItem(selected, multiplier);
        setQuery('');
        setSearchResults([]);
        return;
      }

      // 2. Direct exact lookup via backend endpoint (fast scan before debounce returns)
      if (term) {
        try {
          const res = await api.get(`/inventory/barcode/${encodeURIComponent(term)}`);
          if (res.data) {
            addItem(res.data, multiplier);
            setQuery('');
            setSearchResults([]);
            return;
          }
        } catch (err) {
          // Not found by exact barcode/speed dial
        }
      }

      // 3. Not found - open unlisted prompt (clean name without .size / ..price modifiers)
      if (term) {
        setQuery('');
        setSearchResults([]);
        onOpenUnlistedModal(term, multiplier);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (searchResults.length > 0) {
        setSelectedIndex(prev => (prev < searchResults.length - 1 ? prev + 1 : 0));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (searchResults.length > 0) {
        setSelectedIndex(prev => (prev > 0 ? prev - 1 : searchResults.length - 1));
      }
    } else if (e.key === 'Escape') {
      setSearchResults([]);
      setQuery('');
    }
  };

  const handleSelectProduct = (prod: Product) => {
    const { multiplier } = parseSearchQuery(query);
    addItem(prod, multiplier);
    setQuery('');
    setSearchResults([]);
    inputRef.current?.focus();
  };

  return (
    <div className="relative w-full">
      <div className="flex items-center space-x-2">
        {/* Main Barcode & Search Input */}
        <div className="relative flex-1">
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-pink-500">
            <Scan className="w-5 h-5 animate-pulse" />
          </div>

          <input
            ref={inputRef}
            data-shortcut-search="true"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Scan barcode, or type e.g. 2* dress .s ..140 (F1)..."
            className="w-full pl-11 pr-36 py-3 bg-white dark:bg-slate-800 border-2 border-pink-400 focus:border-pink-600 dark:border-pink-500 rounded-xl text-base font-medium shadow-sm focus:outline-none focus:ring-4 focus:ring-pink-500/20 text-slate-900 dark:text-white placeholder-slate-400 transition-all font-mono"
            autoComplete="off"
            spellCheck="false"
          />

          <div className="absolute inset-y-0 right-0 pr-3 flex items-center space-x-1.5 pointer-events-none">
            {parsedQuery.hasMultiplier && (
              <span className="text-[11px] font-black font-mono px-2 py-0.5 rounded-md bg-pink-600 text-white shadow-xs animate-in fade-in duration-100">
                ×{parsedQuery.multiplier} QTY
              </span>
            )}
            {parsedQuery.preferSize && (
              <span className="text-[11px] font-black font-mono px-2 py-0.5 rounded-md bg-blue-600 text-white shadow-xs">
                .{parsedQuery.preferSize.toUpperCase()}
              </span>
            )}
            {parsedQuery.preferPrice !== null && (
              <span className="text-[11px] font-black font-mono px-2 py-0.5 rounded-md bg-emerald-600 text-white shadow-xs">
                ₹{parsedQuery.preferPrice}
              </span>
            )}
            {!parsedQuery.hasMultiplier && !parsedQuery.preferSize && parsedQuery.preferPrice === null && (
              <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-500">
                {isSearching ? 'SEARCHING...' : 'SCANNER READY'}
              </span>
            )}
          </div>
        </div>

        {/* Speed Dials & Unlisted Quick Action Buttons */}
        <button
          type="button"
          tabIndex={-1}
          onClick={onOpenSpeedDials}
          className="px-3.5 py-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-300 font-semibold text-xs flex items-center space-x-1.5 shadow-sm transition-all whitespace-nowrap active:scale-95"
          title="Speed Dials (F2)"
        >
          <Sparkles className="w-4 h-4 text-amber-500" />
          <span>Speed Dials (F2)</span>
        </button>

        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            const { multiplier, term } = parseSearchQuery(query);
            if (query.trim()) {
              setQuery('');
              setSearchResults([]);
            }
            onOpenUnlistedModal(term || undefined, multiplier);
          }}
          className="px-3.5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs flex items-center space-x-1.5 shadow-sm transition-all whitespace-nowrap active:scale-95"
          title="Add Custom Item (F3)"
        >
          <Plus className="w-4 h-4 text-pink-400" />
          <span>Custom (F3)</span>
        </button>
      </div>

      {/* Live Dropdown Search Results */}
      {searchResults.length > 0 && (
        <div className="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xl z-50 max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {searchResults.map((prod, idx) => {
            const isExactSpeedDial = prod.speed_dial_code && parsedQuery.term && prod.speed_dial_code.toUpperCase() === parsedQuery.term.toUpperCase();
            const isSizeMatch =
              parsedQuery.preferSize &&
              (prod.size || '').trim().toLowerCase() === parsedQuery.preferSize.toLowerCase();
            const isPriceMatch =
              parsedQuery.preferPrice !== null &&
              Math.abs(Number(prod.selling_price || 0) - parsedQuery.preferPrice) < 0.01;

            return (
              <div
                key={prod.id}
                ref={(el) => { itemRefs.current[idx] = el; }}
                onClick={() => handleSelectProduct(prod)}
                onMouseEnter={() => setSelectedIndex(idx)}
                className={`p-3 flex items-center justify-between cursor-pointer transition-colors ${
                  idx === selectedIndex
                    ? 'bg-pink-200/90 dark:bg-pink-900/75 border-l-4 border-pink-600'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="flex flex-col">
                  <div className="flex items-center space-x-2 flex-wrap">
                    {isExactSpeedDial && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 text-[10px] font-black font-mono">
                        ⚡ EXACT CODE: {prod.speed_dial_code}
                      </span>
                    )}
                    <span className="font-semibold text-sm text-slate-900 dark:text-white">
                      {formatDisplayName(prod.name)}
                    </span>
                    {prod.size && (
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold font-mono ${
                        isSizeMatch
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                      }`}>
                        Size: {prod.size}
                      </span>
                    )}
                    {prod.color && (
                      <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300 text-[10px] font-bold">
                        {prod.color}
                      </span>
                    )}
                  </div>
                  <div className={`text-xs flex items-center space-x-3 mt-0.5 font-mono ${idx === selectedIndex ? 'text-slate-600 dark:text-slate-300' : 'text-slate-400'}`}>
                    <span>Barcode: {prod.barcode}</span>
                    {prod.speed_dial_code && <span>Shortcode: ⚡{prod.speed_dial_code}</span>}
                    <span>Stock: {prod.stock_quantity} pcs</span>
                  </div>
                </div>

                <div className="text-right">
                  <div className={`font-bold text-base font-mono ${
                    isPriceMatch
                      ? 'text-emerald-700 dark:text-emerald-300 underline decoration-2 underline-offset-2'
                      : 'text-pink-700 dark:text-pink-300'
                  }`}>
                    {formatINR(prod.selling_price)}
                  </div>
                  {prod.mrp > prod.selling_price && (
                    <div className="text-xs text-slate-500 line-through font-mono">
                      MRP {formatINR(prod.mrp)}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
