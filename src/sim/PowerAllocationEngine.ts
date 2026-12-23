import { CONSUMERS, CONSUMERS_BY_PRIORITY, CONSUMER_IDS, SIM } from './constants';
import type { ConsumerId, Environment, PowerReport, SimState } from './types';

/**
 * PowerAllocationEngine
 *
 * Rules (simple enough to explain to a child):
 * 1. Solar panels make electricity: capacity × sunlight × panel condition.
 * 2. Each system asks for power: its maximum × the level the player chose.
 * 3. If solar is not enough, the battery helps (up to its maximum rate and stored energy).
 * 4. If that is STILL not enough, the most important systems are powered first
 *    (heat & computers → oxygen → water → comms → grow lights → rover).
 * 5. Spare solar power charges the battery; if the battery is full, it is wasted.
 */

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function solarOutputKw(env: Environment): number {
  return SIM.SOLAR_CAPACITY_KW * clamp01(env.sunlight) * clamp01(env.panelCondition) * (env.panelsStowed ? SIM.PANEL_STOWED_FACTOR : 1);
}

/** How much power the battery can give over a step of `dtHours`. */
export function batteryDischargeLimitKw(batteryKwh: number, dtHours: number): number {
  if (dtHours <= 0) return 0;
  return Math.max(0, Math.min(SIM.BATTERY_MAX_RATE_KW, batteryKwh / dtHours));
}

/** How much power the battery can accept over a step (before charging losses). */
export function batteryChargeLimitKw(batteryKwh: number, dtHours: number): number {
  if (dtHours <= 0) return 0;
  const room = Math.max(0, SIM.BATTERY_CAPACITY_KWH - batteryKwh);
  return Math.max(0, Math.min(SIM.BATTERY_MAX_RATE_KW, room / (dtHours * SIM.BATTERY_CHARGE_EFFICIENCY)));
}

export function requestedKw(levels: Record<ConsumerId, number>): Record<ConsumerId, number> {
  const out = {} as Record<ConsumerId, number>;
  for (const id of CONSUMER_IDS) out[id] = CONSUMERS[id].maxKw * clamp01(levels[id]);
  return out;
}

export function totalRequestedKw(levels: Record<ConsumerId, number>): number {
  const r = requestedKw(levels);
  return CONSUMER_IDS.reduce((sum, id) => sum + r[id], 0);
}

/**
 * Most power the base can deliver right now, sustained for one hour:
 * solar + what the battery can give. Used to validate the player's plan.
 */
export function powerCapacityKw(state: SimState): number {
  return solarOutputKw(state.environment) + batteryDischargeLimitKw(state.resources.batteryKwh, 1);
}

export function allocatePower(state: SimState, dtHours: number): PowerReport {
  const solarKw = solarOutputKw(state.environment);
  const demandKw = requestedKw(state.levels);
  const totalDemandKw = CONSUMER_IDS.reduce((s, id) => s + demandKw[id], 0);
  const available = solarKw + batteryDischargeLimitKw(state.resources.batteryKwh, dtHours);

  const suppliedKw = {} as Record<ConsumerId, number>;
  const fraction = {} as Record<ConsumerId, number>;
  const shed: ConsumerId[] = [];
  let remaining = available;
  for (const id of CONSUMERS_BY_PRIORITY) {
    const give = Math.min(demandKw[id], Math.max(0, remaining));
    suppliedKw[id] = give;
    remaining -= give;
    fraction[id] = demandKw[id] > 0 ? give / demandKw[id] : 1;
    if (give < demandKw[id] - 1e-9) shed.push(id);
  }
  const totalSuppliedKw = CONSUMER_IDS.reduce((s, id) => s + suppliedKw[id], 0);

  let batteryKw: number;
  let spilledKw = 0;
  if (totalSuppliedKw <= solarKw) {
    const surplus = solarKw - totalSuppliedKw;
    const charge = Math.min(surplus, batteryChargeLimitKw(state.resources.batteryKwh, dtHours));
    batteryKw = charge;
    spilledKw = surplus - charge;
  } else {
    batteryKw = -(totalSuppliedKw - solarKw);
  }

  return {
    solarKw,
    demandKw,
    suppliedKw,
    fraction,
    totalDemandKw,
    totalSuppliedKw,
    batteryKw,
    spilledKw,
    shortageKw: Math.max(0, totalDemandKw - totalSuppliedKw),
    shed,
  };
}

/** Battery energy change over a step, including charging losses. */
export function batteryDeltaKwh(report: PowerReport, dtHours: number): number {
  return report.batteryKw >= 0
    ? report.batteryKw * SIM.BATTERY_CHARGE_EFFICIENCY * dtHours
    : report.batteryKw * dtHours;
}

// ---------------------------------------------------------------------------
// Validation of player decisions
// ---------------------------------------------------------------------------

export interface LevelValidation {
  /** the level that will actually be applied */
  level: number;
  ok: boolean;
  /** shown to the player when the request was changed or refused */
  message: string | null;
}

/**
 * Checks a requested power level. Players may never plan to use more power than
 * the base can deliver (solar + battery). If they try, the level is reduced to
 * the highest affordable value and a child-friendly message explains why.
 */
export function validateLevel(state: SimState, id: ConsumerId, requested: number, step = 0.1): LevelValidation {
  const info = CONSUMERS[id];
  if (info.locked) {
    return { level: state.levels[id], ok: false, message: `${info.name} must always stay on to keep the crew safe.` };
  }
  const stepsPerUnit = Math.round(1 / step);
  // round to whole steps without floating-point noise (0.3, not 0.30000000000000004)
  const snap = (v: number) => Math.round(v * stepsPerUnit) / stepsPerUnit;
  const want = clamp01(snap(requested));
  const current = state.levels[id];
  if (want <= current) return { level: want, ok: true, message: null };

  const capacity = powerCapacityKw(state);
  const othersKw = totalRequestedKw(state.levels) - info.maxKw * current;
  const freeKw = capacity - othersKw;
  const maxAffordable = clamp01(freeKw / info.maxKw);
  if (want <= maxAffordable + 1e-9) return { level: want, ok: true, message: null };

  const best = Math.max(current, Math.floor((maxAffordable + 1e-9) * stepsPerUnit) / stepsPerUnit);
  const spare = Math.max(0, freeKw - info.maxKw * current);
  return {
    level: best,
    ok: false,
    message:
      spare < 0.05
        ? 'Not enough power! The base has no spare electricity right now. Turn another system down first.'
        : `Not enough power! Only ${spare.toFixed(1)} kW is free. Turn another system down first.`,
  };
}
