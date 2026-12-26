import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  Alert,
  Switch,
} from 'react-native';
import { X, Sparkles, Camera, Printer, Layers, Lock, Unlock, Minimize2 } from 'lucide-react-native';
import { ResponsiveModalShell } from './ResponsiveModalShell';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { api } from '../services/api';
import { useTheme } from '../context/ThemeContext';
import { InventoryItem, CategoryItem, MobilePrintQueueItem } from '../types';

const SHORT_CODE_PRESETS = ['H/S', 'F/S', 'R/N', 'B/N', 'COL', 'BTN', 'HD', 'SKM', 'TP', 'FNC', 'CTN', 'DNM'];
const SIZE_PRESETS = ['NB', '0-3M', '3-6M', '6-12M', '1-2Y', '2-3Y', '3-4Y', 'S', 'M', 'L', 'XL', 'F SZ'];
const COLOR_PRESETS = ['Red', 'Pink', 'Blue', 'Navy', 'Black', 'White', 'Yellow', 'Green', 'Grey'];
const SEASON_PRESETS = ['All Season', 'Summer', 'Winter', 'Festive'];
const GST_PRESETS = [0, 5, 12, 18];

interface VariantRow {
  id: string;
  size: string;
  color: string;
  quantity: string;
  speedDial: string;
}

interface ProductFormModalProps {
  visible: boolean;
  editingItem: InventoryItem | null;
  categories: CategoryItem[];
  products: InventoryItem[];
  printQueue: MobilePrintQueueItem[];
  sessionBarcodesRef: React.MutableRefObject<Set<string>>;
  isMinimized?: boolean;
  onMinimizeChange?: (minimized: boolean) => void;
  onDraftNameChange?: (name: string) => void;
  onClose: () => void;
  onSaved: (info: { message: string; sendToQueue: boolean; createdProduct?: any; isEdit: boolean; keepOpen?: boolean }) => void;
}

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  visible,
  editingItem,
  categories,
  products,
  printQueue,
  sessionBarcodesRef,
  isMinimized = false,
  onMinimizeChange,
  onDraftNameChange,
  onClose,
  onSaved,
}) => {
  const { colors: themeColors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(themeColors, isDark), [themeColors, isDark]);

  const [prodName, setProdName] = useState('');
  const [prodBarcode, setProdBarcode] = useState('');
  const [prodCatId, setProdCatId] = useState<number | undefined>(undefined);
  const [prodSubcatId, setProdSubcatId] = useState<number | undefined>(undefined);
  const [prodFabric, setProdFabric] = useState('');
  const [prodSize, setProdSize] = useState('');
  const [prodColor, setProdColor] = useState('');
  const [prodSeason, setProdSeason] = useState('All Season');
  const [prodGst, setProdGst] = useState<number>(0);
  const [prodPurchase, setProdPurchase] = useState('');
  const [prodTransport, setProdTransport] = useState('');
  const [prodSelling, setProdSelling] = useState('');
  const [prodStock, setProdStock] = useState('1');
  const [editStockMode, setEditStockMode] = useState<'RESTOCK' | 'EXACT'>('RESTOCK');
  const [prodAddStock, setProdAddStock] = useState('');
  const [prodAlert, setProdAlert] = useState('3');
  const [prodVendorCode, setProdVendorCode] = useState('');
  const [prodSpeedDial, setProdSpeedDial] = useState('');
  const [speedDialError, setSpeedDialError] = useState<string | null>(null);
  const [useMultiSize, setUseMultiSize] = useState(false);
  const [variants, setVariants] = useState<VariantRow[]>([]);
  const [sendToQueue, setSendToQueue] = useState(true);
  const [queueCopies, setQueueCopies] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [multiScanOpen, setMultiScanOpen] = useState(false);
  const [showMultiBc, setShowMultiBc] = useState(false);
  const [extraBarcodes, setExtraBarcodes] = useState<string[]>([]);
  const [extraBcInput, setExtraBcInput] = useState('');
  const [extraBcMode, setExtraBcMode] = useState<'COUNT' | 'COLLECT_ONLY'>('COUNT');
  const [extraBcScanCount, setExtraBcScanCount] = useState(0);
  const [extraBcConflicts, setExtraBcConflicts] = useState<Record<string, string>>({});
  const [inlineToast, setInlineToast] = useState<string | null>(null);

  // Add-mode Field Locks (keep repeatable attributes across back-to-back adds)
  const [lockCategory, setLockCategory] = useState(true);
  const [lockShortCodes, setLockShortCodes] = useState(true);
  const [lockSeasonGst, setLockSeasonGst] = useState(true);
  const [lockTransport, setLockTransport] = useState(true);
  const [lockAlert, setLockAlert] = useState(true);
  const [lockVendor, setLockVendor] = useState(true);
  const [lockSizes, setLockSizes] = useState(false);

  const sessionInitRef = useRef<{ visible: boolean; editingId: number | null }>({
    visible: false,
    editingId: null,
  });

  useEffect(() => {
    if (!visible) {
      sessionInitRef.current = { visible: false, editingId: null };
      setInlineToast(null);
      return;
    }
    const curEditId = editingItem ? editingItem.id : null;
    if (sessionInitRef.current.visible && sessionInitRef.current.editingId === curEditId) {
      return;
    }
    sessionInitRef.current = { visible: true, editingId: curEditId };
    setInlineToast(null);
    if (editingItem) {
      setProdName(editingItem.name || '');
      setProdBarcode(editingItem.barcode === '—' ? '' : editingItem.barcode || '');
      setProdCatId(editingItem.category_id);
      setProdSubcatId(editingItem.subcategory_id);
      setProdFabric(editingItem.fabric || '');
      setProdSize(editingItem.size || '');
      setProdColor(editingItem.color || '');
      setProdSeason(editingItem.season || 'All Season');
      setProdGst(editingItem.gst_percent || 0);
      setProdPurchase(editingItem.purchase_price ? String(editingItem.purchase_price) : '');
      setProdTransport(editingItem.transportation_cost ? String(editingItem.transportation_cost) : '');
      setProdSelling(editingItem.selling_price ? String(editingItem.selling_price) : '');
      setProdStock(String(editingItem.current_stock ?? 0));
      setEditStockMode('RESTOCK');
      setProdAddStock('');
      setProdAlert(String(editingItem.min_stock ?? 3));
      setProdVendorCode(editingItem.vendor_code || '');
      setProdSpeedDial(editingItem.speed_dial_code || '');
      setSpeedDialError(null);
      setUseMultiSize(false);
      setVariants([]);
      setSendToQueue(false);
      setQueueCopies('');
      const exBcs = Array.isArray(editingItem.extra_barcodes) ? editingItem.extra_barcodes : [];
      setExtraBarcodes(exBcs);
      setShowMultiBc(exBcs.length > 0);
      setExtraBcInput('');
      setExtraBcScanCount(0);
      setExtraBcConflicts({});
    } else {
      setProdName('');
      setProdBarcode('');
      setProdCatId(undefined);
      setProdSubcatId(undefined);
      setProdFabric('');
      setProdSize('');
      setProdColor('');
      setProdSeason('All Season');
      setProdGst(0);
      setProdPurchase('');
      setProdTransport('');
      setProdSelling('');
      setProdStock('1');
      setEditStockMode('RESTOCK');
      setProdAddStock('');
      setProdAlert('3');
      setProdVendorCode('');
      setProdSpeedDial('');
      setSpeedDialError(null);
      setExtraBarcodes([]);
      setShowMultiBc(false);
      setExtraBcInput('');
      setExtraBcScanCount(0);
      setExtraBcConflicts({});
      setUseMultiSize(false);
      setVariants([]);
      setSendToQueue(true);
      setQueueCopies('');
      setLockCategory(true);
      setLockShortCodes(true);
      setLockSeasonGst(true);
      setLockTransport(true);
      setLockAlert(true);
      setLockVendor(true);
      setLockSizes(false);
    }
  }, [visible, editingItem]);

  useEffect(() => {
    if (onDraftNameChange) {
      onDraftNameChange(prodName.trim());
    }
  }, [prodName, onDraftNameChange]);

  const resetUnlockedForNext = useCallback(() => {
    setProdName('');
    setProdBarcode('');
    setProdPurchase('');
    setProdSelling('');
    setProdColor('');
    setProdSpeedDial('');
    setSpeedDialError(null);
    setExtraBarcodes([]);
    setShowMultiBc(false);
    setExtraBcInput('');
    setExtraBcScanCount(0);
    setExtraBcConflicts({});
    setQueueCopies('');
    setProdStock('1');
    if (!lockCategory) {
      setProdCatId(undefined);
      setProdSubcatId(undefined);
    }
    if (!lockShortCodes) setProdFabric('');
    if (!lockSeasonGst) {
      setProdSeason('All Season');
      setProdGst(0);
    }
    if (!lockTransport) setProdTransport('');
    if (!lockAlert) setProdAlert('3');
    if (!lockVendor) setProdVendorCode('');
    if (!lockSizes) {
      setProdSize('');
      setUseMultiSize(false);
      setVariants([]);
    } else if (useMultiSize) {
      setVariants((prev) => prev.map((v) => ({ ...v, speedDial: '' })));
    }
  }, [lockCategory, lockShortCodes, lockSeasonGst, lockTransport, lockAlert, lockVendor, lockSizes, useMultiSize]);

  const renderLockBtn = (locked: boolean, onToggle: () => void) => {
    if (editingItem) return null;
    return (
      <TouchableOpacity
        onPress={onToggle}
        style={[styles.lockBtn, locked && styles.lockBtnActive]}
        activeOpacity={0.65}
      >
        {locked ? (
          <Lock size={11} color="#DB2777" />
        ) : (
          <Unlock size={11} color={themeColors.textMuted} />
        )}
        <Text style={[styles.lockBtnText, locked && styles.lockBtnTextActive]}>
          {locked ? 'Locked' : 'Lock'}
        </Text>
      </TouchableOpacity>
    );
  };

  const selectedCategoryObj = useMemo(
    () => categories.find((c) => c.id === prodCatId),
    [categories, prodCatId]
  );

  const selectedShortCodes = useMemo(
    () => new Set(prodFabric.split(',').map((s) => s.trim()).filter(Boolean)),
    [prodFabric]
  );

  const toggleShortCode = useCallback((code: string) => {
    setProdFabric((prev) => {
      const existing = prev.split(',').map((s) => s.trim()).filter(Boolean);
      return existing.includes(code)
        ? existing.filter((s) => s !== code).join(', ')
        : [...existing, code].join(', ');
    });
  }, []);

  const toggleMultiSizeChip = useCallback((sz: string) => {
    setVariants((prev) => {
      const idx = prev.findIndex((r) => r.size === sz);
      if (idx >= 0) return prev.filter((_, i) => i !== idx);
      return [
        ...prev,
        {
          id: `${sz}_${Date.now()}_${Math.random()}`,
          size: sz,
          color: prodColor,
          quantity: prodStock || '1',
          speedDial: '',
        },
      ];
    });
  }, [prodColor, prodStock]);

  const generateNextMobileBarcode = useCallback(() => {
    const istMs = Date.now() + 5.5 * 3600 * 1000;
    const ist = new Date(istMs);
    const yy = String(ist.getUTCFullYear()).slice(-2);
    const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(ist.getUTCDate()).padStart(2, '0');
    const prefix = `890${yy}${mm}${dd}`;

    const used = new Set<number>();
    const collect = (code?: string | null) => {
      if (code && code.length === 12 && code.startsWith(prefix)) {
        const sfx = parseInt(code.slice(9, 12), 10);
        if (!isNaN(sfx)) used.add(sfx);
      }
    };
    products.forEach((p) => collect(p.barcode));
    printQueue.forEach((q) => collect(q.barcode));
    sessionBarcodesRef.current.forEach((c) => collect(c));

    let chosen = 501;
    while (chosen <= 999 && used.has(chosen)) chosen += 1;
    if (chosen > 999) {
      chosen = 1;
      while (chosen <= 500 && used.has(chosen)) chosen += 1;
    }
    const code = `${prefix}${String(chosen).padStart(3, '0')}`;
    sessionBarcodesRef.current.add(code);
    setProdBarcode(code);
  }, [products, printQueue, sessionBarcodesRef]);

  const handleAddExtraBarcode = useCallback(async (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    setExtraBcInput('');
    const isDup = clean === prodBarcode.trim() || extraBarcodes.includes(clean);
    if (!isDup) {
      setExtraBarcodes((prev) => [...prev, clean]);
    }
    if (extraBcMode === 'COUNT') {
      const liveQty = editingItem ? (parseInt(prodAddStock, 10) || 0) : (extraBarcodes.length === 0 && extraBcScanCount === 0 && (parseInt(prodStock, 10) || 1) === 1 ? 0 : (parseInt(prodStock, 10) || 0));
      const nextCnt = liveQty + 1;
      setExtraBcScanCount(nextCnt);
      if (editingItem) {
        setEditStockMode('RESTOCK');
        setProdAddStock(String(nextCnt));
      } else {
        setProdStock(String(nextCnt));
      }
    }
    if (!isDup) {
      const chk = await api.checkBarcode(clean, editingItem?.id);
      if (!chk.available) {
        setExtraBcConflicts((prev) => ({
          ...prev,
          [clean]: `Used by ${chk.conflict_name || 'another item'}`,
        }));
      }
    }
  }, [prodBarcode, extraBarcodes, extraBcMode, extraBcScanCount, editingItem, prodStock, prodAddStock]);

  const handleSpeedDialBlur = async () => {
    const clean = prodSpeedDial.trim().toUpperCase();
    if (!clean) {
      setSpeedDialError(null);
      return;
    }
    const res = await api.checkSpeedDial(clean, editingItem?.id);
    if (!res.available) {
      setSpeedDialError(`Used by "${res.conflict_name}"`);
    } else {
      setSpeedDialError(null);
    }
  };

  const handleSaveProduct = async (keepOpen: boolean = false) => {
    if (!prodName.trim()) {
      Alert.alert('Required', 'Product Name is required.');
      return;
    }
    const sellPrice = parseFloat(prodSelling);
    if (isNaN(sellPrice) || sellPrice < 0) {
      Alert.alert('Required', 'Please enter a valid Selling Price.');
      return;
    }
    if (useMultiSize && !editingItem && variants.length === 0) {
      Alert.alert('Sizes Required', 'Select at least one size in Set Breakdown or switch to Single Size.');
      return;
    }
    const bcConflictKeys = Object.keys(extraBcConflicts);
    if ((!useMultiSize || editingItem) && bcConflictKeys.length > 0) {
      Alert.alert('Barcode Conflict', `Remove conflicting extra barcode(s): ${bcConflictKeys.join(', ')}`);
      return;
    }

    setIsSubmitting(true);
    try {
      const parsedPurchase = parseFloat(prodPurchase) || 0;
      const parsedTransport = parseFloat(prodTransport) || 0;
      const parsedMrp = sellPrice;
      const parsedAlert = parseInt(prodAlert, 10);
      const parsedCopies = parseInt(queueCopies, 10);

      if (editingItem) {
        const addQty = editStockMode === 'RESTOCK' ? parseInt(prodAddStock, 10) || 0 : 0;
        const exactStock = editStockMode === 'EXACT' ? parseInt(prodStock, 10) || 0 : undefined;

        await api.updateProduct(editingItem.id, {
          name: prodName.trim(),
          barcode: prodBarcode.trim() || undefined,
          extra_barcodes: extraBarcodes,
          category_id: prodCatId,
          subcategory_id: prodSubcatId,
          size: prodSize.trim() || undefined,
          color: prodColor.trim() || undefined,
          fabric: prodFabric.trim() || undefined,
          season: prodSeason.trim() || undefined,
          gst_percent: prodGst,
          purchase_price: parsedPurchase,
          transportation_cost: parsedTransport,
          selling_price: sellPrice,
          mrp: parsedMrp,
          add_stock_qty: addQty > 0 ? addQty : undefined,
          stock_quantity: exactStock,
          min_stock_alert: isNaN(parsedAlert) ? 3 : parsedAlert,
          vendor_code: prodVendorCode.trim() || undefined,
          speed_dial_code: prodSpeedDial.trim().toUpperCase(),
          send_to_queue: sendToQueue,
          queue_copies: sendToQueue && !isNaN(parsedCopies) && parsedCopies > 0 ? parsedCopies : undefined,
        });
        onSaved({
          message: `Updated "${prodName.trim()}"${sendToQueue ? ' + Queued' : ''}`,
          sendToQueue,
          isEdit: true,
        });
      } else {
        const defaultStock = parseInt(prodStock, 10) || 1;
        const res = await api.addProduct({
          name: prodName.trim(),
          barcode: prodBarcode.trim() || undefined,
          extra_barcodes: !useMultiSize && extraBarcodes.length > 0 ? extraBarcodes : undefined,
          category_id: prodCatId,
          subcategory_id: prodSubcatId,
          size: !useMultiSize ? prodSize.trim() || undefined : undefined,
          color: prodColor.trim() || undefined,
          fabric: prodFabric.trim() || undefined,
          season: prodSeason.trim() || undefined,
          gst_percent: prodGst,
          purchase_price: parsedPurchase,
          transportation_cost: parsedTransport,
          selling_price: sellPrice,
          mrp: parsedMrp,
          stock_quantity: defaultStock,
          min_stock_alert: isNaN(parsedAlert) ? 3 : parsedAlert,
          vendor_code: prodVendorCode.trim() || undefined,
          speed_dial_code: !useMultiSize ? prodSpeedDial.trim().toUpperCase() || undefined : undefined,
          variants: useMultiSize
            ? variants.map((v) => ({
                size: v.size,
                color: v.color.trim() || prodColor.trim() || undefined,
                quantity: Math.max(1, parseInt(v.quantity, 10) || 1),
                speed_dial_code: v.speedDial.trim().toUpperCase() || undefined,
              }))
            : undefined,
          send_to_queue: sendToQueue,
          queue_copies: sendToQueue && !isNaN(parsedCopies) && parsedCopies > 0 ? parsedCopies : undefined,
        });
        if (res?.product?.barcode) sessionBarcodesRef.current.add(res.product.barcode);
        const savedMsg = `Saved "${prodName.trim()}"${sendToQueue ? ' + Queued' : ''}`;
        onSaved({
          message: savedMsg,
          sendToQueue,
          createdProduct: res?.product,
          isEdit: false,
          keepOpen,
        });
        if (keepOpen) {
          resetUnlockedForNext();
          setInlineToast(`${savedMsg} ? Locked fields kept`);
          setTimeout(() => setInlineToast(null), 2600);
        }
      }
    } catch (err: any) {
      Alert.alert('Save Failed', err?.response?.data?.detail || err.message || 'Could not save product');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!visible) return null;

  return (
    <>
      <ResponsiveModalShell
        visible={visible && !isMinimized && !scanOpen}
        onClose={() => (onMinimizeChange ? onMinimizeChange(true) : onClose())}
        cardStyle={{ backgroundColor: themeColors.card }}
      >
        <View style={{ maxHeight: '100%' }}>
          <View style={styles.modalHeader}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={styles.modalTitle}>
                {editingItem ? 'Update / Restock Item' : 'Add Product'}
              </Text>
              <Text style={styles.modalSub}>
                {editingItem ? `Editing #${editingItem.barcode}` : '890 mobile series (501–999) • Lock fields to bulk add'}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {onMinimizeChange && (
                <TouchableOpacity
                  style={styles.closeBtn}
                  onPress={() => onMinimizeChange(true)}
                  activeOpacity={0.65}
                >
                  <Minimize2 size={18} color={themeColors.brand[600]} />
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.65}>
                <X size={20} color={themeColors.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            {/* Name */}
            <View style={styles.inputGroup}>
              <Text style={styles.fieldLabel}>Product Name *</Text>
              <TextInput
                style={styles.inputField}
                placeholder="e.g. Cotton Frock Floral"
                placeholderTextColor={themeColors.textMuted}
                underlineColorAndroid="transparent"
                value={prodName}
                onChangeText={setProdName}
              />
            </View>

            {/* Barcode + Camera Scan + Auto 501-999 */}
            <View style={styles.inputGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.fieldLabel}>Barcode</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TouchableOpacity onPress={() => setScanOpen(true)} style={styles.autoBtn} activeOpacity={0.65}>
                    <Camera size={12} color={themeColors.brand[600]} />
                    <Text style={styles.autoBtnText}>Scan</Text>
                  </TouchableOpacity>
                  {!editingItem && (
                    <TouchableOpacity onPress={generateNextMobileBarcode} style={styles.autoBtn} activeOpacity={0.65}>
                      <Sparkles size={12} color={themeColors.brand[600]} />
                      <Text style={styles.autoBtnText}>501–999</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
              <TextInput
                style={styles.inputField}
                placeholder="Auto 890...501 or scan barcode"
                placeholderTextColor={themeColors.textMuted}
                underlineColorAndroid="transparent"
                value={prodBarcode}
                onChangeText={setProdBarcode}
              />
              {(!useMultiSize || editingItem) && (
                <View style={{ marginTop: 6, gap: 6 }}>
                  <TouchableOpacity
                    onPress={() => setShowMultiBc((v) => !v)}
                    style={[styles.autoBtn, { alignSelf: 'flex-start' }]}
                    activeOpacity={0.65}
                  >
                    <Text style={styles.autoBtnText}>
                      {extraBarcodes.length > 0 ? `+ Multi BC (${extraBarcodes.length})` : '+ Multi Barcodes'}
                    </Text>
                  </TouchableOpacity>
                  {showMultiBc && (
                    <View style={{ padding: 8, borderRadius: 10, borderWidth: 1, borderColor: themeColors.brand[300], backgroundColor: themeColors.surfaceSubtle, gap: 6 }}>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TouchableOpacity
                          onPress={() => { setExtraBcMode('COUNT'); setExtraBcScanCount(0); }}
                          style={[styles.catChip, extraBcMode === 'COUNT' && styles.catChipActive]}
                        >
                          <Text style={[styles.catChipText, extraBcMode === 'COUNT' && styles.catChipTextActive]}>Scan & Count (+1)</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setExtraBcMode('COLLECT_ONLY')}
                          style={[styles.catChip, extraBcMode === 'COLLECT_ONLY' && styles.catChipActive]}
                        >
                          <Text style={[styles.catChipText, extraBcMode === 'COLLECT_ONLY' && styles.catChipTextActive]}>Add Only</Text>
                        </TouchableOpacity>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                        <TextInput
                          style={[styles.inputField, { flex: 1 }]}
                          placeholder="Type/scan extra barcode"
                          placeholderTextColor={themeColors.textMuted}
                          value={extraBcInput}
                          onChangeText={setExtraBcInput}
                          onSubmitEditing={() => handleAddExtraBarcode(extraBcInput)}
                        />
                        <TouchableOpacity onPress={() => handleAddExtraBarcode(extraBcInput)} style={styles.autoBtn}>
                          <Text style={styles.autoBtnText}>Add</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => setMultiScanOpen(true)} style={styles.autoBtn}>
                          <Camera size={12} color={themeColors.brand[600]} />
                        </TouchableOpacity>
                      </View>
                      {extraBarcodes.length > 0 && (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          {extraBarcodes.map((bc) => {
                            const conflict = extraBcConflicts[bc];
                            return (
                              <TouchableOpacity
                                key={bc}
                                onPress={() => {
                                  setExtraBarcodes((prev) => prev.filter((x) => x !== bc));
                                  setExtraBcConflicts((prev) => { const n = { ...prev }; delete n[bc]; return n; });
                                }}
                                style={{
                                  paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1,
                                  borderColor: conflict ? '#ef4444' : themeColors.cardBorder,
                                  backgroundColor: conflict ? '#fee2e2' : themeColors.card,
                                }}
                              >
                                <Text style={{ fontSize: 10.5, fontWeight: '700', color: conflict ? '#991b1b' : themeColors.textPrimary }}>
                                  {bc}{conflict ? ` (${conflict})` : ''} ×
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      )}
                    </View>
                  )}
                </View>
              )}
            </View>

            {/* Category + Subcategory */}
            <View style={styles.inputGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.fieldLabel}>Category</Text>
                {renderLockBtn(lockCategory, () => setLockCategory((v) => !v))}
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.catScroll}>
                {categories.map((c) => {
                  const active = prodCatId === c.id;
                  return (
                    <TouchableOpacity
                      key={c.id}
                      style={[styles.catChip, active && styles.catChipActive]}
                      activeOpacity={0.65}
                      onPress={() => {
                        setProdCatId(active ? undefined : c.id);
                        setProdSubcatId(undefined);
                      }}
                    >
                      <Text style={[styles.catChipText, active && styles.catChipTextActive]}>{c.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            {selectedCategoryObj?.subcategories && selectedCategoryObj.subcategories.length > 0 && (
              <View style={styles.inputGroup}>
                <Text style={styles.fieldLabel}>Subcategory</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.catScroll}>
                  {selectedCategoryObj.subcategories.map((sc) => {
                    const active = prodSubcatId === sc.id;
                    return (
                      <TouchableOpacity
                        key={sc.id}
                        style={[styles.catChip, active && styles.catChipActive]}
                        activeOpacity={0.65}
                        onPress={() => setProdSubcatId(active ? undefined : sc.id)}
                      >
                        <Text style={[styles.catChipText, active && styles.catChipTextActive]}>{sc.name}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {/* Short Codes */}
            <View style={styles.inputGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.fieldLabel}>Style Short Codes</Text>
                {renderLockBtn(lockShortCodes, () => setLockShortCodes((v) => !v))}
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.catScroll}>
                {SHORT_CODE_PRESETS.map((sc) => {
                  const active = selectedShortCodes.has(sc);
                  return (
                    <TouchableOpacity
                      key={sc}
                      style={[styles.miniPill, active && styles.miniPillActive]}
                      activeOpacity={0.65}
                      onPress={() => toggleShortCode(sc)}
                    >
                      <Text style={[styles.miniPillText, active && styles.miniPillTextActive]}>{sc}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <TextInput
                style={[styles.inputField, { marginTop: 6 }]}
                placeholder="H/S, R/N, BTN..."
                placeholderTextColor={themeColors.textMuted}
                underlineColorAndroid="transparent"
                value={prodFabric}
                onChangeText={setProdFabric}
              />
            </View>

            {/* Multi-Size Toggle + Size Lock */}
            {!editingItem && (
              <View style={styles.switchRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <Layers size={16} color={themeColors.brand[600]} />
                  <Text style={styles.fieldLabelInline}>Set Breakdown (Multi-Size)</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {renderLockBtn(lockSizes, () => setLockSizes((v) => !v))}
                  <Switch
                    value={useMultiSize}
                    onValueChange={setUseMultiSize}
                    trackColor={{ true: themeColors.brand[600] }}
                  />
                </View>
              </View>
            )}

            {/* Sizes */}
            {useMultiSize && !editingItem ? (
              <View style={styles.inputGroup}>
                <Text style={styles.fieldLabel}>Tap Sizes to Add Variants</Text>
                <View style={styles.wrapChips}>
                  {SIZE_PRESETS.map((sz) => {
                    const active = variants.some((r) => r.size === sz);
                    return (
                      <TouchableOpacity
                        key={sz}
                        style={[styles.miniPill, active && styles.miniPillActive]}
                        activeOpacity={0.65}
                        onPress={() => toggleMultiSizeChip(sz)}
                      >
                        <Text style={[styles.miniPillText, active && styles.miniPillTextActive]}>{sz}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {variants.map((v, idx) => (
                  <View key={v.id} style={styles.variantRow}>
                    <Text style={styles.variantSizeTag}>{v.size}</Text>
                    <TextInput
                      style={styles.variantInput}
                      placeholder="Color"
                      placeholderTextColor={themeColors.textMuted}
                      underlineColorAndroid="transparent"
                      value={v.color}
                      onChangeText={(txt) =>
                        setVariants((prev) => prev.map((r, i) => (i === idx ? { ...r, color: txt } : r)))
                      }
                    />
                    <TextInput
                      style={[styles.variantInput, { width: 50, textAlign: 'center' }]}
                      placeholder="Qty"
                      placeholderTextColor={themeColors.textMuted}
                      underlineColorAndroid="transparent"
                      keyboardType="numeric"
                      value={v.quantity}
                      onChangeText={(txt) =>
                        setVariants((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: txt } : r)))
                      }
                    />
                    <TextInput
                      style={[styles.variantInput, { width: 58 }]}
                      placeholder="⚡SD"
                      placeholderTextColor={themeColors.textMuted}
                      underlineColorAndroid="transparent"
                      value={v.speedDial}
                      onChangeText={(txt) =>
                        setVariants((prev) => prev.map((r, i) => (i === idx ? { ...r, speedDial: txt } : r)))
                      }
                    />
                  </View>
                ))}
              </View>
            ) : (
              <View style={styles.inputGroup}>
                <View style={styles.labelRow}>
                  <Text style={styles.fieldLabel}>Size</Text>
                  {renderLockBtn(lockSizes, () => setLockSizes((v) => !v))}
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.catScroll}>
                  {SIZE_PRESETS.map((sz) => {
                    const active = prodSize === sz;
                    return (
                      <TouchableOpacity
                        key={sz}
                        style={[styles.miniPill, active && styles.miniPillActive]}
                        activeOpacity={0.65}
                        onPress={() => setProdSize(active ? '' : sz)}
                      >
                        <Text style={[styles.miniPillText, active && styles.miniPillTextActive]}>{sz}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
                <TextInput
                  style={[styles.inputField, { marginTop: 6 }]}
                  placeholder="Custom size..."
                  placeholderTextColor={themeColors.textMuted}
                  underlineColorAndroid="transparent"
                  value={prodSize}
                  onChangeText={setProdSize}
                />
              </View>
            )}

            {/* Color */}
            <View style={styles.inputGroup}>
              <Text style={styles.fieldLabel}>Color</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.catScroll}>
                {COLOR_PRESETS.map((c) => {
                  const active = prodColor === c;
                  return (
                    <TouchableOpacity
                      key={c}
                      style={[styles.miniPill, active && styles.miniPillActive]}
                      activeOpacity={0.65}
                      onPress={() => setProdColor(active ? '' : c)}
                    >
                      <Text style={[styles.miniPillText, active && styles.miniPillTextActive]}>{c}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <TextInput
                style={[styles.inputField, { marginTop: 6 }]}
                placeholder="Color"
                placeholderTextColor={themeColors.textMuted}
                underlineColorAndroid="transparent"
                value={prodColor}
                onChangeText={setProdColor}
              />
            </View>

            {/* Season & GST */}
            <View style={styles.inputGroup}>
              <View style={styles.labelRow}>
                <Text style={styles.fieldLabel}>Season & GST %</Text>
                {renderLockBtn(lockSeasonGst, () => setLockSeasonGst((v) => !v))}
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.catScroll}>
                {SEASON_PRESETS.map((s) => (
                  <TouchableOpacity
                    key={s}
                    style={[styles.miniPill, prodSeason === s && styles.miniPillActive]}
                    activeOpacity={0.65}
                    onPress={() => setProdSeason(s)}
                  >
                    <Text style={[styles.miniPillText, prodSeason === s && styles.miniPillTextActive]}>{s}</Text>
                  </TouchableOpacity>
                ))}
                {GST_PRESETS.map((g) => (
                  <TouchableOpacity
                    key={g}
                    style={[styles.miniPill, prodGst === g && styles.gstPillActive]}
                    activeOpacity={0.65}
                    onPress={() => setProdGst(g)}
                  >
                    <Text style={[styles.miniPillText, prodGst === g && styles.miniPillTextActive]}>{g}% GST</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            {/* Pricing */}
            <View style={styles.rowInputs}>
              <View style={styles.halfField}>
                <Text style={styles.fieldLabel}>Cost (₹)</Text>
                <TextInput
                  style={styles.inputField}
                  placeholder="0"
                  placeholderTextColor={themeColors.textMuted}
                  underlineColorAndroid="transparent"
                  keyboardType="numeric"
                  value={prodPurchase}
                  onChangeText={setProdPurchase}
                />
              </View>
              <View style={styles.halfField}>
                <View style={styles.labelRow}>
                  <Text style={styles.fieldLabel}>Transport (₹)</Text>
                  {renderLockBtn(lockTransport, () => setLockTransport((v) => !v))}
                </View>
                <TextInput
                  style={styles.inputField}
                  placeholder="0"
                  placeholderTextColor={themeColors.textMuted}
                  underlineColorAndroid="transparent"
                  keyboardType="numeric"
                  value={prodTransport}
                  onChangeText={setProdTransport}
                />
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.fieldLabel}>Selling Price (₹) *</Text>
              <TextInput
                style={styles.inputField}
                placeholder="0"
                placeholderTextColor={themeColors.textMuted}
                underlineColorAndroid="transparent"
                keyboardType="numeric"
                value={prodSelling}
                onChangeText={setProdSelling}
              />
            </View>

            {/* Stock Row */}
            {editingItem ? (
              <View style={styles.inputGroup}>
                <View style={styles.labelRow}>
                  <Text style={styles.fieldLabel}>
                    Stock Update (Current: {editingItem.current_stock})
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <TouchableOpacity
                      style={[styles.miniPill, editStockMode === 'RESTOCK' && styles.miniPillActive]}
                      activeOpacity={0.65}
                      onPress={() => setEditStockMode('RESTOCK')}
                    >
                      <Text style={[styles.miniPillText, editStockMode === 'RESTOCK' && styles.miniPillTextActive]}>
                        +Restock (AVCO)
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.miniPill, editStockMode === 'EXACT' && styles.miniPillActive]}
                      activeOpacity={0.65}
                      onPress={() => setEditStockMode('EXACT')}
                    >
                      <Text style={[styles.miniPillText, editStockMode === 'EXACT' && styles.miniPillTextActive]}>
                        Set Exact
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
                {editStockMode === 'RESTOCK' ? (
                  <TextInput
                    style={styles.inputField}
                    placeholder="+Qty to add (Moving AVCO)"
                    placeholderTextColor={themeColors.textMuted}
                    underlineColorAndroid="transparent"
                    keyboardType="numeric"
                    value={prodAddStock}
                    onChangeText={setProdAddStock}
                  />
                ) : (
                  <TextInput
                    style={styles.inputField}
                    placeholder="Exact total stock"
                    placeholderTextColor={themeColors.textMuted}
                    underlineColorAndroid="transparent"
                    keyboardType="numeric"
                    value={prodStock}
                    onChangeText={setProdStock}
                  />
                )}
              </View>
            ) : !useMultiSize ? (
              <View style={styles.rowInputs}>
                <View style={styles.halfField}>
                  <Text style={styles.fieldLabel}>Qty</Text>
                  <TextInput
                    style={styles.inputField}
                    placeholder="1"
                    placeholderTextColor={themeColors.textMuted}
                    underlineColorAndroid="transparent"
                    keyboardType="numeric"
                    value={prodStock}
                    onChangeText={setProdStock}
                  />
                </View>
                <View style={styles.halfField}>
                  <View style={styles.labelRow}>
                    <Text style={styles.fieldLabel}>Min Alert</Text>
                    {renderLockBtn(lockAlert, () => setLockAlert((v) => !v))}
                  </View>
                  <TextInput
                    style={styles.inputField}
                    placeholder="3"
                    placeholderTextColor={themeColors.textMuted}
                    underlineColorAndroid="transparent"
                    keyboardType="numeric"
                    value={prodAlert}
                    onChangeText={setProdAlert}
                  />
                </View>
              </View>
            ) : null}

            {/* Vendor & Speed Dial */}
            <View style={styles.rowInputs}>
              <View style={styles.halfField}>
                <View style={styles.labelRow}>
                  <Text style={styles.fieldLabel}>Vendor Code</Text>
                  {renderLockBtn(lockVendor, () => setLockVendor((v) => !v))}
                </View>
                <TextInput
                  style={styles.inputField}
                  placeholder="Optional"
                  placeholderTextColor={themeColors.textMuted}
                  underlineColorAndroid="transparent"
                  value={prodVendorCode}
                  onChangeText={setProdVendorCode}
                />
              </View>
              {(!useMultiSize || editingItem) && (
                <View style={styles.halfField}>
                  <Text style={styles.fieldLabel}>⚡ Speed Dial</Text>
                  <TextInput
                    style={styles.inputField}
                    placeholder="e.g. L1, M5"
                    placeholderTextColor={themeColors.textMuted}
                    underlineColorAndroid="transparent"
                    value={prodSpeedDial}
                    onChangeText={setProdSpeedDial}
                    onBlur={handleSpeedDialBlur}
                    autoCapitalize="characters"
                  />
                  {speedDialError && <Text style={styles.errSmall}>{speedDialError}</Text>}
                </View>
              )}
            </View>

            {/* Print Queue */}
            <View style={styles.queueBox}>
              <View style={styles.switchRowNoMargin}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Printer size={16} color="#DB2777" />
                  <Text style={styles.fieldLabelInline}>Send Barcode to Print Queue</Text>
                </View>
                <Switch
                  value={sendToQueue}
                  onValueChange={setSendToQueue}
                  trackColor={{ true: '#DB2777' }}
                />
              </View>
              {sendToQueue && (!useMultiSize || editingItem) && (
                <View style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Text style={styles.fieldLabelInline}>Sticker Copies:</Text>
                  <TextInput
                    style={[styles.inputField, { width: 85, paddingVertical: 6, textAlign: 'center' }]}
                    placeholder={editingItem ? prodAddStock || '1' : prodStock || '1'}
                    placeholderTextColor={themeColors.textMuted}
                    underlineColorAndroid="transparent"
                    keyboardType="numeric"
                    value={queueCopies}
                    onChangeText={setQueueCopies}
                  />
                </View>
              )}
            </View>

            {inlineToast ? (
              <View style={styles.inlineToastBox}>
                <Text style={styles.inlineToastText}>{inlineToast}</Text>
              </View>
            ) : null}

            {editingItem ? (
              <TouchableOpacity
                style={[styles.saveProdBtn, isSubmitting && styles.btnDisabled]}
                onPress={() => handleSaveProduct(false)}
                disabled={isSubmitting}
                activeOpacity={0.8}
              >
                {isSubmitting ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text style={styles.saveProdBtnText}>Update Product</Text>
                )}
              </TouchableOpacity>
            ) : (
              <View style={styles.saveBtnRow}>
                <TouchableOpacity
                  style={[styles.saveNextBtn, isSubmitting && styles.btnDisabled]}
                  onPress={() => handleSaveProduct(true)}
                  disabled={isSubmitting}
                  activeOpacity={0.8}
                >
                  <Text style={styles.saveNextBtnText}>Save &amp; Add Next</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.saveProdBtn, { flex: 1, marginTop: 0 }, isSubmitting && styles.btnDisabled]}
                  onPress={() => handleSaveProduct(false)}
                  disabled={isSubmitting}
                  activeOpacity={0.8}
                >
                  {isSubmitting ? (
                    <ActivityIndicator color="#ffffff" />
                  ) : (
                    <Text style={styles.saveProdBtnText}>Save Product</Text>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </View>
      </ResponsiveModalShell>

      <BarcodeScannerModal
        visible={scanOpen}
        title="Scan Product Barcode"
        onScanned={(code) => {
          setProdBarcode(code);
          setScanOpen(false);
        }}
        onClose={() => setScanOpen(false)}
      />
      <BarcodeScannerModal
        visible={multiScanOpen}
        title="Scan Extra Barcode"
        onScanned={(code) => {
          handleAddExtraBarcode(code);
          setMultiScanOpen(false);
        }}
        onClose={() => setMultiScanOpen(false)}
      />
    </>
  );
};

const createStyles = (themeColors: any, isDark: boolean) =>
  StyleSheet.create({
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: themeColors.cardBorder,
    },
    modalTitle: { fontSize: 16, fontWeight: '900', color: themeColors.textPrimary },
    modalSub: { fontSize: 11, color: themeColors.textMuted, marginTop: 1 },
    closeBtn: { padding: 6, borderRadius: 10, backgroundColor: themeColors.surfaceSubtle },
    formContent: { padding: 14, gap: 12 },
    inputGroup: { gap: 4 },
    labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    fieldLabel: { fontSize: 11.5, fontWeight: '800', color: themeColors.textSecondary },
    fieldLabelInline: { fontSize: 12, fontWeight: '800', color: themeColors.textPrimary },
    inputField: {
      backgroundColor: themeColors.surfaceSubtle,
      borderWidth: 1,
      borderColor: themeColors.cardBorder,
      borderRadius: 10,
      paddingHorizontal: 11,
      paddingVertical: 9,
      fontSize: 13.5,
      color: themeColors.textPrimary,
    },
    autoBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 8,
      backgroundColor: isDark ? '#500724' : '#FDF2F8',
    },
    autoBtnText: { fontSize: 11, fontWeight: '800', color: themeColors.brand[600] },
    catScroll: { gap: 6, paddingVertical: 2 },
    catChip: {
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 10,
      backgroundColor: themeColors.surfaceSubtle,
      borderWidth: 1,
      borderColor: themeColors.cardBorder,
    },
    catChipActive: { backgroundColor: themeColors.brand[600], borderColor: themeColors.brand[600] },
    catChipText: { fontSize: 11.5, fontWeight: '700', color: themeColors.textSecondary },
    catChipTextActive: { color: '#ffffff' },
    miniPill: {
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: 8,
      backgroundColor: themeColors.surfaceSubtle,
      borderWidth: 1,
      borderColor: themeColors.cardBorder,
    },
    miniPillActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
    gstPillActive: { backgroundColor: '#059669', borderColor: '#059669' },
    miniPillText: { fontSize: 11, fontWeight: '700', color: themeColors.textSecondary },
    miniPillTextActive: { color: '#ffffff' },
    wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
    variantRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 5,
      backgroundColor: themeColors.surfaceSubtle,
      padding: 6,
      borderRadius: 10,
    },
    variantSizeTag: {
      width: 44,
      fontSize: 11.5,
      fontWeight: '900',
      color: themeColors.brand[600],
      textAlign: 'center',
    },
    variantInput: {
      flex: 1,
      backgroundColor: themeColors.card,
      borderWidth: 1,
      borderColor: themeColors.cardBorder,
      borderRadius: 8,
      paddingHorizontal: 8,
      paddingVertical: 5,
      fontSize: 12,
      color: themeColors.textPrimary,
    },
    rowInputs: { flexDirection: 'row', gap: 10 },
    halfField: { flex: 1, gap: 4 },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: themeColors.surfaceSubtle,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: themeColors.cardBorder,
    },
    switchRowNoMargin: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    queueBox: {
      backgroundColor: isDark ? '#500724' : '#FDF2F8',
      borderWidth: 1,
      borderColor: isDark ? '#831843' : '#FBCFE8',
      padding: 10,
      borderRadius: 12,
    },
    errSmall: { fontSize: 10.5, color: themeColors.danger, fontWeight: '700' },
    saveProdBtn: {
      backgroundColor: themeColors.brand[600],
      paddingVertical: 13,
      borderRadius: 12,
      alignItems: 'center',
      marginTop: 4,
    },
    btnDisabled: { opacity: 0.6 },
    saveProdBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '900' },
    saveBtnRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
    saveNextBtn: {
      flex: 1,
      backgroundColor: '#0F172A',
      paddingVertical: 13,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    saveNextBtnText: { color: '#ffffff', fontSize: 13.5, fontWeight: '900' },
    lockBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 7,
      backgroundColor: themeColors.surfaceSubtle,
      borderWidth: 1,
      borderColor: themeColors.cardBorder,
    },
    lockBtnActive: {
      backgroundColor: isDark ? '#500724' : '#FDF2F8',
      borderColor: isDark ? '#831843' : '#FBCFE8',
    },
    lockBtnText: { fontSize: 10, fontWeight: '700', color: themeColors.textMuted },
    lockBtnTextActive: { color: '#DB2777' },
    inlineToastBox: {
      backgroundColor: isDark ? '#064E3B' : '#ECFDF5',
      borderWidth: 1,
      borderColor: isDark ? '#065F46' : '#A7F3D0',
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    inlineToastText: {
      fontSize: 12,
      fontWeight: '800',
      color: isDark ? '#6EE7B7' : '#047857',
      textAlign: 'center',
    },
  });
