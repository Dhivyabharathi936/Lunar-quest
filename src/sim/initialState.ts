import type { SimState } from './types';
import { NO_RADIATION } from './RadiationEventEngine';
import { initialStations } from './StationEngine';

/**
 * Starting conditions for free exploration (Mission 1 / sandbox).
 * Missions (Milestone 3+) start from their own scenario by overriding these values.
 */
export function createInitialState(overrides: Partial<SimState> = {}): SimState {
  const base: SimState = {
    timeHours: 6, // Day 1, 06:00
    stations: initialStations(),
    resources: {
      oxygenKg: 9,
      waterL: 110,
      foodMeals: 90,
      nutrientsKg: 8,
      batteryKwh: 28,
      roverBatteryKwh: 10,
    },
    levels: {
      essentials: 1,
      oxygen: 0.8,
      water: 1,
      comms: 1,
      greenhouse: 0.7,
      rover: 0,
    },
    greenhouse: {
      growth: 0.3,
      health: 0.9,
      waterLevel: 0.7,
      nutrientLevel: 0.7,
      harvests: 0,
    },
    environment: {
      sunlight: 1,
      panelCondition: 1,
      crew: 4,
    },
    failures: { oxygenEmptyHours: 0, waterEmptyHours: 0, foodEmptyHours: 0, essentialsUnpoweredHours: 0, radiationExposedHours: 0 },
    radiation: NO_RADIATION,
    last: null,
    events: [],
    nextEventId: 1,
  };
  return {
    ...base,
    ...overrides,
    resources: { ...base.resources, ...overrides.resources },
    levels: { ...base.levels, ...overrides.levels },
    greenhouse: { ...base.greenhouse, ...overrides.greenhouse },
    environment: { ...base.environment, ...overrides.environment },
    failures: { ...base.failures, ...overrides.failures },
    radiation: { ...base.radiation, ...overrides.radiation },
    stations: { ...base.stations, ...overrides.stations },
  };
}

/** "Day 2 · 14:30" */
export function formatSimTime(hours: number): string {
  const day = Math.floor(hours / 24) + 1;
  const h = Math.floor(hours % 24);
  const m = Math.floor((hours % 1) * 60);
  return `Day ${day} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
