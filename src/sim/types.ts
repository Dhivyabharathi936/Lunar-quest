/**
 * Data model for the LUNAR QUEST outpost simulation.
 * Everything here is plain data so the engines can be pure, deterministic functions.
 *
 * ALL VALUES ARE SIMULATED EDUCATIONAL VALUES — not NASA engineering measurements.
 */

/** Systems that use electricity. */
export type ConsumerId = 'essentials' | 'oxygen' | 'water' | 'comms' | 'greenhouse' | 'rover';

/** Stored resources (the "tanks"). */
export interface Resources {
  /** breathable oxygen in the habitat tanks, kg */
  oxygenKg: number;
  /** clean water, litres */
  waterL: number;
  /** food, in meals */
  foodMeals: number;
  /** plant nutrients for the greenhouse, kg */
  nutrientsKg: number;
  /** base battery energy, kWh */
  batteryKwh: number;
  /** rover battery energy, kWh */
  roverBatteryKwh: number;
}
export type ResourceKey = keyof Resources;

export interface GreenhouseState {
  /** progress of the current crop, 0..1 (harvest at 1) */
  growth: number;
  /** plant health, 0..1 (multiplies the harvest) */
  health: number;
  /** watering setting chosen by the player, 0..1 */
  waterLevel: number;
  /** nutrient feeding setting chosen by the player, 0..1 */
  nutrientLevel: number;
  harvests: number;
}

/** Conditions outside the player's control (set by missions/events). */
export interface Environment {
  /** 0..1 how much sunlight reaches the panels (0 = lunar night) */
  sunlight: number;
  /** 0..1 how clean/undamaged the solar panels are */
  panelCondition: number;
  crew: number;
  /** true = solar panels are folded face-down to protect them from flying dust (much less power) */
  panelsStowed?: boolean;
}

export interface PowerReport {
  solarKw: number;
  /** power each system asked for */
  demandKw: Record<ConsumerId, number>;
  /** power each system actually received */
  suppliedKw: Record<ConsumerId, number>;
  /** supplied / demanded (1 if nothing was demanded) */
  fraction: Record<ConsumerId, number>;
  totalDemandKw: number;
  totalSuppliedKw: number;
  /** + charging, − discharging (power flowing into the battery, before efficiency) */
  batteryKw: number;
  /** spare solar power that could not be stored (battery full) */
  spilledKw: number;
  /** demand that could not be supplied at all */
  shortageKw: number;
  /** systems that got less than they asked for */
  shed: ConsumerId[];
}

/** One line of the "why did this change?" breakdown, per simulated hour. */
export interface RateLine {
  label: string;
  perHour: number;
}

export type LimitingFactor = 'light' | 'water' | 'nutrients' | 'none';

export interface StepReport {
  power: PowerReport;
  /** per-hour contributions to each resource during the last step */
  rates: Record<ResourceKey, RateLine[]>;
  greenhouse: {
    growthFactor: number;
    limiting: LimitingFactor;
    lightFactor: number;
    waterFactor: number;
    nutrientFactor: number;
  };
}

export type EventKind = 'info' | 'success' | 'warning' | 'danger';

export interface SimEvent {
  id: number;
  timeHours: number;
  kind: EventKind;
  text: string;
}

export interface Failures {
  /** simulated hours spent with an empty oxygen tank */
  oxygenEmptyHours: number;
  waterEmptyHours: number;
  foodEmptyHours: number;
  /** hours during which essential systems were not fully powered */
  essentialsUnpoweredHours: number;
  /** simulated hours the crew spent OUTSIDE the shelter during a simulated radiation storm */
  radiationExposedHours: number;
}

export type RadiationLevel = 'watch' | 'warning';

/** Simulated radiation alert at the base (see RadiationEventEngine). */
export interface RadiationState {
  /** clear = nothing happening; incoming = alert given, storm not started yet */
  phase: 'clear' | 'incoming' | 'storm';
  level: RadiationLevel | null;
  /** simulated hours when the storm starts / ends */
  startsAt: number;
  endsAt: number;
  crewSheltered: boolean;
  /** which real NASA event inspired this alert */
  sourceLabel: string | null;
}

export type RoverRoute = 'short' | 'long';

/** A rover trip to a crater (see StationEngine). */
export interface RoverTrip {
  route: RoverRoute;
  startedAt: number;
  /** simulated hour when the rover gets back to base */
  endsAt: number;
  /** rover battery used per hour of driving, kWh */
  kwhPerHour: number;
  /** rock samples waiting at the crater */
  samplesAtCrater: number;
  /** true once the rover reached the crater and picked up the samples */
  collected: boolean;
  /** true if the player called the rover back before it reached the crater */
  turnedBack: boolean;
}

/**
 * A cloud of Moon dust blown across the base, e.g. by a lander's rocket exhaust.
 * SIMULATED gameplay scenario — not a NASA space-weather event.
 */
export interface DustEvent {
  label: string;
  arrivesAt: number;
  endsAt: number;
  /** panel cleanliness lost per hour while the panels are open in the dust */
  damagePerHour: number;
}

/** Gameplay state owned by the six station panels (StationEngine). */
export interface StationState {
  /** science points: the crew's mission progress (samples, outdoor work, Earth contact) */
  science: number;
  /** true = crew is doing outdoor work (only while not in the shelter) */
  outdoorWork: boolean;
  rover: {
    trip: RoverTrip | null;
    /** rover ran out of battery away from base and must be rescued */
    stuck: boolean;
    samples: number;
    trips: number;
  };
  comms: {
    messagesSent: number;
    repliesReceived: number;
    repliesMissed: number;
    /** 'ok' = main dish works; 'broken' = dish knocked off target (no link); 'backup' = small backup antenna (works, but each message costs more battery) */
    antenna: 'ok' | 'broken' | 'backup';
    /** simulated hour when a spacewalk repair of the dish finishes, or null */
    repairEndsAt: number | null;
    /** times the crew did useful local work while waiting for Earth */
    waitWork: number;
    /** simulated hour of the first reply heard from Earth (since the link was last lost), or null */
    firstReplyAt: number | null;
  };
  dust: {
    events: DustEvent[];
    /** hours the panels were folded away */
    stowedHours: number;
    /** hours dust hit open panels */
    exposedHours: number;
    /** hours dust blew while the panels were safely folded */
    protectedHours: number;
  };
}

export interface SimState {
  timeHours: number;
  stations: StationState;
  resources: Resources;
  /** power setting for each system, 0..1 (essentials always 1) */
  levels: Record<ConsumerId, number>;
  greenhouse: GreenhouseState;
  environment: Environment;
  failures: Failures;
  radiation: RadiationState;
  last: StepReport | null;
  events: SimEvent[];
  nextEventId: number;
}
