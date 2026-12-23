import { SIM, crewMealsPerHour, crewO2PerHour, crewWaterPerHour } from './constants';
import type { Environment, PowerReport, RateLine } from './types';

/**
 * LifeSupportEngine
 *
 * Oxygen:  + generator (max rate × power received)   − crew breathing
 *          (the generator splits WATER into oxygen, so it also uses water)
 * Water:   − crew use − plant watering                 + recycler (recovers up to 90 % of
 *                                                        the water used, scaled by its power)
 * Food:    − crew meals                                (+ harvests, added by the greenhouse)
 *
 * The oxygen generator's output depends on the power it ACTUALLY received,
 * so turning it down — or a power shortage — reduces oxygen production.
 */

export interface LifeSupportRates {
  oxygen: RateLine[];
  water: RateLine[];
  food: RateLine[];
}

export function lifeSupportRates(
  env: Environment,
  levels: { oxygen: number; water: number },
  power: PowerReport,
  greenhouseWaterUseLPerHour: number,
  /** no water in the tank → nothing to split into oxygen */
  waterAvailable = true,
): LifeSupportRates {
  const crew = env.crew;
  const o2Made = waterAvailable ? SIM.O2_GENERATOR_MAX_KG_PER_HOUR * levels.oxygen * power.fraction.oxygen : 0;
  const o2Breathed = crewO2PerHour(crew);

  const crewWater = crewWaterPerHour(crew);
  const recovery = SIM.WATER_RECYCLER_MAX_RECOVERY * levels.water * power.fraction.water;
  const recycled = recovery * (crewWater + greenhouseWaterUseLPerHour);

  const oxygen: RateLine[] = [];
  if (o2Made > 0) oxygen.push({ label: 'Oxygen generator', perHour: o2Made });
  oxygen.push({ label: `Crew breathing (${crew} astronauts)`, perHour: -o2Breathed });

  const water: RateLine[] = [{ label: 'Crew drinking & washing', perHour: -crewWater }];
  if (o2Made > 0) water.push({ label: 'Oxygen generator (splitting water)', perHour: -o2Made * SIM.WATER_PER_KG_O2 });
  if (recycled > 0) water.push({ label: 'Water recycler', perHour: recycled });

  const food: RateLine[] = [{ label: 'Crew meals', perHour: -crewMealsPerHour(crew) }];

  return { oxygen, water, food };
}
