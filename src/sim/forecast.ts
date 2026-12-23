import { runFor } from './simulation';
import { CAPACITY } from './ResourceEngine';
import type { ResourceKey, SimState } from './types';

/**
 * Forecast: because the simulation is deterministic, we can run it ahead
 * (on a copy) to show the player the consequences of their current plan.
 * Assumes conditions stay the same (no new emergencies).
 */

export interface Forecast {
  hours: number;
  /** percentage of capacity now and after `hours` */
  now: Record<ResourceKey, number>;
  later: Record<ResourceKey, number>;
  /** first resource to run out during the forecast, if any */
  firstEmpty: { key: ResourceKey; atHour: number } | null;
  /** number of harvests expected during the forecast */
  harvests: number;
}

const WATCHED: ResourceKey[] = ['oxygenKg', 'waterL', 'foodMeals', 'batteryKwh', 'nutrientsKg'];

const pct = (s: SimState) =>
  Object.fromEntries(
    (Object.keys(CAPACITY) as ResourceKey[]).map((k) => [k, (s.resources[k] / CAPACITY[k]) * 100]),
  ) as Record<ResourceKey, number>;

export function forecast(state: SimState, hours = 24, stepHours = 0.5): Forecast {
  let s = state;
  let firstEmpty: Forecast['firstEmpty'] = null;
  for (let t = 0; t < hours - 1e-9; t += stepHours) {
    s = runFor(s, stepHours, stepHours);
    if (!firstEmpty) {
      const k = WATCHED.find((key) => s.resources[key] <= 0 && state.resources[key] > 0);
      if (k) firstEmpty = { key: k, atHour: t + stepHours };
    }
  }
  return {
    hours,
    now: pct(state),
    later: pct(s),
    firstEmpty,
    harvests: s.greenhouse.harvests - state.greenhouse.harvests,
  };
}
