import { create } from 'zustand';
import { Product, Category } from '../types';

interface ProductFormStoreState {
  isOpen: boolean;
  isMinimized: boolean;
  editingProduct: Product | null;
  externalQuickEditProduct: Product | null;
  categories: Category[];

  setCategories: (categories: Category[]) => void;
  openAddForm: (categories?: Category[]) => void;
  openEditForm: (product: Product, categories?: Category[]) => void;
  setMinimized: (minimized: boolean) => void;
  clearExternalQuickEdit: () => void;
  closeForm: () => void;
}

export const useProductFormStore = create<ProductFormStoreState>((set, get) => ({
  isOpen: false,
  isMinimized: false,
  editingProduct: null,
  externalQuickEditProduct: null,
  categories: [],

  setCategories: (categories) => set({ categories }),

  openAddForm: (categories) => {
    const { isOpen, isMinimized, editingProduct } = get();
    if (categories && categories.length > 0) {
      set({ categories });
    }
    if (isOpen && isMinimized && !editingProduct) {
      set({ isMinimized: false });
      return;
    }
    set({
      editingProduct: null,
      externalQuickEditProduct: null,
      isMinimized: false,
      isOpen: true,
    });
  },

  openEditForm: (product, categories) => {
    const { isOpen, isMinimized, editingProduct } = get();
    if (categories && categories.length > 0) {
      set({ categories });
    }
    if (isOpen && isMinimized && !editingProduct) {
      set({
        externalQuickEditProduct: product,
        isMinimized: false,
      });
      return;
    }
    set({
      editingProduct: product,
      externalQuickEditProduct: null,
      isMinimized: false,
      isOpen: true,
    });
  },

  setMinimized: (minimized) => set({ isMinimized: minimized }),

  clearExternalQuickEdit: () => set({ externalQuickEditProduct: null }),

  closeForm: () =>
    set({
      isOpen: false,
      isMinimized: false,
      editingProduct: null,
      externalQuickEditProduct: null,
    }),
}));
