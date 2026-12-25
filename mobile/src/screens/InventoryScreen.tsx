import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Search,
  Barcode,
  Package,
  AlertCircle,
  CheckCircle,
  Plus,
  Minus,
  X,
  Camera,
  Printer,
  Edit3,
  Trash2,
  Zap,
  Clock,
  Maximize2,
} from 'lucide-react-native';
import { Header } from '../components/Header';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { ResponsiveModalShell } from '../components/ResponsiveModalShell';
import { ProductFormModal } from '../components/ProductFormModal';
import { api } from '../services/api';
import { useTheme } from '../context/ThemeContext';
import { useConnection } from '../context/ConnectionContext';
import {
  InventoryItem,
  InventoryResponse,
  CategoryItem,
  MobilePrintQueueItem,
} from '../types';
import { formatINR } from '../utils/formatters';

interface CardProps {
  item: InventoryItem;
  themeColors: any;
  styles: any;
  onQuickQueue: (item: InventoryItem) => void;
  onEdit: (item: InventoryItem) => void;
}

const InventoryProductCard = React.memo<CardProps>(
  ({ item, themeColors, styles, onQuickQueue, onEdit }) => (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <View style={styles.titleArea}>
          <View style={styles.nameLine}>
            <Text style={styles.productName} numberOfLines={1}>
              {item.name}
            </Text>
            {item.fabric ? (
              <Text style={styles.shortCodeInline} numberOfLines={1}>
                {item.fabric}
              </Text>
            ) : null}
            {item.is_speed_dial && item.speed_dial_code ? (
              <View style={styles.sdBadge}>
                <Zap size={9} color="#B45309" />
                <Text style={styles.sdBadgeText}>{item.speed_dial_code}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.metaRow}>
            <View style={styles.categoryBadge}>
              <Text style={styles.categoryText}>
                {item.category}
                {item.subcategory_name ? ` › ${item.subcategory_name}` : ''}
              </Text>
            </View>
            {item.size ? (
              <View style={styles.sizeBadge}>
                <Text style={styles.sizeText}>{item.size}</Text>
              </View>
            ) : null}
            {item.color ? (
              <View style={styles.colorBadge}>
                <Text style={styles.colorText}>{item.color}</Text>
              </View>
            ) : null}
            {item.barcode && item.barcode !== '—' ? (
              <View style={styles.barcodeBadge}>
                <Barcode size={10} color={themeColors.textMuted} />
                <Text style={styles.barcodeText}>{item.barcode}</Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={[styles.stockBadge, item.is_low_stock ? styles.stockLow : styles.stockOk]}>
          {item.is_low_stock ? (
            <AlertCircle size={11} color={themeColors.danger} />
          ) : (
            <CheckCircle size={11} color={themeColors.success} />
          )}
          <Text style={[styles.stockText, { color: item.is_low_stock ? themeColors.danger : themeColors.success }]}>
            {item.current_stock}
          </Text>
        </View>
      </View>

      <View style={styles.pricingRow}>
        <View style={styles.priceGroup}>
          <Text style={styles.sellingPrice}>{formatINR(item.selling_price)}</Text>
          {item.mrp && item.mrp > item.selling_price ? (
            <Text style={styles.mrpStrike}>{formatINR(item.mrp)}</Text>
          ) : null}
          {item.purchase_price > 0 ? (
            <Text style={styles.costInline}>C:{formatINR(item.purchase_price)}</Text>
          ) : null}
          {item.gst_percent ? (
            <Text style={styles.gstInline}>{item.gst_percent}% GST</Text>
          ) : null}
        </View>

        <View style={styles.cardActions}>
          {item.pending_sync ? (
            <View style={styles.pendingPill}>
              <Clock size={10} color="#D97706" />
            </View>
          ) : null}
          <TouchableOpacity
            style={styles.iconActionBtn}
            onPress={() => onQuickQueue(item)}
            activeOpacity={0.65}
          >
            <Printer size={14} color={themeColors.brand[600]} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconActionBtn}
            onPress={() => onEdit(item)}
            activeOpacity={0.65}
          >
            <Edit3 size={14} color={themeColors.textPrimary} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  )
);

export const InventoryScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { colors: themeColors, isDark } = useTheme();
  const { activeStore, transportMode } = useConnection();

  const [data, setData] = useState<InventoryResponse | null>(null);
  const [products, setProducts] = useState<InventoryItem[]>([]);
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [searchScannerOpen, setSearchScannerOpen] = useState(false);
  const [printQueue, setPrintQueue] = useState<MobilePrintQueueItem[]>([]);
  const [printQueueTotal, setPrintQueueTotal] = useState(0);
  const [showQueueModal, setShowQueueModal] = useState(false);
  const [queueLoading, setQueueLoading] = useState(false);

  const [showFormModal, setShowFormModal] = useState(false);
  const [isFormMinimized, setIsFormMinimized] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [categories, setCategories] = useState<CategoryItem[]>([]);

  const sessionBarcodesRef = useRef<Set<string>>(new Set());
  const searchTimeoutRef = useRef<any>(null);
  const searchRef = useRef<string>(search);
  searchRef.current = search;
  const lowStockRef = useRef<boolean>(lowStockOnly);
  lowStockRef.current = lowStockOnly;
  const PAGE_SIZE = 50;

  const styles = useMemo(() => createStyles(themeColors, isDark), [themeColors, isDark]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2200);
  }, []);

  const fetchPrintQueue = useCallback(async () => {
    setQueueLoading(true);
    try {
      const res = await api.getPrintQueue();
      setPrintQueue(res.items || []);
      setPrintQueueTotal(res.total_copies || 0);
    } catch {
      // Keep cached/previous state if offline
    } finally {
      setQueueLoading(false);
    }
  }, []);

  const fetchInventory = useCallback(
    async (
      pageNum = 1,
      searchQuery = '',
      lowOnly = false,
      append = false,
      silent = false
    ) => {
      try {
        if (!append && !silent) setLoading(true);
        else if (append) setLoadingMore(true);

        const res = await api.getInventory(searchQuery, undefined, lowOnly, pageNum, PAGE_SIZE, 'NEWEST');
        setData(res);
        if (append) {
          setProducts((prev) => [...prev, ...res.products]);
        } else {
          setProducts(res.products);
          if (pageNum === 1 && !searchQuery && !lowOnly) {
            const cacheKey = activeStore?.id
              ? `@dolly_pos_cached_inventory_${activeStore.id}`
              : '@dolly_pos_cached_inventory';
            AsyncStorage.setItem(cacheKey, JSON.stringify(res.products)).catch(() => {});
          }
        }
      } catch (err) {
        console.warn('Failed to fetch inventory:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    },
    [activeStore?.id]
  );

  useEffect(() => {
    const cacheKey = activeStore?.id
      ? `@dolly_pos_cached_inventory_${activeStore.id}`
      : '@dolly_pos_cached_inventory';
    AsyncStorage.getItem(cacheKey).then((cached) => {
      if (cached && !searchRef.current && !lowStockRef.current) {
        try {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setProducts(parsed);
            setLoading(false);
          }
        } catch {}
      }
    });

    fetchInventory(1, searchRef.current.trim(), lowStockRef.current, false, false);
    api.getCategories().then(setCategories).catch(() => {});
    fetchPrintQueue();
  }, [activeStore?.id, fetchInventory, fetchPrintQueue]);

  useFocusEffect(
    useCallback(() => {
      fetchInventory(1, searchRef.current.trim(), lowStockRef.current, false, true);
      fetchPrintQueue();
    }, [fetchInventory, fetchPrintQueue])
  );

  useEffect(() => {
    const intervalMs = transportMode === 'WIFI_LAN' ? 20000 : 180000;
    const timer = setInterval(() => {
      fetchInventory(1, searchRef.current.trim(), lowStockRef.current, false, true);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [fetchInventory, transportMode]);

  useEffect(() => {
    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, []);

  const handleSearch = (text: string) => {
    setSearch(text);
    setPage(1);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    searchTimeoutRef.current = setTimeout(() => {
      fetchInventory(1, text.trim(), lowStockOnly, false, false);
    }, 260);
  };

  const handleToggleLowStock = (val: boolean) => {
    setLowStockOnly(val);
    setPage(1);
    fetchInventory(1, search.trim(), val, false, false);
  };

  const handleResetFilters = () => {
    setSearch('');
    setLowStockOnly(false);
    setPage(1);
    fetchInventory(1, '', false, false, false);
  };

  const handleLoadMore = () => {
    if (data && data.has_more && !loadingMore && !loading) {
      const nextPage = page + 1;
      setPage(nextPage);
      fetchInventory(nextPage, search.trim(), lowStockOnly, true, false);
    }
  };

  const openAddModal = useCallback(() => {
    if (showFormModal && !editingItem && isFormMinimized) {
      setIsFormMinimized(false);
      return;
    }
    setEditingItem(null);
    setIsFormMinimized(false);
    setShowFormModal(true);
  }, [showFormModal, editingItem, isFormMinimized]);

  const openEditModal = useCallback((item: InventoryItem) => {
    setEditingItem(item);
    setIsFormMinimized(false);
    setShowFormModal(true);
  }, []);

  const handleQuickSendToQueue = useCallback(
    async (item: InventoryItem) => {
      try {
        await api.addToPrintQueue({
          product_id: item.id,
          barcode: item.barcode,
          product_name: item.name,
          size: item.size,
          color: item.color,
          fabric: item.fabric,
          mrp: item.mrp || item.selling_price,
          selling_price: item.selling_price,
          copies: Math.max(1, item.current_stock || 1),
        });
        showToast(`Queued ${item.name} (${Math.max(1, item.current_stock || 1)} labels)`);
        fetchPrintQueue();
      } catch (e: any) {
        Alert.alert('Queue Error', e?.message || 'Could not send to barcode queue');
      }
    },
    [fetchPrintQueue, showToast]
  );

  const handleProductSaved = useCallback(
    (info: { message: string; sendToQueue: boolean; createdProduct?: any; isEdit: boolean; keepOpen?: boolean }) => {
      if (!info.keepOpen) {
        setShowFormModal(false);
        setIsFormMinimized(false);
        setEditingItem(null);
        setDraftName('');
      }
      showToast(info.message);
      setPage(1);
      if (!info.isEdit && info.createdProduct && !searchRef.current.trim() && !lowStockRef.current) {
        setProducts((prev) => [info.createdProduct, ...prev]);
      }
      // Refresh quietly without showing blocking spinner
      fetchInventory(1, searchRef.current.trim(), lowStockRef.current, false, true);
      if (info.sendToQueue) fetchPrintQueue();
    },
    [fetchInventory, fetchPrintQueue, showToast]
  );

  const handleAdjustQueueCopies = async (qItem: MobilePrintQueueItem, delta: number) => {
    const nextCopies = Math.max(1, (qItem.copies || 1) + delta);
    setPrintQueue((prev) => prev.map((it) => (it.id === qItem.id ? { ...it, copies: nextCopies } : it)));
    setPrintQueueTotal((prev) => prev + (nextCopies - qItem.copies));
    try {
      await api.updatePrintQueueCopies(qItem.id, nextCopies);
    } catch {}
  };

  const handleDeleteQueueItem = async (itemId: number) => {
    setPrintQueue((prev) => prev.filter((it) => it.id !== itemId));
    try {
      await api.removePrintQueueItem(itemId);
      fetchPrintQueue();
    } catch {}
  };

  const handleClearPrintQueue = () => {
    Alert.alert('Clear Print Queue?', 'Remove all mobile-sent barcodes from print queue?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear All',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.clearPrintQueue();
            setPrintQueue([]);
            setPrintQueueTotal(0);
          } catch {}
        },
      },
    ]);
  };

  const renderProductItem = useCallback(
    ({ item }: { item: InventoryItem }) => (
      <InventoryProductCard
        item={item}
        themeColors={themeColors}
        styles={styles}
        onQuickQueue={handleQuickSendToQueue}
        onEdit={openEditModal}
      />
    ),
    [themeColors, styles, handleQuickSendToQueue, openEditModal]
  );

  return (
    <View style={styles.container}>
      <Header
        title="Inventory"
        subtitle={`${data?.total_count || products.length} items`}
        onRefresh={() => {
          setRefreshing(true);
          setPage(1);
          fetchInventory(1, search.trim(), lowStockOnly, false, true);
          fetchPrintQueue();
        }}
        isRefreshing={refreshing}
      />

      {toastMessage && (
        <View style={styles.toastBanner}>
          <CheckCircle size={14} color="#ffffff" />
          <Text style={styles.toastText}>{toastMessage}</Text>
        </View>
      )}

      {/* Search + Camera Scan + Compact Filter Chips (Newly added always on top) */}
      <View style={styles.filterSection}>
        <View style={styles.searchContainer}>
          <Search size={16} color={themeColors.textMuted} style={styles.searchIcon} />
          <TextInput
            style={[styles.searchInput, { color: themeColors.textPrimary }]}
            placeholder="Name, barcode, shortcode, ⚡speed..."
            placeholderTextColor={themeColors.textMuted}
            underlineColorAndroid="transparent"
            value={search}
            onChangeText={handleSearch}
            clearButtonMode="while-editing"
          />
          <TouchableOpacity
            style={styles.scanInputBtn}
            onPress={() => setSearchScannerOpen(true)}
            activeOpacity={0.65}
          >
            <Camera size={17} color={themeColors.brand[600]} />
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          <TouchableOpacity
            style={[styles.filterChip, !lowStockOnly && styles.filterChipActive]}
            activeOpacity={0.7}
            onPress={() => handleToggleLowStock(false)}
          >
            <Package size={11} color={!lowStockOnly ? '#ffffff' : themeColors.textSecondary} />
            <Text style={[styles.filterChipText, !lowStockOnly && styles.filterChipTextActive]}>
              All ({data?.total_count || products.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterChip, lowStockOnly && styles.filterChipDangerActive]}
            activeOpacity={0.7}
            onPress={() => handleToggleLowStock(!lowStockOnly)}
          >
            <AlertCircle size={11} color={lowStockOnly ? '#ffffff' : themeColors.danger} />
            <Text
              style={[
                styles.filterChipText,
                lowStockOnly && styles.filterChipTextActive,
                !lowStockOnly && { color: themeColors.danger },
              ]}
            >
              Low Stock
            </Text>
          </TouchableOpacity>

          {(lowStockOnly || search.trim().length > 0) && (
            <TouchableOpacity
              style={[
                styles.filterChip,
                { backgroundColor: themeColors.warningLight, borderColor: themeColors.warning },
              ]}
              activeOpacity={0.7}
              onPress={handleResetFilters}
            >
              <X size={11} color={themeColors.warning} />
              <Text style={[styles.filterChipText, { color: themeColors.warning }]}>Reset</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[styles.filterChip, printQueueTotal > 0 && styles.queueChipHighlight]}
            activeOpacity={0.7}
            onPress={() => {
              fetchPrintQueue();
              setShowQueueModal(true);
            }}
          >
            <Printer size={11} color={printQueueTotal > 0 ? '#DB2777' : themeColors.textSecondary} />
            <Text style={[styles.filterChipText, printQueueTotal > 0 && { color: '#DB2777' }]}>
              Queue ({printQueueTotal})
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {/* Main Catalog List */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={themeColors.brand[600]} />
          <Text style={styles.loadingText}>Loading inventory...</Text>
        </View>
      ) : (
        <FlatList
          data={products}
          keyExtractor={(item, index) => `${item.id}-${index}`}
          renderItem={renderProductItem}
          contentContainerStyle={[styles.listContent, { paddingBottom: Math.max(insets.bottom + 80, 100) }]}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={10}
          maxToRenderPerBatch={10}
          windowSize={5}
          removeClippedSubviews
          onRefresh={() => {
            setRefreshing(true);
            setPage(1);
            fetchInventory(1, search.trim(), lowStockOnly, false, true);
            fetchPrintQueue();
          }}
          refreshing={refreshing}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            loadingMore ? (
              <View style={styles.footerLoader}>
                <ActivityIndicator size="small" color={themeColors.brand[600]} />
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Package size={34} color={themeColors.textMuted} />
              <Text style={styles.emptyTitle}>No Products Found</Text>
              <Text style={styles.emptySub}>Try another keyword or scan barcode.</Text>
            </View>
          }
        />
      )}

      {/* Floating Minimized Draft Resume Pill (keeps Add/Edit draft alive while browsing Inventory) */}
      {showFormModal && isFormMinimized && (
        <View style={[styles.draftDock, { bottom: Math.max(insets.bottom + 16, 24) }]}>
          <TouchableOpacity
            style={styles.draftResumeBtn}
            onPress={() => setIsFormMinimized(false)}
            activeOpacity={0.8}
          >
            <Maximize2 size={14} color="#ffffff" />
            <View style={{ flex: 1 }}>
              <Text style={styles.draftTitle} numberOfLines={1}>
                {editingItem ? `Draft Edit: ${draftName || editingItem.name}` : `Draft: ${draftName || 'New Product'}`}
              </Text>
              <Text style={styles.draftSub}>Tap to resume form</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.draftCloseBtn}
            onPress={() => {
              setIsFormMinimized(false);
              setShowFormModal(false);
              setEditingItem(null);
              setDraftName('');
            }}
            activeOpacity={0.7}
          >
            <X size={15} color="#CBD5E1" />
          </TouchableOpacity>
        </View>
      )}

      {/* Icon-First FAB */}
      <TouchableOpacity
        style={[styles.fab, { bottom: Math.max(insets.bottom + 16, 24) }]}
        onPress={openAddModal}
        activeOpacity={0.75}
      >
        <Plus size={22} color="#ffffff" />
      </TouchableOpacity>

      {/* Isolated Add / Edit Modal (Zero list re-render on typing or button taps) */}
      <ProductFormModal
        visible={showFormModal}
        editingItem={editingItem}
        categories={categories}
        products={products}
        printQueue={printQueue}
        sessionBarcodesRef={sessionBarcodesRef}
        isMinimized={isFormMinimized}
        onMinimizeChange={setIsFormMinimized}
        onDraftNameChange={setDraftName}
        onClose={() => {
          setIsFormMinimized(false);
          setShowFormModal(false);
          setEditingItem(null);
          setDraftName('');
        }}
        onSaved={handleProductSaved}
      />

      {/* Modal 2: Sent Mobile Print Queue Manager */}
      <ResponsiveModalShell
        visible={showQueueModal}
        onClose={() => setShowQueueModal(false)}
        cardStyle={{ backgroundColor: themeColors.card }}
      >
        <View style={{ maxHeight: '100%' }}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>🖨️ Mobile Print Queue ({printQueueTotal})</Text>
              <Text style={styles.modalSub}>Refresh in Desktop Barcode Studio to print</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {printQueue.length > 0 && (
                <TouchableOpacity style={styles.clearIconBtn} onPress={handleClearPrintQueue}>
                  <Trash2 size={16} color={themeColors.danger} />
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.closeBtn} onPress={() => setShowQueueModal(false)}>
                <X size={20} color={themeColors.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          {queueLoading && printQueue.length === 0 ? (
            <View style={{ padding: 36, alignItems: 'center' }}>
              <ActivityIndicator color={themeColors.brand[600]} />
            </View>
          ) : printQueue.length === 0 ? (
            <View style={{ padding: 36, alignItems: 'center' }}>
              <Printer size={34} color={themeColors.textMuted} />
              <Text style={[styles.emptyTitle, { marginTop: 10 }]}>Queue Empty</Text>
              <Text style={styles.emptySub}>Tap 🖨️ on any product or enable queue when adding stock.</Text>
            </View>
          ) : (
            <FlatList
              data={printQueue}
              keyExtractor={(q) => String(q.id)}
              contentContainerStyle={{ padding: 14, gap: 8 }}
              renderItem={({ item: q }) => (
                <View style={styles.queueCard}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={styles.productName} numberOfLines={1}>
                      {q.product_name}
                    </Text>
                    <Text style={styles.queueMeta}>
                      {q.barcode}
                      {q.size ? ` • ${q.size}` : ''}
                      {q.fabric ? ` • ${q.fabric}` : ''} • MRP {formatINR(q.mrp || q.selling_price)}
                    </Text>
                  </View>

                  <View style={styles.stepperWrap}>
                    <TouchableOpacity
                      style={styles.stepperBtn}
                      onPress={() => handleAdjustQueueCopies(q, -1)}
                    >
                      <Minus size={13} color={themeColors.textPrimary} />
                    </TouchableOpacity>
                    <Text style={styles.stepperVal}>{q.copies}</Text>
                    <TouchableOpacity
                      style={styles.stepperBtn}
                      onPress={() => handleAdjustQueueCopies(q, 1)}
                    >
                      <Plus size={13} color={themeColors.textPrimary} />
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity
                    style={{ padding: 6, marginLeft: 4 }}
                    onPress={() => handleDeleteQueueItem(q.id)}
                  >
                    <Trash2 size={15} color={themeColors.danger} />
                  </TouchableOpacity>
                </View>
              )}
            />
          )}
        </View>
      </ResponsiveModalShell>

      {/* Camera Search Scanner */}
      <BarcodeScannerModal
        visible={searchScannerOpen}
        title="Scan to Search Stock"
        onScanned={(code) => {
          setSearch(code);
          setPage(1);
          setSearchScannerOpen(false);
          fetchInventory(1, code, lowStockOnly, false, false);
        }}
        onClose={() => setSearchScannerOpen(false)}
      />
    </View>
  );
};

const createStyles = (themeColors: any, isDark: boolean) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: themeColors.bg },
    filterSection: {
      backgroundColor: themeColors.card,
      borderBottomWidth: 1,
      borderBottomColor: themeColors.cardBorder,
      paddingBottom: 8,
    },
    searchContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: themeColors.surfaceSubtle,
      marginHorizontal: 14,
      marginTop: 8,
      marginBottom: 8,
      paddingLeft: 10,
      paddingRight: 6,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: themeColors.cardBorder,
    },
    searchIcon: { marginRight: 6 },
    searchInput: { flex: 1, paddingVertical: 8, fontSize: 13 },
    scanInputBtn: {
      padding: 6,
      borderRadius: 8,
      backgroundColor: isDark ? '#334155' : '#FDF2F8',
    },
    chipsRow: { paddingHorizontal: 14, gap: 6, alignItems: 'center' },
    filterChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 14,
      backgroundColor: themeColors.surfaceSubtle,
      borderWidth: 1,
      borderColor: themeColors.cardBorder,
    },
    filterChipActive: { backgroundColor: themeColors.brand[600], borderColor: themeColors.brand[600] },
    filterChipDangerActive: { backgroundColor: themeColors.danger, borderColor: themeColors.danger },
    queueChipHighlight: { borderColor: '#F472B6', backgroundColor: isDark ? '#500724' : '#FDF2F8' },
    filterChipText: { fontSize: 11, fontWeight: '700', color: themeColors.textSecondary },
    filterChipTextActive: { color: '#ffffff' },
    toastBanner: {
      position: 'absolute',
      top: 76,
      left: 16,
      right: 16,
      zIndex: 99,
      backgroundColor: '#10B981',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      padding: 10,
      borderRadius: 10,
    },
    toastText: { color: '#ffffff', fontSize: 12, fontWeight: '800', flex: 1 },
    listContent: { padding: 12, gap: 8 },
    card: {
      backgroundColor: themeColors.card,
      borderRadius: 12,
      padding: 11,
      borderWidth: 1,
      borderColor: themeColors.cardBorder,
    },
    cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 },
    titleArea: { flex: 1, paddingRight: 8 },
    nameLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 },
    productName: { fontSize: 13.5, fontWeight: '800', color: themeColors.textPrimary, maxWidth: '72%' },
    shortCodeInline: { fontSize: 11, color: themeColors.textMuted, fontWeight: '600' },
    sdBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      backgroundColor: '#FEF3C7',
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: 6,
    },
    sdBadgeText: { fontSize: 9.5, fontWeight: '800', color: '#92400E' },
    metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
    categoryBadge: { backgroundColor: themeColors.surfaceSubtle, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5 },
    categoryText: { fontSize: 10, fontWeight: '700', color: themeColors.textSecondary },
    sizeBadge: { backgroundColor: isDark ? '#1E3A8A' : '#EFF6FF', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5 },
    sizeText: { fontSize: 10, fontWeight: '800', color: isDark ? '#93C5FD' : '#1D4ED8' },
    colorBadge: { backgroundColor: isDark ? '#4C1D95' : '#F3E8FF', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5 },
    colorText: { fontSize: 10, fontWeight: '700', color: isDark ? '#DDD6FE' : '#6D28D9' },
    barcodeBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: themeColors.surfaceSubtle,
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: 5,
    },
    barcodeText: { fontSize: 10, color: themeColors.textMuted, fontWeight: '600' },
    stockBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 10,
    },
    stockOk: { backgroundColor: isDark ? '#064E3B' : '#ECFDF5' },
    stockLow: { backgroundColor: isDark ? '#7F1D1D' : '#FEF2F2' },
    stockText: { fontSize: 11, fontWeight: '800' },
    pricingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: 6,
      borderTopWidth: 1,
      borderTopColor: themeColors.cardBorder,
    },
    priceGroup: { flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap', flex: 1 },
    sellingPrice: { fontSize: 14, fontWeight: '900', color: themeColors.brand[600] },
    mrpStrike: { fontSize: 11, color: themeColors.textMuted, textDecorationLine: 'line-through' },
    costInline: { fontSize: 10.5, color: themeColors.textSecondary, fontWeight: '600' },
    gstInline: { fontSize: 10, color: '#059669', fontWeight: '700' },
    cardActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    pendingPill: { backgroundColor: '#FEF3C7', padding: 4, borderRadius: 6 },
    iconActionBtn: {
      padding: 6,
      borderRadius: 8,
      backgroundColor: themeColors.surfaceSubtle,
      borderWidth: 1,
      borderColor: themeColors.cardBorder,
    },
    centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    loadingText: { marginTop: 10, fontSize: 12, color: themeColors.textSecondary },
    footerLoader: { paddingVertical: 14, alignItems: 'center' },
    emptyBox: { padding: 36, alignItems: 'center' },
    emptyTitle: { fontSize: 15, fontWeight: '800', color: themeColors.textPrimary, marginTop: 8 },
    emptySub: { fontSize: 12, color: themeColors.textMuted, marginTop: 3, textAlign: 'center' },
    fab: {
      position: 'absolute',
      right: 18,
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: themeColors.brand[600],
      alignItems: 'center',
      justifyContent: 'center',
      elevation: 6,
      shadowColor: '#000',
      shadowOpacity: 0.25,
      shadowRadius: 8,
    },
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
    clearIconBtn: { padding: 7, borderRadius: 10, backgroundColor: isDark ? '#7F1D1D' : '#FEE2E2' },
    queueCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: themeColors.surfaceSubtle,
      borderWidth: 1,
      borderColor: themeColors.cardBorder,
      borderRadius: 12,
      padding: 10,
    },
    queueMeta: { fontSize: 10.5, color: themeColors.textMuted, marginTop: 2 },
    stepperWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: themeColors.card,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: themeColors.cardBorder,
      paddingHorizontal: 4,
      paddingVertical: 3,
    },
    stepperBtn: { padding: 4 },
    stepperVal: { fontSize: 13, fontWeight: '900', minWidth: 22, textAlign: 'center', color: themeColors.textPrimary },
    draftDock: {
      position: 'absolute',
      left: 16,
      right: 82,
      backgroundColor: '#0F172A',
      borderRadius: 16,
      borderWidth: 1,
      borderColor: '#334155',
      flexDirection: 'row',
      alignItems: 'center',
      paddingLeft: 12,
      paddingRight: 8,
      paddingVertical: 8,
      elevation: 8,
      shadowColor: '#000',
      shadowOpacity: 0.28,
      shadowRadius: 8,
    },
    draftResumeBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
    },
    draftTitle: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '800' },
    draftSub: { color: '#94A3B8', fontSize: 10, fontWeight: '600' },
    draftCloseBtn: { padding: 6, marginLeft: 4 },
  });
