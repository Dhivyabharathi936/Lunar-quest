import { create } from 'zustand';
import { createInitialState } from '../sim/initialState';
import { setGreenhouseSetting, setLevel, stepSimulation } from '../sim/simulation';
import { validateLevel } from '../sim/PowerAllocationEngine';
import { forecast, type Forecast } from '../sim/forecast';
import { CONSUMERS } from '../sim/constants';
import type { ConsumerId, SimState } from '../sim/types';
import type { Decision } from '../sim/missions/types';
import { planFromEvent, scheduleAlert, setCrewSheltered } from '../sim/RadiationEventEngine';
import type { SpaceWeatherEvent } from '../nasa/types';

/** At 1× speed, one simulated hour passes every 2 real seconds. */
export const SIM_HOURS_PER_SECOND = 0.5;
/** Largest single simulation step (keeps the numbers accurate). */
const MAX_STEP_HOURS = 0.25;

export type SimSpeed = 0 | 1 | 2 | 4;

/** What the last player decision changed, for the "consequences" card. */
export interface ChangeRecord {
  id: number;
  title: string;
  /** e.g. "+1.2 kW" */
  cost: string;
  before: Forecast;
  after: Forecast;
}

interface SimStore {
  sim: SimState;
  speed: SimSpeed;
  lastChange: ChangeRecord | null;
  validation: { target: string; text: string; id: number } | null;
  /** every player decision since the mission started (for the debrief) */
  decisions: Decision[];

  /** advance the simulation by real seconds × speed */
  tick: (realSeconds: number) => void;
  setSpeed: (s: SimSpeed) => void;
  setConsumerLevel: (id: ConsumerId, level: number) => void;
  setGreenhouse: (key: 'waterLevel' | 'nutrientLevel', value: number) => void;
  /** start a simulated radiation alert inspired by a real NASA event; returns the rule explanation */
  startRadiationDrill: (ev: SpaceWeatherEvent) => { started: boolean; explanation: string };
  setSheltered: (sheltered: boolean) => void;
  reset: (state?: SimState) => void;
  logDecision: (d: Decision) => void;
  /** increases on every reset, so late real-time events (Earth replies) from an old game are ignored */
  epoch: number;
  /**
   * Apply a station-panel choice: replaces the simulation state, records the
   * decision for the debrief and fills the "your last decision" card.
   */
  commitStation: (next: SimState, decision: { target: string; text: string; cost: string }) => void;
}

const pctText = (v: number) => `${Math.round(v * 100)}%`;

export const useSimStore = create<SimStore>((set, get) => ({
  sim: createInitialState(),
  speed: 1,
  lastChange: null,
  validation: null,
  decisions: [],

  tick: (realSeconds) => {
    const { speed } = get();
    if (speed === 0 || realSeconds <= 0) return;
    let hours = realSeconds * SIM_HOURS_PER_SECOND * speed;
    let s = get().sim;
    while (hours > 1e-9) {
      const dt = Math.min(MAX_STEP_HOURS, hours);
      s = stepSimulation(s, dt);
      hours -= dt;
    }
    set({ sim: s });
  },

  setSpeed: (speed) => set({ speed }),

  setConsumerLevel: (id, requested) => {
    const s = get().sim;
    const v = validateLevel(s, id, requested);
    const info = CONSUMERS[id];
    const validation = v.message ? { target: id, text: v.message, id: Date.now() } : null;
    if (Math.abs(v.level - s.levels[id]) < 1e-9) {
      set({ validation });
      return;
    }
    const next = setLevel(s, id, v.level);
    const deltaKw = info.maxKw * (v.level - s.levels[id]);
    set({
      sim: next,
      validation,
      decisions: [
        ...get().decisions,
        { timeHours: s.timeHours, kind: 'power', target: id, text: `${info.icon} ${info.name} ${pctText(s.levels[id])} → ${pctText(v.level)}`, from: s.levels[id], to: v.level },
      ],
      lastChange: {
        id: Date.now(),
        title: `${info.icon} ${info.name}: ${pctText(s.levels[id])} → ${pctText(v.level)}`,
        cost: `${deltaKw >= 0 ? '+' : ''}${deltaKw.toFixed(1)} kW electricity`,
        before: forecast(s, 24),
        after: forecast(next, 24),
      },
    });
  },

  setGreenhouse: (key, value) => {
    const s = get().sim;
    const next = setGreenhouseSetting(s, key, Math.round(value * 10) / 10);
    if (next.greenhouse[key] === s.greenhouse[key]) return;
    const name = key === 'waterLevel' ? '💧 Plant watering' : '🧪 Plant nutrients';
    const perHour = key === 'waterLevel' ? 0.6 : 0.02;
    const unit = key === 'waterLevel' ? 'L' : 'kg';
    const delta = perHour * (next.greenhouse[key] - s.greenhouse[key]);
    set({
      sim: next,
      validation: null,
      decisions: [
        ...get().decisions,
        { timeHours: s.timeHours, kind: 'greenhouse', target: key, text: `${name} ${pctText(s.greenhouse[key])} → ${pctText(next.greenhouse[key])}`, from: s.greenhouse[key], to: next.greenhouse[key] },
      ],
      lastChange: {
        id: Date.now(),
        title: `${name}: ${pctText(s.greenhouse[key])} → ${pctText(next.greenhouse[key])}`,
        cost: `${delta >= 0 ? '+' : ''}${delta.toFixed(2)} ${unit} per hour`,
        before: forecast(s, 24),
        after: forecast(next, 24),
      },
    });
  },

  startRadiationDrill: (ev) => {
    const { plan, explanation } = planFromEvent(ev);
    if (!plan) return { started: false, explanation };
    const s = get().sim;
    set({
      sim: scheduleAlert(s, plan),
      decisions: [...get().decisions, { timeHours: s.timeHours, kind: 'action', target: 'radiation-drill', text: `☢️ Radiation drill started (${plan.sourceLabel})` }],
    });
    return { started: true, explanation };
  },

  setSheltered: (sheltered) => {
    const s = get().sim;
    const next = setCrewSheltered(s, sheltered);
    if (next === s) return;
    set({
      sim: next,
      decisions: [...get().decisions, { timeHours: s.timeHours, kind: 'action', target: 'shelter', text: sheltered ? '🛡️ Crew moved into the shelter' : '🚪 Crew left the shelter' }],
    });
  },

  reset: (state) => set({ sim: state ?? createInitialState(), lastChange: null, validation: null, decisions: [], speed: 1, epoch: get().epoch + 1 }),
  epoch: 0,
  commitStation: (next, d) => {
    const s = get().sim;
    set({
      sim: next,
      validation: null,
      decisions: [...get().decisions, { timeHours: s.timeHours, kind: 'action', target: d.target, text: d.text }],
      lastChange: { id: Date.now(), title: d.text, cost: d.cost, before: forecast(s, 24), after: forecast(next, 24) },
    });
  },
  logDecision: (d) => set({ decisions: [...get().decisions, d] }),
}));
