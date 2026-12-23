import { SIM, crewMealsPerHour, crewO2PerHour, oxygenBreakEvenLevel } from './constants';
import { netPerHour } from './ResourceEngine';
import { fractionOf } from './ResourceEngine';
import type { SimState } from './types';
import { radiationRisk } from './RadiationEventEngine';

/**
 * The three headline indicators shown to children, plus the reasons behind them.
 * Each one is computed with a simple, explainable rule.
 */

export interface Indicator {
  /** 0..100 */
  value: number;
  /** short reason shown under the bar */
  note: string;
}

export interface Indicators {
  lifeSupport: Indicator & { weakest: 'oxygen' | 'water' | 'food' };
  power: Indicator & { netKw: number };
  crewSafety: Indicator & { risks: string[] };
}

export function foodDaysLeft(state: SimState): number {
  const perDay = crewMealsPerHour(state.environment.crew) * 24;
  return perDay > 0 ? state.resources.foodMeals / perDay : Infinity;
}

/** Hours until a resource runs out at the current net rate (Infinity if not falling). */
export function hoursUntilEmpty(amount: number, netPerHourRate: number): number {
  if (netPerHourRate >= 0) return Infinity;
  return amount / -netPerHourRate;
}

export function computeIndicators(state: SimState): Indicators {
  const r = state.resources;
  const o2 = fractionOf(r, 'oxygenKg') * 100;
  const water = fractionOf(r, 'waterL') * 100;
  const food = Math.min(100, (foodDaysLeft(state) / SIM.FOOD_COMFORT_DAYS) * 100);

  // Life Support = the weakest of oxygen, water and food ("a chain is only as strong as its weakest link")
  const parts = [
    { k: 'oxygen' as const, v: o2, name: 'Oxygen' },
    { k: 'water' as const, v: water, name: 'Water' },
    { k: 'food' as const, v: food, name: 'Food' },
  ].sort((a, b) => a.v - b.v);
  const weakest = parts[0];

  // Power = battery charge, with the current flow direction
  const p = state.last?.power;
  const netKw = p ? p.batteryKw : 0;
  const battery = fractionOf(r, 'batteryKwh') * 100;
  let powerNote = 'Battery steady';
  if (p) {
    if (p.shortageKw > 0.01) powerNote = `Shortage: ${p.shortageKw.toFixed(1)} kW missing`;
    else if (netKw > 0.01) powerNote = `Charging +${netKw.toFixed(1)} kW`;
    else if (netKw < -0.01) powerNote = `Draining ${netKw.toFixed(1)} kW`;
  }

  // Crew Safety = 100 minus risk points (each risk has a clear reason)
  const risks: string[] = [];
  let points = 0;
  const addRisk = (pts: number, text: string) => {
    points += pts;
    risks.push(text);
  };
  if (o2 <= 0) addRisk(70, 'No oxygen left!');
  else if (o2 < SIM.CRITICAL_FRACTION * 100) addRisk(40, 'Oxygen critically low');
  else if (o2 < SIM.LOW_FRACTION * 100) addRisk(20, 'Oxygen low');
  if (water <= 0) addRisk(40, 'No water left!');
  else if (water < SIM.CRITICAL_FRACTION * 100) addRisk(20, 'Water critically low');
  else if (water < SIM.LOW_FRACTION * 100) addRisk(8, 'Water low');
  if (r.foodMeals <= 0) addRisk(30, 'No food left!');
  else if (foodDaysLeft(state) < 1) addRisk(15, 'Less than a day of food');
  else if (foodDaysLeft(state) < 2) addRisk(5, 'Food running short');
  if (p && p.fraction.essentials < 0.999) addRisk(35, 'Heating & computers lost power');
  if (p && p.fraction.oxygen < 0.999 && state.levels.oxygen > 0) addRisk(10, 'Oxygen generator short of power');
  const rad = radiationRisk(state.radiation);
  if (rad) addRisk(rad.points, rad.text);
  if (state.radiation.phase === 'storm' && state.stations.rover.trip) addRisk(20, 'Rover crew is outside during a radiation storm!');
  if (state.stations.rover.stuck) addRisk(5, 'The rover is stuck out on the Moon');
  // Oxygen is falling: warn early, before the tank is low
  const o2Net = state.last ? netPerHour(state.last.rates.oxygenKg) : 0;
  if (o2 > 0 && o2Net < 0 && hoursUntilEmpty(r.oxygenKg, o2Net) < 24) addRisk(10, 'Oxygen will run out within a day');

  const crewSafety = Math.max(0, 100 - points);

  return {
    lifeSupport: { value: Math.round(weakest.v), note: `Lowest: ${weakest.name}`, weakest: weakest.k },
    power: { value: Math.round(battery), note: powerNote, netKw },
    crewSafety: { value: Math.round(crewSafety), note: risks[0] ?? 'Crew is safe', risks },
  };
}

/** Plain-language hint for the oxygen generator slider. */
export function oxygenBreakEvenNote(state: SimState): string {
  const be = oxygenBreakEvenLevel(state.environment.crew);
  return `At ${Math.round(be * 100)}% the generator makes exactly as much oxygen as the crew breathes (${(crewO2PerHour(state.environment.crew)).toFixed(2)} kg per hour).`;
}
