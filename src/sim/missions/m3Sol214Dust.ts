import { ramp, scoreItem } from './ScoringEngine';
import { SIM } from '../constants';
import { createInitialState, formatSimTime } from '../initialState';
import { solarOutputKw } from '../PowerAllocationEngine';
import { dustPhase, initialStations, panelsStowed } from '../StationEngine';
import type { SimState } from '../types';
import type { Insight, MissionDef, ScoreItem } from './types';

/**
 * Mission 3 — Sol 214 Dust Emergency (challenge-inspired, SIMULATED scenario)
 *
 * On the base's 214th day a cargo lander touches down nearby and later lifts off again.
 * Each time, its rocket exhaust blasts Moon dust across the base. Open solar panels get
 * sandblasted and coated (less power for the rest of the mission); folded panels are safe
 * but make only 15 % of their power while folded.
 *
 * The trade-off: protect the panels in time, but not for longer than needed — while they
 * are folded the base lives on its battery, so extras must be turned down.
 *
 * This is NOT a space-weather event: NASA's DONKI database tracks the Sun, not lunar dust.
 */

export const M3 = {
  DURATION_HOURS: 24,
  START_HOUR: 8,
  START_PANELS: 0.95,
  START_BATTERY_KWH: 24,
  /** hours after the start */
  LANDING_AT: 3,
  LIFTOFF_AT: 15,
  DUST_HOURS: 2,
  /** panel cleanliness lost per hour of dust on open panels */
  DAMAGE_PER_HOUR: 0.14,
  PANEL_GOAL: 0.75,
  /** folding the panels much longer than the dust lasts wastes sunshine */
  SPARE_STOWED_HOURS: 3,
  CREW_SAFETY_GOAL: 60,
};

const dustHoursTotal = 2 * M3.DUST_HOURS;
const panelPct = (sim: SimState) => Math.round(sim.environment.panelCondition * 100);
const batteryPct = (sim: SimState) => (sim.resources.batteryKwh / SIM.BATTERY_CAPACITY_KWH) * 100;

function createSim(): SimState {
  const t = M3.START_HOUR;
  const base = initialStations();
  return createInitialState({
    timeHours: t,
    resources: { oxygenKg: 8, waterL: 120, foodMeals: 80, nutrientsKg: 8, batteryKwh: M3.START_BATTERY_KWH, roverBatteryKwh: 12 },
    levels: { essentials: 1, oxygen: 0.8, water: 1, comms: 1, greenhouse: 0.5, rover: 0.5 },
    environment: { sunlight: 1, panelCondition: M3.START_PANELS, crew: 4, panelsStowed: false },
    greenhouse: { growth: 0.4, health: 0.9, waterLevel: 0.8, nutrientLevel: 0.8, harvests: 0 },
    stations: {
      ...base,
      dust: {
        ...base.dust,
        events: [
          { label: 'Cargo lander touchdown', arrivesAt: t + M3.LANDING_AT, endsAt: t + M3.LANDING_AT + M3.DUST_HOURS, damagePerHour: M3.DAMAGE_PER_HOUR },
          { label: 'Cargo lander lift-off', arrivesAt: t + M3.LIFTOFF_AT, endsAt: t + M3.LIFTOFF_AT + M3.DUST_HOURS, damagePerHour: M3.DAMAGE_PER_HOUR },
        ],
      },
    },
  });
}

const wastedStowHours = (sim: SimState) => Math.max(0, sim.stations.dust.stowedHours - dustHoursTotal);

export const m3Sol214Dust: MissionDef = {
  id: 'm3',
  number: 3,
  chapter: 1,
  chapterName: 'Moon Academy',
  title: 'Sol 214 Dust Emergency',
  icon: '🌪️',
  tagline: 'Protect the solar panels from rocket dust',
  implemented: true,
  briefing: {
    from: 'Mission Control & ASTRA',
    lines: [
      '📅 It is Sol 214 — our base’s 214th day on the Moon.',
      '🚀 A cargo lander will land near the base in 3 hours, and take off again later today.',
      'Its rocket exhaust will blast Moon dust across the base. Dust on the solar panels means less power for the whole mission!',
      'ASTRA says: you can fold the panels face-down to protect them. But folded panels make very little electricity, so the base must live on its battery.',
      'Protect the panels in time — and unfold them again when the dust settles. (This is a simulated practice scenario.)',
    ],
  },
  objective: `Keep the solar panels at least ${M3.PANEL_GOAL * 100}% clean through both dust clouds.`,
  conditions: [
    { icon: '☀️', text: 'Solar panels: 95% clean, 11.4 kW in full sunlight' },
    { icon: '🔋', text: 'Battery: 60%' },
    { icon: '🚀', text: 'Lander touchdown in 3 h, lift-off in 15 h (2 h of dust each)' },
    { icon: '🛡️', text: 'Folded panels make only 15% of their power' },
  ],
  goals: [
    { text: `Panels at least ${M3.PANEL_GOAL * 100}% clean at the end`, points: 40 },
    { text: 'The battery never runs empty', points: 20 },
    { text: 'Don’t waste sunshine: unfold the panels soon after the dust settles', points: 15 },
    { text: `Keep the crew safe (Crew Safety never below ${M3.CREW_SAFETY_GOAL}%)`, points: 15 },
    { text: 'Bonus: plants healthy (70%+)', points: 10 },
  ],
  durationHours: M3.DURATION_HOURS,
  createInitialSim: createSim,
  openingEvents: [
    { kind: 'warning', text: '🚀 Cargo lander arriving in 3 hours — its exhaust will blow Moon dust across the base!' },
    { kind: 'info', text: 'Simulated scenario: rocket-exhaust dust (not a space-weather alert).' },
  ],

  liveGoals: (sim, run) => {
    const d = dustPhase(sim);
    const stowed = panelsStowed(sim);
    const ready = d?.phase === 'blowing' ? stowed : d ? d.inHours > 1 || stowed : !stowed;
    return [
      {
        text: d ? (d.phase === 'blowing' ? (stowed ? '🛡️ Panels folded — dust blowing' : '🌪️ Dust is hitting the panels — fold them!') : `Dust in ${d.inHours.toFixed(1)} h — ${stowed ? 'panels folded ✓' : 'fold the panels (Power ⚡)'}`) : stowed ? 'Dust is gone — unfold the panels!' : 'All dust has settled',
        done: ready,
      },
      { text: `Panels ${panelPct(sim)}% clean (goal ${M3.PANEL_GOAL * 100}%)`, done: sim.environment.panelCondition >= M3.PANEL_GOAL, primary: true, progress: Math.min(1, sim.environment.panelCondition / M3.PANEL_GOAL) },
      { text: `Battery ${Math.round(batteryPct(sim))}% — never empty`, done: run.stats.batteryEmptyHours < 0.1 && sim.resources.batteryKwh > 0.05 },
      { text: `Crew Safety above ${M3.CREW_SAFETY_GOAL}%`, done: run.stats.minCrewSafety >= M3.CREW_SAFETY_GOAL },
    ];
  },

  evaluate: (sim, run) => {
    if (sim.resources.oxygenKg <= 0) return { status: 'failed', reason: 'The oxygen ran out! The crew had to put on emergency spacesuits.' };
    if (sim.timeHours - run.startHours >= M3.DURATION_HOURS - 1e-9) {
      const ok = sim.environment.panelCondition >= M3.PANEL_GOAL;
      return ok
        ? { status: 'success', reason: `The lander is gone and the panels are still ${panelPct(sim)}% clean. Great dust defence!` }
        : { status: 'failed', reason: `Rocket dust coated the panels: they are only ${panelPct(sim)}% clean (goal ${M3.PANEL_GOAL * 100}%).` };
    }
    return { status: 'running' };
  },

  score: (sim, run): ScoreItem[] => {
    const wasted = wastedStowHours(sim);
    const safety = run.stats.minCrewSafety;
    return [
      scoreItem(`Panels ${M3.PANEL_GOAL * 100}%+ clean`, 40, ramp(sim.environment.panelCondition, 0.45, M3.PANEL_GOAL), { detail: `${panelPct(sim)}% clean`, tip: 'Fold the panels before each dust cloud arrives.' }),
      scoreItem('Battery never ran empty', 20, ramp(run.stats.batteryEmptyHours, 3, 0), { detail: `empty for ${run.stats.batteryEmptyHours.toFixed(1)} h`, tip: 'While the panels are folded, turn down things you don’t need.' }),
      scoreItem('Didn’t waste sunshine', 15, ramp(wasted, M3.SPARE_STOWED_HOURS + 6, M3.SPARE_STOWED_HOURS), { detail: `folded ${sim.stations.dust.stowedHours.toFixed(1)} h (dust lasted ${dustHoursTotal} h)`, tip: 'Unfold the panels soon after the dust settles.' }),
      scoreItem(`Crew Safety stayed above ${M3.CREW_SAFETY_GOAL}%`, 15, ramp(safety, 20, M3.CREW_SAFETY_GOAL), { detail: `lowest ${Math.round(safety)}%`, tip: 'Keep oxygen and power steady for the crew.' }),
      scoreItem('Plants kept healthy', 10, ramp(sim.greenhouse.health, 0.3, 0.7), { detail: `${Math.round(sim.greenhouse.health * 100)}% health`, tip: 'Give the plants a little light and water.' }),
    ];
  },

  insights: (sim, run) => {
    const d = sim.stations.dust;
    const out: Insight[] = [];
    out.push({ kind: 'info', text: `The panels went from ${Math.round(M3.START_PANELS * 100)}% to ${panelPct(sim)}% clean.` });
    if (d.exposedHours > 0.25)
      out.push({ kind: 'bad', text: `Dust hit the open panels for ${d.exposedHours.toFixed(1)} hours. Each hour made them about ${Math.round(M3.DAMAGE_PER_HOUR * 100)}% dirtier.` });
    if (d.protectedHours > 0.25) out.push({ kind: 'good', text: `The panels were folded safely for ${d.protectedHours.toFixed(1)} of the ${dustHoursTotal} dusty hours.` });
    const wasted = wastedStowHours(sim);
    if (wasted > M3.SPARE_STOWED_HOURS)
      out.push({ kind: 'bad', text: `The panels stayed folded ${wasted.toFixed(1)} hours longer than the dust lasted — that sunshine was lost.` });
    if (run.stats.batteryEmptyHours > 0.1) out.push({ kind: 'bad', text: `The battery was empty for ${run.stats.batteryEmptyHours.toFixed(1)} hours. Turning down extras while the panels are folded saves it.` });
    else out.push({ kind: 'good', text: 'The battery kept the base running while the panels were folded.' });
    out.push({ kind: 'info', text: `Clean panels now make ${solarOutputKw({ ...sim.environment, panelsStowed: false }).toFixed(1)} kW in full sunlight.` });
    const first = run.decisions[0];
    if (first) out.push({ kind: 'info', text: `Your first decision was at ${formatSimTime(first.timeHours)}: ${first.text}.` });
    return out;
  },

  hint: (sim) => {
    const d = dustPhase(sim);
    const stowed = panelsStowed(sim);
    if (d?.phase === 'blowing' && !stowed) return 'Dust is hitting the panels right now! Go to the Power Station ⚡ and fold them away.';
    if (d?.phase === 'incoming' && !stowed && d.inHours <= 1) return 'The dust cloud is almost here! Fold the solar panels at the Power Station ⚡.';
    if (!d && stowed) return 'The dust is gone. Unfold the panels at the Power Station ⚡ to get full sunshine power back!';
    if (stowed && sim.last?.power && sim.last.power.batteryKw < -3) return 'Folded panels make little power. Turn down extras like grow lights or the rover charger to save the battery.';
    if (d?.phase === 'incoming' && !stowed) return `The next dust cloud comes in ${d.inHours.toFixed(1)} hours. Folding too early wastes sunshine — but don’t be late!`;
    return 'Keep an eye on the Power Station ⚡: the panels need protecting only while dust is flying.';
  },

  failureHint: (sim) =>
    sim.stations.dust.exposedHours > 0.5
      ? 'Fold the panels just before each dust cloud arrives (watch the countdown), then unfold them when the dust settles.'
      : 'Keep the panels folded during the whole dust cloud, and turn down extras so the battery lasts.',

  science: {
    title: 'Why is Moon dust a problem?',
    paragraphs: [
      'Moon dust is made of tiny, sharp bits of rock and glass. On Earth, wind and water round off dust grains, but the Moon has no wind or water — so Moon dust stays jagged and clings to everything.',
      'The Moon has almost no air. When a lander’s rocket engine fires close to the ground, its exhaust can blast dust and small stones very fast and very far, because there is no air to slow them down.',
      'Dust on a solar panel blocks sunlight, so the panel makes less electricity. Engineers plan landing sites away from important equipment, and design ways to shield and clean it.',
      'Our Sol 214 dust cloud is a simulated practice scenario. It is not from NASA’s DONKI database — DONKI records events on the Sun, like solar flares, not dust on the Moon.',
    ],
    sources: [
      { label: 'NASA Science — Earth’s Moon', url: 'https://science.nasa.gov/moon/' },
      { label: 'NASA — Artemis', url: 'https://www.nasa.gov/humans-in-space/artemis/' },
    ],
  },
  quiz: [
    {
      q: 'Why did we fold the solar panels face-down?',
      options: ['To make more electricity', 'To protect them from flying rocket dust', 'To hide them from the Sun forever'],
      correct: 1,
      explain: 'Yes! Folded panels are safe from the dust — but they make much less electricity while folded.',
    },
    {
      q: 'Why does rocket dust fly so far on the Moon?',
      options: ['There is almost no air to slow it down', 'The Moon is very windy', 'Moon dust is magnetic'],
      correct: 0,
      explain: 'Right! Without air, the dust keeps flying fast until it hits the ground — or our panels.',
    },
  ],
};
