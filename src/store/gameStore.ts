import { create } from 'zustand';
import type { FacilityId } from '../data/facilities';

export type GamePhase = 'welcome' | 'missionSelect' | 'briefing' | 'playing' | 'result';

interface GameState {
  phase: GamePhase;
  /** facility the astronaut is close enough to interact with */
  nearbyFacility: FacilityId | null;
  /** facility whose control panel is open (movement is paused while open) */
  openPanel: FacilityId | null;
  /** facilities the player has visited (opened at least once) */
  visited: FacilityId[];
  /** facilities where the player opened "Discover the science" */
  learned: FacilityId[];
  /** short-lived on-screen message */
  toast: { id: number; text: string } | null;

  startGame: () => void;
  returnToTitle: () => void;
  setPhase: (phase: GamePhase) => void;
  resetVisited: () => void;
  setNearby: (id: FacilityId | null) => void;
  openFacility: (id: FacilityId) => void;
  markLearned: (id: FacilityId) => void;
  closePanel: () => void;
  showToast: (text: string) => void;
}

export const useGameStore = create<GameState>((set, get) => ({
  phase: 'welcome',
  nearbyFacility: null,
  openPanel: null,
  visited: [],
  learned: [],
  toast: null,

  startGame: () => set({ phase: 'missionSelect', openPanel: null }),
  setPhase: (phase) => set({ phase, nearbyFacility: phase === 'playing' ? get().nearbyFacility : null }),
  resetVisited: () => set({ visited: [], learned: [], toast: null }),
  returnToTitle: () => set({ phase: 'welcome', openPanel: null, nearbyFacility: null }),

  setNearby: (id) => {
    if (get().nearbyFacility !== id) set({ nearbyFacility: id });
  },

  openFacility: (id) => {
    const { visited } = get();
    const nextVisited = visited.includes(id) ? visited : [...visited, id];
    set({ openPanel: id, visited: nextVisited });
  },

  markLearned: (id) => {
    if (!get().learned.includes(id)) set({ learned: [...get().learned, id] });
  },

  closePanel: () => set({ openPanel: null }),

  showToast: (text) => {
    const id = Date.now();
    set({ toast: { id, text } });
    window.setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 4500);
  },
}));
