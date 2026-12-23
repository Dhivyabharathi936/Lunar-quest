import type { SpaceWeatherEvent } from '../nasa/types';
import { parseFlareClass } from '../nasa/donkiClient';
import type { EventKind, RadiationLevel, RadiationState, SimState } from './types';

/**
 * RadiationEventEngine
 *
 * Turns a REAL space-weather event (from NASA DONKI or the archive) into a
 * SIMULATED alert at our pretend Moon base, and tracks whether the crew is
 * safe inside the Radiation Shelter while the simulated storm lasts.
 *
 * Honesty rules (also shown to players):
 *  - DONKI reports what happened on the Sun and near Earth. It does NOT
 *    measure radiation at our base, so the alert level, warning time and
 *    storm length below are simple game rules, not predictions.
 *  - The game never shows a radiation dose. It only counts "hours outside
 *    the shelter during a storm" — a gameplay number.
 *
 * Rules (simulated educational values):
 *  - X-class flare        → WARNING  (strong flares can launch fast particles)
 *  - M-class flare        → WATCH
 *  - C/B/A-class flare    → no alert
 *  - SEP (fast particles) → WARNING  (these particles ARE the radiation danger)
 *  - CME ≥ 1000 km/s      → WARNING, 500–999 km/s → WATCH, slower → no alert
 *  - Geomagnetic storm    → no alert: it shakes EARTH's magnetic field; it is
 *                            not the same thing as a radiation storm.
 */

export interface RadiationPlan {
  level: RadiationLevel;
  /** simulated hours between the alert and the start of the storm */
  leadHours: number;
  /** simulated hours the storm lasts */
  durationHours: number;
  /** short label naming the real event, e.g. "X9.0 solar flare · 3 Oct 2024" */
  sourceLabel: string;
}

export interface PlanResult {
  plan: RadiationPlan | null;
  /** kid-friendly explanation of the rule that was used */
  explanation: string;
}

export const RADIATION = {
  WARNING: { leadHours: 2, durationHours: 6 },
  WATCH: { leadHours: 3, durationHours: 4 },
  SEP: { leadHours: 1, durationHours: 8 },
  CME_WARNING_KMS: 1000,
  CME_WATCH_KMS: 500,
  /** Crew Safety points lost while the crew is outside the shelter */
  RISK_STORM: { warning: 45, watch: 20 },
  RISK_INCOMING: 10,
} as const;

export const NO_RADIATION: RadiationState = {
  phase: 'clear',
  level: null,
  startsAt: 0,
  endsAt: 0,
  crewSheltered: false,
  sourceLabel: null,
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function shortDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function planFromEvent(ev: SpaceWeatherEvent): PlanResult {
  const when = shortDate(ev.time);
  switch (ev.type) {
    case 'FLR': {
      const cls = parseFlareClass(ev.classType);
      const label = `${ev.classType ?? 'Solar'} solar flare · ${when}`;
      if (cls?.letter === 'X')
        return {
          plan: { level: 'warning', ...RADIATION.WARNING, sourceLabel: label },
          explanation: 'X-class flares are the strongest kind. They can be followed by fast particles, so our base gives a WARNING.',
        };
      if (cls?.letter === 'M')
        return {
          plan: { level: 'watch', ...RADIATION.WATCH, sourceLabel: label },
          explanation: 'M-class flares are medium-sized. Our base gives a WATCH: be ready, just in case.',
        };
      return { plan: null, explanation: 'This is a small flare. Our base does not need to raise an alert for it.' };
    }
    case 'SEP':
      return {
        plan: { level: 'warning', ...RADIATION.SEP, sourceLabel: `Fast solar particles · ${when}` },
        explanation: 'Fast solar particles are exactly the kind of radiation a shelter protects against, so our base gives a WARNING.',
      };
    case 'CME': {
      const v = ev.speedKmS;
      const label = `CME${v ? ` ${Math.round(v)} km/s` : ''} · ${when}`;
      if (v !== undefined && v >= RADIATION.CME_WARNING_KMS)
        return {
          plan: { level: 'warning', ...RADIATION.WARNING, sourceLabel: label },
          explanation: 'Very fast clouds of solar gas can push fast particles ahead of them, so our base gives a WARNING.',
        };
      if (v !== undefined && v >= RADIATION.CME_WATCH_KMS)
        return {
          plan: { level: 'watch', ...RADIATION.WATCH, sourceLabel: label },
          explanation: 'This cloud of solar gas is fairly fast. Our base gives a WATCH: be ready, just in case.',
        };
      return {
        plan: null,
        explanation: v === undefined ? 'NASA has no speed for this cloud yet, so our base does not raise an alert.' : 'This cloud of solar gas is slow. Our base does not need an alert.',
      };
    }
    case 'GST':
      return {
        plan: null,
        explanation:
          'A geomagnetic storm shakes EARTH’s magnetic field and makes beautiful auroras. It is not the same as a radiation storm, so our Moon base does not need to shelter.',
      };
  }
}

// ---------------------------------------------------------------------------
// Simulation helpers (pure)
// ---------------------------------------------------------------------------

function pushEvent(s: SimState, kind: EventKind, text: string): SimState {
  const ev = { id: s.nextEventId, timeHours: s.timeHours, kind, text };
  return { ...s, events: [...s.events, ev].slice(-40), nextEventId: s.nextEventId + 1 };
}

const LEVEL_NAME: Record<RadiationLevel, string> = { warning: 'RADIATION WARNING', watch: 'Radiation watch' };

/** Start a simulated alert. Replaces any alert that is already running. */
export function scheduleAlert(state: SimState, plan: RadiationPlan): SimState {
  const startsAt = state.timeHours + plan.leadHours;
  const next: SimState = {
    ...state,
    radiation: {
      ...state.radiation,
      phase: 'incoming',
      level: plan.level,
      startsAt,
      endsAt: startsAt + plan.durationHours,
      sourceLabel: plan.sourceLabel,
    },
  };
  return pushEvent(
    next,
    plan.level === 'warning' ? 'danger' : 'warning',
    `☢️ ${LEVEL_NAME[plan.level]} (simulated, inspired by: ${plan.sourceLabel}). Storm expected in ${plan.leadHours} h — move the crew to the Radiation Shelter!`,
  );
}

export function setCrewSheltered(state: SimState, sheltered: boolean): SimState {
  if (state.radiation.crewSheltered === sheltered) return state;
  const next = { ...state, radiation: { ...state.radiation, crewSheltered: sheltered } };
  return pushEvent(next, 'info', sheltered ? '🛡️ The crew is now inside the Radiation Shelter.' : '🚪 The crew left the Radiation Shelter.');
}

/** Hours of [t0, t1] that fall inside the storm window. */
export function stormOverlap(r: RadiationState, t0: number, t1: number): number {
  if (r.phase === 'clear' || r.level === null) return 0;
  return Math.max(0, Math.min(t1, r.endsAt) - Math.max(t0, r.startsAt));
}

/**
 * Called by stepSimulation after time has moved from t0 to t1.
 * Updates the phase, counts unsafe hours and logs phase changes.
 */
export function stepRadiation(state: SimState, t0: number, t1: number): SimState {
  const r = state.radiation;
  if (r.phase === 'clear') return state;

  let s = state;
  const unsafe = r.crewSheltered ? 0 : stormOverlap(r, t0, t1);
  if (unsafe > 0) s = { ...s, failures: { ...s.failures, radiationExposedHours: s.failures.radiationExposedHours + unsafe } };

  let phase = r.phase;
  if (phase === 'incoming' && t1 >= r.startsAt) {
    phase = 'storm';
    s = pushEvent(
      s,
      r.crewSheltered ? 'warning' : 'danger',
      r.crewSheltered ? '☢️ The simulated radiation storm has started. The crew is safe in the shelter.' : '☢️ The simulated radiation storm has started — the crew is OUTSIDE the shelter!',
    );
  }
  if (phase === 'storm' && t1 >= r.endsAt) {
    s = { ...s, radiation: { ...r, phase: 'clear', level: null, sourceLabel: null } };
    return pushEvent(s, 'success', '✅ The simulated radiation storm is over. It is safe to leave the shelter.');
  }
  return { ...s, radiation: { ...r, phase } };
}

/** Crew Safety risk from the radiation situation (used by indicators). */
export function radiationRisk(r: RadiationState): { points: number; text: string } | null {
  if (r.phase === 'clear' || !r.level || r.crewSheltered) return null;
  if (r.phase === 'storm') return { points: RADIATION.RISK_STORM[r.level], text: 'Crew outside the shelter during a radiation storm!' };
  return { points: RADIATION.RISK_INCOMING, text: 'Radiation alert: crew should go to the shelter' };
}

/** True while it is unsafe to go outside (alert or storm). */
export function radiationActive(r: RadiationState): boolean {
  return r.phase !== 'clear';
}
