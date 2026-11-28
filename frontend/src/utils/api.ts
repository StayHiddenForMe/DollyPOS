import axios from 'axios';
import { useLoadingStore } from '../store/loadingStore';

export const API_BASE_URL = (import.meta as any).env?.VITE_API_URL || 'http://127.0.0.1:8000/api/v1';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

/**
 * Determines whether a given request should bypass the global loader entirely:
 * 1. Billing POS screen ('/') - keeps cashier counter distraction-free and instant (<10ms).
 * 2. Barcode scans, product searches, checkouts, and periodic background heartbeats/alerts.
 */
const shouldSkipLoader = (url: string = ''): boolean => {
  if (typeof window !== 'undefined') {
    const path = window.location.pathname;
    if (path === '/' || path === '/billing' || path === '/pos') {
      return true;
    }
  }

  if (
    url.includes('heartbeat') ||
    url.includes('cloud-sync/status') ||
    url.includes('/billing/') ||
    url.includes('/inventory/barcode') ||
    url.includes('/inventory/next-barcode') ||
    url.includes('/inventory/search') ||
    url.includes('/alerts/') ||
    url.includes('/health')
  ) {
    return true;
  }

  return false;
};

// Attach JWT token to requests & trigger global debounced progress loader
api.interceptors.request.use((config) => {
  const token = typeof window !== 'undefined' ? sessionStorage.getItem('dolly_token') : null;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  // Trigger loader only if not skipped
  if (!shouldSkipLoader(config.url || '')) {
    (config as any)._triggersLoader = true;

    // Smart Advisor heavy analytics: 500ms threshold
    // All other screens: 1000ms (1 full second) threshold
    const isAdvisor = typeof window !== 'undefined' &&
      (window.location.pathname.includes('/advisor') || (config.url || '').includes('/bi/'));
    const thresholdMs = isAdvisor ? 500 : 1000;

    useLoadingStore.getState().startRequest(thresholdMs);
  }

  return config;
});

// Handle responses & error status
api.interceptors.response.use(
  (response) => {
    if ((response.config as any)?._triggersLoader) {
      useLoadingStore.getState().finishRequest();
    }
    return response;
  },
  (error) => {
    if ((error.config as any)?._triggersLoader) {
      useLoadingStore.getState().finishRequest();
    }

    if (error.response?.status === 401) {
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('dolly_token');
        sessionStorage.removeItem('dolly_user');
      }
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default api;
