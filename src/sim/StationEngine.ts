import { CONSUMERS, CONSUMERS_BY_PRIORITY, SIM } from './constants';
import { applyChanges } from './ResourceEngine';
import { clamp01, solarOutputKw, totalRequestedKw, validateLevel } from './PowerAllocationEngine';
import { radiationActive, setCrewSheltered } from './RadiationEventEngine';
import type { ConsumerId, DustEvent, EventKind, RoverRoute, SimState, StationState } from './types';

/**
 * StationEngine
 *
 * Gameplay for the six station panels, built on top of the existing simulation:
 *  - Rover trips to a crater (short or long route) that use the rover battery.
 *  - Outdoor work that earns science points while the crew is outside.
 *  - Messages to Earth (the delay itself is real time, handled by the UI store).
 *  - Helpers that change several power levels at once, always validated
 *    against the electricity the base can really deliver.
 *
 * All functions are pure. ALL VALUES ARE SIMULATED EDUCATIONAL VALUES.
 */

export const STATION = {
  /** science points for each rock sample brought home */
  SCIENCE_PER_SAMPLE: 10,
  /** science points per simulated hour of outdoor work */
  OUTDOOR_SCIENCE_PER_HOUR: 4,
  /** science points when Mission Control answers */
  EARTH_REPLY_SCIENCE: 5,
  /** science points for local work done while waiting for Earth */
  LOCAL_WORK_SCIENCE: 2,
  /** base battery energy used to send one message (big dish transmitter burst) */
  MESSAGE_KWH: 0.3,
  /** the small backup antenna must transmit much longer for the same message */
  BACKUP_MESSAGE_KWH: 1.5,
  /** spacewalk to re-aim the main dish */
  REPAIR_HOURS: 2,
  REPAIR_OXYGEN_KG: 0.5,
  /** antenna strength needed for a message to get through (level × power received) */
  MIN_LINK: 0.5,
  /** rescuing a stuck rover: a spare battery pack + a short spacewalk */
  RESCUE_BATTERY_KWH: 3,
  RESCUE_OXYGEN_KG: 0.4,
  RESCUE_ROVER_KWH: 2,
} as const;

export const ROVER_ROUTES: Record<RoverRoute, { hours: number; kwh: number; samples: number; name: string }> = {
  short: { hours: 3, kwh: 6, samples: 1, name: 'Short route' },
  long: { hours: 6, kwh: 14, samples: 3, name: 'Long route' },
};

/**
 * Radio waves travel at the speed of light (299,792 km/s). The average Earth–Moon
 * distance is about 384,400 km, so one way takes about 1.28 s and a reply ~2.56 s.
 */
export const EARTH_MOON = {
  DISTANCE_KM: 384_400,
  LIGHT_SPEED_KM_S: 299_792.458,
  get ONE_WAY_SECONDS() {
    return this.DISTANCE_KM / this.LIGHT_SPEED_KM_S;
  },
};

/**
 * Seconds Mission Control needs to read a message and answer.
 * GAME RULE, not physics (shown to players as "Mission Control is reading…"):
 * it gives children time to make a local decision while they wait.
 * The two radio legs (EARTH_MOON.ONE_WAY_SECONDS each) are real physics.
 */
export const MISSION_CONTROL_THINK_S = 5;

export type MessageLeg = 'toEarth' | 'atEarth' | 'toMoon' | 'done';

/** Where a message is, `elapsedS` real seconds after sending. pos: 0 = Moon, 1 = Earth. */
export function messageTrip(elapsedS: number): { leg: MessageLeg; pos: number; totalS: number } {
  const one = EARTH_MOON.ONE_WAY_SECONDS;
  const think = MISSION_CONTROL_THINK_S;
  const totalS = 2 * one + think;
  if (elapsedS < one) return { leg: 'toEarth', pos: Math.max(0, elapsedS / one), totalS };
  if (elapsedS < one + think) return { leg: 'atEarth', pos: 1, totalS };
  if (elapsedS < totalS) return { leg: 'toMoon', pos: 1 - (elapsedS - one - think) / one, totalS };
  return { leg: 'done', pos: 0, totalS };
}

export function initialStations(): StationState {
  return {
    science: 0,
    outdoorWork: false,
    rover: { trip: null, stuck: false, samples: 0, trips: 0 },
    comms: { messagesSent: 0, repliesReceived: 0, repliesMissed: 0, antenna: 'ok', repairEndsAt: null, waitWork: 0, firstReplyAt: null },
    dust: { events: [], stowedHours: 0, exposedHours: 0, protectedHours: 0 },
  };
}

function pushEvent(s: SimState, kind: EventKind, text: string): SimState {
  const ev = { id: s.nextEventId, timeHours: s.timeHours, kind, text };
  return { ...s, events: [...s.events, ev].slice(-40), nextEventId: s.nextEventId + 1 };
}

function withStations(s: SimState, patch: Partial<StationState>): SimState {
  return { ...s, stations: { ...s.stations, ...patch } };
}

export type Outcome = { ok: true; sim: SimState } | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Time step (called by stepSimulation after resources were updated)
// ---------------------------------------------------------------------------

export function roverAway(s: SimState): boolean {
  return s.stations.rover.trip !== null || s.stations.rover.stuck;
}

/** Rover battery used per hour right now (0 when parked). */
export function roverDrainPerHour(s: SimState): number {
  return s.stations.rover.trip?.kwhPerHour ?? 0;
}

export function stepStations(state: SimState, t0: number, t1: number): SimState {
  let s = state;
  const st = s.stations;

  // Outdoor work earns science while the crew is outside
  if (st.outdoorWork && !s.radiation.crewSheltered) {
    s = withStations(s, { science: st.science + STATION.OUTDOOR_SCIENCE_PER_HOUR * (t1 - t0) });
  }
  s = stepDust(s, t0, t1);

  // A spacewalk repair of the dish finishes
  const c = s.stations.comms;
  if (c.repairEndsAt !== null && t1 >= c.repairEndsAt) {
    s = withStations(s, { comms: { ...c, antenna: 'ok', repairEndsAt: null } });
    s = pushEvent(s, 'success', '🔧 Spacewalk done! The main dish points at Earth again.');
  }

  const trip = s.stations.rover.trip;
  if (!trip) return s;
  const rover = s.stations.rover;

  // Reached the crater?
  const mid = trip.startedAt + (trip.endsAt - trip.startedAt) / 2;
  if (!trip.collected && !trip.turnedBack && t1 >= mid) {
    s = withStations(s, { rover: { ...rover, trip: { ...trip, collected: true } } });
    s = pushEvent(s, 'success', `🪨 The rover reached the crater and picked up ${trip.samplesAtCrater} rock sample${trip.samplesAtCrater > 1 ? 's' : ''}!`);
  }

  const cur = s.stations.rover;
  const t = cur.trip!;
  if (t1 >= t.endsAt) {
    const got = t.collected ? t.samplesAtCrater : 0;
    s = withStations(s, {
      science: s.stations.science + got * STATION.SCIENCE_PER_SAMPLE,
      rover: { trip: null, stuck: false, samples: cur.samples + got, trips: cur.trips + 1 },
    });
    return pushEvent(s, got > 0 ? 'success' : 'info', got > 0 ? `🚙 The rover is back with ${got} rock sample${got > 1 ? 's' : ''}!` : '🚙 The rover is back at base (no samples this time).');
  }

  if (s.resources.roverBatteryKwh <= 0) {
    s = withStations(s, { rover: { ...cur, trip: null, stuck: true } });
    return pushEvent(s, 'danger', '🪫 The rover battery is empty! The rover is stuck out on the Moon.');
  }
  return s;
}

// ---------------------------------------------------------------------------
// Rover
// ---------------------------------------------------------------------------

export function startRoverTrip(s: SimState, route: RoverRoute): Outcome {
  const r = s.stations.rover;
  if (r.stuck) return { ok: false, error: 'The rover is stuck. Rescue it first!' };
  if (r.trip) return { ok: false, error: 'The rover is already out exploring.' };
  if (radiationActive(s.radiation)) return { ok: false, error: 'Radiation alert! Nobody drives out until it is over.' };
  if (s.resources.roverBatteryKwh < 0.5) return { ok: false, error: 'The rover battery is empty. Charge it first!' };
  const info = ROVER_ROUTES[route];
  let next: SimState = {
    ...s,
    // the charger is unplugged while the rover drives
    levels: { ...s.levels, rover: 0 },
    stations: {
      ...s.stations,
      rover: {
        ...r,
        trip: {
          route,
          startedAt: s.timeHours,
          endsAt: s.timeHours + info.hours,
          kwhPerHour: info.kwh / info.hours,
          samplesAtCrater: info.samples,
          collected: false,
          turnedBack: false,
        },
      },
    },
  };
  next = pushEvent(next, 'info', `🚙 The rover set off on the ${info.name.toLowerCase()} to the crater.`);
  return { ok: true, sim: next };
}

/** Turn the rover around. Before the crater it drives back the way it came. */
export function returnRover(s: SimState): Outcome {
  const r = s.stations.rover;
  const trip = r.trip;
  if (!trip) return { ok: false, error: 'The rover is already at base.' };
  if (trip.collected || trip.turnedBack) return { ok: false, error: 'The rover is already driving home.' };
  const elapsed = s.timeHours - trip.startedAt;
  const next = withStations(s, { rover: { ...r, trip: { ...trip, turnedBack: true, endsAt: s.timeHours + elapsed } } });
  return { ok: true, sim: pushEvent(next, 'info', '↩️ The rover turned around and is driving home.') };
}

export function rescueRover(s: SimState): Outcome {
  if (!s.stations.rover.stuck) return { ok: false, error: 'The rover does not need rescuing.' };
  if (radiationActive(s.radiation)) return { ok: false, error: 'Radiation alert! Wait until it is over.' };
  if (s.resources.batteryKwh < STATION.RESCUE_BATTERY_KWH) return { ok: false, error: 'The base battery is too low to send a spare battery pack.' };
  if (s.resources.oxygenKg < STATION.RESCUE_OXYGEN_KG + 0.5) return { ok: false, error: 'Not enough oxygen for a rescue spacewalk.' };
  const res = applyChanges(s.resources, {
    batteryKwh: -STATION.RESCUE_BATTERY_KWH,
    oxygenKg: -STATION.RESCUE_OXYGEN_KG,
    roverBatteryKwh: STATION.RESCUE_ROVER_KWH,
  }).resources;
  const next = withStations({ ...s, resources: res }, { rover: { ...s.stations.rover, stuck: false, trips: s.stations.rover.trips + 1 } });
  return { ok: true, sim: pushEvent(next, 'success', '🆘 Rescue done! Astronauts brought the rover back with a spare battery.') };
}

// ---------------------------------------------------------------------------
// Shelter / outdoor work
// ---------------------------------------------------------------------------

export function moveCrewInside(s: SimState): SimState {
  return withStations(setCrewSheltered(s, true), { outdoorWork: false });
}

export function startOutdoorWork(s: SimState): SimState {
  const out = setCrewSheltered(s, false);
  if (s.stations.outdoorWork) return out;
  return pushEvent(withStations(out, { outdoorWork: true }), 'info', '👷 The crew went outside to do science work.');
}

// ---------------------------------------------------------------------------
// Comms
// ---------------------------------------------------------------------------

/** Antenna strength right now: power level × share of power it really gets. */
export function antennaLink(s: SimState): number {
  if (s.stations.comms.antenna === 'broken') return 0;
  return s.levels.comms * (s.last?.power.fraction.comms ?? 1);
}

/** Battery energy one message costs with the antenna we have right now. */
export function messageKwh(s: SimState): number {
  return s.stations.comms.antenna === 'backup' ? STATION.BACKUP_MESSAGE_KWH : STATION.MESSAGE_KWH;
}

/** Knock the dish off target (simulated micrometeoroid). */
export function breakAntenna(s: SimState, text: string): SimState {
  // firstReplyAt restarts: it now means "first reply heard since the link was lost"
  return pushEvent(withStations(s, { comms: { ...s.stations.comms, antenna: 'broken', repairEndsAt: null, firstReplyAt: null } }), 'danger', text);
}

export function switchToBackupAntenna(s: SimState): Outcome {
  const c = s.stations.comms;
  if (c.antenna !== 'broken') return { ok: false, error: c.antenna === 'backup' ? 'The backup antenna is already on.' : 'The main dish works — no backup needed.' };
  const next = withStations(s, { comms: { ...c, antenna: 'backup' } });
  return { ok: true, sim: pushEvent(next, 'info', '📻 Switched to the small backup antenna. Messages cost more battery.') };
}

export function startAntennaRepair(s: SimState): Outcome {
  const c = s.stations.comms;
  if (c.antenna === 'ok') return { ok: false, error: 'The main dish already works.' };
  if (c.repairEndsAt !== null) return { ok: false, error: 'The repair spacewalk is already happening.' };
  if (radiationActive(s.radiation)) return { ok: false, error: 'Radiation alert! Nobody goes outside until it is over.' };
  if (s.resources.oxygenKg < STATION.REPAIR_OXYGEN_KG + 0.5) return { ok: false, error: 'Not enough oxygen to fill the spacesuits safely.' };
  const res = applyChanges(s.resources, { oxygenKg: -STATION.REPAIR_OXYGEN_KG }).resources;
  const next = withStations({ ...s, resources: res }, { comms: { ...c, repairEndsAt: s.timeHours + STATION.REPAIR_HOURS } });
  return { ok: true, sim: pushEvent(next, 'info', `🧑‍🚀 Two astronauts went out to re-aim the dish (ready in ${STATION.REPAIR_HOURS} hours).`) };
}

export function sendEarthMessage(s: SimState): Outcome {
  if (s.stations.comms.antenna === 'broken') return { ok: false, error: 'The dish is pointing the wrong way. Repair it or use the backup antenna!' };
  if (antennaLink(s) < STATION.MIN_LINK) return { ok: false, error: 'The antenna is too weak. Turn it on first!' };
  const kwh = messageKwh(s);
  if (s.resources.batteryKwh < kwh) return { ok: false, error: 'Not enough battery to send a message.' };
  const res = applyChanges(s.resources, { batteryKwh: -kwh }).resources;
  const next = withStations({ ...s, resources: res }, { comms: { ...s.stations.comms, messagesSent: s.stations.comms.messagesSent + 1 } });
  return { ok: true, sim: pushEvent(next, 'info', '📨 Message sent to Mission Control on Earth.') };
}

/** Called when Earth's reply reaches the Moon. If the antenna is off, it is missed. */
export function receiveEarthReply(s: SimState): { sim: SimState; heard: boolean } {
  const c = s.stations.comms;
  if (antennaLink(s) < STATION.MIN_LINK) {
    const next = withStations(s, { comms: { ...c, repliesMissed: c.repliesMissed + 1 } });
    return { sim: pushEvent(next, 'warning', '📭 Earth replied, but our antenna was off — the message was missed.'), heard: false };
  }
  const next = withStations(s, {
    science: s.stations.science + STATION.EARTH_REPLY_SCIENCE,
    comms: { ...c, repliesReceived: c.repliesReceived + 1, firstReplyAt: c.firstReplyAt ?? s.timeHours },
  });
  return { sim: pushEvent(next, 'success', '📬 Mission Control on Earth replied!'), heard: true };
}

export function doLocalWork(s: SimState): SimState {
  return withStations(s, { science: s.stations.science + STATION.LOCAL_WORK_SCIENCE, comms: { ...s.stations.comms, waitWork: s.stations.comms.waitWork + 1 } });
}

// ---------------------------------------------------------------------------
// Power helpers (several levels at once, always validated)
// ---------------------------------------------------------------------------

/**
 * Apply several power-level changes. Decreases happen first (they free up power),
 * then increases, each checked by validateLevel so we never plan more power than
 * the base can deliver. Returns the systems that could not get everything they asked for.
 */
export function planLevels(s: SimState, wanted: Partial<Record<ConsumerId, number>>): { sim: SimState; limited: ConsumerId[] } {
  let next = s;
  const limited: ConsumerId[] = [];
  const ids = CONSUMERS_BY_PRIORITY.filter((id) => wanted[id] !== undefined && !CONSUMERS[id].locked);
  const set = (id: ConsumerId, v: number) => {
    next = { ...next, levels: { ...next.levels, [id]: clamp01(v) } };
  };
  for (const id of ids) if (wanted[id]! < next.levels[id]) set(id, wanted[id]!);
  for (const id of ids) {
    if (wanted[id]! <= next.levels[id]) continue;
    const v = validateLevel(next, id, wanted[id]!);
    set(id, v.level);
    if (!v.ok) limited.push(id);
  }
  return { sim: next, limited };
}

/** Optional systems, least important first: these are turned down to save power. */
export const EXTRAS: ConsumerId[] = [...CONSUMERS_BY_PRIORITY].reverse().filter((id) => id === 'rover' || id === 'greenhouse' || id === 'comms');

/** Spare solar power left over for charging the battery (can be negative). */
export function spareSolarKw(s: SimState): number {
  return solarOutputKw(s.environment) - totalRequestedKw(s.levels);
}

/**
 * Turn optional systems down (least important first, in 10 % steps) until at
 * least `targetKw` of solar power is spare for charging the battery.
 */
export function freeUpSolar(s: SimState, targetKw: number): { sim: SimState; reached: boolean } {
  let next = s;
  for (const id of EXTRAS) {
    while (spareSolarKw(next) < targetKw - 1e-9 && next.levels[id] > 1e-9) {
      next = { ...next, levels: { ...next.levels, [id]: Math.max(0, Math.round((next.levels[id] - 0.1) * 10) / 10) } };
    }
  }
  return { sim: next, reached: spareSolarKw(next) >= targetKw - 1e-9 };
}

/**
 * How far along the base → crater line the rover is (0 = base, 1 = crater rim).
 * Used by the 3D rover and the story-card illustration.
 */
export function roverProgress(s: SimState): number {
  const t = s.stations.rover.trip;
  if (!t) return 0;
  const half = ROVER_ROUTES[t.route].hours / 2;
  const turnAt = t.turnedBack ? (t.startedAt + t.endsAt) / 2 : t.startedAt + half;
  const now = Math.min(s.timeHours, t.endsAt);
  const p = now <= turnAt ? (now - t.startedAt) / half : ((turnAt - t.startedAt) / half) * ((t.endsAt - now) / Math.max(1e-6, t.endsAt - turnAt));
  return Math.max(0, Math.min(1, p));
}

// ---------------------------------------------------------------------------
// Dust clouds & solar panel protection (SIMULATED scenario, e.g. a lander's rocket exhaust)
// ---------------------------------------------------------------------------

export type DustPhase = { phase: 'incoming' | 'blowing'; event: DustEvent; inHours: number } | null;

/** The dust cloud that is blowing now, or the next one coming. */
export function dustPhase(s: SimState): DustPhase {
  const t = s.timeHours;
  let next: DustEvent | null = null;
  for (const e of s.stations.dust.events) {
    if (t >= e.arrivesAt && t < e.endsAt) return { phase: 'blowing', event: e, inHours: 0 };
    if (e.arrivesAt > t && (!next || e.arrivesAt < next.arrivesAt)) next = e;
  }
  return next ? { phase: 'incoming', event: next, inHours: next.arrivesAt - t } : null;
}

export function panelsStowed(s: SimState): boolean {
  return !!s.environment.panelsStowed;
}

function stepDust(state: SimState, t0: number, t1: number): SimState {
  let s = state;
  const d = s.stations.dust;
  if (!d.events.length && !d.stowedHours && !panelsStowed(s)) return s;
  const stowed = panelsStowed(s);
  let blowing = 0;
  let damage = 0;
  for (const e of d.events) {
    const overlap = Math.min(t1, e.endsAt) - Math.max(t0, e.arrivesAt);
    if (overlap > 0) {
      blowing = Math.max(blowing, overlap);
      if (!stowed) damage += e.damagePerHour * overlap;
    }
    if (t0 < e.arrivesAt && t1 >= e.arrivesAt) {
      s = pushEvent(s, stowed ? 'info' : 'danger', stowed ? `🌪️ ${e.label}: dust is flying — the folded panels are safe!` : `🌪️ ${e.label}: dust is hitting the open solar panels!`);
    }
    if (t0 < e.endsAt && t1 >= e.endsAt) {
      s = pushEvent(s, 'success', '🌤️ The dust has settled. It is safe to unfold the solar panels.');
    }
  }
  s = withStations(s, {
    dust: {
      ...d,
      stowedHours: d.stowedHours + (stowed ? t1 - t0 : 0),
      exposedHours: d.exposedHours + (stowed ? 0 : blowing),
      protectedHours: d.protectedHours + (stowed ? blowing : 0),
    },
  });
  if (damage > 0) {
    const pc = Math.max(SIM.PANEL_MIN_CONDITION, s.environment.panelCondition - damage);
    s = { ...s, environment: { ...s.environment, panelCondition: Math.min(s.environment.panelCondition, pc) } };
  }
  return s;
}

/** Fold the solar panels face-down: safe from dust, but they make much less electricity. */
export function stowPanels(s: SimState): Outcome {
  if (panelsStowed(s)) return { ok: false, error: 'The panels are already folded away.' };
  return { ok: true, sim: pushEvent({ ...s, environment: { ...s.environment, panelsStowed: true } }, 'info', '🛡️ Solar panels folded face-down. They are safe, but make much less power.') };
}

export function unfoldPanels(s: SimState): Outcome {
  if (!panelsStowed(s)) return { ok: false, error: 'The panels are already open.' };
  return { ok: true, sim: pushEvent({ ...s, environment: { ...s.environment, panelsStowed: false } }, 'info', '☀️ Solar panels unfolded — full sunshine power again.') };
}
