import { CONSUMERS, SIM } from './constants';
import { allocatePower, batteryDeltaKwh, clamp01 } from './PowerAllocationEngine';
import { stepGreenhouse } from './GreenhouseEngine';
import { lifeSupportRates } from './LifeSupportEngine';
import { stepRadiation } from './RadiationEventEngine';
import { roverAway, roverDrainPerHour, stepStations } from './StationEngine';
import { applyAmount, applyChanges, CAPACITY, ratesToChanges } from './ResourceEngine';
import type { ConsumerId, EventKind, RateLine, ResourceKey, SimEvent, SimState, StepReport } from './types';

/**
 * The time-step simulation.
 * stepSimulation(state, dt) is a PURE function: the same state and dt always
 * give the same result. Nothing random happens — every change has a rule.
 *
 * Order of each step:
 *   1. PowerAllocationEngine decides who gets electricity.
 *   2. GreenhouseEngine grows plants (needs light power, water, nutrients).
 *   3. LifeSupportEngine works out oxygen, water and food flows.
 *   4. ResourceEngine applies all changes with storage limits.
 *   5. Events explain anything important that just happened.
 */

const MAX_EVENTS = 40;

export function stepSimulation(state: SimState, dtHours: number): SimState {
  if (!(dtHours > 0)) return state;

  // 1. Power
  const power = allocatePower(state, dtHours);

  // 2. Greenhouse
  const gh = stepGreenhouse(state.greenhouse, power, state.levels.greenhouse, state.resources, dtHours);

  // 3. Life support
  const ls = lifeSupportRates(state.environment, state.levels, power, gh.waterUseLPerHour, state.resources.waterL > 0);

  // The charger only works while the rover is parked at base.
  const roverCharge = roverAway(state) ? 0 : power.suppliedKw.rover * SIM.ROVER_CHARGE_EFFICIENCY;
  const roverDrain = roverDrainPerHour(state);
  const trip = state.stations.rover.trip;
  const rates: Record<ResourceKey, RateLine[]> = {
    oxygenKg: [...ls.oxygen, ...gh.rates.oxygen],
    waterL: [...ls.water, ...gh.rates.water],
    foodMeals: ls.food,
    nutrientsKg: gh.rates.nutrients,
    batteryKwh: [],
    roverBatteryKwh: [
      ...(roverCharge > 0 ? [{ label: 'Charging from base', perHour: roverCharge }] : []),
      ...(roverDrain > 0 ? [{ label: trip && (trip.collected || trip.turnedBack) ? 'Driving home' : 'Driving to the crater', perHour: -roverDrain }] : []),
    ],
  };
  if (power.batteryKw > 0) rates.batteryKwh.push({ label: 'Charging from spare solar power', perHour: power.batteryKw * SIM.BATTERY_CHARGE_EFFICIENCY });
  if (power.batteryKw < 0) rates.batteryKwh.push({ label: 'Powering systems (not enough solar)', perHour: power.batteryKw });

  // 4. Apply
  const changes = ratesToChanges(rates, dtHours);
  changes.batteryKwh = batteryDeltaKwh(power, dtHours);
  let resources = applyChanges(state.resources, changes).resources;
  if (gh.harvestedMeals > 0) resources = applyAmount(resources, 'foodMeals', gh.harvestedMeals).resources;

  // Failure tracking (explicit, never hidden)
  const failures = { ...state.failures };
  if (resources.oxygenKg <= 0) failures.oxygenEmptyHours += dtHours;
  if (resources.waterL <= 0) failures.waterEmptyHours += dtHours;
  if (resources.foodMeals <= 0) failures.foodEmptyHours += dtHours;
  if (power.fraction.essentials < 0.999) failures.essentialsUnpoweredHours += dtHours;

  const report: StepReport = { power, rates, greenhouse: gh.factors };
  const next: SimState = {
    ...state,
    timeHours: state.timeHours + dtHours,
    resources,
    greenhouse: gh.greenhouse,
    failures,
    last: report,
  };

  // 5. Simulated radiation alert (RadiationEventEngine)
  const withRadiation = stepRadiation(next, state.timeHours, next.timeHours);

  // 6. Station gameplay: rover trips, outdoor work (StationEngine)
  const withStations = stepStations(withRadiation, state.timeHours, next.timeHours);

  // 7. Events
  return withEvents(state, withStations, gh.harvestedMeals);
}

/** Run several steps (used by tests and forecasts). */
export function runFor(state: SimState, hours: number, stepHours = 0.25): SimState {
  let s = state;
  let t = 0;
  while (t < hours - 1e-9) {
    const dt = Math.min(stepHours, hours - t);
    s = stepSimulation(s, dt);
    t += dt;
  }
  return s;
}

// ---------------------------------------------------------------------------
// Events: only fire when something CROSSES a threshold, so they are not spammy.
// ---------------------------------------------------------------------------

/** Add a message to the outpost log (used by the simulation and by missions). */
export function addEvent(state: SimState, kind: EventKind, text: string): SimState {
  return pushEvent(state, kind, text);
}

function pushEvent(state: SimState, kind: EventKind, text: string): SimState {
  const ev: SimEvent = { id: state.nextEventId, timeHours: state.timeHours, kind, text };
  return { ...state, events: [...state.events, ev].slice(-MAX_EVENTS), nextEventId: state.nextEventId + 1 };
}

const RESOURCE_NAMES: Partial<Record<ResourceKey, string>> = {
  oxygenKg: 'Oxygen',
  waterL: 'Water',
  foodMeals: 'Food',
  nutrientsKg: 'Plant nutrients',
  batteryKwh: 'Battery',
};

function withEvents(prev: SimState, next: SimState, harvested: number): SimState {
  let s = next;

  for (const key of Object.keys(RESOURCE_NAMES) as ResourceKey[]) {
    const name = RESOURCE_NAMES[key]!;
    const before = prev.resources[key] / CAPACITY[key];
    const after = next.resources[key] / CAPACITY[key];
    if (before > 0 && after <= 0) {
      s = pushEvent(s, 'danger', `${name} has run out!`);
    } else if (before >= SIM.CRITICAL_FRACTION && after < SIM.CRITICAL_FRACTION) {
      s = pushEvent(s, 'danger', `${name} is critically low (under ${SIM.CRITICAL_FRACTION * 100}%).`);
    } else if (before >= SIM.LOW_FRACTION && after < SIM.LOW_FRACTION) {
      s = pushEvent(s, 'warning', `${name} is getting low (under ${SIM.LOW_FRACTION * 100}%).`);
    }
  }

  // Power shortage started / ended
  const prevShed = prev.last?.power.shed ?? [];
  const nowShed = next.last?.power.shed ?? [];
  const newlyShed = nowShed.filter((id: ConsumerId) => !prevShed.includes(id));
  if (newlyShed.length) {
    const names = newlyShed.map((id) => CONSUMERS[id].name).join(', ');
    s = pushEvent(s, newlyShed.includes('essentials') || newlyShed.includes('oxygen') ? 'danger' : 'warning',
      `Not enough power! ${names} got less electricity than needed.`);
  }
  if (prevShed.length && !nowShed.length) s = pushEvent(s, 'success', 'Power is back to normal — every system has enough electricity.');

  // Plants
  if (harvested > 0) s = pushEvent(s, 'success', `Harvest! The greenhouse produced ${harvested.toFixed(0)} meals.`);
  if (prev.greenhouse.health >= 0.5 && next.greenhouse.health < 0.5) {
    s = pushEvent(s, 'warning', 'The plants are wilting. They need more light, water or nutrients.');
  }
  return s;
}

// ---------------------------------------------------------------------------
// Player actions (pure helpers used by the store)
// ---------------------------------------------------------------------------

export function setLevel(state: SimState, id: ConsumerId, level: number): SimState {
  if (CONSUMERS[id].locked) return state;
  return { ...state, levels: { ...state.levels, [id]: clamp01(level) } };
}

export function setGreenhouseSetting(state: SimState, key: 'waterLevel' | 'nutrientLevel', value: number): SimState {
  return { ...state, greenhouse: { ...state.greenhouse, [key]: clamp01(value) } };
}
