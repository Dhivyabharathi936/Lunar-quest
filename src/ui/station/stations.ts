import type { FacilityId } from '../../data/facilities';
import { CONSUMERS, SIM } from '../../sim/constants';
import { computeIndicators } from '../../sim/indicators';
import { solarOutputKw } from '../../sim/PowerAllocationEngine';
import { planFromEvent, radiationActive, scheduleAlert } from '../../sim/RadiationEventEngine';
import { CAPACITY } from '../../sim/ResourceEngine';
import { setGreenhouseSetting, stepSimulation } from '../../sim/simulation';
import {
  EARTH_MOON,
  EXTRAS,
  ROVER_ROUTES,
  STATION,
  antennaLink,
  doLocalWork,
  messageKwh,
  startAntennaRepair,
  switchToBackupAntenna,
  dustPhase,
  freeUpSolar,
  panelsStowed,
  stowPanels,
  unfoldPanels,
  moveCrewInside,
  planLevels,
  rescueRover,
  returnRover,
  sendEarthMessage,
  spareSolarKw,
  startOutdoorWork,
  startRoverTrip,
  type Outcome,
} from '../../sim/StationEngine';
import type { ConsumerId, ResourceKey, RoverRoute, SimState } from '../../sim/types';
import type { SpaceWeatherEvent } from '../../nasa/types';

/**
 * Kid-friendly station definitions: short intro, meters, one objective and
 * 2–3 big choices per building. Every choice calls a real simulation function
 * and returns a one- or two-sentence explanation of what happened.
 */

// ---------------------------------------------------------------------------
// Snapshot: what is happening RIGHT NOW (one tiny simulation step ahead)
// ---------------------------------------------------------------------------

export interface Snapshot {
  /** net change per simulated hour */
  net: Record<ResourceKey, number>;
  growth: number;
  /** what holds the plants back, and each need from 0..1 */
  limiting: 'light' | 'water' | 'nutrients' | 'none';
  needs: { light: number; water: number; nutrients: number };
  solarKw: number;
  /** electricity the base asks for right now */
  useKw: number;
  shortageKw: number;
  link: number;
  crewSafety: number;
}

export function snapshot(s: SimState): Snapshot {
  const n = stepSimulation(s, 1 / 60);
  const last = n.last!;
  const net = {} as Record<ResourceKey, number>;
  for (const k of Object.keys(CAPACITY) as ResourceKey[]) net[k] = last.rates[k].reduce((a, l) => a + l.perHour, 0);
  return {
    net,
    growth: last.greenhouse.growthFactor,
    limiting: last.greenhouse.limiting,
    needs: { light: last.greenhouse.lightFactor, water: last.greenhouse.waterFactor, nutrients: last.greenhouse.nutrientFactor },
    solarKw: last.power.solarKw,
    useKw: last.power.totalDemandKw,
    shortageKw: last.power.shortageKw,
    link: s.levels.comms * last.power.fraction.comms,
    crewSafety: computeIndicators(n).crewSafety.value,
  };
}

// ---------------------------------------------------------------------------
// Meters
// ---------------------------------------------------------------------------

export type MeterKey = ResourceKey | 'crewSafety' | 'science' | 'growth' | 'solar' | 'antenna';

export interface MeterView {
  icon: string;
  name: string;
  /** 0..100 bar fill */
  pct: number;
  /** text on the right, e.g. "75%" or "24 pts" */
  value: string;
  color: string;
  trend: 'up' | 'down' | 'flat';
  /** number used to judge if a choice made this meter better or worse */
  score: number;
}

const RES_META: Record<ResourceKey, { icon: string; name: string; color: string }> = {
  oxygenKg: { icon: '🫁', name: 'Oxygen', color: '#38e1ff' },
  waterL: { icon: '💧', name: 'Water', color: '#4aa8ff' },
  foodMeals: { icon: '🥫', name: 'Food', color: '#ffb02e' },
  nutrientsKg: { icon: '🧪', name: 'Plant food', color: '#b18cff' },
  batteryKwh: { icon: '🔋', name: 'Battery', color: '#5cf28a' },
  roverBatteryKwh: { icon: '🚙', name: 'Rover battery', color: '#ff5d8f' },
};

const trendOf = (v: number, eps: number): MeterView['trend'] => (v > eps ? 'up' : v < -eps ? 'down' : 'flat');

export function meterView(k: MeterKey, s: SimState, snap: Snapshot): MeterView {
  if (k in RES_META) {
    const rk = k as ResourceKey;
    const pct = (s.resources[rk] / CAPACITY[rk]) * 100;
    const net = snap.net[rk];
    // a full tank that "would" go up is shown as flat
    const full = pct >= 99.9 && net > 0;
    return { ...RES_META[rk], pct, value: `${Math.round(pct)}%`, trend: full ? 'flat' : trendOf(net, CAPACITY[rk] * 0.0005), score: net };
  }
  switch (k) {
    case 'crewSafety':
      return { icon: '🛡️', name: 'Crew safety', color: '#5cf28a', pct: snap.crewSafety, value: `${snap.crewSafety}%`, trend: 'flat', score: snap.crewSafety };
    case 'science': {
      const pts = s.stations.science;
      return { icon: '🔬', name: 'Science', color: '#c084fc', pct: Math.min(100, pts), value: `${Math.floor(pts)} pts`, trend: s.stations.outdoorWork && !s.radiation.crewSheltered ? 'up' : 'flat', score: pts };
    }
    case 'growth':
      return { icon: '🌱', name: 'Growth', color: '#5cf28a', pct: snap.growth * 100, value: `${Math.round(snap.growth * 100)}%`, trend: 'flat', score: snap.growth };
    case 'solar': {
      const kw = solarOutputKw(s.environment);
      return { icon: '☀️', name: 'Solar power', color: '#ffd23f', pct: (kw / SIM.SOLAR_CAPACITY_KW) * 100, value: `${kw.toFixed(1)} kW`, trend: 'flat', score: kw };
    }
    case 'antenna':
      return { icon: '📶', name: 'Signal', color: '#b18cff', pct: snap.link * 100, value: snap.link >= STATION.MIN_LINK ? `${Math.round(snap.link * 100)}%` : 'OFF', trend: 'flat', score: snap.link };
  }
  throw new Error(`unknown meter ${k}`);
}

// ---------------------------------------------------------------------------
// Station definitions
// ---------------------------------------------------------------------------

export interface ChoiceContext {
  allowsDrills: boolean;
  /** a NASA space-weather event that can start a practice drill */
  drillEvent: SpaceWeatherEvent | null;
  /** a message to Earth is on its way */
  commsBusy: boolean;
  /** local work was already done while waiting for this message */
  localWorkDone: boolean;
}

export type Tone = 'good' | 'warn' | 'bad';

export interface ChoiceResult {
  sim: SimState;
  text: string;
  tone: Tone;
  /** starts the Earth–Moon message timer (comms) */
  startsMessage?: boolean;
  /** marks local work done for the current message (comms) */
  localWork?: boolean;
}

export interface StationChoice {
  id: string;
  icon: string;
  label: (s: SimState) => string;
  /** resource cost, shown on the button */
  cost: (s: SimState) => string;
  /** short "what will happen" line */
  effect: (s: SimState) => string;
  /** null = can be chosen; otherwise the reason it cannot */
  blocked: (s: SimState, ctx: ChoiceContext) => string | null;
  /** hide the choice in situations where it makes no sense */
  visible?: (s: SimState, ctx: ChoiceContext) => boolean;
  /** warning shown on the button (the child may still choose it and learn) */
  warning?: (s: SimState) => string | null;
  run: (s: SimState, ctx: ChoiceContext) => ChoiceResult;
  /** meters that show the consequence */
  watch: MeterKey[];
}

export interface Objective {
  text: string;
  done: boolean;
  /** 0..1 */
  progress?: number;
}

export interface StationDef {
  intro: string;
  meters: MeterKey[];
  objective: (s: SimState, snap: Snapshot) => Objective;
  choices: StationChoice[];
}

const kw = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} kW`;
const step = (v: number, d: number) => Math.min(1, Math.max(0, Math.round((v + d) * 10) / 10));
const fail = (s: SimState, text: string): ChoiceResult => ({ sim: s, text, tone: 'bad' });
const fromOutcome = (s: SimState, o: Outcome, ok: (n: SimState) => Omit<ChoiceResult, 'sim'>): ChoiceResult =>
  o.ok ? { sim: o.sim, ...ok(o.sim) } : fail(s, o.error);

const NOT_ENOUGH_POWER = 'Not enough power for that! Turn something else down first — try the Power Station.';

function levelChange(s: SimState, id: ConsumerId, d: number) {
  const before = s.levels[id];
  const out = planLevels(s, { [id]: step(before, d) });
  return { ...out, changed: Math.abs(out.sim.levels[id] - before) > 1e-9, deltaKw: CONSUMERS[id].maxKw * (out.sim.levels[id] - before) };
}

/** kW change if every listed system went to the given level. */
function kwFor(s: SimState, wanted: Partial<Record<ConsumerId, number>>) {
  return (Object.keys(wanted) as ConsumerId[]).reduce((a, id) => a + CONSUMERS[id].maxKw * (wanted[id]! - s.levels[id]), 0);
}

// ---------------- Habitat ----------------

const habitat: StationDef = {
  intro: 'This is the crew’s home. It makes the air they breathe and cleans their water.',
  meters: ['oxygenKg', 'waterL', 'batteryKwh', 'crewSafety'],
  objective: (_s, snap) => ({
    text: 'Keep the oxygen tank filling up ▲ without running out of power.',
    done: snap.net.oxygenKg > 0.001 && snap.shortageKw < 0.01,
  }),
  choices: [
    {
      id: 'more-oxygen',
      icon: '🫁',
      label: () => 'Make more oxygen',
      cost: (s) => `⚡ ${kw(CONSUMERS.oxygen.maxKw * (step(s.levels.oxygen, 0.2) - s.levels.oxygen))}`,
      effect: () => 'More air to breathe, but uses more electricity.',
      blocked: (s) => (s.levels.oxygen >= 1 ? 'The oxygen maker is already at full power!' : null),
      watch: ['oxygenKg', 'batteryKwh'],
      run: (s) => {
        const out = levelChange(s, 'oxygen', 0.2);
        if (!out.changed) return fail(s, NOT_ENOUGH_POWER);
        const a = snapshot(out.sim);
        if (a.net.oxygenKg <= 0.001) return { sim: out.sim, text: 'Oxygen is better, but the tank is still emptying. Try making even more!', tone: 'warn' };
        const bat = a.net.batteryKwh < -0.01 ? 'but the battery is using more power.' : 'and there is still spare power for the battery.';
        return { sim: out.sim, text: `Great! Your oxygen supply is improving, ${bat}`, tone: 'good' };
      },
    },
    {
      id: 'save-power',
      icon: '🔌',
      label: () => 'Save electricity',
      cost: (s) => `⚡ ${kw(-CONSUMERS.oxygen.maxKw * (s.levels.oxygen - step(s.levels.oxygen, -0.2)))}`,
      effect: () => 'The battery lasts longer, but less oxygen is made.',
      blocked: (s) => (s.levels.oxygen <= 0 ? 'The oxygen maker is already off!' : null),
      watch: ['oxygenKg', 'batteryKwh'],
      run: (s) => {
        const out = levelChange(s, 'oxygen', -0.2);
        const a = snapshot(out.sim);
        if (a.net.oxygenKg < -0.001)
          return { sim: out.sim, text: 'You saved electricity, but now the crew breathes more oxygen than is made! Watch the oxygen meter.', tone: 'warn' };
        return { sim: out.sim, text: 'Smart! You saved electricity and the oxygen tank is still filling up.', tone: 'good' };
      },
    },
    {
      id: 'water',
      icon: '💧',
      label: (s) => (s.levels.water >= 0.5 ? 'Pause water cleaning' : 'Clean and reuse water'),
      cost: (s) => (s.levels.water >= 0.5 ? `⚡ ${kw(-CONSUMERS.water.maxKw * s.levels.water)}` : `⚡ ${kw(CONSUMERS.water.maxKw * (1 - s.levels.water))}`),
      effect: (s) => (s.levels.water >= 0.5 ? 'Saves power, but the water tank empties faster.' : 'Used water is cleaned again, but it needs electricity.'),
      blocked: () => null,
      watch: ['waterL', 'batteryKwh'],
      run: (s) => {
        const on = s.levels.water < 0.5;
        const out = planLevels(s, { water: on ? 1 : 0 });
        if (on && out.sim.levels.water <= s.levels.water) return fail(s, NOT_ENOUGH_POWER);
        return on
          ? { sim: out.sim, text: 'The water recycler is on! Used water is cleaned again, but it uses more electricity.', tone: 'good' }
          : { sim: out.sim, text: 'You saved electricity, but the crew’s water is not being cleaned. The water tank will empty faster.', tone: 'warn' };
      },
    },
  ],
};

// ---------------- Power station ----------------

const CHARGE_TARGET_KW = 1.5;

const power: StationDef = {
  intro: 'Solar panels turn sunlight into electricity. The battery saves extra power for later.',
  meters: ['batteryKwh', 'solar', 'oxygenKg'],
  objective: (s, snap) => {
    const dust = dustPhase(s);
    if (dust?.phase === 'blowing') return { text: 'Keep the panels folded until the dust settles.', done: panelsStowed(s) };
    if (dust && dust.inHours <= 2) return { text: 'Fold the panels before the dust arrives.', done: panelsStowed(s) };
    if (panelsStowed(s)) return { text: 'Unfold the panels to catch the sunshine.', done: false };
    return {
      text: 'Keep the battery charging ▲ (or full).',
      done: snap.net.batteryKwh > 0.01 || s.resources.batteryKwh >= SIM.BATTERY_CAPACITY_KWH - 0.05,
    };
  },
  choices: [
    {
      id: 'protect',
      icon: '🛡️',
      label: () => 'Fold the panels away',
      cost: (s) => `☀️ ${solarOutputKw(s.environment).toFixed(1)} → ${solarOutputKw({ ...s.environment, panelsStowed: true }).toFixed(1)} kW`,
      effect: () => 'Safe from the dust, but the panels make very little power while folded.',
      visible: (s) => !panelsStowed(s) && !!dustPhase(s),
      blocked: () => null,
      warning: (s) => {
        const d = dustPhase(s);
        return d?.phase === 'incoming' && d.inHours > 2 ? '⚠ The dust is still far away — folding now wastes sunshine.' : null;
      },
      watch: ['solar', 'batteryKwh'],
      run: (s) =>
        fromOutcome(s, stowPanels(s), () => ({
          text: dustPhase(s)?.phase === 'blowing' ? 'Panels folded! No more dust can hit them. Now the battery runs the base.' : 'Panels folded and safe! But the base now runs mostly on its battery.',
          tone: 'good',
        })),
    },
    {
      id: 'unfold',
      icon: '☀️',
      label: () => 'Unfold the panels',
      cost: (s) => `☀️ ${solarOutputKw(s.environment).toFixed(1)} → ${solarOutputKw({ ...s.environment, panelsStowed: false }).toFixed(1)} kW`,
      effect: () => 'Full sunshine power again — but open panels can be hit by dust.',
      visible: (s) => panelsStowed(s),
      blocked: () => null,
      warning: (s) => (dustPhase(s)?.phase === 'blowing' ? '⚠ Dust is still flying!' : null),
      watch: ['solar', 'batteryKwh'],
      run: (s) =>
        fromOutcome(s, unfoldPanels(s), () =>
          dustPhase(s)?.phase === 'blowing'
            ? { text: 'The panels are open, but dust is still flying — it is coating them!', tone: 'warn' }
            : { text: 'The panels are open and soaking up sunshine again!', tone: 'good' },
        ),
    },
    {
      id: 'charge',
      icon: '🔋',
      label: () => 'Charge the battery',
      cost: (s) => {
        const out = freeUpSolar(s, CHARGE_TARGET_KW).sim;
        const lowered = EXTRAS.filter((id) => out.levels[id] < s.levels[id]).map((id) => CONSUMERS[id].icon);
        return lowered.length ? `Turns down ${lowered.join(' ')}` : 'Free';
      },
      effect: () => 'Fills the battery, but some extras get less power.',
      visible: (s) => !panelsStowed(s) && !dustPhase(s),
      blocked: (s) => {
        if (solarOutputKw(s.environment) < 0.1) return 'No sunlight right now — the battery cannot charge.';
        if (spareSolarKw(s) >= CHARGE_TARGET_KW) return 'The battery is already charging well!';
        return null;
      },
      watch: ['batteryKwh'],
      run: (s) => {
        const out = freeUpSolar(s, CHARGE_TARGET_KW);
        const lowered = EXTRAS.filter((id) => out.sim.levels[id] < s.levels[id]).map((id) => `${CONSUMERS[id].icon} ${CONSUMERS[id].name.toLowerCase()}`);
        if (!lowered.length) return fail(s, 'There are no extras left to turn down.');
        if (!out.reached)
          return { sim: out.sim, text: `You turned down the ${lowered.join(' and ')}, but there is still not enough sunlight to charge the battery much.`, tone: 'warn' };
        return { sim: out.sim, text: `The battery is charging now! But the ${lowered.join(' and ')} got less power.`, tone: 'good' };
      },
    },
    {
      id: 'extras-off',
      icon: '💤',
      label: () => 'Switch off extras',
      cost: (s) => `⚡ ${kw(kwFor(s, { comms: 0, rover: 0 }))}`,
      effect: () => 'More power for important things, but no calls to Earth and no rover charging.',
      blocked: (s) => (s.levels.comms <= 0 && s.levels.rover <= 0 ? 'The extras are already off!' : null),
      watch: ['batteryKwh'],
      run: (s) => {
        const out = planLevels(s, { comms: 0, rover: 0 });
        return { sim: out.sim, text: 'You saved power for the important systems, but the antenna and rover charger are off now.', tone: 'good' };
      },
    },
    {
      id: 'life-first',
      icon: '⭐',
      label: () => 'Full power to air & water',
      cost: (s) => `⚡ ${kw(kwFor(s, { oxygen: 1, water: 1 }))}`,
      effect: () => 'The crew is safest, but extras may be turned down.',
      blocked: (s) => (s.levels.oxygen >= 1 && s.levels.water >= 1 ? 'Air and water already have full power!' : null),
      watch: ['oxygenKg', 'batteryKwh'],
      run: (s) => {
        let out = planLevels(s, { oxygen: 1, water: 1 });
        // not affordable? switch off extras, least important first, until it is
        for (const id of EXTRAS) {
          if (!out.limited.length) break;
          out = planLevels({ ...out.sim, levels: { ...out.sim.levels, [id]: 0 } }, { oxygen: 1, water: 1 });
        }
        const lowered = EXTRAS.filter((id) => out.sim.levels[id] < s.levels[id]).map((id) => CONSUMERS[id].icon);
        if (out.limited.length) return { sim: out.sim, text: 'Air and water got more power, but there is not enough for full power. The battery is too low!', tone: 'warn' };
        return {
          sim: out.sim,
          text: lowered.length
            ? `Air and water have full power now! To make room, ${lowered.join(' ')} were switched off.`
            : 'Air and water have full power now! The battery is working a bit harder.',
          tone: 'good',
        };
      },
    },
  ],
};

// ---------------- Greenhouse ----------------

const greenhouse: StationDef = {
  intro: 'Plants grow food for the crew. They need light, water and plant food — all three!',
  meters: ['growth', 'foodMeals', 'waterL', 'batteryKwh'],
  objective: (_s, snap) => ({ text: 'Make the plants grow at 90% speed or faster.', done: snap.growth >= 0.899, progress: Math.min(1, snap.growth / 0.9) }),
  choices: [
    {
      id: 'more-light',
      icon: '💡',
      label: () => 'More plant light',
      cost: (s) => `⚡ ${kw(CONSUMERS.greenhouse.maxKw * (step(s.levels.greenhouse, 0.2) - s.levels.greenhouse))}`,
      effect: () => 'Plants can grow faster, but the lamps use electricity.',
      blocked: (s) => (s.levels.greenhouse >= 1 ? 'The lights are already at full power!' : null),
      watch: ['growth', 'batteryKwh'],
      run: (s) => {
        const b = snapshot(s);
        const out = levelChange(s, 'greenhouse', 0.2);
        if (!out.changed) return fail(s, NOT_ENOUGH_POWER);
        const a = snapshot(out.sim);
        if (a.growth > b.growth + 0.01) return { sim: out.sim, text: 'Your plants are growing faster, but they need more electricity.', tone: 'good' };
        return { sim: out.sim, text: 'The lights are brighter, but the plants can’t grow faster — they also need more water and plant food. Try “Balance”!', tone: 'warn' };
      },
    },
    {
      id: 'save-water',
      icon: '💧',
      label: () => 'Save water',
      cost: (s) => `💧 −${(SIM.GREENHOUSE_MAX_WATER_L_PER_HOUR * (s.greenhouse.waterLevel - step(s.greenhouse.waterLevel, -0.2))).toFixed(2)} L/h`,
      effect: () => 'Keeps more water for the crew, but plants may grow slower.',
      blocked: (s) => (s.greenhouse.waterLevel <= 0 ? 'The plants get no water already!' : null),
      watch: ['waterL', 'growth'],
      run: (s) => {
        const b = snapshot(s);
        const next = setGreenhouseSetting(s, 'waterLevel', step(s.greenhouse.waterLevel, -0.2));
        const a = snapshot(next);
        if (a.growth < b.growth - 0.01) return { sim: next, text: 'You saved water, but your plants are growing slower now.', tone: 'warn' };
        return { sim: next, text: 'Smart! You saved water and the plants still grow just as fast.', tone: 'good' };
      },
    },
    {
      id: 'balance',
      icon: '⚖️',
      label: () => 'Balance light, water & food',
      cost: () => '💧🧪 matches the light',
      effect: () => 'Plants get exactly what they can use — nothing is wasted.',
      blocked: (s) => {
        const l = s.levels.greenhouse;
        return Math.abs(s.greenhouse.waterLevel - l) < 0.01 && Math.abs(s.greenhouse.nutrientLevel - l) < 0.01 ? 'Already balanced!' : null;
      },
      watch: ['growth', 'waterL'],
      run: (s) => {
        const l = s.levels.greenhouse;
        const b = snapshot(s);
        const next = setGreenhouseSetting(setGreenhouseSetting(s, 'waterLevel', l), 'nutrientLevel', l);
        const a = snapshot(next);
        if (l <= 0) return { sim: next, text: 'Balanced — but the lights are off, so nothing grows. Plants need light to make food!', tone: 'warn' };
        if (a.growth > b.growth + 0.01) return { sim: next, text: `Balanced! Plants now grow at ${Math.round(a.growth * 100)}% speed, but they drink a bit more water.`, tone: 'good' };
        return { sim: next, text: `Balanced! You stopped wasting water and plant food. Plants still grow at ${Math.round(a.growth * 100)}% speed.`, tone: 'good' };
      },
    },
  ],
};

// ---------------- Radiation shelter ----------------

const shelter: StationDef = {
  intro: 'Thick Moon soil covers this shelter. It keeps the crew safe from solar storms.',
  meters: ['crewSafety', 'science'],
  objective: (s) =>
    radiationActive(s.radiation)
      ? { text: 'A storm alert! Get the crew inside the shelter.', done: s.radiation.crewSheltered }
      : { text: 'No storm now: send the crew outside to do science work.', done: s.stations.outdoorWork && !s.radiation.crewSheltered },
  choices: [
    {
      id: 'inside',
      icon: '🛡️',
      label: () => 'Move crew inside',
      cost: () => 'Free',
      effect: () => 'The crew is safe, but outdoor work stops.',
      blocked: (s) => (s.radiation.crewSheltered ? 'The crew is already inside!' : null),
      watch: ['crewSafety', 'science'],
      run: (s) => {
        const next = moveCrewInside(s);
        return radiationActive(s.radiation)
          ? { sim: next, text: 'Well done! Your crew is safe inside the shelter, but outdoor work has stopped.', tone: 'good' }
          : { sim: next, text: 'Your crew is safe inside, but there is no storm right now — so no science work is being done.', tone: 'warn' };
      },
    },
    {
      id: 'outdoor',
      icon: '👷',
      label: () => 'Continue outdoor work',
      cost: () => 'Risky in storms',
      effect: () => `Earns ${STATION.OUTDOOR_SCIENCE_PER_HOUR} science points every hour, but the crew is not protected.`,
      blocked: (s) => (s.stations.outdoorWork && !s.radiation.crewSheltered ? 'The crew is already working outside!' : null),
      warning: (s) => (radiationActive(s.radiation) ? '⚠ Storm alert!' : null),
      watch: ['crewSafety', 'science'],
      run: (s) => {
        const next = startOutdoorWork(s);
        if (s.radiation.phase === 'storm') return { sim: next, text: 'Science work goes on, but the crew is in danger! Crew safety is dropping.', tone: 'bad' };
        if (s.radiation.phase === 'incoming') return { sim: next, text: 'Careful! A storm is coming soon. The crew is earning science, but should go inside before it hits.', tone: 'warn' };
        return { sim: next, text: 'Great! The crew is doing science outside. Watch out for storm alerts!', tone: 'good' };
      },
    },
    {
      id: 'drill',
      icon: '☢️',
      label: () => 'Practice a storm drill',
      cost: () => 'Free',
      effect: () => 'Starts a pretend storm alert, based on a real NASA event.',
      visible: (s, ctx) => ctx.allowsDrills && !radiationActive(s.radiation),
      blocked: (_s, ctx) => (ctx.drillEvent ? null : 'No NASA space-weather events are loaded yet.'),
      watch: ['crewSafety'],
      run: (s, ctx) => {
        const { plan } = planFromEvent(ctx.drillEvent!);
        if (!plan) return fail(s, 'That NASA event is too small for a drill.');
        return {
          sim: scheduleAlert(s, plan),
          text: `Drill started! A pretend storm arrives in ${plan.leadHours} hours. Move the crew inside before it hits!`,
          tone: 'warn',
        };
      },
    },
  ],
};

// ---------------- Comms ----------------

export const ONE_WAY_S = EARTH_MOON.ONE_WAY_SECONDS;

const comms: StationDef = {
  intro: 'This big dish talks to Mission Control on Earth. Radio messages fly at the speed of light!',
  meters: ['antenna', 'batteryKwh', 'science'],
  objective: (s) => ({ text: 'Send a message to Earth and get a reply.', done: s.stations.comms.repliesReceived > 0 }),
  choices: [
    {
      id: 'send',
      icon: '📨',
      label: () => 'Send a message to Earth',
      cost: (s) => `🔋 −${messageKwh(s)} kWh`,
      effect: (s) => (s.stations.comms.antenna === 'backup' ? 'The backup antenna works, but it uses lots of battery.' : `Radio takes ${ONE_WAY_S.toFixed(1)} s each way — plus a moment for Mission Control to answer.`),
      visible: (s) => s.stations.comms.antenna !== 'broken',
      blocked: (s, ctx) => {
        if (ctx.commsBusy) return 'Waiting for Earth to reply…';
        if (antennaLink(s) < STATION.MIN_LINK) return 'The antenna is off. Turn it on first!';
        return null;
      },
      watch: ['batteryKwh'],
      run: (s) =>
        fromOutcome(s, sendEarthMessage(s), () => ({
          text: `Message sent! It takes ${ONE_WAY_S.toFixed(1)} seconds to reach Earth and ${ONE_WAY_S.toFixed(1)} seconds for the reply to come back.`,
          tone: 'good',
          startsMessage: true,
        })),
    },
    {
      id: 'local-work',
      icon: '🛠️',
      label: () => 'Keep working while you wait',
      cost: () => 'Free',
      effect: () => `Use the waiting time: +${STATION.LOCAL_WORK_SCIENCE} science points.`,
      // only useful while a message is flying, so only shown then
      visible: (s, ctx) => s.stations.comms.antenna !== 'broken' && ctx.commsBusy,
      blocked: (_s, ctx) => (!ctx.commsBusy ? 'Send a message first, then keep busy while you wait.' : ctx.localWorkDone ? 'Already done — the reply is almost here!' : null),
      watch: ['science'],
      run: (s) => ({ sim: doLocalWork(s), text: `Smart! Your crew checked the base while waiting. +${STATION.LOCAL_WORK_SCIENCE} science points.`, tone: 'good', localWork: true }),
    },
    {
      id: 'antenna',
      icon: '📶',
      label: (s) => (s.levels.comms >= STATION.MIN_LINK ? 'Antenna to sleep mode' : 'Turn the antenna on'),
      cost: (s) => (s.levels.comms >= STATION.MIN_LINK ? `⚡ ${kw(-CONSUMERS.comms.maxKw * s.levels.comms)}` : `⚡ ${kw(CONSUMERS.comms.maxKw * (1 - s.levels.comms))}`),
      effect: (s) => (s.levels.comms >= STATION.MIN_LINK ? 'Saves power, but Earth can’t hear us and replies get lost.' : 'We can talk to Earth again, but it uses power.'),
      visible: (s) => s.stations.comms.antenna !== 'broken',
      blocked: () => null,
      watch: ['antenna', 'batteryKwh'],
      run: (s, ctx) => {
        const on = s.levels.comms < STATION.MIN_LINK;
        const out = planLevels(s, { comms: on ? 1 : 0 });
        if (on && out.sim.levels.comms < STATION.MIN_LINK) return fail(s, NOT_ENOUGH_POWER);
        if (on) return { sim: out.sim, text: 'The antenna is on! We can talk to Earth, but it uses a little electricity.', tone: 'good' };
        return {
          sim: out.sim,
          text: ctx.commsBusy ? 'Oh no — you saved power, but Earth’s reply is still on its way and nobody will hear it!' : 'You saved power, but now Earth can’t hear us.',
          tone: 'warn',
        };
      },
    },
    {
      id: 'repair',
      icon: '🧑‍🚀',
      label: () => 'Spacewalk: fix the dish',
      cost: () => `🫁 −${STATION.REPAIR_OXYGEN_KG} kg oxygen · ${STATION.REPAIR_HOURS} h`,
      effect: () => 'The big dish works again and messages are cheap — but it takes time and air.',
      // hidden while a message is flying, to keep at most three cards
      visible: (s, ctx) => s.stations.comms.antenna !== 'ok' && !ctx.commsBusy,
      blocked: (s) => (s.stations.comms.repairEndsAt !== null ? 'The astronauts are already fixing it!' : null),
      watch: ['oxygenKg'],
      run: (s) =>
        fromOutcome(s, startAntennaRepair(s), () => ({
          text: `Two astronauts went outside to fix the dish. It will work again in ${STATION.REPAIR_HOURS} hours — they used some oxygen.`,
          tone: 'warn',
        })),
    },
    {
      id: 'backup',
      icon: '📻',
      label: () => 'Use the backup antenna',
      cost: () => `🔋 ${STATION.BACKUP_MESSAGE_KWH} kWh per message`,
      effect: () => 'Talk to Earth right now — but every message drains the battery.',
      visible: (s) => s.stations.comms.antenna === 'broken',
      blocked: () => null,
      watch: ['antenna'],
      run: (s) =>
        fromOutcome(s, switchToBackupAntenna(s), () => ({
          text: `The small backup antenna is on! Now you can send a message — each one costs ${STATION.BACKUP_MESSAGE_KWH} kWh of battery.`,
          tone: 'good',
        })),
    },
  ],
};

// ---------------- Rover ----------------

const routeChoice = (route: RoverRoute, icon: string, label: string): StationChoice => {
  const r = ROVER_ROUTES[route];
  return {
    id: `trip-${route}`,
    icon,
    label: () => label,
    cost: () => `🚙🔋 −${r.kwh} kWh · ${r.hours} h`,
    effect: () => `Brings back ${r.samples} rock sample${r.samples > 1 ? 's' : ''}${route === 'long' ? ', but needs lots of battery' : ''}.`,
    visible: (s) => !s.stations.rover.trip && !s.stations.rover.stuck,
    blocked: (s) => (radiationActive(s.radiation) ? 'Storm alert! Nobody drives out now.' : s.resources.roverBatteryKwh < 0.5 ? 'The rover battery is empty. Charge it first!' : null),
    warning: (s) => (s.resources.roverBatteryKwh < r.kwh ? '⚠ Rover battery may run out!' : null),
    watch: ['roverBatteryKwh'],
    run: (s) =>
      fromOutcome(s, startRoverTrip(s, route), () =>
        s.resources.roverBatteryKwh < r.kwh
          ? { text: 'The rover is off! But its battery may not last the whole trip… watch the rover battery meter.', tone: 'warn' }
          : { text: `The rover is on its way! It reaches the crater in ${r.hours / 2} hours and needs ${r.hours} hours in total.`, tone: 'good' },
      ),
  };
};

const rover: StationDef = {
  intro: 'The rover drives out to explore craters and bring back rocks. Driving uses its battery.',
  meters: ['roverBatteryKwh', 'batteryKwh', 'science'],
  objective: (s) => ({ text: 'Bring back a rock sample from a crater.', done: s.stations.rover.samples > 0 }),
  choices: [
    routeChoice('short', '🟢', 'Short trip to a small crater'),
    routeChoice('long', '🟠', 'Long trip to the big crater'),
    {
      id: 'charge-rover',
      icon: '🔌',
      label: (s) => (s.levels.rover > 0 ? 'Stop charging the rover' : 'Charge the rover'),
      cost: (s) => (s.levels.rover > 0 ? `⚡ ${kw(-CONSUMERS.rover.maxKw * s.levels.rover)}` : `⚡ ${kw(CONSUMERS.rover.maxKw * (1 - s.levels.rover))}`),
      effect: (s) => (s.levels.rover > 0 ? 'Saves base power, but the rover battery stops filling.' : 'Fills the rover battery, but uses base power.'),
      visible: (s) => !s.stations.rover.trip && !s.stations.rover.stuck,
      blocked: (s) => (s.levels.rover <= 0 && s.resources.roverBatteryKwh >= SIM.ROVER_BATTERY_CAPACITY_KWH - 0.05 ? 'The rover battery is already full!' : null),
      watch: ['roverBatteryKwh', 'batteryKwh'],
      run: (s) => {
        const on = s.levels.rover <= 0;
        const out = planLevels(s, { rover: on ? 1 : 0 });
        if (on && out.sim.levels.rover <= 0) return fail(s, NOT_ENOUGH_POWER);
        return on
          ? { sim: out.sim, text: 'The rover is charging! Its battery fills up, but the base uses more power.', tone: 'good' }
          : { sim: out.sim, text: 'Charging stopped. The base saves power, but the rover battery won’t fill up.', tone: 'warn' };
      },
    },
    {
      id: 'return',
      icon: '↩️',
      label: () => 'Return to base',
      cost: () => 'No rocks this time',
      effect: () => 'Turns the rover around before its battery runs out.',
      visible: (s) => !!s.stations.rover.trip,
      blocked: (s) => (s.stations.rover.trip?.collected ? 'Already driving home with the rocks!' : s.stations.rover.trip?.turnedBack ? 'Already driving home!' : null),
      watch: ['roverBatteryKwh'],
      run: (s) => fromOutcome(s, returnRover(s), () => ({ text: 'The rover is turning around. It will get home safely, but without any rocks this time.', tone: 'warn' })),
    },
    {
      id: 'rescue',
      icon: '🆘',
      label: () => 'Rescue the rover',
      cost: () => `🔋 −${STATION.RESCUE_BATTERY_KWH} kWh · 🫁 −${STATION.RESCUE_OXYGEN_KG} kg`,
      effect: () => 'Astronauts walk out with a spare battery and bring it home.',
      visible: (s) => s.stations.rover.stuck,
      blocked: () => null,
      watch: ['batteryKwh', 'oxygenKg', 'roverBatteryKwh'],
      run: (s) => fromOutcome(s, rescueRover(s), () => ({ text: 'Rescue done! Next time, charge the rover first or pick the shorter route.', tone: 'good' })),
    },
  ],
};

export const STATIONS: Record<FacilityId, StationDef> = { habitat, power, greenhouse, shelter, comms, rover };
