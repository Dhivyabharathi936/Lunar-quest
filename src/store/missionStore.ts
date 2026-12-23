import { create } from 'zustand';
import { MISSIONS, MISSION_BY_ID, type MissionId } from '../sim/missions';
import { advanceMission, startAction, startMission } from '../sim/missions/MissionEngine';
import type { MissionRun } from '../sim/missions/types';
import { resetPlayer } from '../game/playerState';
import { useGameStore } from './gameStore';
import { SIM_HOURS_PER_SECOND, useSimStore } from './simStore';
import { useSpaceWeatherStore } from './spaceWeatherStore';

/**
 * Mission flow: select → briefing → playing → result → retry / next.
 * Progress (completed missions, best scores) is saved in localStorage — no login needed.
 */

export interface MissionProgress {
  completed: boolean;
  bestScore: number;
  bestStars: number;
  attempts: number;
}
export type Progress = Partial<Record<MissionId, MissionProgress>>;

const STORAGE_KEY = 'lunarquest.progress.v1';

function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Progress) : {};
  } catch {
    return {};
  }
}
function saveProgress(p: Progress) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
  } catch {
    /* private mode / storage blocked: progress just isn't remembered */
  }
}

export function isUnlocked(progress: Progress, id: MissionId): boolean {
  const i = MISSIONS.findIndex((m) => m.id === id);
  if (i <= 0) return true;
  return !!progress[MISSIONS[i - 1].id]?.completed;
}

interface MissionStore {
  selectedId: MissionId;
  run: MissionRun | null;
  progress: Progress;
  actionMessage: { text: string; id: number; ok: boolean } | null;
  /** the player pressed "Finish" in an open-ended mission */
  finishRequested: boolean;

  select: (id: MissionId) => void;
  /** start (or restart) the selected mission */
  launch: () => void;
  /** advance by real seconds (called by the game clock) */
  advance: (realSeconds: number) => void;
  performAction: (actionId: string) => void;
  /** open-ended missions: end now and score what was done */
  finish: () => void;
  abandon: () => void;
  resetProgress: () => void;
}

export const useMissionStore = create<MissionStore>((set, get) => ({
  selectedId: 'm1',
  run: null,
  progress: loadProgress(),
  actionMessage: null,
  finishRequested: false,

  select: (id) => {
    if (!MISSION_BY_ID[id]?.implemented || !isUnlocked(get().progress, id)) return;
    set({ selectedId: id, run: null });
    useGameStore.getState().setPhase('briefing');
  },

  launch: () => {
    const def = MISSION_BY_ID[get().selectedId];
    const feed = useSpaceWeatherStore.getState().feed;
    const { sim, run } = startMission(def, { spaceWeather: feed?.events ?? [], spaceWeatherOrigin: feed?.origin });
    useSimStore.getState().reset(sim);
    resetPlayer();
    const game = useGameStore.getState();
    game.resetVisited();
    game.closePanel();
    set({ run, actionMessage: null, finishRequested: false });
    game.setPhase('playing');
  },

  advance: (realSeconds) => {
    const { run } = get();
    const game = useGameStore.getState();
    if (!run || game.phase !== 'playing') return;
    const def = MISSION_BY_ID[run.missionId];

    if (run.status === 'running') {
      const simStore = useSimStore.getState();
      const hours = realSeconds * SIM_HOURS_PER_SECOND * simStore.speed;
      const out = advanceMission(def, run, simStore.sim, hours, { visited: game.visited, learned: game.learned, finishRequested: get().finishRequested }, simStore.decisions);
      useSimStore.setState({ sim: out.sim });
      set({ run: out.run });
      if (out.run.status !== 'running' && out.run.result) {
        // record progress
        const prev = get().progress[def.id];
        const r = out.run.result;
        const progress: Progress = {
          ...get().progress,
          [def.id]: {
            completed: (prev?.completed ?? false) || r.success,
            bestScore: Math.max(prev?.bestScore ?? 0, r.success ? r.score : 0),
            bestStars: Math.max(prev?.bestStars ?? 0, r.stars),
            attempts: (prev?.attempts ?? 0) + 1,
          },
        };
        saveProgress(progress);
        set({ progress });
      }
    } else if (def.durationHours === null && game.openPanel) {
      // The base tour is finished but the player is still using a station:
      // keep the base running so rover trips, messages etc. still play out.
      useSimStore.getState().tick(realSeconds);
    }

    // Show the result. For open-ended missions (the base tour), wait until the panel is closed.
    const finished = get().run;
    if (finished && finished.status !== 'running') {
      if (def.durationHours === null && game.openPanel) return;
      game.closePanel();
      game.setPhase('result');
    }
  },

  finish: () => {
    const { run } = get();
    if (!run || run.status !== 'running') return;
    const def = MISSION_BY_ID[run.missionId];
    const game = useGameStore.getState();
    const sim = useSimStore.getState().sim;
    if (!def.canFinish?.(sim, run, { visited: game.visited, learned: game.learned })) return;
    set({ finishRequested: true });
    game.closePanel();
    get().advance(0);
  },

  performAction: (actionId) => {
    const { run } = get();
    if (!run) return;
    const def = MISSION_BY_ID[run.missionId];
    const simStore = useSimStore.getState();
    const out = startAction(def, run, simStore.sim, actionId);
    if (out.error) {
      set({ actionMessage: { text: out.error, id: Date.now(), ok: false } });
      return;
    }
    const action = def.actions!.find((a) => a.id === actionId)!;
    useSimStore.setState({ sim: out.sim });
    simStore.logDecision({ timeHours: simStore.sim.timeHours, kind: 'action', target: actionId, text: `${action.icon} ${action.title}` });
    set({ run: out.run, actionMessage: { text: `${action.title} started!`, id: Date.now(), ok: true } });
  },

  abandon: () => {
    set({ run: null });
    useGameStore.getState().closePanel();
    useGameStore.getState().setPhase('missionSelect');
  },

  resetProgress: () => {
    saveProgress({});
    set({ progress: {} });
  },
}));
