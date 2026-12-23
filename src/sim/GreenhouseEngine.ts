import { SIM } from './constants';
import { clamp01 } from './PowerAllocationEngine';
import type { GreenhouseState, LimitingFactor, PowerReport, RateLine, Resources } from './types';

/**
 * GreenhouseEngine
 *
 * Plants need THREE things: light (electricity), water and nutrients.
 * They grow only as fast as their scarcest need allows — scientists call this
 * the "law of the minimum". So: growth factor = the smallest of the three.
 *
 * - Growth: progress += growthFactor × dt / CROP_CYCLE_HOURS. At 100 % → harvest.
 * - Harvest: HARVEST_MEALS × plant health.
 * - Health drops while plants are starved (factor < 0.25) and recovers when well cared for.
 * - Healthy, growing plants release a little oxygen.
 */

export interface GreenhouseResult {
  greenhouse: GreenhouseState;
  /** meals harvested during this step (0 if no harvest) */
  harvestedMeals: number;
  rates: { water: RateLine[]; nutrients: RateLine[]; oxygen: RateLine[] };
  /** water used by plants per hour (the recycler can recover part of it) */
  waterUseLPerHour: number;
  factors: { growthFactor: number; limiting: LimitingFactor; lightFactor: number; waterFactor: number; nutrientFactor: number };
}

export function computeGrowthFactors(
  gh: GreenhouseState,
  lightFraction: number,
  resources: Pick<Resources, 'waterL' | 'nutrientsKg'>,
) {
  const lightFactor = clamp01(lightFraction);
  const waterFactor = resources.waterL > 0 ? clamp01(gh.waterLevel) : 0;
  const nutrientFactor = resources.nutrientsKg > 0 ? clamp01(gh.nutrientLevel) : 0;
  const growthFactor = Math.min(lightFactor, waterFactor, nutrientFactor);
  let limiting: LimitingFactor = 'none';
  if (growthFactor < 0.999) {
    if (growthFactor === lightFactor) limiting = 'light';
    else if (growthFactor === waterFactor) limiting = 'water';
    else limiting = 'nutrients';
  }
  return { growthFactor, limiting, lightFactor, waterFactor, nutrientFactor };
}

export function stepGreenhouse(
  gh: GreenhouseState,
  power: PowerReport,
  greenhouseLightLevel: number,
  resources: Resources,
  dtHours: number,
): GreenhouseResult {
  // Light reaching the plants = the level chosen × the share of power actually received.
  const lightFraction = greenhouseLightLevel * power.fraction.greenhouse;
  const factors = computeGrowthFactors(gh, lightFraction, resources);
  const { growthFactor } = factors;

  // Health
  let health = gh.health;
  if (growthFactor < SIM.PLANT_STRESS_THRESHOLD) health -= SIM.PLANT_HEALTH_LOSS_PER_HOUR * dtHours;
  else if (growthFactor >= SIM.PLANT_RECOVERY_THRESHOLD) health += SIM.PLANT_HEALTH_GAIN_PER_HOUR * dtHours;
  health = clamp01(health);

  // Growth and harvest
  let growth = gh.growth + (growthFactor * dtHours) / SIM.CROP_CYCLE_HOURS;
  let harvestedMeals = 0;
  let harvests = gh.harvests;
  while (growth >= 1) {
    growth -= 1;
    harvestedMeals += SIM.HARVEST_MEALS * health;
    harvests += 1;
  }

  const waterUse = resources.waterL > 0 ? SIM.GREENHOUSE_MAX_WATER_L_PER_HOUR * clamp01(gh.waterLevel) : 0;
  const nutrientUse = resources.nutrientsKg > 0 ? SIM.GREENHOUSE_MAX_NUTRIENTS_KG_PER_HOUR * clamp01(gh.nutrientLevel) : 0;
  const plantO2 = SIM.PLANT_O2_MAX_KG_PER_HOUR * growthFactor * health;

  return {
    greenhouse: { ...gh, growth, health, harvests },
    harvestedMeals,
    waterUseLPerHour: waterUse,
    rates: {
      water: waterUse > 0 ? [{ label: 'Watering plants', perHour: -waterUse }] : [],
      nutrients: nutrientUse > 0 ? [{ label: 'Feeding plants', perHour: -nutrientUse }] : [],
      oxygen: plantO2 > 0 ? [{ label: 'Plants breathing out', perHour: plantO2 }] : [],
    },
    factors,
  };
}
