import axios, { AxiosInstance } from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import {
  DashboardOverview,
  ReportResponse,
  KhataResponse,
  InventoryResponse,
  InventorySortBy,
  CategoryItem,
  NetworkInfo,
  BusinessStore,
  DemandItem,
  Vendor,
  VendorLedgerEntry,
  VendorResponse,
  MobilePrintQueueItem,
} from '../types';

export const STORAGE_KEYS = {
  SERVER_URL: '@dolly_pos_server_url',
  AUTH_TOKEN: '@dolly_pos_auth_token',
  USER_INFO: '@dolly_pos_user_info',
  BUSINESSES: '@dolly_pos_saved_businesses',
  ACTIVE_THEME: '@dolly_pos_theme_mode',
  CLOUD_HUB_URL: '@dolly_pos_cloud_hub_url',
  ACTIVE_STORE_ID: '@dolly_pos_active_store_id',
};

// Default Cloud Hub Gateway (Render Free Tier / Public Gateway)
export const DEFAULT_HUB_URL = 'https://dollypos-hub.onrender.com';
// Default fallback local LAN IP placeholder (indicates unconfigured LAN URL)
export const DEFAULT_SERVER_URL = 'http://192.168.0.145:8000';

let cachedServerUrl: string = DEFAULT_SERVER_URL;
let cachedHubUrl: string = DEFAULT_HUB_URL;
let cachedToken: string | null = null;
let cachedActiveStore: BusinessStore | null = null;

export type TransportMode = 'WIFI_LAN' | 'CLOUD_HUB' | 'OFFLINE';

export interface ConnectionTelemetry {
  mode: TransportMode;
  lastSyncAt: number | null;
  lanIpUrl: string | null;
}

let telemetryState: ConnectionTelemetry = {
  mode: 'OFFLINE',
  lastSyncAt: null,
  lanIpUrl: null,
};
const telemetryListeners = new Set<(t: ConnectionTelemetry) => void>();

export const getConnectionTelemetry = (): ConnectionTelemetry => telemetryState;

export const subscribeTelemetry = (cb: (t: ConnectionTelemetry) => void): (() => void) => {
  telemetryListeners.add(cb);
  cb(telemetryState);
  return () => {
    telemetryListeners.delete(cb);
  };
};

export const reportTelemetry = (mode: TransportMode, lanIpUrl?: string | null, updateSyncTime = true) => {
  telemetryState = {
    mode,
    lanIpUrl: lanIpUrl !== undefined ? lanIpUrl : telemetryState.lanIpUrl,
    lastSyncAt: updateSyncTime ? Date.now() : telemetryState.lastSyncAt,
  };
  telemetryListeners.forEach((cb) => {
    try {
      cb(telemetryState);
    } catch {}
  });
};

// LAN reachability cache (60s when alive on Wi-Fi, 20s when away on Mobile Data)
let lanProbeCache: { url: string; alive: boolean; checkedAt: number } = {
  url: '',
  alive: false,
  checkedAt: 0,
};

export const resetLanProbeCache = () => {
  lanProbeCache = { url: '', alive: false, checkedAt: 0 };
};

export const initializeApiConfig = async (): Promise<{
  serverUrl: string;
  token: string | null;
  activeStore: BusinessStore | null;
}> => {
  try {
    const savedUrl = await AsyncStorage.getItem(STORAGE_KEYS.SERVER_URL);
    if (savedUrl && savedUrl.trim()) {
      cachedServerUrl = savedUrl.trim().replace(/\/$/, '');
    } else {
      cachedServerUrl = DEFAULT_SERVER_URL;
    }

    const savedHub = await AsyncStorage.getItem(STORAGE_KEYS.CLOUD_HUB_URL);
    if (savedHub && savedHub.trim()) {
      cachedHubUrl = savedHub.trim().replace(/\/$/, '');
    } else {
      cachedHubUrl = DEFAULT_HUB_URL;
    }

    const savedToken = await AsyncStorage.getItem(STORAGE_KEYS.AUTH_TOKEN);
    cachedToken = savedToken;

    const businesses = await getSavedBusinesses();
    const active = businesses.find((b) => b.is_active) || businesses[0] || null;
    cachedActiveStore = active;
    if (active?.url && active.url !== DEFAULT_SERVER_URL && savedUrl === null) {
      cachedServerUrl = active.url;
    }
  } catch (err) {
    console.warn('Failed to load API config from AsyncStorage:', err);
  }
  return { serverUrl: cachedServerUrl, token: cachedToken, activeStore: cachedActiveStore };
};

export const normalizeServerUrl = (url: string): string => {
  let clean = url.trim().replace(/\/$/, '');
  if (!clean) return DEFAULT_SERVER_URL;
  if (clean.startsWith('DLY-')) {
    const parts = clean.replace('DLY-', '').split('-');
    if (parts.length === 5) {
      return `http://${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]}:${parts[4]}`;
    }
  }
  if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
    clean = `http://${clean}`;
  }
  const hostPart = clean.replace(/^https?:\/\//, '');
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(hostPart)) {
    clean = `${clean}:8000`;
  }
  return clean;
};

export const setServerUrl = async (url: string): Promise<void> => {
  const cleanUrl = normalizeServerUrl(url);
  cachedServerUrl = cleanUrl;
  resetLanProbeCache();
  await AsyncStorage.setItem(STORAGE_KEYS.SERVER_URL, cleanUrl);
};

export const getServerUrl = (): string => cachedServerUrl;
export const getCloudHubUrl = (): string => cachedHubUrl;

export const setCloudHubUrl = async (url: string): Promise<void> => {
  const clean = url.trim().replace(/\/$/, '');
  cachedHubUrl = clean;
  await AsyncStorage.setItem(STORAGE_KEYS.CLOUD_HUB_URL, clean);
};

export const setAuthToken = async (token: string | null): Promise<void> => {
  cachedToken = token;
  if (token) {
    await AsyncStorage.setItem(STORAGE_KEYS.AUTH_TOKEN, token);
  } else {
    await AsyncStorage.removeItem(STORAGE_KEYS.AUTH_TOKEN);
  }
};

export const getAuthToken = (): string | null => cachedToken;

export const getSavedBusinesses = async (): Promise<BusinessStore[]> => {
  try {
    const json = await AsyncStorage.getItem(STORAGE_KEYS.BUSINESSES);
    if (json) {
      const parsed: BusinessStore[] = JSON.parse(json);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const clean = parsed.filter(
          (b) => b.token !== 'DLY-STR1-MAIN' && b.id !== 'default'
        );
        if (clean.length > 0) return clean;
      }
    }
  } catch (e) {
    console.warn('Error reading saved businesses:', e);
  }
  return [];
};

export const saveBusinessesList = async (businesses: BusinessStore[]): Promise<void> => {
  await AsyncStorage.setItem(STORAGE_KEYS.BUSINESSES, JSON.stringify(businesses));
  const active = businesses.find((b) => b.is_active) || businesses[0] || null;
  cachedActiveStore = active;
  resetLanProbeCache();
  if (active?.hub_url) {
    cachedHubUrl = active.hub_url;
  }
};

export const getActiveStore = (): BusinessStore | null => cachedActiveStore;

export const resolveActiveStore = async (): Promise<BusinessStore | null> => {
  if (cachedActiveStore && (cachedActiveStore.token || cachedActiveStore.url)) return cachedActiveStore;
  try {
    const businesses = await getSavedBusinesses();
    const active = businesses.find((b) => b.is_active) || businesses[0] || null;
    if (active) {
      cachedActiveStore = active;
      if (active.hub_url) cachedHubUrl = active.hub_url;
      return active;
    }
  } catch (err) {
    console.warn('resolveActiveStore error:', err);
  }
  return cachedActiveStore;
};

const getEffectiveLanUrl = (): string | null => {
  const candidate = (cachedActiveStore?.url || cachedServerUrl || '').trim().replace(/\/$/, '');
  if (!candidate || candidate === DEFAULT_SERVER_URL) return null;
  return candidate;
};

const getClient = (customBaseUrl?: string): AxiosInstance => {
  const baseTarget = (customBaseUrl || getEffectiveLanUrl() || cachedServerUrl).trim().replace(/\/$/, '');
  const instance = axios.create({
    baseURL: `${baseTarget}/api/v1`,
    timeout: 8000,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  });

  instance.interceptors.request.use(async (config) => {
    if (cachedToken) {
      config.headers.Authorization = `Bearer ${cachedToken}`;
    }
    if (cachedActiveStore?.token) {
      config.headers['X-Store-Token'] = cachedActiveStore.token;
    }
    return config;
  });

  return instance;
};

/**
 * Fast 1.3s shop Wi-Fi check cached for 15s.
 * When inside shop Wi-Fi, routes 100% directly to Laptop POS (0 cloud bandwidth).
 */
export const probeLanAlive = async (): Promise<boolean> => {
  const lanUrl = getEffectiveLanUrl();
  if (!lanUrl) return false;
  const now = Date.now();
  const ttl = lanProbeCache.alive ? 60000 : 20000;
  if (lanProbeCache.url === lanUrl && now - lanProbeCache.checkedAt < ttl) {
    return lanProbeCache.alive;
  }
  try {
    const res = await axios.get<NetworkInfo>(`${lanUrl}/api/v1/mobile/network-info`, {
      timeout: 1300,
    });
    const info = res.data;
    const expectedToken = (cachedActiveStore?.token || '').trim().toUpperCase();
    const gotToken = (info?.store_token || '').trim().toUpperCase();
    const sameStore = !expectedToken || !gotToken || expectedToken === gotToken;
    lanProbeCache = { url: lanUrl, alive: Boolean(sameStore), checkedAt: now };
    return Boolean(sameStore);
  } catch {
    lanProbeCache = { url: lanUrl, alive: false, checkedAt: now };
    return false;
  }
};

/**
 * Universal LAN-First -> Cloud Hub Fallback router.
 * Saves ~85-95% of Render Cloud Hub bandwidth while inside the shop,
 * and seamlessly drops to 24/7 Cloud Hub whenever Laptop POS is off/closed.
 */
async function requestLanFirst<T>(
  lanFn: (client: AxiosInstance) => Promise<T>,
  hubFn: (hubBase: string, storeToken: string) => Promise<T>
): Promise<T> {
  const store = await resolveActiveStore();
  const hasToken = Boolean(store && store.token);
  const lanUrl = getEffectiveLanUrl();

  if (lanUrl) {
    const lanAlive = await probeLanAlive();
    if (lanAlive) {
      try {
        const res = await lanFn(getClient(lanUrl));
        reportTelemetry('WIFI_LAN', lanUrl, true);
        return res;
      } catch (lanErr) {
        lanProbeCache = { url: lanUrl, alive: false, checkedAt: Date.now() };
        if (!hasToken) {
          reportTelemetry('OFFLINE', null, false);
          throw lanErr;
        }
      }
    }
  }

  if (store && store.token) {
    const hub = (store.hub_url || cachedHubUrl || DEFAULT_HUB_URL).trim().replace(/\/$/, '');
    try {
      const res = await hubFn(hub, store.token);
      reportTelemetry('CLOUD_HUB', null, true);
      return res;
    } catch (hubErr) {
      reportTelemetry('OFFLINE', null, false);
      throw hubErr;
    }
  }

  // Fallback direct LAN attempt if no Cloud Token is linked
  try {
    const res = await lanFn(getClient());
    reportTelemetry('WIFI_LAN', getEffectiveLanUrl(), true);
    return res;
  } catch (err) {
    reportTelemetry('OFFLINE', null, false);
    throw err;
  }
}

export const api = {
  // 1. Connection & Pairing Ping (LAN or Direct)
  async checkNetworkInfo(targetUrl?: string): Promise<NetworkInfo> {
    const url = (targetUrl || getEffectiveLanUrl() || cachedServerUrl).trim().replace(/\/$/, '');
    const res = await axios.get<NetworkInfo>(`${url}/api/v1/mobile/network-info`, {
      timeout: 2500,
    });
    return res.data;
  },

  // 1b. Pair Store with Access Token via 24/7 Cloud Hub
  async pairStoreWithToken(token: string, hubUrl?: string): Promise<{
    store_token: string;
    shop_name: string;
    tagline?: string;
    address?: string;
    mobile?: string;
    lan_url?: string;
    is_pos_online: boolean;
    last_seen_at?: string;
  }> {
    const hub = (hubUrl || cachedHubUrl || DEFAULT_HUB_URL).trim().replace(/\/$/, '');
    const cleanToken = token.trim().toUpperCase();
    const res = await axios.post(
      `${hub}/api/v1/hub/pair`,
      { store_token: cleanToken },
      { timeout: 55000 }
    );
    return res.data;
  },

  // 1c. Quick Heartbeat Check via Cloud Hub
  async checkStoreStatus(token: string, hubUrl?: string): Promise<{
    store_token: string;
    shop_name: string;
    lan_url?: string;
    is_pos_online: boolean;
    last_seen_at?: string;
  }> {
    const hub = (hubUrl || cachedHubUrl || DEFAULT_HUB_URL).trim().replace(/\/$/, '');
    const cleanToken = token.trim().toUpperCase();
    const res = await axios.get(
      `${hub}/api/v1/hub/stores/${encodeURIComponent(cleanToken)}/status`,
      { timeout: 55000 }
    );
    return res.data;
  },

  // 2. Auth Login
  async login(username: string, password: string): Promise<{ access_token: string; token_type: string; user: any }> {
    const client = getClient();
    const res = await client.post('/auth/login', { username, password });
    return res.data;
  },

  // 3. Live Dashboard Overview (LAN-first -> 24/7 Cloud Hub)
  async getOverview(
    period: string = 'TODAY',
    startDate?: string,
    endDate?: string
  ): Promise<DashboardOverview> {
    const params = {
      period,
      start_date: startDate || undefined,
      end_date: endDate || undefined,
    };
    return requestLanFirst(
      async (client) => (await client.get<DashboardOverview>('/mobile/overview', { params })).data,
      async (hub, token) =>
        (
          await axios.get<DashboardOverview>(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/overview`,
            { params, timeout: 45000 }
          )
        ).data
    );
  },

  // 4. Reports Studio (LAN-first -> Cloud Hub)
  async getReports(
    startDate: string,
    endDate: string,
    reportType: string = 'SALES',
    isExport: boolean = false
  ): Promise<ReportResponse> {
    const reportParams = {
      start_date: startDate,
      end_date: endDate,
      report_type: reportType,
      limit: isExport ? 10000 : 25,
      export: isExport ? 'true' : 'false',
    };
    return requestLanFirst(
      async (client) => (await client.get<ReportResponse>('/mobile/reports', { params: reportParams })).data,
      async (hub, token) =>
        (
          await axios.get<ReportResponse>(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/reports`,
            { params: reportParams, timeout: 45000 }
          )
        ).data
    );
  },

  // 5. Customer Khata (LAN-first -> Cloud Hub)
  async getKhata(search?: string): Promise<KhataResponse> {
    const params = { search: search || undefined };
    return requestLanFirst(
      async (client) => (await client.get<KhataResponse>('/mobile/customers/khata', { params })).data,
      async (hub, token) =>
        (
          await axios.get<KhataResponse>(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/khata`,
            { params, timeout: 45000 }
          )
        ).data
    );
  },

  // 6. Real-time Inventory Lookup with Sorting & Pagination (LAN-first -> Cloud Hub)
  async getInventory(
    search?: string,
    categoryId?: number,
    lowStockOnly: boolean = false,
    page: number = 1,
    limit: number = 25,
    sortBy: InventorySortBy = 'NEWEST'
  ): Promise<InventoryResponse> {
    const params = {
      search: search || undefined,
      category_id: categoryId || undefined,
      low_stock_only: lowStockOnly || undefined,
      sort_by: sortBy || 'NEWEST',
      page,
      limit,
    };
    return requestLanFirst(
      async (client) => (await client.get<InventoryResponse>('/mobile/inventory', { params })).data,
      async (hub, token) =>
        (
          await axios.get<InventoryResponse>(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/inventory`,
            { params, timeout: 45000 }
          )
        ).data
    );
  },

  // 7. Add Product directly from mobile (Full Desktop Parity, Single or Multi-Size)
  async addProduct(data: {
    name: string;
    barcode?: string;
    extra_barcodes?: string[];
    category_id?: number;
    subcategory_id?: number;
    size?: string;
    color?: string;
    fabric?: string;
    season?: string;
    gst_percent?: number;
    purchase_price: number;
    transportation_cost?: number;
    selling_price: number;
    mrp?: number;
    stock_quantity: number;
    min_stock_alert: number;
    vendor_code?: string;
    speed_dial_code?: string;
    variants?: Array<{ size?: string; color?: string; quantity: number; speed_dial_code?: string }>;
    send_to_queue?: boolean;
    queue_copies?: number;
  }): Promise<any> {
    return requestLanFirst(
      async (client) => (await client.post('/mobile/inventory', data)).data,
      async (hub, token) =>
        (
          await axios.post(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/inventory`,
            data,
            { timeout: 50000 }
          )
        ).data
    );
  },

  // 7b. Update / Restock Existing Product from mobile
  async updateProduct(
    productId: number,
    data: {
      name?: string;
      barcode?: string;
      extra_barcodes?: string[];
      category_id?: number;
      subcategory_id?: number;
      size?: string;
      color?: string;
      fabric?: string;
      season?: string;
      gst_percent?: number;
      purchase_price?: number;
      transportation_cost?: number;
      selling_price?: number;
      mrp?: number;
      stock_quantity?: number;
      add_stock_qty?: number;
      min_stock_alert?: number;
      vendor_code?: string;
      speed_dial_code?: string;
      send_to_queue?: boolean;
      queue_copies?: number;
    }
  ): Promise<any> {
    return requestLanFirst(
      async (client) => (await client.put(`/mobile/inventory/${productId}`, data)).data,
      async (hub, token) =>
        (
          await axios.put(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/inventory/${productId}`,
            data,
            { timeout: 50000 }
          )
        ).data
    );
  },

  // 7d. Barcode Availability Check (LAN direct across primary + alias barcodes)
  async checkBarcode(code: string, excludeId?: number): Promise<{ available: boolean; conflict_name?: string; conflict_price?: number }> {
    const clean = code.trim();
    if (!clean) return { available: true };
    const lanUrl = getEffectiveLanUrl();
    if (lanUrl && (await probeLanAlive())) {
      try {
        const res = await getClient(lanUrl).get(`/mobile/inventory/check-barcode/${encodeURIComponent(clean)}`, {
          params: { exclude_product_id: excludeId || undefined },
        });
        return res.data;
      } catch {}
    }
    return { available: true };
  },

  // 7c. Speed Dial Availability Check (LAN direct)
  async checkSpeedDial(code: string, excludeId?: number): Promise<{ available: boolean; conflict_name?: string }> {
    const clean = code.trim().toUpperCase();
    if (!clean) return { available: true };
    const lanUrl = getEffectiveLanUrl();
    if (lanUrl && (await probeLanAlive())) {
      try {
        const res = await getClient(lanUrl).get(`/mobile/inventory/check-speed-dial/${encodeURIComponent(clean)}`, {
          params: { exclude_id: excludeId || undefined },
        });
        return res.data;
      } catch {}
    }
    return { available: true };
  },

  // 8. Categories & Subcategories List
  async getCategories(): Promise<CategoryItem[]> {
    return requestLanFirst(
      async (client) => (await client.get<CategoryItem[]>('/mobile/categories')).data || [],
      async (hub, token) =>
        (
          await axios.get<CategoryItem[]>(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/categories`,
            { timeout: 20000 }
          )
        ).data || []
    );
  },

  // 8b. Mobile Barcode Print Queue Manager (View / Edit Copies / Delete / Clear from Phone)
  async getPrintQueue(): Promise<{ items: MobilePrintQueueItem[]; total_copies: number }> {
    return requestLanFirst(
      async (client) => (await client.get('/mobile/print-queue')).data,
      async (hub, token) =>
        (
          await axios.get(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/print-queue`,
            { timeout: 15000 }
          )
        ).data
    );
  },

  async addToPrintQueue(data: {
    product_id?: number;
    barcode?: string;
    product_name?: string;
    size?: string;
    color?: string;
    fabric?: string;
    mrp?: number;
    selling_price?: number;
    copies?: number;
  }): Promise<any> {
    return requestLanFirst(
      async (client) => (await client.post('/mobile/print-queue', data)).data,
      async (hub, token) =>
        (
          await axios.post(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/print-queue`,
            data,
            { timeout: 15000 }
          )
        ).data
    );
  },

  async updatePrintQueueCopies(itemId: number, copies: number): Promise<any> {
    return requestLanFirst(
      async (client) => (await client.put(`/mobile/print-queue/${itemId}`, { copies })).data,
      async (hub, token) =>
        (
          await axios.put(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/print-queue/${itemId}`,
            { copies },
            { timeout: 15000 }
          )
        ).data
    );
  },

  async removePrintQueueItem(itemId: number): Promise<any> {
    return requestLanFirst(
      async (client) => (await client.delete(`/mobile/print-queue/${itemId}`)).data,
      async (hub, token) =>
        (
          await axios.delete(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/print-queue/${itemId}`,
            { timeout: 15000 }
          )
        ).data
    );
  },

  async clearPrintQueue(): Promise<any> {
    return requestLanFirst(
      async (client) => (await client.delete('/mobile/print-queue')).data,
      async (hub, token) =>
        (
          await axios.delete(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/print-queue`,
            { timeout: 15000 }
          )
        ).data
    );
  },

  // 9. 1-Click Database Backup Download to Phone (LAN-first -> Cloud Hub)
  async downloadFullBackup(): Promise<string> {
    const timestamp = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
    const filename = `DollyPOS_Database_Backup_${timestamp}.json`;
    const targetUri = `${FileSystem.cacheDirectory}${filename}`;

    let downloaded = false;
    const lanUrl = getEffectiveLanUrl();
    if (lanUrl && (await probeLanAlive())) {
      try {
        const downloadRes = await FileSystem.downloadAsync(`${lanUrl}/api/v1/mobile/backup-download`, targetUri, {
          headers: {
            ...(cachedToken ? { Authorization: `Bearer ${cachedToken}` } : {}),
            ...(cachedActiveStore?.token ? { 'X-Store-Token': cachedActiveStore.token } : {}),
          },
        });
        if (downloadRes.status === 200) downloaded = true;
      } catch {}
    }

    if (!downloaded) {
      const store = await resolveActiveStore();
      if (!store?.token) {
        throw new Error('Could not download backup. Please ensure your store token is paired or phone is on shop Wi-Fi.');
      }
      const cleanHub = (store.hub_url || cachedHubUrl || DEFAULT_HUB_URL).trim().replace(/\/$/, '');
      const cloudUrl = `${cleanHub}/api/v1/hub/stores/${encodeURIComponent(store.token)}/backup`;
      const downloadRes = await FileSystem.downloadAsync(cloudUrl, targetUri);
      if (downloadRes.status !== 200) {
        throw new Error(`Cloud Hub returned HTTP ${downloadRes.status} while generating backup`);
      }
    }

    const canShare = await Sharing.isAvailableAsync();
    if (canShare) {
      await Sharing.shareAsync(targetUri, {
        mimeType: 'application/json',
        dialogTitle: 'Save Dolly POS Database Backup',
        UTI: 'public.json',
      });
    }
    return targetUri;
  },

  // 10. Customer Demand Log (Two-way LAN-first -> Cloud Hub)
  async getDemands(status?: string): Promise<DemandItem[]> {
    const params = { status: status || undefined };
    return requestLanFirst(
      async (client) => (await client.get('/mobile/demands', { params })).data?.demands || [],
      async (hub, token) =>
        (
          await axios.get(`${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/demands`, {
            params,
            timeout: 35000,
          })
        ).data?.demands || []
    );
  },

  async createDemand(data: {
    item_description: string;
    category_name?: string;
    preferred_size?: string;
    preferred_color?: string;
    customer_name?: string;
    customer_phone?: string;
    urgency?: 'NORMAL' | 'HIGH' | 'URGENT';
    notes?: string;
  }): Promise<any> {
    return requestLanFirst(
      async (client) => (await client.post('/mobile/demands', data)).data,
      async (hub, token) =>
        (
          await axios.post(`${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/demands`, data, {
            timeout: 15000,
          })
        ).data
    );
  },

  async updateDemandStatus(
    id: number,
    status: string,
    meta?: { item_description?: string; customer_phone?: string }
  ): Promise<any> {
    const body = {
      status,
      item_description: meta?.item_description || undefined,
      customer_phone: meta?.customer_phone || undefined,
    };
    return requestLanFirst(
      async (client) => (await client.put(`/mobile/demands/${id}/status`, body)).data,
      async (hub, token) =>
        (
          await axios.put(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/demands/${id}/status`,
            body,
            { timeout: 15000 }
          )
        ).data
    );
  },

  async deleteDemand(
    id: number,
    meta?: { item_description?: string; customer_phone?: string }
  ): Promise<any> {
    const params = {
      item_description: meta?.item_description || undefined,
      customer_phone: meta?.customer_phone || undefined,
    };
    return requestLanFirst(
      async (client) => (await client.delete(`/mobile/demands/${id}`, { params })).data,
      async (hub, token) =>
        (
          await axios.delete(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/demands/${id}`,
            { params, timeout: 15000 }
          )
        ).data
    );
  },

  // 11. Vendor Management System (Two-way LAN-first -> Cloud Hub)
  async getVendors(search?: string): Promise<VendorResponse> {
    const params = { search: search || undefined };
    return requestLanFirst(
      async (client) => (await client.get<VendorResponse>('/mobile/vendors', { params })).data,
      async (hub, token) =>
        (
          await axios.get<VendorResponse>(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/vendors`,
            { params, timeout: 35000 }
          )
        ).data
    );
  },

  async createVendor(data: Partial<Vendor>): Promise<any> {
    return requestLanFirst(
      async (client) => (await client.post('/mobile/vendors', data)).data,
      async (hub, token) =>
        (
          await axios.post(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/vendors`,
            data,
            { timeout: 15000 }
          )
        ).data
    );
  },

  async updateVendor(id: number, data: Partial<Vendor>): Promise<any> {
    return requestLanFirst(
      async (client) => (await client.put(`/mobile/vendors/${id}`, data)).data,
      async (hub, token) =>
        (
          await axios.put(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/vendors/${id}`,
            data,
            { timeout: 15000 }
          )
        ).data
    );
  },

  async recordVendorPayment(
    vendorId: number,
    data: {
      amount: number;
      payment_mode?: string;
      reference_no?: string;
      notes?: string;
      vendor_name?: string;
      vendor_phone?: string;
      payment_type?: 'DUE' | 'ADVANCE';
      payment_date?: string;
    }
  ): Promise<any> {
    return requestLanFirst(
      async (client) => (await client.post(`/mobile/vendors/${vendorId}/payment`, data)).data,
      async (hub, token) =>
        (
          await axios.post(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/vendors/${vendorId}/payment`,
            data,
            { timeout: 15000 }
          )
        ).data
    );
  },

  async getVendorLedger(vendorId: number): Promise<VendorLedgerEntry[]> {
    return requestLanFirst(
      async (client) => (await client.get<VendorLedgerEntry[]>(`/mobile/vendors/${vendorId}/ledger`)).data || [],
      async (hub, token) =>
        (
          await axios.get<VendorLedgerEntry[]>(
            `${hub}/api/v1/hub/stores/${encodeURIComponent(token)}/vendors/${vendorId}/ledger`,
            { timeout: 15000 }
          )
        ).data || []
    );
  },
};
