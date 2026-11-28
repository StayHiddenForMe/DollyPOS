import { create } from 'zustand';
import api from '../utils/api';

export type AdvisorTab = 'BI_DASHBOARD' | 'DEADSTOCK' | 'CUSTOMERS';
export type BISubTab = 'VALUATION' | 'CATEGORIES' | 'SEASONAL' | 'PERFORMANCE';

interface AdvisorState {
  activeTab: AdvisorTab;
  deadStockDays: number;
  lastDeadStockDays: number | null;
  deadStock: any[];
  deadStockSummary: any;
  customerSegments: any;
  loading: boolean;
  
  // Business Intelligence State
  biPeriod: string;
  biStartDate: string;
  biEndDate: string;
  biActiveSubTab: BISubTab;
  biValuation: any;
  biCategoryMatrix: any;
  biProductPerformance: any;
  biLoading: boolean;

  // Actions
  setActiveTab: (tab: AdvisorTab) => void;
  setDeadStockDays: (days: number) => void;
  setBiPeriod: (period: string) => void;
  setBiCustomDates: (start: string, end: string) => void;
  setBiActiveSubTab: (subTab: BISubTab) => void;
  fetchData: (tab?: AdvisorTab, force?: boolean) => Promise<void>;
  fetchBIData: (force?: boolean) => Promise<void>;
  clearCache: () => void;
}

export const useAdvisorStore = create<AdvisorState>((set, get) => ({
  activeTab: 'BI_DASHBOARD',
  deadStockDays: 365,
  lastDeadStockDays: null,
  deadStock: [],
  deadStockSummary: null,
  customerSegments: null,
  loading: false,

  // Business Intelligence Defaults
  biPeriod: 'this_month',
  biStartDate: '',
  biEndDate: '',
  biActiveSubTab: 'VALUATION',
  biValuation: null,
  biCategoryMatrix: null,
  biProductPerformance: null,
  biLoading: false,

  setActiveTab: (tab) => {
    set({ activeTab: tab });
    get().fetchData(tab, false);
  },

  setDeadStockDays: (days) => {
    set({ deadStockDays: days });
    get().fetchData('DEADSTOCK', true);
  },

  setBiPeriod: (period) => {
    set({ biPeriod: period });
    get().fetchBIData(true);
  },

  setBiCustomDates: (start, end) => {
    set({ biStartDate: start, biEndDate: end, biPeriod: 'custom' });
    get().fetchBIData(true);
  },

  setBiActiveSubTab: (subTab) => {
    set({ biActiveSubTab: subTab });
    get().fetchBIData(false);
  },

  fetchBIData: async (force = false) => {
    const state = get();
    const { biActiveSubTab, biPeriod, biStartDate, biEndDate } = state;

    set({ biLoading: true });
    try {
      const dateParams = biPeriod === 'custom' && biStartDate 
        ? `period=custom&start_date=${biStartDate}&end_date=${biEndDate || biStartDate}`
        : `period=${biPeriod}`;

      if (biActiveSubTab === 'VALUATION') {
        if (!state.biValuation || force) {
          const res = await api.get('/bi/inventory-valuation');
          set({ biValuation: res.data });
        }
      } else if (biActiveSubTab === 'CATEGORIES') {
        if (!state.biCategoryMatrix || force) {
          const res = await api.get(`/bi/category-matrix?${dateParams}`);
          set({ biCategoryMatrix: res.data });
        }
      } else if (biActiveSubTab === 'PERFORMANCE') {
        if (!state.biProductPerformance || force) {
          const res = await api.get(`/bi/product-performance?${dateParams}&limit=20`);
          set({ biProductPerformance: res.data });
        }
      }
    } catch (e) {
      console.error('Failed to fetch BI data', e);
    } finally {
      set({ biLoading: false });
    }
  },

  fetchData: async (tabToFetch?: AdvisorTab, force = false) => {
    const state = get();
    const tab = tabToFetch || state.activeTab;

    if (tab === 'BI_DASHBOARD') {
      await state.fetchBIData(force);
      return;
    }

    if (!force) {
      if (tab === 'DEADSTOCK' && state.deadStockSummary !== null && state.lastDeadStockDays === state.deadStockDays) return;
      if (tab === 'CUSTOMERS' && state.customerSegments !== null) return;
    }

    set({ loading: true });
    try {
      if (tab === 'DEADSTOCK') {
        const res = await api.get(`/ai/dead-stock?days=${state.deadStockDays}`);
        set({
          deadStock: res.data.items || [],
          deadStockSummary: res.data,
          lastDeadStockDays: state.deadStockDays
        });
      } else if (tab === 'CUSTOMERS') {
        const res = await api.get('/ai/customer-segments');
        set({ customerSegments: res.data });
      }
    } catch (e) {
      console.error('Failed to fetch Smart Advisor data', e);
    } finally {
      set({ loading: false });
    }
  },

  clearCache: () => {
    set({
      deadStock: [],
      deadStockSummary: null,
      customerSegments: null,
      biValuation: null,
      biCategoryMatrix: null,
      biProductPerformance: null,
      lastDeadStockDays: null
    });
  }
}));
