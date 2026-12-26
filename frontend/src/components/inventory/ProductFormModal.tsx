import React, { useState, useEffect, useRef } from 'react';
import { Product, Category, Vendor } from '../../types';
import api from '../../utils/api';
import { formatDisplayName } from '../../utils/formatters';
import { X, Tag, Check, Truck, Lock, Unlock, Percent, Plus, Minus, Printer, Trash2, Barcode, RefreshCw, Package, Search, Eye, ArrowLeft, Edit3, Sparkles, Maximize2, RotateCcw, AlertTriangle } from 'lucide-react';
import {
  GARMENT_STYLE_OPTIONS,
  parseProductStyleCode,
  parseStyleCodeString,
  toggleStyleCodeValue,
  formatSizeAndColor,
  formatStickerRate,
  printBarcodeStickers,
  PrintStickerItem,
  StartSlot
} from '../../utils/printBarcode';

interface ProductFormModalProps {
  isOpen: boolean;
  product?: Product | null;
  categories: Category[];
  isMinimized?: boolean;
  onMinimizeChange?: (minimized: boolean) => void;
  externalQuickEditProduct?: Product | null;
  onExternalQuickEditHandled?: () => void;
  onClose: () => void;
  onSaveSuccess: () => void;
}

interface FormBarcodeQueueItem {
  uid: string;
  productId?: number;
  name: string;
  barcode: string;
  size?: string;
  color?: string;
  styleCode?: string;
  mrp: number;
  copies: number;
  printed?: boolean;
}

export interface SetVariantRow {
  id: string;
  size: string;
  color: string;
  quantity: number;
  speed_dial_code?: string;
  manualQtyEdited?: boolean;
}

const QUICK_COLORS = ['Red', 'Blue', 'Green', 'Yellow', 'Pink', 'Black', 'White', 'Navy', 'Orange', 'Grey'];

const PRESET_SIZES = [
  '000', '00', '0', '1', '2', '3',
  '12', '14', '16', '18', '20', '22', '24', '26', '28', '30',
  'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL', 'Free Size'
];

const FESTIVAL_PRESETS = [
  'All Season',
  'Summer',
  'Winter',
  'Monsoon / Rainy',
  'Makar Sankranti',
  'Maha Shivratri',
  'Holi',
  'Gudi Padwa',
  'Janmashtami',
  'Chhath Puja',
  'Navratri',
  'Diwali',
  'Christmas',
  'Ekadashi',
  'Custom'
];

const CUSTOM_STYLE_CODES_KEY = 'dollypos_custom_style_codes';
const BARCODE_QUEUE_ENABLED_KEY = 'dollypos_form_barcode_queue_enabled';
const LIVE_INVENTORY_PANEL_KEY = 'dollypos_form_live_inventory_enabled';

const capitalizeFirstWord = (val: string): string => {
  if (!val) return val;
  return val.replace(/^(\s*)([a-z])/, (_, spaces, ch) => `${spaces}${ch.toUpperCase()}`);
};

const LockToggleButton: React.FC<{
  locked: boolean;
  onToggle: () => void;
  title: string;
}> = ({ locked, onToggle, title }) => (
  <button
    type="button"
    tabIndex={-1}
    onClick={onToggle}
    title={`${title} (${locked ? 'Locked — click to unlock' : 'Unlocked — click to lock'})`}
    className={`w-5 h-5 rounded-md flex items-center justify-center border transition-colors shrink-0 ${
      locked
        ? 'border-rose-300 dark:border-rose-800 bg-rose-50 text-rose-600 dark:bg-rose-950/80 dark:text-rose-400 hover:bg-rose-100'
        : 'border-slate-200 dark:border-slate-700 bg-white text-slate-400 dark:bg-slate-800 dark:text-slate-400 hover:text-emerald-600 hover:border-emerald-300'
    }`}
  >
    {locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
  </button>
);

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  isOpen,
  product,
  categories,
  isMinimized = false,
  onMinimizeChange,
  externalQuickEditProduct,
  onExternalQuickEditHandled,
  onClose,
  onSaveSuccess
}) => {
  const nameInputRef = useRef<HTMLInputElement>(null);

  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [lockedVendorCode, setLockedVendorCode] = useState<string>('');
  const [isVendorLocked, setIsVendorLocked] = useState<boolean>(true);

  // Category & Subcategory Lock
  const [lockedCategoryId, setLockedCategoryId] = useState<number | undefined>(undefined);
  const [lockedSubcategoryId, setLockedSubcategoryId] = useState<number | undefined>(undefined);
  const [isCategoryLocked, setIsCategoryLocked] = useState<boolean>(true);

  // Low Stock Alert Lock (kept until modal is closed)
  const [lockedMinStockAlert, setLockedMinStockAlert] = useState<number>(3);
  const [isMinStockLocked, setIsMinStockLocked] = useState<boolean>(true);

  // Short Code Lock (kept until modal is closed)
  const [lockedStyleCode, setLockedStyleCode] = useState<string>('');
  const [isStyleCodeLocked, setIsStyleCodeLocked] = useState<boolean>(true);

  // Transportation / Extra Cost Lock (kept until modal is closed)
  const [lockedTransportationCost, setLockedTransportationCost] = useState<number>(0);
  const [isTransportationLocked, setIsTransportationLocked] = useState<boolean>(true);

  // Sizes Lock (kept until modal is closed)
  const [lockedSizes, setLockedSizes] = useState<string[]>([]);
  const [isSizeLocked, setIsSizeLocked] = useState<boolean>(false);

  // Season Lock (kept until modal is closed)
  const [lockedSeason, setLockedSeason] = useState<string>('All Season');
  const [lockedCustomSeason, setLockedCustomSeason] = useState<string>('');
  const [isSeasonLocked, setIsSeasonLocked] = useState<boolean>(true);
  const [isBulkLotMode, setIsBulkLotMode] = useState<boolean>(false);
  const [bulkTotalCost, setBulkTotalCost] = useState<number>(0);
  const [bulkTotalTransport, setBulkTotalTransport] = useState<number>(0);

  // Multi-Barcode (Alias Barcodes) state
  const [showMultiBarcodePanel, setShowMultiBarcodePanel] = useState<boolean>(false);
  const [extraBarcodes, setExtraBarcodes] = useState<string[]>([]);
  const [multiBarcodeInput, setMultiBarcodeInput] = useState<string>('');
  const [multiScanMode, setMultiScanMode] = useState<'COUNT' | 'COLLECT_ONLY'>('COUNT');
  const [multiScanCount, setMultiScanCount] = useState<number>(0);
  const [multiScanAddedCounts, setMultiScanAddedCounts] = useState<Record<string, number>>({});
  const multiScanFreshStartRef = useRef<boolean>(true);
  const [multiBarcodeConflicts, setMultiBarcodeConflicts] = useState<Record<string, string>>({});
  const [multiBarcodeStatus, setMultiBarcodeStatus] = useState<string | null>(null);
  const multiBarcodeInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState({
    name: '',
    barcode: '',
    sku: '',
    purchase_price: 0,
    transportation_cost: 0,
    selling_price: 0,
    mrp: 0,
    stock_quantity: 1,
    category_id: undefined as number | undefined,
    subcategory_id: undefined as number | undefined,
    color: '',
    is_speed_dial: false,
    speed_dial_code: '',
    speed_dial_color: '#EC4899',
    min_stock_alert: 3,
    vendor_code: '',
    season: 'All Season',
    custom_season: '',
    fabric: '',
    brand: '',
    gender: 'Unisex',
    age_group: '',
    gst_percent: 0,
    cgst_percent: 0,
    sgst_percent: 0,
    margin_percent: 0,
    price_change_reason: 'Price Update'
  });

  const [selectedSizes, setSelectedSizes] = useState<string[]>([]);
  const [setVariants, setSetVariants] = useState<SetVariantRow[]>([]);
  const [variantSpeedDialErrors, setVariantSpeedDialErrors] = useState<Record<string, string>>({});
  const variantSpeedDialTimersRef = useRef<Record<string, any>>({});
  const variantSpeedDialInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [customSize, setCustomSize] = useState('');
  const [customStyleInput, setCustomStyleInput] = useState('');
  const [customStyleCodes, setCustomStyleCodes] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_STYLE_CODES_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Right-side Barcode Print Queue state
  const [isBarcodeQueueEnabled, setIsBarcodeQueueEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(BARCODE_QUEUE_ENABLED_KEY);
      return saved !== null ? JSON.parse(saved) : true;
    } catch {
      return true;
    }
  });
  const [barcodeQueue, setBarcodeQueue] = useState<FormBarcodeQueueItem[]>([]);
  const [startSlot, setStartSlot] = useState<StartSlot>('left');
  const queueListRef = useRef<HTMLDivElement>(null);

  // Left-side Live Inventory Panel & Quick Restock / Update Mode states
  const [showLiveInventory, setShowLiveInventory] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(LIVE_INVENTORY_PANEL_KEY);
      return saved !== null ? JSON.parse(saved) : true;
    } catch {
      return true;
    }
  });
  const [liveInventorySearch, setLiveInventorySearch] = useState('');
  const [liveInventoryCategoryId, setLiveInventoryCategoryId] = useState<number | undefined>(undefined);
  const [liveInventoryItems, setLiveInventoryItems] = useState<Product[]>([]);
  const [liveInventoryTotal, setLiveInventoryTotal] = useState(0);
  const [liveInventoryLoading, setLiveInventoryLoading] = useState(false);
  const [liveInventoryRefreshTick, setLiveInventoryRefreshTick] = useState(0);
  const [sessionHighlightedIds, setSessionHighlightedIds] = useState<number[]>([]);
  const [addedBarcodeToastId, setAddedBarcodeToastId] = useState<number | null>(null);

  // Live auto-similar match while typing Product Name
  const [similarProducts, setSimilarProducts] = useState<Product[]>([]);
  const [similarLoading, setSimilarLoading] = useState(false);

  // Quick Update / Restock Existing Product inside an active Add session
  const [quickEditProduct, setQuickEditProduct] = useState<Product | null>(null);
  const [restockAddQty, setRestockAddQty] = useState<number>(0);
  const [queueRestockStickers, setQueueRestockStickers] = useState<boolean>(true);
  const [priceChangeStrategy, setPriceChangeStrategy] = useState<'NEW_BATCH' | 'UPDATE_EXISTING'>('NEW_BATCH');
  const [queueExistingRetagStickers, setQueueExistingRetagStickers] = useState<boolean>(true);
  const [muteOldBatchOnNew, setMuteOldBatchOnNew] = useState<boolean>(true);
  const savedAddDraftRef = useRef<{
    formData: typeof formData;
    selectedSizes: string[];
    setVariants: SetVariantRow[];
    isBulkLotMode: boolean;
    bulkTotalCost: number;
    bulkTotalTransport: number;
  } | null>(null);
  const restockQtyInputRef = useRef<HTMLInputElement>(null);

  const activeEditProduct = product || quickEditProduct || null;

  const effectiveLotQty = quickEditProduct
    ? (Math.max(0, Math.floor(restockAddQty || 0)) > 0
        ? Math.max(1, Math.floor(restockAddQty || 0))
        : Math.max(1, formData.stock_quantity || 1))
    : (!activeEditProduct && setVariants.length > 1
        ? setVariants.reduce((sum, v) => sum + Math.max(1, v.quantity || 1), 0)
        : Math.max(1, formData.stock_quantity || 1));

  const computeLotUnitValues = (totalCost: number, totalTransport: number, qty: number, selling: number) => {
    const safeQty = Math.max(1, qty || 1);
    const unitPurchase = Math.round(((totalCost || 0) / safeQty) * 100) / 100;
    const unitTransport = Math.round(((totalTransport || 0) / safeQty) * 100) / 100;
    const effectiveCost = unitPurchase + unitTransport;
    const margin = effectiveCost > 0 && selling > 0
      ? Math.round(((selling - effectiveCost) / effectiveCost) * 10000) / 100
      : 0;
    return { unitPurchase, unitTransport, effectiveCost, margin };
  };

  const lotPreviewValues = computeLotUnitValues(
    bulkTotalCost,
    bulkTotalTransport,
    effectiveLotQty,
    formData.selling_price
  );

  useEffect(() => {
    if (!isBulkLotMode) return;
    setFormData(prev => {
      if (
        prev.purchase_price === lotPreviewValues.unitPurchase &&
        prev.transportation_cost === lotPreviewValues.unitTransport &&
        prev.margin_percent === lotPreviewValues.margin
      ) {
        return prev;
      }
      return {
        ...prev,
        purchase_price: lotPreviewValues.unitPurchase,
        transportation_cost: lotPreviewValues.unitTransport,
        margin_percent: lotPreviewValues.margin
      };
    });
  }, [isBulkLotMode, lotPreviewValues.unitPurchase, lotPreviewValues.unitTransport, lotPreviewValues.margin]);

  const handleToggleBulkLotMode = () => {
    if (!isBulkLotMode) {
      const seededCost = formData.purchase_price > 0
        ? Math.round(formData.purchase_price * effectiveLotQty * 100) / 100
        : 0;
      const seededTransport = formData.transportation_cost > 0
        ? Math.round(formData.transportation_cost * effectiveLotQty * 100) / 100
        : 0;
      setBulkTotalCost(seededCost);
      setBulkTotalTransport(seededTransport);
      setIsBulkLotMode(true);
    } else {
      setIsBulkLotMode(false);
    }
  };

  useEffect(() => {
    if (queueListRef.current) {
      queueListRef.current.scrollTop = queueListRef.current.scrollHeight;
    }
  }, [barcodeQueue.length]);

  // Auto-dismiss notification banner after 3 seconds
  useEffect(() => {
    if (!successBanner) return;
    const timer = setTimeout(() => setSuccessBanner(null), 3000);
    return () => clearTimeout(timer);
  }, [successBanner]);

  const toggleBarcodeQueueEnabled = () => {
    const next = !isBarcodeQueueEnabled;
    setIsBarcodeQueueEnabled(next);
    try {
      localStorage.setItem(BARCODE_QUEUE_ENABLED_KEY, JSON.stringify(next));
    } catch {}
  };

  const updateQueueItemCopies = (uid: string, deltaOrVal: number, isAbsolute = false) => {
    setBarcodeQueue(prev =>
      prev.map(item => {
        if (item.uid !== uid) return item;
        const nextCopies = isAbsolute ? Math.max(1, deltaOrVal) : Math.max(1, item.copies + deltaOrVal);
        return { ...item, copies: nextCopies, printed: false };
      })
    );
  };

  const clearPrintedQueueItems = () => {
    setBarcodeQueue(prev => prev.filter(item => !item.printed));
  };

  const checkSingleExtraBarcodeBg = async (code: string) => {
    const clean = code.trim();
    if (!clean) return;
    try {
      const excl = activeEditProduct?.id ? `?exclude_product_id=${activeEditProduct.id}` : '';
      const res = await api.get(`/inventory/check-barcode/${encodeURIComponent(clean)}${excl}`);
      if (res.data && res.data.available === false) {
        setMultiBarcodeConflicts(prev => ({ ...prev, [clean]: `Used by: ${res.data.conflict_name} (₹${Math.round(res.data.conflict_price || 0)})` }));
      } else {
        setMultiBarcodeConflicts(prev => {
          if (!prev[clean]) return prev;
          const next = { ...prev };
          delete next[clean];
          return next;
        });
      }
    } catch {}
  };

  const checkExtraBarcodesBatch = async (codes: string[]) => {
    const uniq = Array.from(new Set(codes.map(c => c.trim()).filter(Boolean)));
    if (uniq.length === 0) return {};
    try {
      const res = await api.post('/inventory/check-barcodes-batch', {
        barcodes: uniq,
        exclude_product_id: activeEditProduct?.id ?? null
      });
      const serverConflicts: Record<string, any> = res.data?.conflicts || {};
      const mapped: Record<string, string> = {};
      Object.entries(serverConflicts).forEach(([bc, info]: [string, any]) => {
        mapped[bc] = `Used by: ${info.name} (₹${Math.round(info.selling_price || 0)})`;
      });
      setMultiBarcodeConflicts(prev => {
        const next: Record<string, string> = {};
        Object.entries(mapped).forEach(([k, v]) => {
          if (codes.includes(k)) next[k] = v;
        });
        return next;
      });
      return mapped;
    } catch {
      return {};
    }
  };

  const handleMultiBarcodeScan = (rawVal: string) => {
    const clean = rawVal.trim();
    if (!clean) return;
    setMultiBarcodeInput('');

    const primaryClean = formData.barcode.trim();
    const isSameAsPrimary = clean === primaryClean;
    const isAlreadyInExtras = extraBarcodes.includes(clean);

    const currentLiveQty = quickEditProduct
      ? Math.max(0, Math.floor(restockAddQty || 0))
      : (multiScanFreshStartRef.current && extraBarcodes.length === 0 && (formData.stock_quantity || 1) === 1 ? 0 : Math.max(0, formData.stock_quantity || 0));

    if (isSameAsPrimary || isAlreadyInExtras) {
      if (multiScanMode === 'COUNT') {
        multiScanFreshStartRef.current = false;
        const nextCnt = currentLiveQty + 1;
        setMultiScanCount(nextCnt);
        setMultiScanAddedCounts(prev => ({ ...prev, [clean]: (prev[clean] || 0) + 1 }));
        if (quickEditProduct) {
          setRestockAddQty(nextCnt);
        } else {
          handleUpperStockQtyChange(nextCnt);
        }
        setMultiBarcodeStatus(`Duplicate barcode skipped • Qty: ${nextCnt}`);
      } else {
        setMultiBarcodeStatus(`Already added: ${clean} (ignored)`);
      }
      return;
    }

    // Instant 0ms local add
    setExtraBarcodes(prev => [...prev, clean]);
    if (multiScanMode === 'COUNT') {
      multiScanFreshStartRef.current = false;
      const nextCnt = currentLiveQty + 1;
      setMultiScanCount(nextCnt);
      setMultiScanAddedCounts(prev => ({ ...prev, [clean]: (prev[clean] || 0) + 1 }));
      if (quickEditProduct) {
        setRestockAddQty(nextCnt);
      } else {
        handleUpperStockQtyChange(nextCnt);
      }
      setMultiBarcodeStatus(`Added barcode (${clean}) • Qty: ${nextCnt}`);
    } else {
      setMultiBarcodeStatus(`Added new barcode: ${clean}`);
    }
    // Non-blocking background B-Tree uniqueness check (<1ms server lookup)
    checkSingleExtraBarcodeBg(clean);
  };

  const handleRemoveExtraBarcode = (code: string) => {
    setExtraBarcodes(prev => prev.filter(c => c !== code));
    const addedByThis = multiScanAddedCounts[code] || 0;
    if (addedByThis > 0) {
      if (quickEditProduct) {
        const nextQty = Math.max(0, Math.floor(restockAddQty || 0) - addedByThis);
        setRestockAddQty(nextQty);
        setMultiScanCount(nextQty);
      } else {
        const rawNext = Math.max(0, (formData.stock_quantity || 0) - addedByThis);
        const nextQty = Math.max(1, rawNext);
        handleUpperStockQtyChange(nextQty);
        setMultiScanCount(rawNext);
        if (rawNext === 0) multiScanFreshStartRef.current = true;
      }
      setMultiScanAddedCounts(prev => {
        const next = { ...prev };
        delete next[code];
        return next;
      });
      setMultiBarcodeStatus(`Removed ${code} • Qty reduced by -${addedByThis}`);
    }
    setMultiBarcodeConflicts(prev => {
      if (!prev[code]) return prev;
      const next = { ...prev };
      delete next[code];
      return next;
    });
  };

  const removeQueueItem = (uid: string) => {
    setBarcodeQueue(prev => prev.filter(item => item.uid !== uid));
  };

  const handleAddExistingToBarcodeQueue = (target: Product) => {
    setBarcodeQueue(prev => {
      const existingIdx = prev.findIndex(
        q => (q.productId && q.productId === target.id) || q.barcode === target.barcode
      );
      if (existingIdx >= 0) {
        return prev.map((q, idx) => idx === existingIdx ? { ...q, copies: q.copies + 1 } : q);
      }
      return [
        ...prev,
        {
          uid: `${target.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          productId: target.id,
          name: target.name,
          barcode: target.barcode,
          size: target.size || undefined,
          color: target.color || undefined,
          styleCode: target.fabric || undefined,
          mrp: target.mrp || target.selling_price || 0,
          copies: 1
        }
      ];
    });
    setAddedBarcodeToastId(target.id);
    setTimeout(() => {
      setAddedBarcodeToastId(curr => (curr === target.id ? null : curr));
    }, 1000);
  };

  const handlePrintQueuedBarcodes = () => {
    if (barcodeQueue.length === 0) return;
    const stickerItems: PrintStickerItem[] = [];
    barcodeQueue.forEach(q => {
      for (let i = 0; i < q.copies; i++) {
        stickerItems.push({
          productName: q.name,
          styleCode: q.styleCode || undefined,
          size: q.size || undefined,
          color: q.color || undefined,
          barcode: q.barcode,
          mrp: q.mrp,
          barcodeImage: ''
        });
      }
    });
    printBarcodeStickers(stickerItems, '2UP_50x25', startSlot);
    setBarcodeQueue(prev => prev.map(item => ({ ...item, printed: true })));
  };

  const toggleLiveInventory = () => {
    const next = !showLiveInventory;
    setShowLiveInventory(next);
    try {
      localStorage.setItem(LIVE_INVENTORY_PANEL_KEY, JSON.stringify(next));
    } catch {}
  };

  // Close on Escape Key (only when visible / not minimized; if quick-editing, back to Add mode first)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !isMinimized) {
        e.preventDefault();
        if (quickEditProduct) {
          handleCancelQuickEdit();
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isMinimized, quickEditProduct, onClose]);

  // Fetch Live Inventory list inside modal
  useEffect(() => {
    if (!isOpen || product || !showLiveInventory) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLiveInventoryLoading(true);
      try {
        let url = `/inventory?page=1&page_size=40&sort_by=id&sort_order=desc`;
        if (liveInventorySearch.trim()) {
          url += `&search=${encodeURIComponent(liveInventorySearch.trim())}`;
        }
        if (liveInventoryCategoryId) {
          url += `&category_id=${liveInventoryCategoryId}`;
        }
        const res = await api.get(url);
        if (!cancelled && res.data) {
          setLiveInventoryItems(res.data.items || []);
          setLiveInventoryTotal(res.data.total || 0);
        }
      } catch (err) {
        console.error('Live inventory lookup failed:', err);
      } finally {
        if (!cancelled) setLiveInventoryLoading(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, product, showLiveInventory, liveInventorySearch, liveInventoryCategoryId, liveInventoryRefreshTick]);

  // Auto-check similar products by Name + Purchase/Selling Price in Add mode
  useEffect(() => {
    if (!isOpen || activeEditProduct || isMinimized) {
      setSimilarProducts([]);
      return;
    }
    const q = formData.name.trim();
    const hasName = q.length >= 2;
    const hasSell = (formData.selling_price || 0) > 0;
    const hasBuy = (formData.purchase_price || 0) > 0;
    if (!hasName && !hasSell && !hasBuy) {
      setSimilarProducts([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSimilarLoading(true);
      try {
        const params = new URLSearchParams();
        if (hasName) params.set('q', q);
        if (hasBuy) params.set('purchase_price', String(formData.purchase_price));
        if (hasSell) params.set('selling_price', String(formData.selling_price));
        if (formData.category_id) params.set('category_id', String(formData.category_id));
        params.set('limit', '8');
        const res = await api.get(`/inventory/similar?${params.toString()}`);
        if (!cancelled) {
          setSimilarProducts(Array.isArray(res.data) ? res.data : []);
        }
      } catch {
        if (!cancelled) setSimilarProducts([]);
      } finally {
        if (!cancelled) setSimilarLoading(false);
      }
    }, 240);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [formData.name, formData.purchase_price, formData.selling_price, formData.category_id, isOpen, activeEditProduct, isMinimized]);

  useEffect(() => {
    fetchVendors();
  }, []);

  const fetchVendors = async () => {
    try {
      const res = await api.get('/vendors');
      setVendors(res.data);
    } catch (e) {
      console.error(e);
    }
  };

  const populateFormFromProduct = (target: Product, preserveAddLocks: boolean) => {
    const parsedExisting = parseProductStyleCode(target.name, target.fabric);
    setFormData({
      name: parsedExisting.baseName,
      barcode: target.barcode,
      sku: target.sku || '',
      purchase_price: target.purchase_price,
      transportation_cost: target.transportation_cost || 0,
      selling_price: target.selling_price,
      mrp: target.mrp || target.selling_price || 0,
      stock_quantity: target.stock_quantity,
      category_id: target.category_id,
      subcategory_id: target.subcategory_id,
      color: target.color || '',
      is_speed_dial: target.is_speed_dial,
      speed_dial_code: target.speed_dial_code || '',
      speed_dial_color: target.speed_dial_color || '#EC4899',
      min_stock_alert: target.min_stock_alert,
      vendor_code: target.vendor_code || '',
      season: (() => {
        const normSeason = (!target.season || target.season.trim().toLowerCase() === 'all-season') ? 'All Season' : target.season.trim();
        return FESTIVAL_PRESETS.includes(normSeason) ? normSeason : 'Custom';
      })(),
      custom_season: (() => {
        const normSeason = (!target.season || target.season.trim().toLowerCase() === 'all-season') ? 'All Season' : target.season.trim();
        return FESTIVAL_PRESETS.includes(normSeason) ? '' : normSeason;
      })(),
      fabric: parsedExisting.styleCode || '',
      brand: target.brand || '',
      gender: target.gender || 'Unisex',
      age_group: target.age_group || '',
      gst_percent: target.gst_percent || 0,
      cgst_percent: target.cgst_percent !== undefined ? target.cgst_percent : ((target.gst_percent || 0) / 2),
      sgst_percent: target.sgst_percent !== undefined ? target.sgst_percent : ((target.gst_percent || 0) / 2),
      margin_percent: target.margin_percent,
      price_change_reason: 'Price Update'
    });
    const cleanProdSize = target.size && target.size.toLowerCase() !== 'standard' ? target.size : '';
    setSelectedSizes(cleanProdSize ? [cleanProdSize] : []);
    setSetVariants(cleanProdSize ? [{
      id: `edit_${target.id}`,
      size: cleanProdSize,
      color: target.color || '',
      quantity: target.stock_quantity || 1
    }] : []);
    const existingExtras = Array.isArray(target.extra_barcodes) ? target.extra_barcodes : [];
    setExtraBarcodes(existingExtras);
    setShowMultiBarcodePanel(existingExtras.length > 0);
    setMultiBarcodeInput('');
    setMultiScanCount(0);
    setMultiScanAddedCounts({});
    multiScanFreshStartRef.current = true;
    setMultiBarcodeConflicts({});
    setMultiBarcodeStatus(null);

    if (!preserveAddLocks) {
      setLockedVendorCode(target.vendor_code || '');
      setLockedCategoryId(target.category_id);
      setLockedSubcategoryId(target.subcategory_id);
      setLockedMinStockAlert(target.min_stock_alert >= 0 ? target.min_stock_alert : 3);
      setLockedStyleCode(parsedExisting.styleCode || '');
      setLockedTransportationCost(target.transportation_cost || 0);
      {
        const normSeason = (!target.season || target.season.trim().toLowerCase() === 'all-season') ? 'All Season' : target.season.trim();
        setLockedSeason(FESTIVAL_PRESETS.includes(normSeason) ? normSeason : 'Custom');
        setLockedCustomSeason(FESTIVAL_PRESETS.includes(normSeason) ? '' : normSeason);
      }
    }
  };

  const handleStartQuickEdit = (target: Product) => {
    if (!quickEditProduct && !product) {
      savedAddDraftRef.current = {
        formData: { ...formData },
        selectedSizes: [...selectedSizes],
        setVariants: [...setVariants],
        isBulkLotMode,
        bulkTotalCost,
        bulkTotalTransport
      };
    }
    setIsBulkLotMode(false);
    setBulkTotalCost(0);
    setBulkTotalTransport(0);
    setQuickEditProduct(target);
    setRestockAddQty(0);
    setQueueRestockStickers(true);
    setPriceChangeStrategy('NEW_BATCH');
    setQueueExistingRetagStickers(true);
    setMuteOldBatchOnNew(true);
    setSuccessBanner(null);
    populateFormFromProduct(target, true);
    setTimeout(() => {
      restockQtyInputRef.current?.focus();
      restockQtyInputRef.current?.select();
    }, 80);
  };

  const handleCancelQuickEdit = () => {
    setQuickEditProduct(null);
    setRestockAddQty(0);
    setPriceChangeStrategy('NEW_BATCH');
    setQueueExistingRetagStickers(true);
    setMuteOldBatchOnNew(true);
    const draft = savedAddDraftRef.current;
    savedAddDraftRef.current = null;
    if (draft) {
      setFormData(draft.formData);
      setSelectedSizes(draft.selectedSizes);
      setSetVariants(draft.setVariants);
      setIsBulkLotMode(draft.isBulkLotMode);
      setBulkTotalCost(draft.bulkTotalCost);
      setBulkTotalTransport(draft.bulkTotalTransport);
    } else {
      resetFormForNewItem();
    }
    setTimeout(() => {
      nameInputRef.current?.focus();
    }, 60);
  };

  useEffect(() => {
    if (!isOpen) {
      setLockedTransportationCost(0);
      setIsBulkLotMode(false);
      setBulkTotalCost(0);
      setBulkTotalTransport(0);
      setSuccessBanner(null);
      setQuickEditProduct(null);
      setRestockAddQty(0);
      savedAddDraftRef.current = null;
      setSessionHighlightedIds([]);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && !product && externalQuickEditProduct) {
      handleStartQuickEdit(externalQuickEditProduct);
      onExternalQuickEditHandled?.();
    }
  }, [isOpen, product, externalQuickEditProduct]);

  useEffect(() => {
    if (isOpen) {
      setQuickEditProduct(null);
      setRestockAddQty(0);
      savedAddDraftRef.current = null;
      if (product) {
        populateFormFromProduct(product, false);
      } else {
        resetFormForNewItem();
      }

      setTimeout(() => {
        nameInputRef.current?.focus();
        nameInputRef.current?.select();
      }, 100);
    }
  }, [product, isOpen]);

  const generateFallbackBarcode = () => {
    const now = new Date();
    const yy = String(now.getFullYear()).slice(-2);
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `890${yy}${mm}${dd}001`;
  };

  const fetchAndApplyNextBarcode = async () => {
    try {
      const res = await api.get('/inventory/next-barcode');
      if (res.data && res.data.barcode) {
        setFormData(prev => ({ ...prev, barcode: res.data.barcode }));
        return res.data.barcode;
      }
    } catch (err) {
      console.warn('Could not fetch next sequential barcode from server:', err);
    }
    return null;
  };

  const resetFormForNewItem = (
    nextMinAlert?: number,
    nextStyleCode?: string,
    nextTransport?: number,
    nextSeason?: string,
    nextCustomSeason?: string
  ) => {
    const timestamp = Date.now().toString();
    const effectiveMinAlert = nextMinAlert !== undefined ? nextMinAlert : lockedMinStockAlert;
    const effectiveStyleCode = nextStyleCode !== undefined ? nextStyleCode : lockedStyleCode;
    const effectiveTransport = nextTransport !== undefined ? nextTransport : lockedTransportationCost;
    const effectiveSeason = nextSeason !== undefined ? nextSeason : lockedSeason;
    const effectiveCustomSeason = nextCustomSeason !== undefined ? nextCustomSeason : lockedCustomSeason;
    setFormData({
      name: '',
      barcode: generateFallbackBarcode(),
      sku: `DLY-${timestamp.slice(-6)}`,
      purchase_price: 0,
      transportation_cost: (!isBulkLotMode && isTransportationLocked) ? effectiveTransport : 0,
      selling_price: 0,
      mrp: 0,
      stock_quantity: 1,
      category_id: isCategoryLocked ? lockedCategoryId : undefined,
      subcategory_id: isCategoryLocked ? lockedSubcategoryId : undefined,
      color: '',
      is_speed_dial: false,
      speed_dial_code: '',
      speed_dial_color: '#EC4899',
      min_stock_alert: isMinStockLocked ? effectiveMinAlert : 3,
      vendor_code: isVendorLocked ? lockedVendorCode : '',
      season: isSeasonLocked ? effectiveSeason : 'All Season',
      custom_season: isSeasonLocked ? effectiveCustomSeason : '',
      fabric: isStyleCodeLocked ? effectiveStyleCode : '',
      brand: '',
      gender: 'Unisex',
      age_group: '',
      gst_percent: 0,
      cgst_percent: 0,
      sgst_percent: 0,
      margin_percent: 0,
      price_change_reason: 'Price Update'
    });
    // Fetch exact sequential barcode from backend
    fetchAndApplyNextBarcode();

    setBulkTotalCost(0);
    setBulkTotalTransport(0);
    setExtraBarcodes([]);
    setShowMultiBarcodePanel(false);
    setMultiBarcodeInput('');
    setMultiScanCount(0);
    setMultiScanAddedCounts({});
    multiScanFreshStartRef.current = true;
    setMultiBarcodeConflicts({});
    setMultiBarcodeStatus(null);
    setVariantSpeedDialErrors({});
    if (!isSizeLocked) {
      setSelectedSizes([]);
      setSetVariants([]);
    } else {
      setSetVariants(
        selectedSizes.map(sz => ({
          id: `${sz}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          size: sz,
          color: '',
          quantity: 1,
          speed_dial_code: ''
        }))
      );
    }
    setCustomSize('');
    setCustomStyleInput('');
  };

  const handleRegenerateBarcode = async () => {
    const serverBarcode = await fetchAndApplyNextBarcode();
    if (!serverBarcode) {
      const now = new Date();
      const yy = String(now.getFullYear()).slice(-2);
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const dd = String(now.getDate()).padStart(2, '0');
      const randSuffix = String(Math.floor(Math.random() * 900) + 100);
      setFormData(prev => ({ ...prev, barcode: `890${yy}${mm}${dd}${randSuffix}` }));
    }
  };

  const handlePriceChange = (purchase: number, transportation: number, selling: number) => {
    let margin = 0;
    const effectiveCost = (purchase || 0) + (transportation || 0);
    if (effectiveCost > 0 && selling > 0) {
      margin = Math.round(((selling - effectiveCost) / effectiveCost) * 100 * 100) / 100;
    }
    setFormData(prev => ({
      ...prev,
      purchase_price: purchase,
      transportation_cost: transportation,
      selling_price: selling,
      margin_percent: margin
    }));
  };

  const GST_PRESETS = [0, 2, 5, 12, 18, 28];

  const handleTotalGstChange = (total: number) => {
    const validTotal = Math.max(0, total);
    const half = Math.round((validTotal / 2) * 100) / 100;
    setFormData(prev => ({
      ...prev,
      gst_percent: validTotal,
      cgst_percent: half,
      sgst_percent: half
    }));
  };

  const handleCgstChange = (cgst: number) => {
    const validCgst = Math.max(0, cgst);
    setFormData(prev => {
      const newTotal = Math.round((validCgst + prev.sgst_percent) * 100) / 100;
      return {
        ...prev,
        cgst_percent: validCgst,
        gst_percent: newTotal
      };
    });
  };

  const handleSgstChange = (sgst: number) => {
    const validSgst = Math.max(0, sgst);
    setFormData(prev => {
      const newTotal = Math.round((prev.cgst_percent + validSgst) * 100) / 100;
      return {
        ...prev,
        sgst_percent: validSgst,
        gst_percent: newTotal
      };
    });
  };

  const toggleSize = (sz: string) => {
    const cleanSz = (sz.toLowerCase() === 'free size' || sz.toLowerCase() === 'freesize') ? 'F SZ' : sz;
    const isCurrentlySelected = selectedSizes.includes(cleanSz);

    if (activeEditProduct) {
      if (isCurrentlySelected) {
        setSelectedSizes([]);
        setSetVariants([]);
      } else {
        setSelectedSizes([cleanSz]);
        setSetVariants([{
          id: `${cleanSz}_${Date.now()}`,
          size: cleanSz,
          color: formData.color || '',
          quantity: formData.stock_quantity || 1
        }]);
      }
      return;
    }

    if (isCurrentlySelected) {
      setSelectedSizes(prev => prev.filter(s => s !== cleanSz));
      setSetVariants(prev => prev.filter(v => v.size !== cleanSz));
    } else {
      setSelectedSizes(prev => (prev.includes(cleanSz) ? prev : [...prev, cleanSz]));
      setSetVariants(prev => {
        if (prev.some(v => v.size === cleanSz)) return prev;
        return [
          ...prev,
          {
            id: `${cleanSz}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            size: cleanSz,
            color: formData.color || '',
            quantity: formData.stock_quantity || 1
          }
        ];
      });
    }
  };

  const handleAddCustomSize = () => {
    if (customSize.trim()) {
      let clean = customSize.trim();
      if (clean.toLowerCase() === 'free size' || clean.toLowerCase() === 'freesize' || clean.toLowerCase() === 'fs') {
        clean = 'F SZ';
      } else if (clean.toLowerCase() === 'standard' || clean.toLowerCase() === 'no size' || clean.toLowerCase() === 'none') {
        clean = '';
      }
      if (clean && activeEditProduct) {
        setSelectedSizes([clean]);
        setSetVariants([{
          id: `${clean}_${Date.now()}`,
          size: clean,
          color: formData.color || '',
          quantity: formData.stock_quantity || 1
        }]);
      } else if (clean && !selectedSizes.includes(clean)) {
        setSelectedSizes(prev => (prev.includes(clean) ? prev : [...prev, clean]));
        setSetVariants(prev => {
          if (prev.some(v => v.size === clean)) return prev;
          return [
            ...prev,
            {
              id: `${clean}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              size: clean,
              color: formData.color || '',
              quantity: formData.stock_quantity || 1
            }
          ];
        });
      }
      setCustomSize('');
    }
  };

  const handleUpperStockQtyChange = (rawQty: number) => {
    const safeQty = Math.max(activeEditProduct ? 0 : 1, rawQty);
    setFormData(prev => ({ ...prev, stock_quantity: safeQty }));
    if (safeQty >= 1) {
      setSetVariants(curr =>
        curr.map(v => (v.manualQtyEdited ? v : { ...v, quantity: safeQty }))
      );
    }
  };

  const handleAddVariantRowForSize = (size: string) => {
    setSetVariants(curr => [
      ...curr,
      {
        id: `${size}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        size: size,
        color: '',
        quantity: Math.max(1, formData.stock_quantity || 1)
      }
    ]);
  };

  const handleRemoveVariantRow = (id: string) => {
    const target = setVariants.find(v => v.id === id);
    if (!target) return;
    const updated = setVariants.filter(v => v.id !== id);
    setSetVariants(updated);
    if (!updated.some(v => v.size === target.size)) {
      setSelectedSizes(prev => prev.filter(s => s !== target.size));
    }
  };

  const handleVariantColorChange = (id: string, color: string) => {
    setSetVariants(curr => curr.map(v => v.id === id ? { ...v, color: capitalizeFirstWord(color) } : v));
  };

  const handleVariantQtyChange = (id: string, qty: number) => {
    setSetVariants(curr => curr.map(v => v.id === id ? { ...v, quantity: Math.max(1, qty), manualQtyEdited: true } : v));
  };

  const handleClearSizes = () => {
    setSelectedSizes([]);
    setSetVariants([]);
    setVariantSpeedDialErrors({});
    if (!activeEditProduct) setLockedSizes([]);
  };

  const validateSingleVariantSpeedDial = async (id: string, rawCode: string, allRows: SetVariantRow[]) => {
    const clean = (rawCode || '').trim().toUpperCase();
    if (!clean) {
      setVariantSpeedDialErrors(prev => {
        if (!prev[id]) return prev;
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      return true;
    }

    // Check duplicates within current Set Breakdown rows
    const dupInBatch = allRows.some(r => r.id !== id && (r.speed_dial_code || '').trim().toUpperCase() === clean);
    if (dupInBatch) {
      setVariantSpeedDialErrors(prev => ({ ...prev, [id]: `Duplicate '${clean}' in rows` }));
      return false;
    }

    try {
      const res = await api.get(`/inventory/check-speed-dial/${encodeURIComponent(clean)}`);
      if (res.data && res.data.available === false) {
        setVariantSpeedDialErrors(prev => ({ ...prev, [id]: res.data.message || `'${clean}' already exists` }));
        return false;
      }
      setVariantSpeedDialErrors(prev => {
        if (!prev[id]) return prev;
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      return true;
    } catch {
      return true;
    }
  };

  const handleVariantSpeedDialChange = (id: string, rawVal: string) => {
    const clean = rawVal.toUpperCase();
    const updatedRows = setVariants.map(v => v.id === id ? { ...v, speed_dial_code: clean } : v);
    setSetVariants(updatedRows);

    if (variantSpeedDialTimersRef.current[id]) {
      clearTimeout(variantSpeedDialTimersRef.current[id]);
    }
    variantSpeedDialTimersRef.current[id] = setTimeout(() => {
      validateSingleVariantSpeedDial(id, clean, updatedRows);
    }, 280);
  };

  const handleAddCustomStyleCode = () => {
    const clean = customStyleInput.trim().toUpperCase().replace(/[^A-Z0-9\/\-]/g, '').slice(0, 6);
    if (!clean) return;
    const presetCodes = GARMENT_STYLE_OPTIONS.map(o => o.code);
    if (!presetCodes.includes(clean) && !customStyleCodes.includes(clean)) {
      const updated = [...customStyleCodes, clean];
      setCustomStyleCodes(updated);
      try {
        localStorage.setItem(CUSTOM_STYLE_CODES_KEY, JSON.stringify(updated));
      } catch {}
    }
    const nextCodeStr = toggleStyleCodeValue(formData.fabric, clean);
    setFormData(prev => ({ ...prev, fabric: nextCodeStr }));
    if (!activeEditProduct) setLockedStyleCode(nextCodeStr);
    setCustomStyleInput('');
  };

  const handleRemoveCustomStyleCode = (codeToRemove: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = customStyleCodes.filter(c => c !== codeToRemove);
    setCustomStyleCodes(updated);
    try {
      localStorage.setItem(CUSTOM_STYLE_CODES_KEY, JSON.stringify(updated));
    } catch {}
    const currentCodes = parseStyleCodeString(formData.fabric);
    if (currentCodes.includes(codeToRemove)) {
      const nextCodeStr = toggleStyleCodeValue(formData.fabric, codeToRemove);
      setFormData(prev => ({ ...prev, fabric: nextCodeStr }));
      if (!activeEditProduct) setLockedStyleCode(nextCodeStr);
    }
  };

  const selectedCategoryObj = categories.find(c => c.id === formData.category_id);
  const subcategoriesList = selectedCategoryObj?.subcategories || [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      alert('Product Name is required.');
      return;
    }
    if (formData.selling_price <= 0) {
      alert('Selling Price must be greater than 0.');
      return;
    }

    // Batch verify all extra/alias barcodes against PostgreSQL before saving
    const isSingleSkuSave = !(!activeEditProduct && (selectedSizes.length > 1 || setVariants.length > 1));
    if (isSingleSkuSave && extraBarcodes.length > 0) {
      const conflictsNow = await checkExtraBarcodesBatch(extraBarcodes);
      const conflictKeys = Object.keys(conflictsNow);
      if (conflictKeys.length > 0) {
        setShowMultiBarcodePanel(true);
        alert(`Cannot save: ${conflictKeys.length} extra barcode(s) already belong to another product:\n${conflictKeys.map(k => `${k} -> ${conflictsNow[k]}`).join('\n')}\n\nPlease remove the red highlighted barcode(s) first.`);
        return;
      }
    }

    setIsSubmitting(true);
    setSuccessBanner(null);

    const finalSeason = formData.season === 'Custom' 
      ? (formData.custom_season.trim() || 'Custom') 
      : formData.season;
    const submitPurchasePrice = isBulkLotMode ? lotPreviewValues.unitPurchase : formData.purchase_price;
    const submitTransportCost = isBulkLotMode ? lotPreviewValues.unitTransport : (formData.transportation_cost || 0);
    const submitMarginPercent = isBulkLotMode ? lotPreviewValues.margin : formData.margin_percent;

    try {
      if (quickEditProduct) {
        const addQty = Math.max(0, Math.floor(restockAddQty || 0));
        const sellingChanged = Math.abs((formData.selling_price || 0) - (quickEditProduct.selling_price || 0)) > 0.01;

        if (sellingChanged && priceChangeStrategy === 'NEW_BATCH') {
          const batchQty = addQty > 0 ? addQty : Math.max(1, formData.stock_quantity || 1);
          const enteredSd = (formData.speed_dial_code || '').trim();
          const origSd = (quickEditProduct.speed_dial_code || '').trim();
          const batchSd = enteredSd && enteredSd.toUpperCase() !== origSd.toUpperCase() ? enteredSd : null;
          const batchPayload = {
            ...formData,
            purchase_price: submitPurchasePrice,
            transportation_cost: submitTransportCost,
            margin_percent: submitMarginPercent,
            barcode: '',
            sku: `DLY-${Date.now().toString().slice(-6)}`,
            stock_quantity: batchQty,
            min_stock_alert: formData.min_stock_alert >= 0 ? formData.min_stock_alert : 3,
            mrp: formData.selling_price,
            size: selectedSizes[0] || '',
            season: finalSeason,
            speed_dial_code: batchSd,
            is_speed_dial: !!batchSd,
            vendor_code: formData.vendor_code || undefined
          };
          const res = await api.post('/inventory', batchPayload);
          const createdBatch: Product = res.data;
          if (muteOldBatchOnNew) {
            try {
              await api.patch(`/procurement/products/${quickEditProduct.id}/mute-alert`);
            } catch (muteErr) {
              console.error('Failed to mute old batch low stock alert', muteErr);
            }
          }

          if (isBarcodeQueueEnabled && queueRestockStickers && batchQty > 0) {
            const newStickerItem: FormBarcodeQueueItem = {
              uid: `${createdBatch.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              productId: createdBatch.id,
              name: createdBatch.name || formData.name.trim(),
              barcode: createdBatch.barcode,
              size: createdBatch.size || selectedSizes[0] || undefined,
              color: createdBatch.color || formData.color || undefined,
              styleCode: createdBatch.fabric || formData.fabric || undefined,
              mrp: createdBatch.mrp || createdBatch.selling_price || formData.selling_price,
              copies: batchQty
            };
            setBarcodeQueue(prev => [...prev, newStickerItem]);
          }

          setSessionHighlightedIds(prev => [createdBatch.id, ...prev.filter(id => id !== createdBatch.id)]);
          setLiveInventoryRefreshTick(t => t + 1);
          onSaveSuccess();

          setSuccessBanner(
            `✓ Created New Price Batch "${createdBatch.name}" (${createdBatch.barcode} @ ₹${createdBatch.selling_price}) • Kept old ₹${quickEditProduct.selling_price} tags safe!`
          );
          setQuickEditProduct(null);
          setRestockAddQty(0);
          setPriceChangeStrategy('NEW_BATCH');
          savedAddDraftRef.current = null;
          resetFormForNewItem();
          requestAnimationFrame(() => nameInputRef.current?.focus());
          setTimeout(() => nameInputRef.current?.focus(), 60);
        } else {
          const effectiveMrp =
            sellingChanged || formData.mrp === quickEditProduct.selling_price || !formData.mrp
              ? formData.selling_price
              : formData.mrp;
          const restockPayload = {
            ...formData,
            purchase_price: submitPurchasePrice,
            transportation_cost: submitTransportCost,
            margin_percent: submitMarginPercent,
            mrp: effectiveMrp,
            size: selectedSizes[0] || '',
            season: finalSeason,
            speed_dial_code: formData.speed_dial_code.trim() || null,
            is_speed_dial: !!formData.speed_dial_code.trim(),
            vendor_code: formData.vendor_code || undefined,
            extra_barcodes: extraBarcodes,
            add_stock_qty: addQty,
            restock_reason: addQty > 0 ? `Quick Restock (+${addQty} pcs)` : 'Quick Inventory Update'
          };
          const res = await api.post(`/inventory/${quickEditProduct.id}/restock`, restockPayload);
          const updated: Product = res.data;

          const existingShelfRetags = (sellingChanged && queueExistingRetagStickers && quickOldStock > 0) ? quickOldStock : 0;
          const totalStickerCopies = addQty + existingShelfRetags;

          if (totalStickerCopies > 0 && isBarcodeQueueEnabled && (queueRestockStickers || existingShelfRetags > 0)) {
            const newStickerItem: FormBarcodeQueueItem = {
              uid: `${updated.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              productId: updated.id,
              name: updated.name || formData.name.trim(),
              barcode: updated.barcode || formData.barcode.trim(),
              size: updated.size || selectedSizes[0] || undefined,
              color: updated.color || formData.color || undefined,
              styleCode: updated.fabric || formData.fabric || undefined,
              mrp: updated.mrp || updated.selling_price || formData.selling_price,
              copies: totalStickerCopies
            };
            setBarcodeQueue(prev => [...prev, newStickerItem]);
          }

          setSessionHighlightedIds(prev => [updated.id, ...prev.filter(id => id !== updated.id)]);
          setLiveInventoryRefreshTick(t => t + 1);
          onSaveSuccess();

          const avcoDisplay = Number(updated.average_landed_cost ?? ((updated.purchase_price || 0) + (updated.transportation_cost || 0))).toFixed(2);
          const stickerNote = totalStickerCopies > 0 && isBarcodeQueueEnabled && (queueRestockStickers || existingShelfRetags > 0)
            ? ` • Queued ${totalStickerCopies} stickers${existingShelfRetags > 0 ? ` (incl. ${existingShelfRetags} shelf re-tags)` : ''} →`
            : '';
          const qtyMsg = addQty > 0
            ? ` (+${addQty} → Stock: ${updated.stock_quantity} pcs, AVCO: ₹${avcoDisplay})${stickerNote}`
            : ` (Stock: ${updated.stock_quantity} pcs)${stickerNote}`;

          setSuccessBanner(`✓ Updated "${updated.name}"${qtyMsg} ? Ready for next new item!`);
          setQuickEditProduct(null);
          setRestockAddQty(0);
          setPriceChangeStrategy('NEW_BATCH');
          savedAddDraftRef.current = null;
          resetFormForNewItem();
          requestAnimationFrame(() => nameInputRef.current?.focus());
          setTimeout(() => nameInputRef.current?.focus(), 60);
        }
      } else if (product) {
        const effectiveMrp =
          formData.mrp === product.selling_price || !formData.mrp
            ? formData.selling_price
            : formData.mrp;
        const payload = {
          ...formData,
          purchase_price: submitPurchasePrice,
          transportation_cost: submitTransportCost,
          margin_percent: submitMarginPercent,
          mrp: effectiveMrp,
          size: selectedSizes[0] || '',
          season: finalSeason,
          speed_dial_code: formData.speed_dial_code.trim() || null,
          is_speed_dial: !!formData.speed_dial_code.trim(),
          vendor_code: formData.vendor_code || undefined,
          extra_barcodes: extraBarcodes
        };
        await api.put(`/inventory/${product.id}`, payload);
        setSuccessBanner(`✓ Product "${formData.name}" updated successfully!`);
        onSaveSuccess();
        setTimeout(() => onClose(), 600);
      } else {
        if (selectedSizes.length > 1 || setVariants.length > 1) {
          // Validate all assigned row speed dials before saving
          const seenSd = new Set<string>();
          for (const v of setVariants) {
            const sd = (v.speed_dial_code || '').trim().toUpperCase();
            if (!sd) continue;
            if (seenSd.has(sd)) {
              setVariantSpeedDialErrors(prev => ({ ...prev, [v.id]: `Duplicate '${sd}' in rows` }));
              setIsSubmitting(false);
              variantSpeedDialInputRefs.current[v.id]?.focus();
              alert(`Duplicate Speed Dial '${sd}' in Set Breakdown (Size ${v.size}). Please assign a unique code.`);
              return;
            }
            seenSd.add(sd);
            try {
              const chk = await api.get(`/inventory/check-speed-dial/${encodeURIComponent(sd)}`);
              if (chk.data && chk.data.available === false) {
                setVariantSpeedDialErrors(prev => ({ ...prev, [v.id]: chk.data.message || `'${sd}' already exists` }));
                setIsSubmitting(false);
                variantSpeedDialInputRefs.current[v.id]?.focus();
                alert(`${chk.data.message || `Speed Dial '${sd}' already exists.`}\nPlease change it directly in the Set Breakdown table.`);
                return;
              }
            } catch {}
          }

          const variantsPayload = setVariants.length > 0
            ? setVariants.map(v => ({
                size: v.size,
                color: v.color.trim() || formData.color || undefined,
                quantity: v.quantity || 1,
                speed_dial_code: (v.speed_dial_code || '').trim().toUpperCase() || undefined
              }))
            : selectedSizes.map(sz => ({
                size: sz,
                color: formData.color || undefined,
                quantity: formData.stock_quantity || 1
              }));

          const multiPayload = {
            name: formData.name.trim(),
            base_barcode: formData.barcode.trim(),
            base_sku: formData.sku.trim(),
            category_id: formData.category_id,
            subcategory_id: formData.subcategory_id,
            vendor_code: formData.vendor_code || undefined,
            sizes: selectedSizes,
            variants: variantsPayload,
            color: formData.color || undefined,
            fabric: formData.fabric || undefined,
            season: finalSeason,
            purchase_price: submitPurchasePrice,
            transportation_cost: submitTransportCost,
            selling_price: formData.selling_price,
            mrp: formData.mrp || formData.selling_price || 0.0,
            gst_percent: formData.gst_percent,
            cgst_percent: formData.cgst_percent,
            sgst_percent: formData.sgst_percent,
            stock_per_size: formData.stock_quantity || 1,
            min_stock_alert: formData.min_stock_alert,
            is_speed_dial: false,
            speed_dial_code: undefined,
            speed_dial_color: formData.speed_dial_color
          };
          const res = await api.post('/inventory/multi-size', multiPayload);
          const createdList: Product[] = Array.isArray(res.data) ? res.data : [];
          if (isBarcodeQueueEnabled) {
            const newItems: FormBarcodeQueueItem[] = createdList.map((cp, idx) => ({
              uid: `${cp.id || Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
              productId: cp.id,
              name: cp.name || formData.name.trim(),
              barcode: cp.barcode,
              size: cp.size || undefined,
              color: cp.color || undefined,
              styleCode: cp.fabric || formData.fabric || undefined,
              mrp: cp.mrp || cp.selling_price || formData.mrp || formData.selling_price,
              copies: cp.stock_quantity || 1
            }));
            setBarcodeQueue(prev => [...prev, ...newItems]);
          }
          const createdIds = createdList.map(cp => cp.id).filter(Boolean);
          if (createdIds.length > 0) {
            setSessionHighlightedIds(prev => [...createdIds, ...prev]);
          }
          setLiveInventoryRefreshTick(t => t + 1);
          const variantSummaryStr = createdList.map(cp => `${cp.size || 'No Size'}${cp.color ? ` : ${cp.color}` : ''}`).join(', ');
          setSuccessBanner(`✓ Saved ${createdList.length} bunch variants (${variantSummaryStr})!${isBarcodeQueueEnabled ? ' Added to Barcode Queue →' : ' Ready for next.'}`);
        } else {
          let singleSize = (selectedSizes[0] || '').trim();
          if (singleSize.toLowerCase() === 'free size' || singleSize.toLowerCase() === 'freesize' || singleSize.toLowerCase() === 'fs') {
            singleSize = 'F SZ';
          } else if (singleSize.toLowerCase() === 'standard' || singleSize.toLowerCase() === 'none' || singleSize.toLowerCase() === 'nan') {
            singleSize = '';
          }

          const singlePayload = {
            ...formData,
            purchase_price: submitPurchasePrice,
            transportation_cost: submitTransportCost,
            margin_percent: submitMarginPercent,
            mrp: formData.mrp || formData.selling_price || 0.0,
            size: singleSize || undefined,
            season: finalSeason,
            speed_dial_code: formData.speed_dial_code.trim() || undefined,
            vendor_code: formData.vendor_code || undefined,
            extra_barcodes: extraBarcodes.length > 0 ? extraBarcodes : undefined
          };
          const res = await api.post('/inventory', singlePayload);
          const createdSingle: Product = res.data;
          if (createdSingle?.id) {
            setSessionHighlightedIds(prev => [createdSingle.id, ...prev.filter(id => id !== createdSingle.id)]);
          }
          setLiveInventoryRefreshTick(t => t + 1);
          if (isBarcodeQueueEnabled) {
            const created: Product = createdSingle;
            const newItem: FormBarcodeQueueItem = {
              uid: `${created?.id || Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              productId: created?.id,
              name: created?.name || formData.name.trim(),
              barcode: created?.barcode || formData.barcode.trim(),
              size: created?.size || selectedSizes[0] || undefined,
              color: created?.color || formData.color || undefined,
              styleCode: created?.fabric || formData.fabric || undefined,
              mrp: created?.mrp || created?.selling_price || formData.mrp || formData.selling_price,
              copies: created?.stock_quantity || formData.stock_quantity || 1
            };
            setBarcodeQueue(prev => [...prev, newItem]);
          }
          setSuccessBanner(`✓ Product "${formData.name}" added!${isBarcodeQueueEnabled ? ' Queued for barcode print →' : ' Ready for next.'}`);
        }

        if (formData.vendor_code) {
          setLockedVendorCode(formData.vendor_code);
        }
        if (formData.category_id) {
          setLockedCategoryId(formData.category_id);
          setLockedSubcategoryId(formData.subcategory_id);
        }
        setLockedMinStockAlert(formData.min_stock_alert);
        setLockedStyleCode(formData.fabric);
        if (isTransportationLocked && !isBulkLotMode) {
          setLockedTransportationCost(formData.transportation_cost || 0);
        }
        setLockedSeason(formData.season);
        setLockedCustomSeason(formData.custom_season);

        onSaveSuccess();
        resetFormForNewItem(
          formData.min_stock_alert,
          formData.fabric,
          formData.transportation_cost,
          formData.season,
          formData.custom_season
        );
        requestAnimationFrame(() => {
          nameInputRef.current?.focus();
        });
        setTimeout(() => {
          nameInputRef.current?.focus();
        }, 50);
        setTimeout(() => {
          nameInputRef.current?.focus();
        }, 180);
      }
    } catch (err: any) {
      alert(err.response?.data?.detail || 'Failed to save product. Check barcode/code uniqueness.');
    } finally {
      setIsSubmitting(false);
      if (!product && !quickEditProduct) {
        setTimeout(() => {
          nameInputRef.current?.focus();
        }, 20);
      }
    }
  };

  if (!isOpen) return null;

  const isMultiSizeActive = !activeEditProduct && (selectedSizes.length > 1 || setVariants.length > 1);
  const parsedName = parseProductStyleCode(formData.name, formData.fabric);
  const totalQueuedStickers = barcodeQueue.reduce((sum, item) => sum + item.copies, 0);
  const total2UpRows = Math.ceil((totalQueuedStickers + (startSlot === 'right' ? 1 : 0)) / 2);

  // Moving AVCO & Stock Preview for Quick Restock Mode
  const quickOldStock = quickEditProduct ? (quickEditProduct.stock_quantity || 0) : 0;
  const quickOldAvco = quickEditProduct
    ? Number(quickEditProduct.average_landed_cost ?? ((quickEditProduct.purchase_price || 0) + (quickEditProduct.transportation_cost || 0)))
    : 0;
  const quickAddQty = Math.max(0, Math.floor(restockAddQty || 0));
  const quickIncomingCost = (formData.purchase_price || 0) + (formData.transportation_cost || 0);
  const quickNewTotalStock = quickOldStock + quickAddQty;
  const quickPreviewAvco = quickEditProduct
    ? (quickAddQty > 0
        ? (quickOldStock <= 0
            ? quickIncomingCost
            : ((quickOldStock * quickOldAvco) + (quickAddQty * quickIncomingCost)) / quickNewTotalStock)
        : quickOldAvco)
    : ((formData.purchase_price || 0) + (formData.transportation_cost || 0));

  const isQuickPriceChanged = Boolean(
    quickEditProduct && Math.abs((formData.selling_price || 0) - (quickEditProduct.selling_price || 0)) > 0.01
  );
  const isEditPriceChanged = Boolean(
    product && !quickEditProduct && Math.abs((formData.selling_price || 0) - (product.selling_price || 0)) > 0.01
  );

  // Minimized non-blocking Floating Dock ("Peek Inventory")
  if (isMinimized) {
    return (
      <div className="fixed bottom-5 right-5 z-50 bg-slate-900 dark:bg-slate-800 text-white rounded-2xl shadow-2xl border border-slate-700 px-4 py-3 flex items-center gap-4 select-none animate-in fade-in slide-in-from-bottom-4 duration-150">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-pink-600 text-white">
            <Tag className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold flex items-center gap-2">
              <span>{quickEditProduct ? `Updating: ${quickEditProduct.name}` : 'Add Product Paused'}</span>
              {totalQueuedStickers > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-mono">
                  {totalQueuedStickers} stickers queued
                </span>
              )}
            </div>
            <div className="text-[10.5px] text-slate-400">
              {formData.name.trim() ? `Draft: "${formData.name.trim()}" • ` : ''}Locks preserved • Click any row&apos;s Update button or Resume
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onMinimizeChange?.(false)}
            className="px-3 py-1.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-md transition-all active:scale-95"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Resume Form</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-700 transition-colors"
            title="Discard & Close Add Session"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center z-50 p-2 sm:p-3 select-none">
      <div className={`bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full ${product ? 'max-w-4xl' : (showLiveInventory ? 'max-w-[97vw] xl:max-w-[1400px]' : 'max-w-6xl')} overflow-hidden flex flex-col max-h-[94vh] animate-in fade-in zoom-in duration-150`}>
        {/* Clean, Minimal Header */}
        <div className={`px-4 py-2.5 border-b flex items-center justify-between gap-3 ${
          quickEditProduct
            ? 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-900'
            : 'bg-slate-50/90 dark:bg-slate-800/60 border-slate-200 dark:border-slate-800'
        }`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`p-1.5 rounded-lg shrink-0 ${
              quickEditProduct
                ? 'bg-indigo-600 text-white'
                : 'bg-pink-50 dark:bg-pink-950/60 text-pink-600'
            }`}>
              {quickEditProduct ? <Edit3 className="w-4 h-4" /> : <Tag className="w-4 h-4" />}
            </div>
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <h2 className="text-sm font-bold text-slate-800 dark:text-white leading-tight truncate">
                {product
                  ? 'Edit Product'
                  : quickEditProduct
                  ? `Update / Restock: ${formatDisplayName(quickEditProduct.name)}`
                  : 'Add Kids Product'}
              </h2>
              {quickEditProduct ? (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={handleCancelQuickEdit}
                  className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 font-bold text-[11px] flex items-center gap-1 transition-colors"
                >
                  <ArrowLeft className="w-3 h-3" />
                  <span>Back to Add New</span>
                </button>
              ) : !product ? (
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-700/70 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                  <Lock className="w-2.5 h-2.5 text-rose-500" />
                  <span>Locks active</span>
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!product && (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={toggleLiveInventory}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border transition-colors ${
                    showLiveInventory
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-indigo-400'
                  }`}
                  title="Show or hide Live Inventory panel"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Inventory</span>
                  {!showLiveInventory && similarProducts.length > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-amber-400 text-slate-900 text-[9.5px] font-black">
                      {similarProducts.length}
                    </span>
                  )}
                </button>

                {onMinimizeChange && (
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => onMinimizeChange(true)}
                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 dark:bg-slate-800 dark:hover:bg-amber-950/50 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:border-amber-400 text-[11px] font-bold flex items-center gap-1.5 transition-colors"
                    title="Minimize temporarily to view full Inventory page without losing your session"
                  >
                    <Eye className="w-3.5 h-3.5 text-amber-600" />
                    <span>Peek Table</span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              tabIndex={-1}
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
              title="Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Continuous Success Banner */}
        {successBanner && (
          <div className="py-1.5 px-4 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-b border-emerald-200 dark:border-emerald-900 text-xs font-semibold flex items-center justify-between animate-in fade-in">
            <span className="flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>{successBanner}</span>
            </span>
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setSuccessBanner(null)}
              className="text-emerald-600 hover:text-emerald-900 dark:hover:text-emerald-100 text-[11px] font-bold ml-3"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Main 3-Pane Body */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* LEFT PANE: Clean Live Inventory Lookup */}
          {!product && showLiveInventory && (
            <div className="w-[275px] xl:w-[295px] shrink-0 border-r border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex flex-col min-h-0">
              <div className="shrink-0 p-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/70 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span className="font-bold text-xs text-slate-800 dark:text-white">Live Inventory</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-mono font-bold">
                      {liveInventoryTotal}
                    </span>
                  </div>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setLiveInventoryRefreshTick(t => t + 1)}
                    className="p-1 text-slate-400 hover:text-indigo-600 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                    title="Refresh Inventory"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${liveInventoryLoading ? 'animate-spin text-indigo-500' : ''}`} />
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    tabIndex={-1}
                    value={liveInventorySearch}
                    onChange={(e) => setLiveInventorySearch(e.target.value)}
                    placeholder="Search all stock (name, size, code)..."
                    className="w-full pl-7 pr-7 py-1 text-[11px] bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg focus:border-indigo-500 focus:outline-none"
                  />
                  {liveInventorySearch && (
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setLiveInventorySearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <select
                  tabIndex={-1}
                  value={liveInventoryCategoryId || ''}
                  onChange={(e) => setLiveInventoryCategoryId(parseInt(e.target.value, 10) || undefined)}
                  className="w-full px-2 py-1 text-[11px] font-medium bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none"
                >
                  <option value="">All Categories (Newest First)</option>
                  {categories.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2">
                {/* VERY TOP: Automatic Similar Products Matched While Typing */}
                {!activeEditProduct && formData.name.trim().length >= 3 && (similarLoading || similarProducts.length > 0) && (
                  <div className="p-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 space-y-1.5">
                    <div className="text-[10.5px] font-bold text-amber-800 dark:text-amber-300">
                      <span className="flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-amber-600 shrink-0" />
                        <span>
                          {similarLoading
                            ? 'Checking similar...'
                            : (formData.selling_price > 0 || formData.purchase_price > 0)
                            ? `Similar (${similarProducts.length}) • Name & Price`
                            : `Similar in Stock (${similarProducts.length})`}
                        </span>
                      </span>
                    </div>

                    {similarProducts.map((sim) => {
                      const sameSize = selectedSizes.length === 1 && sim.size && sim.size.toLowerCase() === selectedSizes[0].toLowerCase();
                      const sameColor = formData.color.trim() && sim.color && sim.color.toLowerCase() === formData.color.trim().toLowerCase();
                      const simShortCode = sim.fabric && sim.fabric !== 'NONE' ? sim.fabric : '';
                      return (
                        <div
                          key={`sim_${sim.id}`}
                          className={`p-2 rounded-xl bg-white dark:bg-slate-900 border space-y-1.5 transition-all ${
                            sameSize || sameColor
                              ? 'border-amber-400 dark:border-amber-600 ring-1 ring-amber-300/60'
                              : 'border-amber-200 dark:border-slate-700'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline gap-1 min-w-0">
                                <span className="font-bold text-[11.5px] text-slate-800 dark:text-white truncate" title={`${sim.name} (${sim.barcode})`}>
                                  {formatDisplayName(sim.name)}
                                </span>
                                {simShortCode && (
                                  <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500 shrink-0">
                                    {simShortCode}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] font-mono text-slate-400 flex items-center gap-1 truncate">
                                <span>{sim.barcode}</span>
                                {sim.vendor_code && <span>• {sim.vendor_code}</span>}
                              </div>
                            </div>
                            <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-mono font-bold text-[10px] shrink-0">
                              {sim.stock_quantity} pcs
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-100 dark:border-slate-800">
                            <div className="flex items-center gap-1 flex-wrap text-[10px]">
                              {sim.is_speed_dial && sim.speed_dial_code && (
                                <span className="px-1 py-0.2 rounded bg-amber-100 text-amber-900 border border-amber-300 font-mono font-black">
                                  ⚡{sim.speed_dial_code}
                                </span>
                              )}
                              {sim.size && (
                                <span className="px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-mono font-bold">
                                  {sim.size}
                                </span>
                              )}
                              {sim.color && (
                                <span className="px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-medium">
                                  {sim.color}
                                </span>
                              )}
                              <span className="font-mono text-slate-400">₹{sim.purchase_price}</span>
                              <span className="font-mono font-bold text-pink-600 dark:text-pink-400">
                                ₹{sim.selling_price}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => handleAddExistingToBarcodeQueue(sim)}
                                className={`p-1 rounded border transition-colors flex items-center justify-center ${
                                  addedBarcodeToastId === sim.id
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-pink-50 hover:bg-pink-600 text-pink-700 hover:text-white dark:bg-pink-950/60 dark:text-pink-300 dark:hover:bg-pink-600 border-pink-200 dark:border-pink-800'
                                }`}
                                title="Add sticker to Barcode Print Queue (click again for +1)"
                              >
                                {addedBarcodeToastId === sim.id ? <Check className="w-3 h-3" /> : <Barcode className="w-3 h-3" />}
                              </button>
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => handleStartQuickEdit(sim)}
                                className="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[9.5px]"
                              >
                                Update
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Main Live Inventory List (Top 40 newest / search results) */}
                {liveInventoryLoading && liveInventoryItems.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400">Loading...</div>
                ) : liveInventoryItems.length === 0 ? (
                  <div className="text-center py-8 px-3 text-xs text-slate-400">No products found.</div>
                ) : (
                  liveInventoryItems.map((item) => {
                    const isEditingThis = quickEditProduct?.id === item.id;
                    const isSessionFresh = sessionHighlightedIds.includes(item.id);
                    const isLow = (item.min_stock_alert ?? 3) >= 0 && item.stock_quantity <= item.min_stock_alert;
                    return (
                      <div
                        key={item.id}
                        className={`p-2 rounded-xl border transition-all space-y-1.5 ${
                          isEditingThis
                            ? 'bg-indigo-50/90 dark:bg-indigo-950/60 border-indigo-500 ring-1 ring-indigo-500'
                            : isSessionFresh
                            ? 'bg-emerald-50/60 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-800 hover:border-indigo-400'
                            : 'bg-white dark:bg-slate-800 border-slate-200/90 dark:border-slate-700 hover:border-indigo-400'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-1 min-w-0">
                              {isSessionFresh && (
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0 self-center" title="Saved in this session" />
                              )}
                              <span className="font-bold text-[11.5px] text-slate-800 dark:text-white truncate" title={`${item.name} (${item.barcode})`}>
                                {formatDisplayName(item.name)}
                              </span>
                              {item.fabric && item.fabric !== 'NONE' && (
                                <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500 shrink-0">
                                  {item.fabric}
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400 flex items-center gap-1 truncate">
                              <span>{item.barcode}</span>
                              {item.vendor_code && <span>• {item.vendor_code}</span>}
                            </div>
                          </div>

                          <span
                            className={`px-1.5 py-0.5 rounded-md font-mono font-bold text-[10px] shrink-0 ${
                              isLow
                                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                            }`}
                          >
                            {item.stock_quantity} pcs
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-100 dark:border-slate-700/60">
                          <div className="flex items-center gap-1 flex-wrap text-[10px]">
                            {item.is_speed_dial && item.speed_dial_code && (
                              <span
                                className="px-1 py-0.2 rounded bg-amber-100 text-amber-900 border border-amber-300 font-mono font-black"
                                title="Speed Dial Code"
                              >
                                ⚡{item.speed_dial_code}
                              </span>
                            )}
                            {item.size && (
                              <span className="px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-mono font-bold">
                                {item.size}
                              </span>
                            )}
                            {item.color && (
                              <span className="px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-medium">
                                {item.color}
                              </span>
                            )}
                            <span className="font-mono text-slate-400">₹{item.purchase_price}</span>
                            <span className="font-mono font-bold text-pink-600 dark:text-pink-400">₹{item.selling_price}</span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              tabIndex={-1}
                              onClick={() => handleAddExistingToBarcodeQueue(item)}
                              className={`p-1 rounded-md border transition-colors flex items-center justify-center ${
                                addedBarcodeToastId === item.id
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-pink-50 hover:bg-pink-600 text-pink-700 hover:text-white dark:bg-pink-950/50 dark:text-pink-300 dark:hover:bg-pink-600 border-pink-200 dark:border-pink-800'
                              }`}
                              title="Add 1 sticker to Barcode Print Queue (click again for +1)"
                            >
                              {addedBarcodeToastId === item.id ? <Check className="w-3.5 h-3.5" /> : <Barcode className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              tabIndex={-1}
                              onClick={() => handleStartQuickEdit(item)}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors ${
                                isEditingThis
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-slate-100 hover:bg-indigo-600 text-slate-700 hover:text-white dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-indigo-600'
                              }`}
                            >
                              {isEditingThis ? 'Editing' : 'Update'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="shrink-0 px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/70 text-[10px] text-slate-400 flex items-center justify-between">
                <span>Showing {liveInventoryItems.length} of {liveInventoryTotal}</span>
                <span>Newest first</span>
              </div>
            </div>
          )}

          {/* CENTER PANE: Clean, Properly Aligned Form */}
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 min-w-0">
            <div className="p-3.5 overflow-y-auto flex-1 space-y-2.5 text-xs">

              {/* SECTION 1: Name, Barcode & Short Code */}
              <div className="p-3 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
                <div className="grid grid-cols-12 gap-3 items-start">
                  <div className="col-span-8">
                    <div className="h-5 flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">
                        Product Name *
                      </label>
                      {(formData.name.trim() || parsedName.styleCode) && (
                        <div className="text-[10.5px] bg-white dark:bg-slate-900 px-2 py-0.2 rounded border border-slate-200 dark:border-slate-700 flex items-center gap-1 max-w-[260px] truncate">
                          <span className="text-slate-400">Tag:</span>
                          <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                            {[
                              formatSizeAndColor(selectedSizes[0], formData.color),
                              parsedName.styleCode || '',
                              formatStickerRate(formData.mrp || formData.selling_price || 0)
                            ].filter(Boolean).join(' | ')}
                          </span>
                        </div>
                      )}
                    </div>
                    <input
                      ref={nameInputRef}
                      type="text"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: capitalizeFirstWord(e.target.value) })}
                      placeholder="e.g. Cotton Kids Frock"
                      className="w-full h-8 px-3 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-pink-500 rounded-lg focus:outline-none font-semibold text-slate-900 dark:text-white"
                      required
                    />
                  </div>

                  <div className="col-span-4">
                    <div className="h-5 flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200">
                        Barcode *
                      </label>
                      {(activeEditProduct || (selectedSizes.length <= 1 && setVariants.length <= 1)) && (
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            const next = !showMultiBarcodePanel;
                            setShowMultiBarcodePanel(next);
                            if (next) setTimeout(() => multiBarcodeInputRef.current?.focus(), 60);
                          }}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition-colors ${
                            showMultiBarcodePanel || extraBarcodes.length > 0
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-50'
                          }`}
                          title="Add multiple pre-printed barcodes to this same product"
                        >
                          {extraBarcodes.length > 0 ? `+ Multi BC (${extraBarcodes.length})` : '+ Multi BC'}
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        value={formData.barcode}
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        onChange={(e) => setFormData({ ...formData, barcode: e.target.value })}
                        className="w-full h-8 px-2.5 pr-8 text-xs font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-pink-500 rounded-lg focus:outline-none"
                        placeholder="e.g. 890261127001"
                        required
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={handleRegenerateBarcode}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-pink-600 rounded transition-colors"
                        title="Generate next 12-digit barcode"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Multi-Barcode / Alias Barcode Scanner Panel (Single-SKU only) */}
                {showMultiBarcodePanel && (activeEditProduct || (selectedSizes.length <= 1 && setVariants.length <= 1)) && (
                  <div className="p-2.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-200 dark:border-indigo-800/70 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Barcode className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        <span className="text-[11px] font-bold text-indigo-900 dark:text-indigo-200">
                          Multiple Barcodes (Same Size &amp; Price)
                        </span>
                        {extraBarcodes.length > 0 && (
                          <span className="px-1.5 py-0.2 rounded-full bg-indigo-600 text-white text-[9.5px] font-bold">
                            +{extraBarcodes.length} extra
                          </span>
                        )}
                      </div>
                      <div className="flex items-center bg-white dark:bg-slate-900 rounded-md p-0.5 border border-indigo-200 dark:border-indigo-800 text-[10px]">
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            setMultiScanMode('COUNT');
                            setMultiScanCount(0);
                            setMultiBarcodeStatus('Scan Count reset to 0 — scan every piece to count Qty');
                          }}
                          className={`px-2 py-0.5 rounded font-bold transition-colors ${
                            multiScanMode === 'COUNT' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-indigo-600'
                          }`}
                        >
                          Scan &amp; Count (+1)
                        </button>
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            setMultiScanMode('COLLECT_ONLY');
                            setMultiBarcodeStatus('Collect mode: keeps your typed Qty unchanged');
                          }}
                          className={`px-2 py-0.5 rounded font-bold transition-colors ${
                            multiScanMode === 'COLLECT_ONLY' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-indigo-600'
                          }`}
                        >
                          Add Barcodes Only
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        ref={multiBarcodeInputRef}
                        type="text"
                        tabIndex={-1}
                        value={multiBarcodeInput}
                        onChange={(e) => setMultiBarcodeInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            e.stopPropagation();
                            handleMultiBarcodeScan(multiBarcodeInput);
                          }
                        }}
                        onBlur={() => {
                          if (extraBarcodes.length > 0) checkExtraBarcodesBatch(extraBarcodes);
                        }}
                        placeholder={multiScanMode === 'COUNT' ? 'Scan each piece here (Enter adds +1 Qty & new barcode)...' : 'Scan sample barcodes here (Qty unchanged)...'}
                        className="flex-1 h-8 px-2.5 text-xs font-mono font-bold bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 focus:border-indigo-600 rounded-lg focus:outline-none"
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => handleMultiBarcodeScan(multiBarcodeInput)}
                        className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px] shrink-0"
                      >
                        Add
                      </button>
                      {multiScanMode === 'COUNT' && multiScanCount > 0 && (
                        <span className="px-2 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-mono font-black text-[11px] shrink-0">
                          {multiScanCount} scanned
                        </span>
                      )}
                    </div>

                    {multiBarcodeStatus && (
                      <div className="text-[10.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                        {multiBarcodeStatus}
                      </div>
                    )}

                    {extraBarcodes.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {extraBarcodes.map((bc) => {
                          const conflictMsg = multiBarcodeConflicts[bc];
                          return (
                            <span
                              key={bc}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-[10.5px] font-bold border ${
                                conflictMsg
                                  ? 'bg-rose-100 text-rose-800 border-rose-400 dark:bg-rose-950 dark:text-rose-200 dark:border-rose-700'
                                  : 'bg-white text-slate-700 border-indigo-200 dark:bg-slate-900 dark:text-slate-200 dark:border-indigo-700'
                              }`}
                              title={conflictMsg || 'Alias barcode linked to this product'}
                            >
                              <span>{bc}</span>
                              {conflictMsg && <span className="font-sans text-[9.5px] text-rose-700 dark:text-rose-300">({conflictMsg})</span>}
                              <button
                                type="button"
                                tabIndex={-1}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => handleRemoveExtraBarcode(bc)}
                                className="text-slate-400 hover:text-rose-600"
                                title="Remove barcode"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Short Codes Bar */}
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
                  <div className="flex flex-wrap items-center gap-1">
                    <div className="flex items-center gap-1 mr-1">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Short Code</span>
                      {!activeEditProduct && (
                        <LockToggleButton
                          locked={isStyleCodeLocked}
                          onToggle={() => setIsStyleCodeLocked(!isStyleCodeLocked)}
                          title="Short Code Lock"
                        />
                      )}
                    </div>

                    {GARMENT_STYLE_OPTIONS.map((opt) => {
                      const isActive = parsedName.styleCodes.includes(opt.code);
                      const orderIdx = parsedName.styleCodes.indexOf(opt.code);
                      return (
                        <button
                          key={opt.code}
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            const nextCodeStr = toggleStyleCodeValue(formData.fabric, opt.code);
                            setFormData({ ...formData, fabric: nextCodeStr });
                            if (!activeEditProduct) setLockedStyleCode(nextCodeStr);
                          }}
                          className={`px-2 py-0.5 rounded-md text-[11px] transition-all border flex items-center gap-1 ${
                            isActive
                              ? 'bg-pink-600 text-white border-pink-600 font-bold'
                              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-pink-400 font-medium'
                          }`}
                          title={`${opt.label} (${opt.code})`}
                        >
                          <span>{opt.label}</span>
                          <span className="font-bold">({opt.code})</span>
                          {isActive && parsedName.styleCodes.length > 1 && (
                            <span className="text-[9px] bg-white/25 px-1 rounded">{orderIdx + 1}</span>
                          )}
                        </button>
                      );
                    })}

                    {customStyleCodes.map((code) => {
                      const isActive = parsedName.styleCodes.includes(code);
                      return (
                        <button
                          key={code}
                          type="button"
                          tabIndex={-1}
                          onClick={() => {
                            const nextCodeStr = toggleStyleCodeValue(formData.fabric, code);
                            setFormData({ ...formData, fabric: nextCodeStr });
                            if (!activeEditProduct) setLockedStyleCode(nextCodeStr);
                          }}
                          className={`px-2 py-0.5 rounded-md text-[11px] transition-all border flex items-center gap-1 ${
                            isActive
                              ? 'bg-pink-600 text-white border-pink-600 font-bold'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-pink-400 font-semibold'
                          }`}
                          title={`Custom Code (${code})`}
                        >
                          <span>{code}</span>
                          <span
                            onClick={(e) => handleRemoveCustomStyleCode(code, e)}
                            className={`ml-0.5 text-[10px] hover:text-rose-300 ${isActive ? 'text-white/80' : 'text-slate-400 hover:text-rose-500'}`}
                            title="Delete custom code"
                          >
                            ×
                          </span>
                        </button>
                      );
                    })}

                    {parsedName.styleCodes.length > 0 && (
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => {
                          setFormData({ ...formData, fabric: '' });
                          if (!activeEditProduct) setLockedStyleCode('');
                        }}
                        className="px-1.5 py-0.5 rounded text-[10.5px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        Clear
                      </button>
                    )}

                    <div className="inline-flex items-center gap-1 ml-0.5">
                      <input
                        type="text"
                        tabIndex={-1}
                        value={customStyleInput}
                        onChange={(e) => setCustomStyleInput(e.target.value.toUpperCase())}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomStyleCode();
                          }
                        }}
                        placeholder="Custom"
                        maxLength={6}
                        className="w-16 h-6 px-1.5 text-[11px] font-mono font-bold uppercase bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md focus:border-pink-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={handleAddCustomStyleCode}
                        className="h-6 px-2 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-md text-[11px] flex items-center gap-0.5"
                        title="Add custom short code"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Code</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* SECTION 2: Pricing & Stock (Single-Pc or Bulk Lot Mode) */}
              <div className={`p-3 rounded-xl border space-y-2 transition-colors ${
                isBulkLotMode
                  ? 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-300/90 dark:border-amber-800/70'
                  : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-800'
              }`}>
                <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-200/60 dark:border-slate-700/50">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Pricing &amp; Stock
                    </span>
                    {isBulkLotMode && (
                      <span className="text-[10.5px] font-bold text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/50 px-2 py-0.5 rounded-full">
                        Lot Cost Mode • Auto ÷ {effectiveLotQty} pc{effectiveLotQty === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={handleToggleBulkLotMode}
                    title="Enter total lot cost & transport for all pieces and auto-calculate per-piece cost"
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border transition-all ${
                      isBulkLotMode
                        ? 'bg-amber-600 hover:bg-amber-500 text-white border-amber-600 shadow-xs'
                        : 'bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    <Package className="w-3.5 h-3.5" />
                    <span>{isBulkLotMode ? 'Bulk / Lot: ON' : 'Bulk / Lot Cost'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-3 items-start">
                <div>
                  <div className="h-5 flex items-center justify-between mb-1">
                    <label className={`font-bold truncate ${isBulkLotMode ? 'text-amber-800 dark:text-amber-300' : 'text-slate-600 dark:text-slate-300'}`}>
                      {isBulkLotMode
                        ? 'Total Lot Cost (₹)'
                        : quickEditProduct && quickAddQty > 0 ? 'Batch Cost (₹)' : 'Purchase Cost (₹)'}
                    </label>
                    {quickEditProduct && (
                      <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400 font-bold shrink-0">
                        AVCO ₹{quickOldAvco.toFixed(0)}
                      </span>
                    )}
                  </div>
                  {isBulkLotMode ? (
                    <input
                      type="number"
                      step="any"
                      value={bulkTotalCost || ''}
                      onFocus={(e) => e.currentTarget.select()}
                      onClick={(e) => e.currentTarget.select()}
                      onChange={(e) => setBulkTotalCost(Math.max(0, parseFloat(e.target.value) || 0))}
                      placeholder="e.g. 113"
                      className="w-full h-8 px-2.5 font-mono font-bold bg-white dark:bg-slate-900 border-2 border-amber-400 dark:border-amber-700 focus:border-amber-600 rounded-lg focus:outline-none"
                      min="0"
                    />
                  ) : (
                    <input
                      type="number"
                      step="any"
                      value={formData.purchase_price || ''}
                      onFocus={(e) => e.currentTarget.select()}
                      onClick={(e) => e.currentTarget.select()}
                      onChange={(e) => handlePriceChange(parseFloat(e.target.value) || 0, formData.transportation_cost, formData.selling_price)}
                      placeholder="0"
                      className="w-full h-8 px-2.5 font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-pink-500 rounded-lg focus:outline-none"
                      min="0"
                    />
                  )}
                </div>

                <div>
                  <div className="h-5 flex items-center justify-between mb-1">
                    <label className={`font-bold truncate ${isBulkLotMode ? 'text-amber-800 dark:text-amber-300' : 'text-slate-600 dark:text-slate-300'}`}>
                      {isBulkLotMode ? 'Total Transport (₹)' : 'Transport (₹)'}
                    </label>
                    {!activeEditProduct && !isBulkLotMode && (
                      <LockToggleButton
                        locked={isTransportationLocked}
                        onToggle={() => setIsTransportationLocked(!isTransportationLocked)}
                        title="Transport Cost Lock"
                      />
                    )}
                  </div>
                  {isBulkLotMode ? (
                    <input
                      type="number"
                      step="any"
                      value={bulkTotalTransport || ''}
                      onFocus={(e) => e.currentTarget.select()}
                      onClick={(e) => e.currentTarget.select()}
                      onChange={(e) => setBulkTotalTransport(Math.max(0, parseFloat(e.target.value) || 0))}
                      placeholder="e.g. 10"
                      className="w-full h-8 px-2.5 font-mono font-bold bg-white dark:bg-slate-900 border-2 border-amber-400 dark:border-amber-700 focus:border-amber-600 rounded-lg focus:outline-none"
                      min="0"
                    />
                  ) : (
                    <input
                      type="number"
                      step="any"
                      value={formData.transportation_cost || ''}
                      onFocus={(e) => e.currentTarget.select()}
                      onClick={(e) => e.currentTarget.select()}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value) || 0;
                        if (!activeEditProduct && isTransportationLocked) {
                          setLockedTransportationCost(val);
                        }
                        handlePriceChange(formData.purchase_price, val, formData.selling_price);
                      }}
                      placeholder="0"
                      className="w-full h-8 px-2.5 font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-pink-500 rounded-lg focus:outline-none"
                      min="0"
                    />
                  )}
                </div>

                <div>
                  <div className="h-5 flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-600 dark:text-slate-300 truncate">
                      {isBulkLotMode ? 'Selling / Pc (₹) *' : 'Selling Price (₹) *'}
                    </label>
                  </div>
                  <input
                    type="number"
                    value={formData.selling_price || ''}
                    onFocus={(e) => e.currentTarget.select()}
                    onClick={(e) => e.currentTarget.select()}
                    onChange={(e) => handlePriceChange(formData.purchase_price, formData.transportation_cost, parseFloat(e.target.value) || 0)}
                    placeholder="0"
                    className="w-full h-8 px-2.5 font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-pink-500 rounded-lg focus:outline-none"
                    required
                    min="1"
                  />
                </div>

                <div>
                  {quickEditProduct ? (
                    <div>
                      <div className="h-5 flex items-center justify-between mb-1">
                        <label className="font-bold text-indigo-700 dark:text-indigo-300 truncate">
                          + Add Qty (Now: {quickOldStock})
                        </label>
                        {quickAddQty > 0 && (
                          <span className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950 px-1.5 rounded shrink-0">
                            → {quickNewTotalStock}
                          </span>
                        )}
                      </div>
                      <input
                        ref={restockQtyInputRef}
                        type="number"
                        value={restockAddQty === 0 ? '' : restockAddQty}
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        onChange={(e) => {
                          const qtyVal = Math.max(0, parseInt(e.target.value, 10) || 0);
                          setRestockAddQty(qtyVal);
                          setMultiScanCount(qtyVal);
                          multiScanFreshStartRef.current = false;
                        }}
                        placeholder="+0"
                        className="w-full h-8 px-2.5 font-mono font-bold bg-indigo-50/70 dark:bg-indigo-950/40 border-2 border-indigo-400 dark:border-indigo-700 focus:border-indigo-600 rounded-lg focus:outline-none text-indigo-900 dark:text-white"
                        min="0"
                      />
                      {quickAddQty > 0 && isBarcodeQueueEnabled ? (
                        <label className="mt-1 flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-300 font-semibold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={queueRestockStickers}
                            onChange={(e) => setQueueRestockStickers(e.target.checked)}
                            className="w-3 h-3 text-emerald-600 rounded"
                          />
                          <span>Queue +{quickAddQty} stickers</span>
                        </label>
                      ) : quickAddQty === 0 ? (
                        <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-slate-500">
                          <span>Exact Stock:</span>
                          <input
                            type="number"
                            min="0"
                            value={formData.stock_quantity}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => setFormData({ ...formData, stock_quantity: Math.max(0, parseInt(e.target.value, 10) || 0) })}
                            className="w-14 px-1.5 py-0.2 font-mono font-bold text-right bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <>
                      <div className="h-5 flex items-center justify-between mb-1">
                        <label className="font-bold text-slate-600 dark:text-slate-300 truncate">
                          Quantity (Pcs) *
                        </label>
                      </div>
                      <input
                        type="number"
                        value={formData.stock_quantity || ''}
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        onChange={(e) => {
                          const qv = Math.max(1, parseInt(e.target.value, 10) || 1);
                          handleUpperStockQtyChange(qv);
                          setMultiScanCount(qv);
                          multiScanFreshStartRef.current = false;
                        }}
                        placeholder="1"
                        className="w-full h-8 px-2.5 font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-pink-500 rounded-lg focus:outline-none"
                        min={product ? 0 : 1}
                        required
                      />
                    </>
                  )}
                </div>
                </div>

                {isBulkLotMode && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-amber-300/80 dark:border-amber-800/70 text-[11px] font-mono">
                    <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-200">
                      <span className="font-sans font-bold text-amber-700 dark:text-amber-300">Per Pc Auto-Calc:</span>
                      <span>Purchase <strong>₹{lotPreviewValues.unitPurchase.toFixed(2)}</strong></span>
                      <span>+</span>
                      <span>Transport <strong>₹{lotPreviewValues.unitTransport.toFixed(2)}</strong></span>
                      <span>=</span>
                      <span className="text-slate-900 dark:text-white font-bold">Cost ₹{lotPreviewValues.effectiveCost.toFixed(2)}/pc</span>
                      {!activeEditProduct && setVariants.length > 1 && (
                        <span className="font-sans text-[10px] text-amber-700 dark:text-amber-400">(across {setVariants.length} sizes)</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {formData.selling_price > 0 && (
                        <span className={(formData.selling_price - lotPreviewValues.effectiveCost) >= 0 ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold'}>
                          Profit ₹{(formData.selling_price - lotPreviewValues.effectiveCost).toFixed(2)}/pc ({lotPreviewValues.margin}%)
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 3: Category, Subcategory, Vendor & Color (Cleanly Aligned 4-Column Row) */}
              <div className="grid grid-cols-4 gap-3 items-start">
                <div>
                  <div className="h-5 flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-700 dark:text-slate-200">Category</label>
                    {!activeEditProduct && (
                      <LockToggleButton
                        locked={isCategoryLocked}
                        onToggle={() => setIsCategoryLocked(!isCategoryLocked)}
                        title="Category Lock"
                      />
                    )}
                  </div>
                  <select
                    value={formData.category_id || ''}
                    onChange={(e) => {
                      const catId = parseInt(e.target.value) || undefined;
                      const catObj = categories.find(c => c.id === catId);
                      const subId = catObj?.subcategories[0]?.id || undefined;
                      setFormData({
                        ...formData,
                        category_id: catId,
                        subcategory_id: subId
                      });
                      if (!activeEditProduct) {
                        setLockedCategoryId(catId);
                        setLockedSubcategoryId(subId);
                      }
                    }}
                    className="w-full h-8 px-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold"
                  >
                    <option value="">Select Category</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="h-5 flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-700 dark:text-slate-200">Sub Category</label>
                  </div>
                  <select
                    value={formData.subcategory_id || ''}
                    onChange={(e) => {
                      const subId = parseInt(e.target.value) || undefined;
                      setFormData({ ...formData, subcategory_id: subId });
                      if (!activeEditProduct) setLockedSubcategoryId(subId);
                    }}
                    className="w-full h-8 px-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold"
                  >
                    <option value="">Select Subcategory</option>
                    {subcategoriesList.map((sc) => (
                      <option key={sc.id} value={sc.id}>{sc.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="h-5 flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                      <Truck className="w-3 h-3 text-pink-500" />
                      <span>Vendor</span>
                    </label>
                    {!activeEditProduct && (
                      <LockToggleButton
                        locked={isVendorLocked}
                        onToggle={() => setIsVendorLocked(!isVendorLocked)}
                        title="Vendor Lock"
                      />
                    )}
                  </div>
                  <input
                    type="text"
                    list="vendors-datalist"
                    value={formData.vendor_code}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormData({ ...formData, vendor_code: val });
                      if (!activeEditProduct) setLockedVendorCode(val);
                    }}
                    placeholder="e.g. VEN-001"
                    className="w-full h-8 px-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg font-mono text-xs font-semibold"
                  />
                  <datalist id="vendors-datalist">
                    {vendors.map(v => (
                      <option key={v.id} value={v.vendor_code || v.name}>{v.name} ({v.vendor_code || 'No code'})</option>
                    ))}
                  </datalist>
                </div>

                <div>
                  <div className="h-5 flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-700 dark:text-slate-200">Color</label>
                  </div>
                  <input
                    type="text"
                    value={formData.color}
                    onChange={(e) => setFormData({ ...formData, color: capitalizeFirstWord(e.target.value) })}
                    placeholder="e.g. Red, Pink, Blue"
                    className="w-full h-8 px-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg font-medium"
                  />
                </div>
              </div>

              {/* SECTION 4: Sizes Bar */}
              <div className="p-2.5 bg-slate-50/70 dark:bg-slate-800/40 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <label className="font-bold text-slate-700 dark:text-slate-200">Sizes</label>
                    {!activeEditProduct && (
                      <LockToggleButton
                        locked={isSizeLocked}
                        onToggle={() => setIsSizeLocked(!isSizeLocked)}
                        title="Sizes Lock"
                      />
                    )}
                    {selectedSizes.length > 0 && (
                      <>
                        <span className="text-[10.5px] bg-pink-100 dark:bg-pink-950 text-pink-700 dark:text-pink-300 px-2 py-0.2 rounded-full font-bold">
                          {selectedSizes.join(', ')}
                        </span>
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={handleClearSizes}
                          className="w-5 h-5 rounded-md flex items-center justify-center border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-400 hover:text-rose-600 hover:border-rose-300 transition-colors"
                          title="Reset selected sizes"
                        >
                          <RotateCcw className="w-3 h-3" />
                        </button>
                      </>
                    )}
                    {!activeEditProduct && selectedSizes.length === 1 && setVariants.length === 1 && (
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => handleAddVariantRowForSize(selectedSizes[0])}
                        className="text-[10.5px] px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-slate-800 dark:text-indigo-300 border border-indigo-200 dark:border-slate-700 font-bold flex items-center gap-1 transition-colors"
                        title="Split this size into multiple color pieces"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Color Variant</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      tabIndex={-1}
                      placeholder="Custom size (e.g. 4-5Y)"
                      value={customSize}
                      onChange={(e) => setCustomSize(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomSize();
                        }
                      }}
                      className="w-36 h-6 px-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md text-[11px]"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={handleAddCustomSize}
                      className="h-6 px-2 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-md text-[11px]"
                    >
                      + Size
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1">
                  {PRESET_SIZES.map((sz) => {
                    const isFreeSize = sz === 'Free Size';
                    const isSelected = selectedSizes.includes(sz) || (isFreeSize && selectedSizes.includes('F SZ'));
                    return (
                      <button
                        type="button"
                        tabIndex={-1}
                        key={sz}
                        onClick={() => toggleSize(sz)}
                        className={`px-2 py-0.5 rounded-md font-bold font-mono text-[11px] transition-all ${
                          isSelected
                            ? 'bg-pink-600 text-white shadow-2xs'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-pink-300'
                        }`}
                      >
                        {sz}
                      </button>
                    );
                  })}
                </div>

                {/* Clean, Compact Set Breakdown Table */}
                {setVariants.length > 1 && (
                  <div className="mt-2 p-2.5 bg-white dark:bg-slate-900 rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 space-y-2 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                          <Package className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          <span>Set Breakdown ({setVariants.length} variants)</span>
                        </span>
                        <span className="text-[10px] bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800 font-bold px-2 py-0.2 rounded-full font-mono">
                          Total {setVariants.reduce((sum, v) => sum + (v.quantity || 1), 0)} pcs
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-400">
                        Color • Qty • Optional Speed Dial
                      </span>
                    </div>

                    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 max-h-48 overflow-y-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-slate-50 dark:bg-slate-800/90 text-slate-500 dark:text-slate-300 font-bold uppercase text-[9.5px] sticky top-0 z-10 border-b border-slate-200 dark:border-slate-700">
                          <tr>
                            <th className="py-1 px-2 w-14">Size</th>
                            <th className="py-1 px-2">Color</th>
                            <th className="py-1 px-1.5 w-14 text-center">Qty</th>
                            <th className="py-1 px-2 w-24 text-center">Speed Dial</th>
                            <th className="py-1 px-2 text-right whitespace-nowrap w-22">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {setVariants.map((v) => (
                            <tr key={v.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                              <td className="py-0.5 px-2 align-middle">
                                <span className="inline-flex items-center justify-center min-w-[30px] h-6 px-1.5 bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 rounded border border-indigo-200/80 dark:border-indigo-800 font-mono font-bold text-[10.5px] whitespace-nowrap">
                                  {v.size || '-'}
                                </span>
                              </td>
                              <td className="py-0.5 px-2 align-middle">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    list="variant-quick-colors"
                                    value={v.color}
                                    onChange={(e) => handleVariantColorChange(v.id, e.target.value)}
                                    placeholder="Color..."
                                    className="w-full min-w-[78px] max-w-[112px] h-6 px-1.5 text-[11px] font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 focus:outline-none"
                                  />
                                  <div className="hidden sm:flex items-center gap-1 shrink-0">
                                    {[
                                      { name: 'Red', hex: '#EF4444', border: 'border-black/15' },
                                      { name: 'Blue', hex: '#3B82F6', border: 'border-black/15' },
                                      { name: 'Pink', hex: '#EC4899', border: 'border-black/15' },
                                      { name: 'Yellow', hex: '#EAB308', border: 'border-black/15' },
                                      { name: 'Green', hex: '#22C55E', border: 'border-black/15' },
                                      { name: 'Orange', hex: '#F97316', border: 'border-black/15' },
                                      { name: 'Purple', hex: '#A855F7', border: 'border-black/15' },
                                      { name: 'White', hex: '#FFFFFF', border: 'border-slate-300 dark:border-slate-500' },
                                      { name: 'Black', hex: '#1E293B', border: 'border-black/20' }
                                    ].map(qc => (
                                      <button
                                        key={qc.name}
                                        type="button"
                                        tabIndex={-1}
                                        onClick={() => handleVariantColorChange(v.id, qc.name)}
                                        title={qc.name}
                                        style={{ backgroundColor: qc.hex }}
                                        className={`w-3 h-3 rounded-full transition-transform hover:scale-110 shrink-0 ${
                                          v.color.toLowerCase() === qc.name.toLowerCase()
                                            ? 'ring-2 ring-offset-1 ring-indigo-600 dark:ring-offset-slate-900 scale-110'
                                            : `opacity-80 hover:opacity-100 border ${qc.border}`
                                        }`}
                                      />
                                    ))}
                                  </div>
                                </div>
                              </td>
                              <td className="py-0.5 px-1.5 text-center align-middle">
                                <input
                                  type="number"
                                  min="1"
                                  value={v.quantity}
                                  onFocus={(e) => e.currentTarget.select()}
                                  onChange={(e) => handleVariantQtyChange(v.id, parseInt(e.target.value) || 1)}
                                  className="w-12 h-6 px-1 text-[11px] font-bold font-mono text-center bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 focus:outline-none"
                                />
                              </td>
                              <td className="py-0.5 px-2 align-middle">
                                <input
                                  ref={(el) => { variantSpeedDialInputRefs.current[v.id] = el; }}
                                  type="text"
                                  value={v.speed_dial_code || ''}
                                  onChange={(e) => handleVariantSpeedDialChange(v.id, e.target.value)}
                                  onBlur={() => validateSingleVariantSpeedDial(v.id, v.speed_dial_code || '', setVariants)}
                                  placeholder="Optional"
                                  className={`w-full h-6 px-1.5 text-[10.5px] font-mono font-bold uppercase text-center rounded border focus:outline-none ${
                                    variantSpeedDialErrors[v.id]
                                      ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-700 dark:text-rose-300'
                                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500'
                                  }`}
                                />
                                {variantSpeedDialErrors[v.id] && (
                                  <div className="text-[9px] text-rose-600 dark:text-rose-400 font-semibold leading-tight mt-0.5 truncate max-w-[100px]" title={variantSpeedDialErrors[v.id]}>
                                    {variantSpeedDialErrors[v.id]}
                                  </div>
                                )}
                              </td>
                              <td className="py-0.5 px-2 text-right align-middle whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
                                  <button
                                    type="button"
                                    tabIndex={-1}
                                    onClick={() => handleAddVariantRowForSize(v.size)}
                                    className="h-6 px-1.5 text-[10px] font-bold text-indigo-700 hover:text-white dark:text-indigo-300 bg-indigo-50 hover:bg-indigo-600 dark:bg-indigo-950/70 dark:hover:bg-indigo-600 rounded border border-indigo-200 dark:border-indigo-800 whitespace-nowrap transition-colors inline-flex items-center"
                                    title="Add another color for this size"
                                  >
                                    + Color
                                  </button>
                                  <button
                                    type="button"
                                    tabIndex={-1}
                                    onClick={() => handleRemoveVariantRow(v.id)}
                                    className="w-6 h-6 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded transition-colors"
                                    title="Remove variant"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <datalist id="variant-quick-colors">
                      {QUICK_COLORS.map(qc => (
                        <option key={qc} value={qc} />
                      ))}
                    </datalist>
                  </div>
                )}
              </div>

              {/* SECTION 5: Season / Low Stock / Speed Dial & GST Rates (Clean Equal Alignment) */}
              <div className="grid grid-cols-12 gap-3 items-stretch">
                {/* Left 6 cols: Season, Low Stock, Speed Dial */}
                <div className="col-span-6 grid grid-cols-3 gap-2.5 p-2.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                  <div>
                    <div className="h-5 flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200 text-[11px]">
                        Season / Tag
                      </label>
                      {!activeEditProduct && (
                        <LockToggleButton
                          locked={isSeasonLocked}
                          onToggle={() => setIsSeasonLocked(!isSeasonLocked)}
                          title="Season Lock"
                        />
                      )}
                    </div>
                    <select
                      value={formData.season}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormData({ ...formData, season: val });
                        if (!activeEditProduct) setLockedSeason(val);
                      }}
                      className="w-full h-7 px-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-semibold text-[11px]"
                    >
                      {FESTIVAL_PRESETS.map((fest) => (
                        <option key={fest} value={fest}>{fest}</option>
                      ))}
                    </select>
                    {formData.season === 'Custom' && (
                      <input
                        type="text"
                        placeholder="Custom season..."
                        value={formData.custom_season}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFormData({ ...formData, custom_season: val });
                          if (!activeEditProduct) setLockedCustomSeason(val);
                        }}
                        className="w-full mt-1 px-2 py-0.5 bg-white dark:bg-slate-900 border rounded text-[10.5px]"
                      />
                    )}
                  </div>

                  <div>
                    <div className="h-5 flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200 text-[11px]">
                        Low Stock
                      </label>
                      {!activeEditProduct && (
                        <LockToggleButton
                          locked={isMinStockLocked}
                          onToggle={() => setIsMinStockLocked(!isMinStockLocked)}
                          title="Low Stock Alert Lock"
                        />
                      )}
                    </div>
                    {formData.min_stock_alert < 0 ? (
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => setFormData({ ...formData, min_stock_alert: 3 })}
                        className="w-full h-7 px-2 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:border-emerald-500 rounded-lg font-mono text-[10.5px] font-bold text-slate-600 dark:text-slate-300 flex items-center justify-between cursor-pointer"
                        title="Low Stock alert is currently muted for this batch. Click to turn back on (3)."
                      >
                        <span>Alerts Off</span>
                        <span className="text-emerald-600 dark:text-emerald-400">Turn On</span>
                      </button>
                    ) : (
                      <input
                        type="number"
                        value={formData.min_stock_alert}
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '') {
                            setFormData({ ...formData, min_stock_alert: 0 });
                            if (!activeEditProduct) setLockedMinStockAlert(0);
                            return;
                          }
                          const parsed = parseInt(raw, 10);
                          const nextVal = Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
                          setFormData({
                            ...formData,
                            min_stock_alert: nextVal
                          });
                          if (!activeEditProduct) setLockedMinStockAlert(nextVal);
                        }}
                        className="w-full h-7 px-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-pink-500 rounded-lg font-mono text-[11px] focus:outline-none"
                        min="0"
                      />
                    )}
                  </div>

                  <div>
                    <div className="h-5 flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200 text-[11px]">
                        Speed Dial
                      </label>
                      {isMultiSizeActive && (
                        <span className="text-[9.5px] font-bold text-indigo-600 dark:text-indigo-400">
                          Per-row ↑
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 h-7">
                      <input
                        type="checkbox"
                        tabIndex={-1}
                        disabled={isMultiSizeActive}
                        checked={isMultiSizeActive ? false : formData.is_speed_dial}
                        onChange={(e) => setFormData({ ...formData, is_speed_dial: e.target.checked })}
                        className="w-3.5 h-3.5 text-pink-600 rounded border-slate-300 shrink-0 disabled:opacity-40"
                      />
                      <input
                        type="text"
                        placeholder={isMultiSizeActive ? 'Use table ↑' : '#1 / M1'}
                        value={isMultiSizeActive ? '' : formData.speed_dial_code}
                        disabled={isMultiSizeActive || !formData.is_speed_dial}
                        onChange={(e) => setFormData({ ...formData, speed_dial_code: e.target.value.toUpperCase() })}
                        className="w-full h-7 px-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-mono text-[11px] uppercase disabled:opacity-40"
                      />
                    </div>
                  </div>
                </div>

                {/* Right 6 cols: Compact GST Rates */}
                <div className="col-span-6 p-2.5 rounded-xl bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/40 flex flex-col justify-between">
                  <div className="h-5 flex items-center justify-between mb-1">
                    <span className="font-bold text-slate-800 dark:text-white flex items-center gap-1 text-[11px]">
                      <Percent className="w-3.5 h-3.5 text-emerald-600" />
                      <span>GST Rate</span>
                    </span>
                    <div className="flex items-center gap-1">
                      {GST_PRESETS.map((rate) => (
                        <button
                          type="button"
                          tabIndex={-1}
                          key={rate}
                          onClick={() => handleTotalGstChange(rate)}
                          className={`px-1.5 py-0.2 rounded text-[10px] font-bold font-mono transition-all ${
                            formData.gst_percent === rate
                              ? 'bg-emerald-600 text-white'
                              : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {rate}%
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="h-7 flex items-center bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2">
                      <span className="text-[10px] text-slate-400 font-bold mr-1">Total</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={formData.gst_percent === 0 ? '' : formData.gst_percent}
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        onChange={(e) => handleTotalGstChange(parseFloat(e.target.value) || 0)}
                        placeholder="0"
                        className="w-full font-mono font-bold text-right text-[11px] bg-transparent focus:outline-none"
                      />
                      <span className="text-[10px] text-slate-400 ml-0.5">%</span>
                    </div>

                    <div className="h-7 flex items-center bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2">
                      <span className="text-[10px] text-slate-400 font-bold mr-1">CGST</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={formData.cgst_percent === 0 ? '' : formData.cgst_percent}
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        onChange={(e) => handleCgstChange(parseFloat(e.target.value) || 0)}
                        placeholder="0"
                        className="w-full font-mono font-bold text-right text-[11px] bg-transparent focus:outline-none"
                      />
                      <span className="text-[10px] text-slate-400 ml-0.5">%</span>
                    </div>

                    <div className="h-7 flex items-center bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg px-2">
                      <span className="text-[10px] text-slate-400 font-bold mr-1">SGST</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={formData.sgst_percent === 0 ? '' : formData.sgst_percent}
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        onChange={(e) => handleSgstChange(parseFloat(e.target.value) || 0)}
                        placeholder="0"
                        className="w-full font-mono font-bold text-right text-[11px] bg-transparent focus:outline-none"
                      />
                      <span className="text-[10px] text-slate-400 ml-0.5">%</span>
                    </div>
                  </div>
                </div>
              </div>

            </div>

          {/* Smart Price-Change Guard Banner (Option 3) */}
          {isQuickPriceChanged && quickEditProduct && (
            <div className="mx-3 mb-2 p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-2 shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="text-[11px] leading-snug">
                    <div className="font-bold text-amber-900 dark:text-amber-200">
                      Selling Price Changed (₹{quickEditProduct.selling_price} → ₹{formData.selling_price}) ? Old Shelf Tag Mismatch Guard!
                    </div>
                    <div className="text-amber-800/90 dark:text-amber-300">
                      Existing <strong>{quickOldStock}</strong> pcs on shelf carry barcode <strong className="font-mono">{quickEditProduct.barcode}</strong> printed at <strong>₹{quickEditProduct.selling_price}</strong>.
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setPriceChangeStrategy('NEW_BATCH')}
                  className={`px-3 py-1.5 rounded-lg text-left border transition-all cursor-pointer ${
                    priceChangeStrategy === 'NEW_BATCH'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-amber-200 dark:border-amber-800 hover:border-amber-400'
                  }`}
                >
                  <div className="text-[11px] font-bold">
                    1. Save as New Barcode Batch (Recommended)
                  </div>
                  <div className={`text-[9.5px] ${priceChangeStrategy === 'NEW_BATCH' ? 'text-amber-100' : 'text-slate-400'}`}>
                    Fresh 890 barcode for +{quickAddQty > 0 ? quickAddQty : Math.max(1, formData.stock_quantity || 1)} pcs • keeps ₹{quickEditProduct.selling_price} shelf tags safe
                  </div>
                </button>

                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setPriceChangeStrategy('UPDATE_EXISTING')}
                  className={`px-3 py-1.5 rounded-lg text-left border transition-all cursor-pointer ${
                    priceChangeStrategy === 'UPDATE_EXISTING'
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-amber-200 dark:border-amber-800 hover:border-slate-400'
                  }`}
                >
                  <div className="text-[11px] font-bold">
                    2. Update Existing &amp; Re-Tag Stock
                  </div>
                  <div className={`text-[9.5px] ${priceChangeStrategy === 'UPDATE_EXISTING' ? 'text-slate-300 dark:text-slate-600' : 'text-slate-400'}`}>
                    Updates item to ₹{formData.selling_price} (Moving AVCO)
                  </div>
                </button>
              </div>

              {priceChangeStrategy === 'NEW_BATCH' && (
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200 cursor-pointer pl-0.5">
                  <input
                    type="checkbox"
                    checked={muteOldBatchOnNew}
                    onChange={(e) => setMuteOldBatchOnNew(e.target.checked)}
                    className="w-3.5 h-3.5 text-amber-600 rounded"
                  />
                  <span>Hide old ₹{quickEditProduct.selling_price} batch ({quickEditProduct.barcode}) from Low Stock alerts</span>
                </label>
              )}

              {priceChangeStrategy === 'UPDATE_EXISTING' && quickOldStock > 0 && isBarcodeQueueEnabled && (
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200 cursor-pointer pl-0.5">
                  <input
                    type="checkbox"
                    checked={queueExistingRetagStickers}
                    onChange={(e) => setQueueExistingRetagStickers(e.target.checked)}
                    className="w-3.5 h-3.5 text-amber-600 rounded"
                  />
                  <span>Also queue +{quickOldStock} re-tag stickers for existing shelf pieces (Total stickers: {quickAddQty + quickOldStock})</span>
                </label>
              )}
            </div>
          )}

          {isEditPriceChanged && product && (
            <div className="mx-3 mb-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-center gap-2 text-[11px] text-amber-800 dark:text-amber-300 font-medium">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>Selling price changed (₹{product.selling_price} → ₹{formData.selling_price}) ? remember to print updated ₹{formData.selling_price} barcode stickers for shelf pieces.</span>
            </div>
          )}

          {/* Sticky Footer Submit Action */}
          <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center flex-wrap gap-3 text-xs font-mono text-slate-500">
              <span>
                {quickEditProduct && quickAddQty > 0 ? 'New AVCO:' : 'Cost:'}{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  ₹{quickPreviewAvco.toFixed(2)}
                </strong>
              </span>
              <span>
                Profit:{' '}
                <strong className={((formData.selling_price || 0) - quickPreviewAvco) >= 0 ? "text-emerald-600" : "text-rose-500"}>
                  ₹{((formData.selling_price || 0) - quickPreviewAvco).toFixed(2)}
                </strong>
              </span>
              <span>
                Margin:{' '}
                <strong className="text-emerald-600">
                  {quickPreviewAvco > 0 && formData.selling_price > 0
                    ? `${Math.round(((formData.selling_price - quickPreviewAvco) / quickPreviewAvco) * 10000) / 100}%`
                    : `${formData.margin_percent}%`}
                </strong>
              </span>
              {formData.gst_percent > 0 && formData.selling_price > 0 && (
                <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                  Tax: ₹{((formData.selling_price * formData.gst_percent) / 100).toFixed(2)}
                </span>
              )}
            </div>

            <div className="flex space-x-2 shrink-0">
              {quickEditProduct ? (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={handleCancelQuickEdit}
                  className="px-3.5 py-1.5 bg-white hover:bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs"
                >
                  Cancel Update
                </button>
              ) : (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={onClose}
                  className="px-4 py-1.5 bg-white hover:bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs"
                >
                  Close
                </button>
              )}
              <button
                type="submit"
                disabled={isSubmitting}
                className={`px-5 py-1.5 text-white font-bold rounded-xl text-xs shadow-md active:scale-95 transition-all ${
                  quickEditProduct
                    ? 'bg-indigo-600 hover:bg-indigo-500 shadow-indigo-600/20'
                    : 'bg-pink-600 hover:bg-pink-500 shadow-pink-600/20'
                }`}
              >
                {isSubmitting
                  ? 'Saving...'
                  : quickEditProduct
                  ? (isQuickPriceChanged && priceChangeStrategy === 'NEW_BATCH'
                      ? `Save New Batch (+${quickAddQty > 0 ? quickAddQty : Math.max(1, formData.stock_quantity || 1)} pcs)`
                      : quickAddQty > 0 ? `Update & +${quickAddQty} Stock` : 'Update & Continue')
                  : product
                  ? 'Update Product'
                  : '+ Save Product'}
              </button>
            </div>
          </div>
          </form>

          {/* Right Column: Live Barcode Print Queue Section (For Fast Continuous Entry) */}
          {!product && (
            <div className="w-[275px] xl:w-[295px] shrink-0 border-l border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 relative">
              <div className="absolute inset-0 flex flex-col">
                {/* Right Panel Header + ON/OFF Toggle */}
                <div className="shrink-0 p-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/80 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Barcode className="w-4 h-4 text-pink-600" />
                      <span className="font-bold text-xs text-slate-800 dark:text-white">
                        Barcode Print Queue
                      </span>
                    </div>

                    {/* ON / OFF Switch */}
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={toggleBarcodeQueueEnabled}
                      className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-black transition-all flex items-center gap-1 border ${
                        isBarcodeQueueEnabled
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-600'
                      }`}
                      title="Turn ON to automatically queue barcodes whenever you save a product"
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${isBarcodeQueueEnabled ? 'bg-white' : 'bg-slate-400'}`} />
                      <span>{isBarcodeQueueEnabled ? 'AUTO: ON' : 'AUTO: OFF'}</span>
                    </button>
                  </div>

                  {/* 2-UP Roll Status & Start Slot Selector */}
                  <div className="flex items-center justify-between gap-1.5 text-[10.5px] pt-1 border-t border-slate-100 dark:border-slate-700/60 flex-nowrap">
                    <div className="flex items-center gap-1 text-slate-500 whitespace-nowrap shrink-0">
                      <span>2-UP:</span>
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => setStartSlot('left')}
                        className={`px-1.5 py-0.5 rounded font-bold whitespace-nowrap ${
                          startSlot === 'left'
                            ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                            : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Left
                      </button>
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => setStartSlot('right')}
                        className={`px-1.5 py-0.5 rounded font-bold whitespace-nowrap ${
                          startSlot === 'right'
                            ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                            : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                        title="Use when left sticker on current row was already used"
                      >
                        Right 🔄
                      </button>
                    </div>

                    {barcodeQueue.length > 0 && (
                      <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                        {barcodeQueue.some(q => q.printed) && (
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={clearPrintedQueueItems}
                            title="Clear printed (red) items only"
                            className="p-1 rounded-md bg-rose-100 hover:bg-rose-200 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 border border-rose-300 dark:border-rose-800 transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => setBarcodeQueue([])}
                          className="text-rose-600 hover:text-rose-700 font-bold text-[10.5px] whitespace-nowrap"
                        >
                          Clear All
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Queue Items List (Scrolls after 4-5 items; locked to form height so modal never grows) */}
                <div
                  ref={queueListRef}
                  className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2 scroll-smooth"
                >
                  {barcodeQueue.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-3 text-slate-400 space-y-1.5">
                      <Printer className="w-7 h-7 opacity-35" />
                      <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        {isBarcodeQueueEnabled ? 'Queue is Ready (ON)' : 'Auto-Queue is OFF'}
                      </p>
                      <p className="text-[10.5px] leading-relaxed">
                        {isBarcodeQueueEnabled
                          ? 'Save products on the left (Enter) — they will appear here in exact order so you can adjust qty & print all at once.'
                          : 'Switch AUTO: ON above if you want saved products to queue here for barcode printing.'}
                      </p>
                    </div>
                  ) : (
                    barcodeQueue.map((item, idx) => {
                      const secondLinePreview = [
                        formatSizeAndColor(item.size, item.color),
                        item.styleCode || '',
                        formatStickerRate(item.mrp)
                      ]
                        .filter(Boolean)
                        .join(' | ');

                      return (
                        <div
                          key={item.uid}
                          className={`p-2 rounded-xl border shadow-2xs flex flex-col gap-1.5 transition-colors ${
                            item.printed
                              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700'
                              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1">
                                <span className="px-1.5 py-0.2 rounded bg-pink-50 dark:bg-pink-950 text-pink-600 font-mono font-black text-[10px]">
                                  #{idx + 1}
                                </span>
                                <span className="font-bold text-xs text-slate-800 dark:text-white truncate">
                                  {formatDisplayName(item.name)}
                                </span>
                                {item.printed && (
                                  <span
                                    className="w-2 h-2 rounded-full bg-rose-500 shrink-0 animate-pulse"
                                    title="Already printed — remove before adding new batch"
                                  />
                                )}
                              </div>
                              <div className="text-[10.5px] text-slate-500 dark:text-slate-400 font-medium truncate mt-0.5">
                                {secondLinePreview}
                              </div>
                            </div>

                            <button
                              type="button"
                              tabIndex={-1}
                              onClick={() => removeQueueItem(item.uid)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded"
                              title="Remove from queue"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-700/60">
                            <span className="text-[10px] font-mono font-bold text-slate-500">
                              {item.barcode}
                            </span>

                            {/* Quantity Decrease / Input / Increase */}
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => updateQueueItemCopies(item.uid, -1)}
                                className="w-6 h-6 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 flex items-center justify-center text-slate-700 dark:text-slate-200 font-bold"
                                title="Decrease sticker quantity"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <input
                                type="number"
                                tabIndex={-1}
                                min="1"
                                value={item.copies}
                                onFocus={(e) => e.currentTarget.select()}
                                onClick={(e) => e.currentTarget.select()}
                                onChange={(e) => updateQueueItemCopies(item.uid, parseInt(e.target.value) || 1, true)}
                                className="w-11 h-6 text-center font-mono font-black text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md"
                              />
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => updateQueueItemCopies(item.uid, 1)}
                                className="w-6 h-6 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 flex items-center justify-center text-slate-700 dark:text-slate-200 font-bold"
                                title="Increase sticker quantity"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Right Panel Bottom Print Action (Pinned flush at the bottom) */}
                <div className="mt-auto shrink-0 p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/90 space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-600 dark:text-slate-300">
                      Total: <strong className="text-slate-900 dark:text-white">{totalQueuedStickers} Sticker{totalQueuedStickers === 1 ? '' : 's'}</strong>
                    </span>
                    {totalQueuedStickers > 0 && (
                      <span
                        className={`font-bold text-[10.5px] px-1.5 py-0.2 rounded ${
                          (totalQueuedStickers + (startSlot === 'right' ? 1 : 0)) % 2 === 0
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {total2UpRows} Row{total2UpRows === 1 ? '' : 's'} • {(totalQueuedStickers + (startSlot === 'right' ? 1 : 0)) % 2 === 0 ? 'Full Row' : '1 Slot Open'}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    tabIndex={-1}
                    disabled={barcodeQueue.length === 0}
                    onClick={handlePrintQueuedBarcodes}
                    className="w-full py-2 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-pink-600 dark:hover:bg-pink-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md disabled:opacity-40 transition-all active:scale-95"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Print Barcodes ({totalQueuedStickers})</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

