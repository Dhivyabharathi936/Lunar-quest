import { create } from 'zustand';
import { loadSpaceWeather } from '../nasa/spaceWeatherService';
import type { SpaceWeatherFeed } from '../nasa/types';

/**
 * NASA DONKI space-weather feed for the game.
 * Uses VITE_NASA_API_KEY from .env.local if present, otherwise NASA's shared DEMO_KEY.
 */
export const NASA_API_KEY: string = (import.meta.env.VITE_NASA_API_KEY as string | undefined)?.trim() || 'DEMO_KEY';

interface SpaceWeatherStore {
  status: 'idle' | 'loading' | 'ready';
  feed: SpaceWeatherFeed | null;
  load: (force?: boolean) => Promise<void>;
}

function storage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export const useSpaceWeatherStore = create<SpaceWeatherStore>((set, get) => ({
  status: 'idle',
  feed: null,
  load: async (force = false) => {
    if (get().status === 'loading') return;
    if (get().status === 'ready' && !force) return;
    set({ status: 'loading' });
    const st = storage();
    if (force && st) {
      try {
        st.removeItem('lunarquest.donki.v1');
      } catch {
        /* ignore */
      }
    }
    try {
      const feed = await loadSpaceWeather({ apiKey: NASA_API_KEY, storage: st });
      set({ status: 'ready', feed });
    } catch {
      // should never happen (the service catches its own errors) — keep the game running anyway
      set({
        status: 'ready',
        feed: { origin: 'archive', events: [], rangeStart: '', rangeEnd: '', fetchedAt: null, failedTypes: ['FLR', 'CME', 'GST', 'SEP'], fallbackReason: 'Something went wrong loading NASA data, so we are showing archived events.' },
      });
    }
  },
}));
