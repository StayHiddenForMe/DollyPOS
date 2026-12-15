import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback, useRef } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import {
  api,
  DEFAULT_SERVER_URL,
  DEFAULT_HUB_URL,
  getServerUrl,
  setServerUrl as saveServerUrlToStorage,
  initializeApiConfig,
  getSavedBusinesses,
  saveBusinessesList,
  resolveActiveStore,
  TransportMode,
  subscribeTelemetry,
  reportTelemetry,
  resetLanProbeCache,
} from '../services/api';
import { NetworkInfo, BusinessStore } from '../types';

interface ConnectionContextType {
  serverUrl: string;
  isOnline: boolean;
  isPosOnline: boolean;
  isChecking: boolean;
  networkInfo: NetworkInfo | null;
  latencyMs: number | null;
  lastChecked: Date | null;
  transportMode: TransportMode;
  lastDataSyncAt: Date | null;
  lastLanStatus: string;
  stores: BusinessStore[];
  activeStore: BusinessStore | null;
  updateServerUrl: (url: string) => Promise<boolean>;
  checkConnection: (targetUrl?: string) => Promise<boolean>;
  setLiveShopName: (name: string) => void;
  switchBusiness: (url: string, storeName?: string) => Promise<boolean>;
  addStoreByToken: (token: string, hubUrl?: string, lanUrl?: string) => Promise<{ success: boolean; error?: string; store?: BusinessStore }>;
  switchStore: (storeId: string) => Promise<boolean>;
  removeStore: (storeId: string) => Promise<boolean>;
  refreshStores: () => Promise<void>;
}

const ConnectionContext = createContext<ConnectionContextType | undefined>(undefined);

export const ConnectionProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [serverUrl, setUrlState] = useState<string>(DEFAULT_SERVER_URL);
  const [isOnline, setIsOnline] = useState<boolean>(false);
  const [isPosOnline, setIsPosOnline] = useState<boolean>(false);
  const [isChecking, setIsChecking] = useState<boolean>(true);
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [transportMode, setTransportMode] = useState<TransportMode>('OFFLINE');
  const [lastDataSyncAt, setLastDataSyncAt] = useState<Date | null>(null);
  const [lastLanStatus, setLastLanStatus] = useState<string>('Checking Wi-Fi...');

  useEffect(() => {
    return subscribeTelemetry((t) => {
      setTransportMode(t.mode);
      if (t.lastSyncAt) {
        setLastDataSyncAt(new Date(t.lastSyncAt));
      }
    });
  }, []);
  const [stores, setStores] = useState<BusinessStore[]>([]);
  const [activeStore, setActiveStoreState] = useState<BusinessStore | null>(null);

  const isCheckingRef = useRef(false);

  // Load saved stores on startup
  const refreshStores = useCallback(async () => {
    try {
      const list = await getSavedBusinesses();
      setStores(list);
      const active = list.find((b) => b.is_active) || list[0] || null;
      setActiveStoreState(active);
    } catch (e) {
      console.warn('Failed to refresh stores:', e);
    }
  }, []);

  // Helper to dynamically update store name across state and storage
  const updateStoreName = useCallback(async (storeIdOrToken: string | undefined, newName: string) => {
    if (!newName || !newName.trim()) return;
    const cleanName = newName.trim();

    setNetworkInfo((prev) => {
      if (prev && prev.shop_name === cleanName) return prev;
      return prev ? { ...prev, shop_name: cleanName } : null;
    });

    setActiveStoreState((prev) => {
      if (!prev) return null;
      if (prev.id === storeIdOrToken || prev.token === storeIdOrToken || !storeIdOrToken) {
        if (prev.name === cleanName) return prev;
        return { ...prev, name: cleanName };
      }
      return prev;
    });

    try {
      const list = await getSavedBusinesses();
      let changed = false;
      const updated = list.map((s) => {
        if (s.id === storeIdOrToken || s.token === storeIdOrToken || (s.is_active && !storeIdOrToken)) {
          if (s.name !== cleanName) {
            changed = true;
            return { ...s, name: cleanName };
          }
        }
        return s;
      });
      if (changed) {
        await saveBusinessesList(updated);
        setStores(updated);
      }
    } catch (e) {
      console.warn('Failed to persist updated store name:', e);
    }
  }, []);

  const checkConnection = async (targetUrl?: string): Promise<boolean> => {
    if (isCheckingRef.current) return isOnline;
    const currentStore = activeStore || (await resolveActiveStore());
    const cleanTarget =
      targetUrl && targetUrl.trim().replace(/\/$/, '') !== DEFAULT_SERVER_URL
        ? targetUrl.trim().replace(/\/$/, '')
        : '';
    if (!currentStore && !cleanTarget) {
      setIsOnline(false);
      setIsPosOnline(false);
      setIsChecking(false);
      setLastLanStatus('No store paired yet');
      return false;
    }
    isCheckingRef.current = true;
    setIsChecking(true);
    const start = Date.now();

    try {
      // 1. LAN-First Check: If phone is inside Shop Wi-Fi, connect directly to Laptop POS (0 cloud bandwidth!)
      const storeLan = currentStore?.url && currentStore.url !== DEFAULT_SERVER_URL ? currentStore.url : '';
      const savedLan = serverUrl && serverUrl !== DEFAULT_SERVER_URL ? serverUrl : '';
      const lanCandidate = (cleanTarget || storeLan || savedLan || '').trim().replace(/\/$/, '');

      if (!lanCandidate) {
        setLastLanStatus('No Laptop LAN IP saved yet (Scan QR or enter http://192.168.x.x:8000)');
      } else {
        try {
          const info = await api.checkNetworkInfo(lanCandidate);
          const expectedToken = (currentStore?.token || '').trim().toUpperCase();
          const gotToken = (info?.store_token || '').trim().toUpperCase();
          if (!expectedToken || !gotToken || expectedToken === gotToken) {
            const elapsed = Date.now() - start;
            setIsOnline(true);
            setIsPosOnline(true);
            setNetworkInfo({ ...info, status: 'ONLINE' });
            setLatencyMs(elapsed);
            setLastChecked(new Date());
            setLastLanStatus(`Connected direct to ${lanCandidate} (${elapsed} ms)`);
            reportTelemetry('WIFI_LAN', lanCandidate, false);

            if (info.store_token && (!currentStore || !currentStore.token || currentStore.url !== lanCandidate)) {
              const autoStore: BusinessStore = {
                id: currentStore?.id || `store_${Date.now()}`,
                name: info.shop_name || currentStore?.name || 'Dolly Toys & Kids Wear',
                token: info.store_token,
                tagline: info.tagline,
                url: lanCandidate,
                hub_url: info.cloud_hub_url || currentStore?.hub_url || DEFAULT_HUB_URL,
                is_active: true,
                is_pos_online: true,
                last_synced: info.server_time,
              };
              const existingList = await getSavedBusinesses();
              const filtered = existingList.filter((s) => s.token !== info.store_token && s.id !== autoStore.id);
              filtered.push(autoStore);
              await saveBusinessesList(filtered);
              setStores(filtered);
              setActiveStoreState(autoStore);
            }
            setIsChecking(false);
            isCheckingRef.current = false;
            return true;
          } else {
            setLastLanStatus(`LAN IP ${lanCandidate} belongs to another store (${gotToken})`);
          }
        } catch (lanErr: any) {
          const errMsg = lanErr?.code === 'ECONNABORTED' ? 'Timeout (Check laptop Wi-Fi & Firewall)' : (lanErr?.message || 'Unreachable');
          setLastLanStatus(`LAN ${lanCandidate}: ${errMsg}`);
        }
      }

      // 2. Cloud Hub 24/7 Fallback (when outside shop or Laptop POS is sleeping/closed)
      if (currentStore && currentStore.token) {
        const hubRes = await api.checkStoreStatus(currentStore.token, currentStore.hub_url);
        const discoveredLan = (hubRes.lan_url || '').trim().replace(/\/$/, '');
        if (discoveredLan && discoveredLan !== currentStore.url) {
          try {
            const list = await getSavedBusinesses();
            const patched = list.map((s) =>
              s.id === currentStore.id ? { ...s, url: discoveredLan } : s
            );
            await saveBusinessesList(patched);
            setStores(patched);
            setActiveStoreState((prev) => (prev && prev.id === currentStore.id ? { ...prev, url: discoveredLan } : prev));
            await saveServerUrlToStorage(discoveredLan);
            setUrlState(discoveredLan);
            const info = await api.checkNetworkInfo(discoveredLan);
            if (!info?.store_token || info.store_token.toUpperCase() === currentStore.token.toUpperCase()) {
              const elapsed = Date.now() - start;
              setIsOnline(true);
              setIsPosOnline(true);
              setNetworkInfo({ ...info, status: 'ONLINE' });
              setLatencyMs(elapsed);
              setLastChecked(new Date());
              setLastLanStatus(`Auto-discovered & connected to ${discoveredLan} (${elapsed} ms)`);
              reportTelemetry('WIFI_LAN', discoveredLan, false);
              setIsChecking(false);
              isCheckingRef.current = false;
              return true;
            }
          } catch (dErr: any) {
            setLastLanStatus(`LAN ${discoveredLan}: ${dErr?.message || 'Unreachable'}`);
          }
        }
        const elapsed = Date.now() - start;
        setIsOnline(true);
        setIsPosOnline(Boolean(hubRes.is_pos_online));
        setLatencyMs(elapsed);
        setLastChecked(new Date());
        reportTelemetry('CLOUD_HUB', null, false);

        const liveName = hubRes.shop_name || currentStore.name || 'Dolly POS Store';
        if (hubRes.shop_name && hubRes.shop_name !== currentStore.name) {
          updateStoreName(currentStore.id, hubRes.shop_name);
        }

        setNetworkInfo(() => ({
          shop_name: liveName,
          tagline: hubRes.is_pos_online ? 'Cloud Live Mode' : 'Offline Cache Mode (POS Closed)',
          local_ip: 'Cloud Hub',
          port: 443,
          api_base_url: currentStore.hub_url || DEFAULT_HUB_URL,
          server_time: hubRes.last_seen_at || new Date().toISOString(),
          status: hubRes.is_pos_online ? 'ONLINE' : 'POS_OFFLINE',
        }));

        setIsChecking(false);
        isCheckingRef.current = false;
        return true;
      }

      throw new Error('Offline');
    } catch (err) {
      if (currentStore && currentStore.token) {
        try {
          const hubRes = await api.checkStoreStatus(currentStore.token, currentStore.hub_url);
          setIsOnline(true);
          setIsPosOnline(Boolean(hubRes.is_pos_online));
          reportTelemetry('CLOUD_HUB', null, false);
          setNetworkInfo((prev) => ({
            shop_name: hubRes.shop_name || currentStore.name,
            tagline: prev?.tagline || 'Cloud 24/7 Mode (Laptop Offline)',
            local_ip: 'Cloud Hub',
            port: 443,
            api_base_url: currentStore.hub_url || DEFAULT_HUB_URL,
            server_time: hubRes.last_seen_at || new Date().toISOString(),
            status: hubRes.is_pos_online ? 'ONLINE' : 'POS_OFFLINE',
          }));
          setIsChecking(false);
          isCheckingRef.current = false;
          return true;
        } catch {
          // Cloud Hub check also failed
        }
      }

      setIsOnline(false);
      setIsPosOnline(false);
      setLatencyMs(null);
      setLastChecked(new Date());
      reportTelemetry('OFFLINE', null, false);
      setIsChecking(false);
      isCheckingRef.current = false;
      return false;
    }
  };

  const updateServerUrl = async (newUrl: string): Promise<boolean> => {
    const clean = newUrl.trim().replace(/\/$/, '');
    await saveServerUrlToStorage(clean);
    setUrlState(clean);
    return await checkConnection(clean);
  };

  const setLiveShopName = useCallback((name: string) => {
    if (!name) return;
    updateStoreName(activeStore?.id, name);
  }, [activeStore?.id, updateStoreName]);

  // Multi-Store: Add store using Store Access Token (+ optional LAN IP from QR)
  const addStoreByToken = async (
    token: string,
    hubUrl?: string,
    lanUrl?: string
  ): Promise<{ success: boolean; error?: string; store?: BusinessStore }> => {
    try {
      const cleanToken = token.trim().toUpperCase();
      let cleanLan = lanUrl ? lanUrl.trim().replace(/\/$/, '') : undefined;
      let verified: any = null;
      let lanInfo: NetworkInfo | null = null;

      // Try LAN first if QR included local shop IP (even when Cloud Hub is sleeping or slow)
      if (cleanLan) {
        try {
          const info = await api.checkNetworkInfo(cleanLan);
          const gotTok = (info?.store_token || '').trim().toUpperCase();
          if (!gotTok || gotTok === cleanToken) {
            lanInfo = info;
            await saveServerUrlToStorage(cleanLan);
            setUrlState(cleanLan);
          }
        } catch {}
      }

      try {
        verified = await api.pairStoreWithToken(cleanToken, hubUrl);
        if (!cleanLan && verified?.lan_url) {
          cleanLan = String(verified.lan_url).trim().replace(/\/$/, '');
          try {
            const info = await api.checkNetworkInfo(cleanLan);
            if (!info?.store_token || info.store_token.toUpperCase() === cleanToken) {
              lanInfo = info;
              await saveServerUrlToStorage(cleanLan);
              setUrlState(cleanLan);
            }
          } catch {}
        }
      } catch (hubErr) {
        if (!lanInfo) throw hubErr;
      }

      const existingStores = await getSavedBusinesses();
      // Check if store with same token already exists
      const alreadyExists = existingStores.find((s) => s.token === cleanToken);
      if (alreadyExists) {
        if (cleanLan || hubUrl) {
          const updatedExisting = existingStores.map((s) =>
            s.id === alreadyExists.id
              ? {
                  ...s,
                  url: cleanLan || s.url,
                  hub_url: hubUrl || s.hub_url || DEFAULT_HUB_URL,
                  name: lanInfo?.shop_name || verified?.shop_name || s.name,
                  is_active: true,
                }
              : { ...s, is_active: false }
          );
          await saveBusinessesList(updatedExisting);
          setStores(updatedExisting);
          const freshTarget = updatedExisting.find((s) => s.id === alreadyExists.id) || alreadyExists;
          setActiveStoreState(freshTarget);
          setIsPosOnline(Boolean(lanInfo || verified?.is_pos_online));
          setIsOnline(true);
          if (lanInfo && cleanLan) {
            setLastLanStatus(`Connected direct to ${cleanLan}`);
            reportTelemetry('WIFI_LAN', cleanLan, false);
          } else {
            reportTelemetry('CLOUD_HUB', null, false);
          }
          return { success: true, store: freshTarget };
        }
        await switchStore(alreadyExists.id);
        return { success: true, store: alreadyExists };
      }

      const newStoreId = `store_${Date.now()}`;
      const newStore: BusinessStore = {
        id: newStoreId,
        name: lanInfo?.shop_name || verified?.shop_name || `Store ${cleanToken}`,
        token: cleanToken,
        tagline: lanInfo?.tagline || verified?.tagline,
        address: verified?.address,
        url: cleanLan,
        hub_url: hubUrl || lanInfo?.cloud_hub_url || DEFAULT_HUB_URL,
        is_active: true,
        is_pos_online: Boolean(lanInfo || verified?.is_pos_online),
        last_synced: verified?.last_seen_at || undefined,
      };

      // Set other stores inactive
      const updatedList = existingStores.map((s) => ({ ...s, is_active: false }));
      updatedList.push(newStore);

      await saveBusinessesList(updatedList);
      setStores(updatedList);
      setActiveStoreState(newStore);
      setIsPosOnline(Boolean(newStore.is_pos_online));
      setIsOnline(true);

      return { success: true, store: newStore };
    } catch (err: any) {
      const msg = err?.response?.data?.detail || err?.message || 'Could not verify Store Access Token.';
      return { success: false, error: msg };
    }
  };

  // Multi-Store: Switch active store
  const switchStore = async (storeId: string): Promise<boolean> => {
    try {
      const currentList = await getSavedBusinesses();
      const target = currentList.find((s) => s.id === storeId);
      if (!target) return false;

      const updated = currentList.map((s) => ({
        ...s,
        is_active: s.id === storeId,
      }));

      await saveBusinessesList(updated);
      setStores(updated);
      setActiveStoreState(target);

      // Immediately update shop_name in networkInfo so Header and other screens update instantly
      setNetworkInfo((prev) => ({
        shop_name: target.name,
        tagline: target.tagline || 'Store Access Token Connected',
        local_ip: target.url || prev?.local_ip || 'Cloud',
        port: 443,
        api_base_url: target.hub_url || prev?.api_base_url || DEFAULT_HUB_URL,
        server_time: new Date().toISOString(),
        status: target.is_pos_online ? 'ONLINE' : 'POS_OFFLINE',
      }));

      // Trigger instant check for new store
      if (target.token) {
        api.checkStoreStatus(target.token, target.hub_url).then((statusRes) => {
          setIsPosOnline(Boolean(statusRes.is_pos_online));
          setIsOnline(true);
          if (statusRes.shop_name) {
            updateStoreName(target.id, statusRes.shop_name);
          }
        }).catch(() => {
          setIsPosOnline(false);
        });
      } else if (target.url) {
        updateServerUrl(target.url);
      }

      return true;
    } catch (e) {
      console.warn('Failed to switch store:', e);
      return false;
    }
  };

  // Multi-Store: Remove a store
  const removeStore = async (storeId: string): Promise<boolean> => {
    try {
      const currentList = await getSavedBusinesses();
      const filtered = currentList.filter((s) => s.id !== storeId);

      if (filtered.length === 0) {
        await saveBusinessesList([]);
        setStores([]);
        setActiveStoreState(null);
        setIsOnline(false);
        setIsPosOnline(false);
        return true;
      }

      // Ensure one store is marked active
      if (!filtered.some((s) => s.is_active)) {
        filtered[0].is_active = true;
      }

      await saveBusinessesList(filtered);
      setStores(filtered);
      const newActive = filtered.find((s) => s.is_active) || filtered[0];
      setActiveStoreState(newActive);
      return true;
    } catch (e) {
      console.warn('Failed to remove store:', e);
      return false;
    }
  };

  const switchBusiness = async (url: string, storeName?: string): Promise<boolean> => {
    const clean = url.trim().replace(/\/$/, '');
    setIsOnline(false);
    setNetworkInfo(null);
    setLatencyMs(null);
    setUrlState(clean);

    await saveServerUrlToStorage(clean);
    return await checkConnection(clean);
  };

  useEffect(() => {
    const init = async () => {
      const { serverUrl: savedUrl, activeStore: initialStore } = await initializeApiConfig();
      const preferredUrl = (initialStore?.url && initialStore.url !== DEFAULT_SERVER_URL) ? initialStore.url : savedUrl;
      setUrlState(preferredUrl);
      await refreshStores();
      await checkConnection(preferredUrl);
    };
    init();
  }, [refreshStores]);

  // Calm, non-spammy heartbeat: 180s (3 min) when online, 15s when offline
  useEffect(() => {
    const interval = isOnline ? 180000 : 15000;
    const timer = setInterval(() => {
      checkConnection();
    }, interval);
    return () => clearInterval(timer);
  }, [isOnline, serverUrl, activeStore]);

  // AppState change listener: verify connection when app returns to foreground
  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active') {
        checkConnection();
      }
    };
    const sub = AppState.addEventListener('change', handleAppStateChange);
    return () => sub.remove();
  }, [serverUrl, activeStore]);

  return (
    <ConnectionContext.Provider
      value={{
        serverUrl,
        isOnline,
        isPosOnline,
        isChecking,
        networkInfo,
        latencyMs,
        lastChecked,
        transportMode,
        lastDataSyncAt,
        lastLanStatus,
        stores,
        activeStore,
        updateServerUrl,
        checkConnection,
        setLiveShopName,
        switchBusiness,
        addStoreByToken,
        switchStore,
        removeStore,
        refreshStores,
      }}
    >
      {children}
    </ConnectionContext.Provider>
  );
};

export const useConnection = (): ConnectionContextType => {
  const ctx = useContext(ConnectionContext);
  if (!ctx) {
    throw new Error('useConnection must be used within a ConnectionProvider');
  }
  return ctx;
};
