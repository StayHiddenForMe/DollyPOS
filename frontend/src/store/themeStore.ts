import { create } from 'zustand';

interface ThemeState {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  setTheme: (theme: 'light' | 'dark') => void;
  isSidebarPinned: boolean;
  toggleSidebarPin: () => void;
}

const getInitialTheme = (): 'light' | 'dark' => {
  const saved = localStorage.getItem('dolly_theme') as 'light' | 'dark' | null;
  if (saved === 'light' || saved === 'dark') {
    if (saved === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    return saved;
  }
  // Default to light
  document.documentElement.classList.remove('dark');
  return 'light';
};

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: getInitialTheme(),
  isSidebarPinned: localStorage.getItem('dolly_sidebar_pinned') === 'true',

  toggleSidebarPin: () => {
    const next = !get().isSidebarPinned;
    localStorage.setItem('dolly_sidebar_pinned', String(next));
    set({ isSidebarPinned: next });
  },

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    if (next === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('dolly_theme', next);
    set({ theme: next });
  },

  setTheme: (theme: 'light' | 'dark') => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('dolly_theme', theme);
    set({ theme });
  }
}));
