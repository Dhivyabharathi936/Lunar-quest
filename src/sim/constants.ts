import type { ConsumerId } from './types';

/**
 * Simulation rules. Every number is a SIMULATED EDUCATIONAL VALUE chosen so that
 * trade-offs are visible within a mission of a few simulated days.
 * Where a value is inspired by a real figure, the comment says so.
 */
export const SIM = {
  // ---------- Crew ----------
  /**
   * Oxygen breathed per crew member per day.
   * Inspired by NASA's life-support planning value of roughly 0.82 kg per crew member per day
   * (NASA Life Support Baseline Values and Assumptions Document).
   */
  O2_PER_PERSON_PER_DAY_KG: 0.82,
  /** simulated drinking + washing water per person per day */
  WATER_PER_PERSON_PER_DAY_L: 3,
  /** three meals a day */
  MEALS_PER_PERSON_PER_DAY: 3,

  // ---------- Storage ----------
  O2_CAPACITY_KG: 12,
  WATER_CAPACITY_L: 150,
  FOOD_CAPACITY_MEALS: 150,
  NUTRIENT_CAPACITY_KG: 10,

  // ---------- Life support ----------
  /** oxygen generator output at 100 % power (splits water into oxygen, like the ISS system) */
  O2_GENERATOR_MAX_KG_PER_HOUR: 0.2,
  /**
   * Water split per kg of oxygen made. Real chemistry: water (H2O, 18 g/mol) contains
   * 16 g of oxygen per 18 g, so 1 kg of oxygen needs 18/16 = 1.125 kg (≈ litres) of water.
   */
  WATER_PER_KG_O2: 1.125,
  /** fraction of used water the recycler cleans at 100 % power (the ISS recycles most of its water) */
  WATER_RECYCLER_MAX_RECOVERY: 0.9,

  // ---------- Power ----------
  SOLAR_CAPACITY_KW: 12,
  BATTERY_CAPACITY_KWH: 40,
  /** maximum battery charge or discharge power */
  BATTERY_MAX_RATE_KW: 6,
  /** some energy is lost as heat when charging a battery */
  BATTERY_CHARGE_EFFICIENCY: 0.9,
  ROVER_BATTERY_CAPACITY_KWH: 20,
  /** folded (stowed) solar panels still catch a little light on their edges */
  PANEL_STOWED_FACTOR: 0.15,
  /** dust can never make panels worse than this (they still make a little power) */
  PANEL_MIN_CONDITION: 0.3,
  ROVER_CHARGE_EFFICIENCY: 0.9,

  // ---------- Greenhouse ----------
  /** hours for one crop to grow when every need is fully met */
  CROP_CYCLE_HOURS: 48,
  /** meals produced by one healthy harvest */
  HARVEST_MEALS: 20,
  GREENHOUSE_MAX_WATER_L_PER_HOUR: 0.6,
  GREENHOUSE_MAX_NUTRIENTS_KG_PER_HOUR: 0.02,
  /** extra oxygen released by healthy, fully-grown-rate plants */
  PLANT_O2_MAX_KG_PER_HOUR: 0.02,
  /** below this growth factor plants get weaker */
  PLANT_STRESS_THRESHOLD: 0.25,
  PLANT_HEALTH_LOSS_PER_HOUR: 0.015,
  /** at or above this growth factor plants recover */
  PLANT_RECOVERY_THRESHOLD: 0.5,
  PLANT_HEALTH_GAIN_PER_HOUR: 0.005,

  // ---------- Thresholds for warnings ----------
  LOW_FRACTION: 0.25,
  CRITICAL_FRACTION: 0.1,
  /** food days considered "fully stocked" for the Life Support indicator */
  FOOD_COMFORT_DAYS: 7,
} as const;

export interface ConsumerInfo {
  id: ConsumerId;
  name: string;
  icon: string;
  /** power used at 100 % */
  maxKw: number;
  /** lower number = powered first when there is not enough electricity */
  priority: number;
  /** players cannot change this one */
  locked: boolean;
  /** which building controls it */
  facility: 'habitat' | 'power' | 'greenhouse' | 'comms' | 'rover';
  description: string;
}

export const CONSUMERS: Record<ConsumerId, ConsumerInfo> = {
  essentials: {
    id: 'essentials',
    name: 'Heat & Computers',
    icon: '🌡️',
    maxKw: 2,
    priority: 0,
    locked: true,
    facility: 'habitat',
    description: 'Keeps the habitat warm and the computers running. Always on.',
  },
  oxygen: {
    id: 'oxygen',
    name: 'Oxygen Generator',
    icon: '🫁',
    maxKw: 4,
    priority: 1,
    locked: false,
    facility: 'habitat',
    description: 'Makes fresh oxygen for the crew to breathe.',
  },
  water: {
    id: 'water',
    name: 'Water Recycler',
    icon: '💧',
    maxKw: 1.5,
    priority: 2,
    locked: false,
    facility: 'habitat',
    description: 'Cleans used water so it can be used again.',
  },
  comms: {
    id: 'comms',
    name: 'Comms Antenna',
    icon: '📡',
    maxKw: 1,
    priority: 3,
    locked: false,
    facility: 'comms',
    description: 'Sends and receives messages with Earth.',
  },
  greenhouse: {
    id: 'greenhouse',
    name: 'Grow Lights',
    icon: '🌱',
    maxKw: 4,
    priority: 4,
    locked: false,
    facility: 'greenhouse',
    description: 'Gives the plants light so they can grow food.',
  },
  rover: {
    id: 'rover',
    name: 'Rover Charger',
    icon: '🚙',
    maxKw: 2,
    priority: 5,
    locked: false,
    facility: 'rover',
    description: 'Charges the rover battery for exploration trips.',
  },
};

export const CONSUMER_IDS = Object.keys(CONSUMERS) as ConsumerId[];
/** consumers ordered from most to least important */
export const CONSUMERS_BY_PRIORITY: ConsumerId[] = [...CONSUMER_IDS].sort(
  (a, b) => CONSUMERS[a].priority - CONSUMERS[b].priority,
);

export const hoursPerDay = 24;

/** crew-wide per-hour figures derived from the per-person per-day values */
export function crewO2PerHour(crew: number): number {
  return (crew * SIM.O2_PER_PERSON_PER_DAY_KG) / hoursPerDay;
}
export function crewWaterPerHour(crew: number): number {
  return (crew * SIM.WATER_PER_PERSON_PER_DAY_L) / hoursPerDay;
}
export function crewMealsPerHour(crew: number): number {
  return (crew * SIM.MEALS_PER_PERSON_PER_DAY) / hoursPerDay;
}
/** Oxygen generator level at which it exactly replaces what the crew breathes. */
export function oxygenBreakEvenLevel(crew: number): number {
  return crewO2PerHour(crew) / SIM.O2_GENERATOR_MAX_KG_PER_HOUR;
}
