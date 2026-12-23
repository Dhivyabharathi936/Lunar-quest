import { create } from 'zustand';
import type { FacilityId } from '../data/facilities';
import { computeIndicators } from '../sim/indicators';
import { MISSION_CONTROL_THINK_S, receiveEarthReply } from '../sim/StationEngine';
import { meterView, ONE_WAY_S, snapshot, STATIONS, type ChoiceContext, type MeterKey, type Tone } from '../ui/station/stations';
import { useSimStore } from './simStore';
import { useMissionStore } from './missionStore';
import { MISSION_BY_ID } from '../sim/missions';

/**
 * UI state for the station panels: the result of the last choice and the
 * message to Earth that is travelling right now (real seconds, because the
 * Earth–Moon light delay is a real-world number: ~1.28 s each way).
 */

export interface MeterChange {
  key: MeterKey;
  icon: string;
  name: string;
  better: boolean;
}

export interface StationResult {
  id: number;
  station: FacilityId;
  icon: string;
  title: string;
  text: string;
  tone: Tone;
  changes: MeterChange[];
}

export interface EarthMessage {
  id: number;
  epoch: number;
  sentAt: number;
  phase: 'toEarth' | 'atEarth' | 'toMoon';
  localWorkDone: boolean;
}

interface StationStore {
  result: StationResult | null;
  message: EarthMessage | null;
  choose: (station: FacilityId, choiceId: string, ctx: ChoiceContext) => void;
  clearResult: () => void;
}

const TIPS = {
  oxygen: 'Mission Control says: “Great to hear from you! Keep a close eye on your oxygen tank.”',
  water: 'Mission Control says: “Hello Moon! Remember to clean and reuse your water.”',
  food: 'Mission Control says: “Nice work! Your greenhouse will help keep the crew fed.”',
} as const;

export const useStationStore = create<StationStore>((set, get) => ({
  result: null,
  message: null,

  choose: (station, choiceId, ctx) => {
    const choice = STATIONS[station].choices.find((c) => c.id === choiceId);
    if (!choice) return;
    const simStore = useSimStore.getState();
    const before = simStore.sim;
    if (choice.blocked(before, ctx)) return;
    const out = choice.run(before, ctx);
    const title = `${choice.icon} ${choice.label(before)}`;

    // Which meters got better or worse?
    const b = snapshot(before);
    const a = snapshot(out.sim);
    const changes: MeterChange[] = [];
    for (const k of choice.watch) {
      const mb = meterView(k, before, b);
      const ma = meterView(k, out.sim, a);
      const d = ma.score - mb.score;
      if (Math.abs(d) > 1e-4) changes.push({ key: k, icon: ma.icon, name: ma.name, better: d > 0 });
    }

    if (out.sim !== before) simStore.commitStation(out.sim, { target: `${station}:${choice.id}`, text: title, cost: choice.cost(before) });
    set({ result: { id: Date.now(), station, icon: choice.icon, title, text: out.text, tone: out.tone, changes } });

    if (out.startsMessage) startMessage(set, get);
    if (out.localWork && get().message) set({ message: { ...get().message!, localWorkDone: true } });
  },

  clearResult: () => set({ result: null }),
}));

type Set = (p: Partial<StationStore>) => void;
type Get = () => StationStore;

function startMessage(set: Set, get: Get) {
  const epoch = useSimStore.getState().epoch;
  const id = Date.now();
  set({ message: { id, epoch, sentAt: performance.now(), phase: 'toEarth', localWorkDone: false } });
  const ms = ONE_WAY_S * 1000;
  const thinkMs = MISSION_CONTROL_THINK_S * 1000;
  window.setTimeout(() => {
    const m = get().message;
    if (m?.id === id) set({ message: { ...m, phase: 'atEarth' } });
  }, ms);
  window.setTimeout(() => {
    const m = get().message;
    if (m?.id === id) set({ message: { ...m, phase: 'toMoon' } });
  }, ms + thinkMs);
  window.setTimeout(() => {
    if (get().message?.id !== id) return;
    set({ message: null });
    const simStore = useSimStore.getState();
    if (simStore.epoch !== epoch) return; // the mission was restarted meanwhile
    const { sim, heard } = receiveEarthReply(simStore.sim);
    useSimStore.setState({ sim });
    const weakest = computeIndicators(sim).lifeSupport.weakest;
    const run = useMissionStore.getState().run;
    const missionReply = run && run.status === 'running' ? MISSION_BY_ID[run.missionId].earthReply?.(sim) : undefined;
    set({
      result: {
        id: Date.now(),
        station: 'comms',
        icon: heard ? '📬' : '📭',
        title: heard ? 'Reply from Earth!' : 'Reply missed!',
        text: heard
          ? `${missionReply ?? TIPS[weakest]} The radio waves needed ${(ONE_WAY_S * 2).toFixed(2)} seconds for the trip there and back.`
          : 'Earth replied, but the antenna was asleep, so nobody heard it. Turn the antenna on and try again!',
        tone: heard ? 'good' : 'bad',
        changes: heard ? [{ key: 'science', icon: '🔬', name: 'Science points', better: true }] : [],
      },
    });
  }, ms * 2 + thinkMs);
}
