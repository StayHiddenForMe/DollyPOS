import { create } from 'zustand';

interface LoadingState {
  activeRequests: number;
  isLoading: boolean;
  progress: number;
  message: string;
  startRequest: (thresholdMs?: number, msg?: string) => void;
  finishRequest: () => void;
}

let revealTimer: any = null;
let progressTimer: any = null;

export const useLoadingStore = create<LoadingState>((set, get) => ({
  activeRequests: 0,
  isLoading: false,
  progress: 0,
  message: 'Loading store data...',

  /**
   * Starts tracking an in-flight API request.
   * Debounced with a threshold (default 1000ms = 1 sec).
   * If the request finishes before thresholdMs, the loader is NEVER shown!
   * This completely prevents annoying screen flashes on fast requests and stable screens.
   */
  startRequest: (thresholdMs = 1000, msg = 'Loading store data...') => {
    const current = get().activeRequests;
    const newCount = current + 1;
    set({ activeRequests: newCount });

    // Only start reveal timer for the initial request in a batch
    if (current === 0) {
      if (revealTimer) clearTimeout(revealTimer);
      if (progressTimer) clearInterval(progressTimer);

      revealTimer = setTimeout(() => {
        // If requests are still in-flight after thresholdMs, display the loader!
        if (get().activeRequests > 0) {
          set({ isLoading: true, progress: 20, message: msg });

          progressTimer = setInterval(() => {
            const p = get().progress;
            if (p < 40) {
              set({ progress: p + 10 });
            } else if (p < 70) {
              set({ progress: p + 6 });
            } else if (p < 90) {
              set({ progress: p + 3 });
            } else if (p < 96) {
              set({ progress: p + 1 });
            }
          }, 120);
        }
      }, thresholdMs);
    }
  },

  /**
   * Finishes an in-flight API request.
   * If all requests finished before revealTimer fired, cancels the timer without ever showing the loader.
   */
  finishRequest: () => {
    const current = get().activeRequests;
    const newCount = Math.max(0, current - 1);

    if (newCount === 0) {
      // Clear pending timer so fast requests never show the loader
      if (revealTimer) {
        clearTimeout(revealTimer);
        revealTimer = null;
      }
      if (progressTimer) {
        clearInterval(progressTimer);
        progressTimer = null;
      }

      if (get().isLoading) {
        // Was visible, animate smoothly to 100% and fade out
        set({ activeRequests: 0, progress: 100 });
        setTimeout(() => {
          if (get().activeRequests === 0) {
            set({ isLoading: false, progress: 0 });
          }
        }, 250);
      } else {
        // Was never revealed, reset silently
        set({ activeRequests: 0, isLoading: false, progress: 0 });
      }
    } else {
      set({ activeRequests: newCount });
    }
  },
}));
