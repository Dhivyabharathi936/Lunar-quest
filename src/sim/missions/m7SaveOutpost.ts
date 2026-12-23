import { ramp, scoreItem } from './ScoringEngine';
import { oxygenBreakEvenLevel, SIM } from '../constants';
import { createInitialState } from '../initialState';
import { planFromEvent, RADIATION, scheduleAlert, type RadiationPlan } from '../RadiationEventEngine';
import { breakAntenna, dustPhase, initialStations, panelsStowed } from '../StationEngine';
import type { SimState } from '../types';
import { pickRadiationSource } from './m5Radiation';
import type { Insight, LiveGoal, MissionDef, MissionRun, ScoreItem } from './types';

/**
 * Mission 7 — Save the Lunar Outpost (final mission)
 *
 * Everything at once, in one connected 30-hour day:
 *   from the start  🫁 the oxygen generator is set too low → the tank slowly empties
 *                   🌱 thirsty plants (harvest = bonus food) · 🔬 science to collect (rover / outdoor work)
 *   + 4 h           🌪️ lander dust (SIMULATED) → fold the panels, then the base lives on its battery
 *   +10 h           📡 a space rock knocks the dish off target (SIMULATED) → repair (oxygen) or backup (battery)
 *   +16 h           ☢️ radiation alert built from a REAL NASA DONKI / archive event → shelter the crew
 *
 * All the systems share the same battery, water and oxygen, so every decision
 * pushes on the others. Real NASA data (the space-weather event) is named and
 * linked; every other event is labelled as a simulated practice scenario.
 */

export const M7 = {
  DURATION_HOURS: 30,
  START_HOUR: 6,
  DUST_AT: 4,
  DUST_HOURS: 2,
  DUST_DAMAGE_PER_HOUR: 0.14,
  DISH_FAULT_AT: 10,
  ALERT_AT: 16,
  OXYGEN_GOAL_PCT: 25,
  PANEL_GOAL: 0.7,
  SCIENCE_GOAL: 90,
  FAIL_EXPOSED_HOURS: 1,
};

const at = (run: MissionRun, h: number) => run.startHours + h;
const exposed = (sim: SimState) => sim.failures.radiationExposedHours;
const o2Pct = (sim: SimState) => (sim.resources.oxygenKg / SIM.O2_CAPACITY_KG) * 100;
const planOf = (run: MissionRun): RadiationPlan | null => (run.source ? planFromEvent(run.source.event).plan : null);
const dishFaulted = (sim: SimState, run: MissionRun) => sim.timeHours >= at(run, M7.DISH_FAULT_AT) - 1e-9;
const contactAfterFault = (sim: SimState, run: MissionRun) =>
  dishFaulted(sim, run) && sim.stations.comms.firstReplyAt !== null && sim.stations.comms.firstReplyAt >= at(run, M7.DISH_FAULT_AT) - 1e-9;
const oxygenOk = (sim: SimState) => sim.levels.oxygen * (sim.last?.power.fraction.oxygen ?? 1) >= oxygenBreakEvenLevel(sim.environment.crew) - 1e-9;
const harvested = (sim: SimState) => sim.greenhouse.harvests > 0;

function createSim(): SimState {
  const t = M7.START_HOUR;
  const base = initialStations();
  return createInitialState({
    timeHours: t,
    resources: { oxygenKg: 4.5, waterL: 95, foodMeals: 30, nutrientsKg: 7, batteryKwh: 30, roverBatteryKwh: 14 },
    levels: { essentials: 1, oxygen: 0.3, water: 1, comms: 1, greenhouse: 0.6, rover: 0.5 },
    environment: { sunlight: 1, panelCondition: 0.95, crew: 4, panelsStowed: false },
    greenhouse: { growth: 0.7, health: 0.75, waterLevel: 0.3, nutrientLevel: 0.6, harvests: 0 },
    stations: {
      ...base,
      outdoorWork: true,
      dust: {
        ...base.dust,
        events: [{ label: 'Supply lander touchdown', arrivesAt: t + M7.DUST_AT, endsAt: t + M7.DUST_AT + M7.DUST_HOURS, damagePerHour: M7.DUST_DAMAGE_PER_HOUR }],
      },
    },
  });
}

/** The challenge the base is facing right now (used by the HUD goals and ASTRA's hints). */
export function currentChallenge(sim: SimState, run: MissionRun): 'oxygen' | 'dust' | 'dish' | 'storm' | 'science' | 'calm' {
  if (sim.radiation.phase !== 'clear' && !sim.radiation.crewSheltered) return 'storm';
  const d = dustPhase(sim);
  if (d && ((d.phase === 'incoming' && d.inHours <= 1.5 && !panelsStowed(sim)) || (d.phase === 'blowing' && !panelsStowed(sim)))) return 'dust';
  if (!d && panelsStowed(sim)) return 'dust';
  if (dishFaulted(sim, run) && !contactAfterFault(sim, run)) return 'dish';
  if (!oxygenOk(sim)) return 'oxygen';
  if (sim.stations.science < M7.SCIENCE_GOAL) return 'science';
  return 'calm';
}

export const m7SaveOutpost: MissionDef = {
  id: 'm7',
  number: 7,
  chapter: 3,
  chapterName: 'Final Commander',
  title: 'Save the Lunar Outpost',
  icon: '🏆',
  tagline: 'Everything at once — keep the whole base alive',
  implemented: true,
  briefing: {
    from: 'Mission Control & ASTRA',
    lines: [
      '🏆 Commander, this is your final test: one long day where everything happens at once.',
      '🫁 The oxygen machine is set too low, 🌱 the plants are thirsty, and the crew is outside collecting science.',
      '🚀 Later today a supply lander will blow dust, 📡 our dish may be hit, and ☢️ NASA’s records hold a real solar event we will practise with.',
      'ASTRA says: everything shares the same battery, water and oxygen. Fix one thing, and watch what happens to the others! (Dust and dish events are simulated practice.)',
    ],
  },
  objective: 'Keep the crew alive and safe for 30 hours while handling every emergency.',
  conditions: [
    { icon: '🫁', text: 'Oxygen 38% — generator set too low (tank emptying)' },
    { icon: '🔋', text: 'Battery 75% · panels 95% clean' },
    { icon: '🥫', text: 'Food: 30 meals · plants thirsty, 70% grown' },
    { icon: '👷', text: 'Crew outside doing science · rover parked, 14 kWh' },
    { icon: '📅', text: `Dust at +${M7.DUST_AT} h · dish trouble at +${M7.DISH_FAULT_AT} h · solar alert at +${M7.ALERT_AT} h` },
  ],
  goals: [
    { text: 'Crew inside during the whole storm', points: 20 },
    { text: `Oxygen never below ${M7.OXYGEN_GOAL_PCT}%`, points: 15 },
    { text: `Panels at least ${M7.PANEL_GOAL * 100}% clean`, points: 15 },
    { text: 'Talk to Earth again after the dish fault', points: 15 },
    { text: `Collect ${M7.SCIENCE_GOAL}+ science points`, points: 15 },
    { text: 'The battery never runs empty', points: 10 },
    { text: 'Bonus: harvest the greenhouse', points: 10 },
  ],
  durationHours: M7.DURATION_HOURS,
  createInitialSim: createSim,
  pickSource: pickRadiationSource,
  openingEvents: [
    { kind: 'warning', text: '🫁 The oxygen generator is set too low — the crew breathes more than it makes!' },
    { kind: 'info', text: '🚀 A supply lander arrives in 4 hours (simulated dust event).' },
  ],

  onStep: (sim, run) => {
    let s = sim;
    const fault = at(run, M7.DISH_FAULT_AT);
    if (s.timeHours >= fault && s.timeHours < fault + 0.5 && s.stations.comms.antenna === 'ok' && s.stations.comms.repairEndsAt === null && !s.events.some((e) => e.text.startsWith('☄️')))
      s = breakAntenna(s, '☄️ A tiny space rock knocked the dish off target — no signal from Earth! (simulated)');
    const alert = at(run, M7.ALERT_AT);
    if (s.radiation.phase === 'clear' && s.timeHours >= alert && s.timeHours < alert + 0.5) {
      const plan = planOf(run) ?? { level: 'warning' as const, ...RADIATION.WARNING, sourceLabel: run.source?.label ?? 'NASA space-weather record' };
      s = scheduleAlert(s, plan);
    }
    return s;
  },

  liveGoals: (sim, run): LiveGoal[] => {
    const d = dustPhase(sim);
    const dustDone = !d && !panelsStowed(sim);
    const stormStarted = sim.timeHours >= at(run, M7.ALERT_AT) - 1e-9;
    const stormOver = stormStarted && sim.radiation.phase === 'clear';
    return [
      { text: oxygenOk(sim) ? `🫁 Oxygen ${Math.round(o2Pct(sim))}% — machine makes enough ✓` : `🫁 Oxygen ${Math.round(o2Pct(sim))}% and falling — Habitat 🏠`, done: oxygenOk(sim), primary: true, progress: Math.min(1, o2Pct(sim) / 50) },
      {
        text: dustDone ? `🌪️ Dust passed — panels ${Math.round(sim.environment.panelCondition * 100)}% clean` : d?.phase === 'blowing' ? (panelsStowed(sim) ? '🌪️ Dust! Panels folded ✓' : '🌪️ Dust hitting the panels — fold them!') : d ? `🌪️ Dust in ${d.inHours.toFixed(1)} h — fold the panels in time (Power ⚡)` : '🌪️ Dust gone — unfold the panels!',
        done: dustDone ? sim.environment.panelCondition >= M7.PANEL_GOAL : panelsStowed(sim),
      },
      {
        text: !dishFaulted(sim, run) ? '📡 Talking to Earth' : contactAfterFault(sim, run) ? '📡 Contact with Earth restored ✓' : '📡 Dish hit! Restore contact (Comms 📡)',
        done: !dishFaulted(sim, run) || contactAfterFault(sim, run),
      },
      {
        text: !stormStarted ? `☢️ Solar alert expected at +${M7.ALERT_AT} h` : stormOver ? (exposed(sim) < 0.01 ? '☢️ Storm over — crew safe ✓' : '☢️ Storm over') : sim.radiation.crewSheltered ? '☢️ Storm — crew safe in the shelter ✓' : '☢️ Alert! Crew to the Shelter 🛡️',
        done: exposed(sim) < 0.01 && (!stormStarted || sim.radiation.crewSheltered || stormOver),
      },
      { text: `🔬 Science ${Math.floor(sim.stations.science)} / ${M7.SCIENCE_GOAL}`, done: sim.stations.science >= M7.SCIENCE_GOAL, progress: Math.min(1, sim.stations.science / M7.SCIENCE_GOAL) },
    ];
  },

  evaluate: (sim, run) => {
    if (sim.resources.oxygenKg <= 0) return { status: 'failed', reason: 'The oxygen ran out! The crew had to put on emergency spacesuits.' };
    if (sim.resources.waterL <= 0) return { status: 'failed', reason: 'The water ran out! Mission Control ordered an emergency return.' };
    if (sim.resources.foodMeals <= 0) return { status: 'failed', reason: 'The food ran out! Mission Control sent an emergency supply ship.' };
    if (exposed(sim) >= M7.FAIL_EXPOSED_HOURS)
      return { status: 'failed', reason: 'The crew stayed outside during the simulated radiation storm. Mission Control ordered everyone inside and ended the mission.' };
    if (sim.timeHours - run.startHours >= M7.DURATION_HOURS - 1e-9) return { status: 'success', reason: 'The outpost survived the whole day — oxygen, power, dust, a broken dish and a solar storm. You are a true Lunar Commander!' };
    return { status: 'running' };
  },

  score: (sim, run): ScoreItem[] => {
    const c = sim.stations.comms;
    const contactF = contactAfterFault(sim, run) ? 1 : dishFaulted(sim, run) && c.antenna !== 'broken' ? 0.4 : 0;
    const harvestF = harvested(sim) ? 1 : 0.5 * ramp(sim.greenhouse.growth, 0.7, 1);
    return [
      scoreItem('Crew inside during the whole storm', 20, ramp(exposed(sim), M7.FAIL_EXPOSED_HOURS, 0), { detail: exposed(sim) < 0.01 ? 'no time outside' : `${Math.round(exposed(sim) * 60)} min outside`, tip: 'Move the crew into the Shelter when the solar alert comes.' }),
      scoreItem(`Oxygen never below ${M7.OXYGEN_GOAL_PCT}%`, 15, ramp(run.stats.minOxygenPct, 5, M7.OXYGEN_GOAL_PCT), { detail: `lowest ${Math.round(run.stats.minOxygenPct)}%`, tip: 'Turn the oxygen machine up right at the start.' }),
      scoreItem(`Panels ${M7.PANEL_GOAL * 100}%+ clean`, 15, ramp(sim.environment.panelCondition, 0.4, M7.PANEL_GOAL), { detail: `${Math.round(sim.environment.panelCondition * 100)}% clean`, tip: 'Fold the panels before the lander dust arrives.' }),
      scoreItem('Contact with Earth restored', 15, contactF, { detail: contactAfterFault(sim, run) ? 'Mission Control replied' : c.antenna !== 'broken' ? 'antenna working, no reply yet' : 'no contact', tip: 'After the dish fault, use the backup antenna and send a message.' }),
      scoreItem(`${M7.SCIENCE_GOAL}+ science points`, 15, ramp(sim.stations.science, 0, M7.SCIENCE_GOAL), { detail: `${Math.floor(sim.stations.science)} points`, tip: 'Send the rover out and get the crew back to work after the storm.' }),
      scoreItem('Battery never ran empty', 10, ramp(run.stats.batteryEmptyHours, 2, 0), { detail: `empty for ${run.stats.batteryEmptyHours.toFixed(1)} h`, tip: 'Switch off extras while the panels are folded.' }),
      scoreItem('Greenhouse harvest', 10, harvestF, { detail: harvested(sim) ? 'harvested!' : `${Math.round(sim.greenhouse.growth * 100)}% grown`, tip: 'Water the thirsty plants early so they are ready in time.' }),
    ];
  },

  insights: (sim, run) => {
    const out: Insight[] = [];
    out.push(
      run.stats.minOxygenPct >= M7.OXYGEN_GOAL_PCT
        ? { kind: 'good', text: `Oxygen never fell below ${Math.round(run.stats.minOxygenPct)}% — the crew always had air.` }
        : { kind: 'bad', text: `Oxygen fell to ${Math.round(run.stats.minOxygenPct)}%. Turning the generator up early keeps the tank full.` },
    );
    const d = sim.stations.dust;
    if (d.exposedHours > 0.25) out.push({ kind: 'bad', text: `Lander dust hit the open panels for ${d.exposedHours.toFixed(1)} hours.` });
    else out.push({ kind: 'good', text: 'The panels were folded while the lander dust was flying.' });
    out.push(contactAfterFault(sim, run) ? { kind: 'good', text: 'After the dish was hit, you got back in touch with Earth.' } : { kind: 'bad', text: 'After the dish was hit, Earth never heard from the base again.' });
    out.push(exposed(sim) < 0.01 ? { kind: 'good', text: 'The crew was safe in the shelter for the whole storm.' } : { kind: 'bad', text: `The crew was outside for ${Math.round(exposed(sim) * 60)} minutes of the storm.` });
    if (run.stats.batteryEmptyHours > 0.1) out.push({ kind: 'bad', text: `The battery was empty for ${run.stats.batteryEmptyHours.toFixed(1)} hours — every system had to share too little power.` });
    if (harvested(sim)) out.push({ kind: 'good', text: 'Bonus: the greenhouse gave a harvest of fresh food!' });
    if (run.source) out.push({ kind: 'info', text: `The solar alert was inspired by a real event: ${run.source.label} (source: ${run.source.origin}). The alert, warning time and storm length at our base are game rules.` });
    out.push({ kind: 'info', text: 'The lander dust and the broken dish were simulated practice scenarios. Every number at the base is a simulated value.' });
    return out;
  },

  hint: (sim, run) => {
    switch (currentChallenge(sim, run)) {
      case 'storm':
        return 'Radiation alert! Go to the Radiation Shelter 🛡️ and move the crew inside before the storm hits.';
      case 'dust':
        return dustPhase(sim) ? 'Lander dust is coming! Fold the solar panels at the Power Station ⚡ — folded panels make little power, so turn down extras to keep the important machines running.' : 'The dust is gone. Unfold the panels at the Power Station ⚡ to get sunshine power back.';
      case 'dish':
        return 'The dish was hit! At the Comms Antenna 📡, repair it or use the backup antenna — then send Earth a message.';
      case 'oxygen':
        return 'The crew breathes more oxygen than the machine makes. Turn the oxygen generator up at the Habitat 🏠.';
      case 'science':
        return 'The base is stable. Collect science: send the rover 🚙 to a crater, or keep the crew working outside when it is safe.';
      default:
        return 'Everything is under control. Keep an eye on the countdowns!';
    }
  },

  failureHint: (sim) =>
    exposed(sim) >= M7.FAIL_EXPOSED_HOURS
      ? 'When the solar alert sounds, move the crew into the Radiation Shelter 🛡️ before the countdown ends.'
      : 'Fix the oxygen generator first, then handle each emergency as its countdown gets close. Pause the clock if you need time to think!',

  earthReply: (sim) => {
    if (sim.radiation.phase !== 'clear') return 'Mission Control says: “We see the solar alert too. Keep the crew inside the shelter until it is over!”';
    if (!oxygenOk(sim)) return 'Mission Control says: “Your oxygen tank is falling — turn the generator up!”';
    return 'Mission Control says: “Great to hear you again, Commander! The whole base is counting on you.”';
  },

  science: {
    title: 'How does a Moon base stay alive?',
    paragraphs: [
      'A Moon base is like a tiny planet in a box. Air, water, food and electricity are all connected: the oxygen machine needs water and power, plants need water, light and power, and everything needs the battery when the Sun is blocked.',
      'Real space stations work the same way. On the International Space Station, NASA recycles water and makes oxygen from it, and the crew carefully plans how much power every system may use.',
      'Commanders cannot fix everything at once. They decide what matters most right now — the crew’s safety first — and plan ahead for the next problem.',
      'In this mission, the solar storm alert came from a real event recorded by NASA. The lander dust and the broken dish were practice scenarios, and all base numbers are simulated.',
    ],
    sources: [
      { label: 'NASA — Life Support Systems (ECLSS)', url: 'https://www.nasa.gov/reference/environmental-control-and-life-support-systems-eclss/' },
      { label: 'NASA — Artemis', url: 'https://www.nasa.gov/humans-in-space/artemis/' },
    ],
  },
  quiz: [
    {
      q: 'Why can’t the commander make every system run at full power?',
      options: ['The base only has so much electricity, water and oxygen', 'Machines get bored', 'Mission Control forbids it'],
      correct: 0,
      explain: 'Right! Resources are limited, so every choice is a trade-off — more for one system means less for another.',
    },
    {
      q: 'Which problem should a commander handle first?',
      options: ['Whatever keeps the crew safe right now', 'Collecting the most rocks', 'Whatever is quickest'],
      correct: 0,
      explain: 'Yes! Crew safety always comes first — then the rest of the base.',
    },
  ],
};
