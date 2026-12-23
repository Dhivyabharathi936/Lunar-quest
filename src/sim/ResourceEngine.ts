import { SIM } from './constants';
import type { RateLine, ResourceKey, Resources } from './types';

/**
 * ResourceEngine
 *
 * Applies per-hour rate lines to the stored resources over a time step and
 * enforces the storage rules:
 *  - a resource can never go below 0 or above its tank capacity;
 *  - if a resource WOULD go below zero, it stops at 0 and the shortfall is
 *    reported explicitly (failure handling), never hidden.
 */

export const CAPACITY: Record<ResourceKey, number> = {
  oxygenKg: SIM.O2_CAPACITY_KG,
  waterL: SIM.WATER_CAPACITY_L,
  foodMeals: SIM.FOOD_CAPACITY_MEALS,
  nutrientsKg: SIM.NUTRIENT_CAPACITY_KG,
  batteryKwh: SIM.BATTERY_CAPACITY_KWH,
  roverBatteryKwh: SIM.ROVER_BATTERY_CAPACITY_KWH,
};

export const RESOURCE_KEYS = Object.keys(CAPACITY) as ResourceKey[];

export function netPerHour(lines: RateLine[]): number {
  return lines.reduce((s, l) => s + l.perHour, 0);
}

export interface ApplyResult {
  resources: Resources;
  /** amount that was needed but not available (> 0 means the tank ran dry this step) */
  shortfall: Partial<Record<ResourceKey, number>>;
  /** amount that did not fit in a full tank */
  overflow: Partial<Record<ResourceKey, number>>;
}

/** Apply a direct change (e.g. a harvest) to one resource, with the same rules. */
export function applyAmount(resources: Resources, key: ResourceKey, amount: number): ApplyResult {
  return applyChanges(resources, { [key]: amount } as Partial<Record<ResourceKey, number>>);
}

export function applyChanges(resources: Resources, changes: Partial<Record<ResourceKey, number>>): ApplyResult {
  const next = { ...resources };
  const shortfall: ApplyResult['shortfall'] = {};
  const overflow: ApplyResult['overflow'] = {};
  for (const key of RESOURCE_KEYS) {
    const delta = changes[key];
    if (delta === undefined || !Number.isFinite(delta)) continue;
    const raw = resources[key] + delta;
    if (raw < 0) {
      shortfall[key] = -raw;
      next[key] = 0;
    } else if (raw > CAPACITY[key]) {
      overflow[key] = raw - CAPACITY[key];
      next[key] = CAPACITY[key];
    } else {
      next[key] = raw;
    }
  }
  return { resources: next, shortfall, overflow };
}

/** Converts per-hour rate lines into amounts for a step of dtHours. */
export function ratesToChanges(rates: Partial<Record<ResourceKey, RateLine[]>>, dtHours: number) {
  const changes: Partial<Record<ResourceKey, number>> = {};
  for (const key of RESOURCE_KEYS) {
    const lines = rates[key];
    if (lines && lines.length) changes[key] = netPerHour(lines) * dtHours;
  }
  return changes;
}

export function fractionOf(resources: Resources, key: ResourceKey): number {
  return resources[key] / CAPACITY[key];
}
