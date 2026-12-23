import { ramp, scoreItem } from './ScoringEngine';
import { CONSUMERS, oxygenBreakEvenLevel, SIM } from '../constants';
import { createInitialState, formatSimTime } from '../initialState';
import { radiationActive } from '../RadiationEventEngine';
import { applyAmount } from '../ResourceEngine';
import { solarOutputKw } from '../PowerAllocationEngine';
import type { SimState } from '../types';
import { actionUsed } from './MissionEngine';
import type { Insight, MissionDef, MissionRun, ScoreItem } from './types';

/**
 * Mission 2 — Oxygen Emergency
 *
 * Situation: rocket exhaust from a supply landing blasted Moon dust onto the solar panels
 * (only 65 % power) and the oxygen generator shut itself down. Oxygen is at 25 %.
 * Goal: oxygen at 35 % or more after 36 simulated hours, without ever running out.
 *
 * The dilemma: the generator needs power that the greenhouse, rover, radio and battery
 * also want. A spacewalk to clean the panels costs oxygen now but gives power later.
 * Several strategies can succeed; the bonus goals cannot all be had for free.
 */

export const M2 = {
  DURATION_HOURS: 36,
  TARGET_PCT: 35,
  START_O2_KG: 3,
  DUSTY_PANELS: 0.65,
  CLEAN_PANELS: 0.95,
  SPACEWALK_O2_KG: 0.6,
  SPACEWALK_HOURS: 3,
  ROVER_GOAL_KWH: 15,
  BATTERY_GOAL_PCT: 25,
  PLANT_GOAL: 0.7,
  CREW_SAFETY_GOAL: 60,
};

const o2Pct = (sim: SimState) => (sim.resources.oxygenKg / SIM.O2_CAPACITY_KG) * 100;
const batteryPct = (sim: SimState) => (sim.resources.batteryKwh / SIM.BATTERY_CAPACITY_KWH) * 100;
const commsShare = (run: MissionRun) => (run.stats.hours > 0 ? run.stats.commsOnHours / run.stats.hours : 1);
const breakEvenPct = (sim: SimState) => Math.round(oxygenBreakEvenLevel(sim.environment.crew) * 100);

export const m2Oxygen: MissionDef = {
  id: 'm2',
  number: 2,
  chapter: 1,
  chapterName: 'Moon Academy',
  title: 'Oxygen Emergency',
  icon: '🫁',
  tagline: 'Get the air back to safe levels',
  implemented: true,
  briefing: {
    from: 'Mission Control & ASTRA',
    lines: [
      '🚨 Commander, wake up! A supply rocket landed nearby last night.',
      'Its engine blasted Moon dust all over our solar panels — they now make only 65% of their normal power.',
      'Worse: the oxygen generator shut itself down to stay safe. The crew is breathing the oxygen in our tanks, and only 25% is left.',
      'You have 36 hours until the repair team arrives. Bring the oxygen back up to at least 35% — and never let it run out!',
      'ASTRA says: the generator needs a lot of electricity. You will have to decide what else to switch down. There is more than one good plan!',
    ],
  },
  objective: 'Raise oxygen to at least 35% within 36 hours — and never let it run out.',
  conditions: [
    { icon: '🫁', text: 'Oxygen tanks: 25% (3.0 kg)' },
    { icon: '⛔', text: 'Oxygen generator: OFF (safe mode)' },
    { icon: '☀️', text: 'Solar panels: dusty, only 65% power (7.8 kW)' },
    { icon: '🔋', text: 'Battery: 50%' },
    { icon: '🚙', text: 'Rover charger ON — an expedition is planned' },
  ],
  goals: [
    { text: 'Oxygen at 35% or more after 36 hours (never empty)', points: 40 },
    { text: 'Keep the crew safe (Crew Safety never below 60%)', points: 20 },
    { text: 'Bonus: plants healthy (70%+)', points: 10 },
    { text: 'Bonus: rover charged to 15 kWh for the expedition', points: 10 },
    { text: 'Bonus: battery at least 25% for the night', points: 10 },
    { text: 'Bonus: stay in contact with Earth at least half the time', points: 10 },
  ],
  durationHours: M2.DURATION_HOURS,

  createInitialSim: () =>
    createInitialState({
      timeHours: 6,
      resources: { oxygenKg: M2.START_O2_KG, waterL: 110, foodMeals: 80, nutrientsKg: 8, batteryKwh: 20, roverBatteryKwh: 8 },
      levels: { essentials: 1, oxygen: 0, water: 1, comms: 1, greenhouse: 0.7, rover: 1 },
      environment: { sunlight: 1, panelCondition: M2.DUSTY_PANELS, crew: 4 },
      greenhouse: { growth: 0.4, health: 0.9, waterLevel: 0.7, nutrientLevel: 0.7, harvests: 0 },
    }),
  openingEvents: [
    { kind: 'danger', text: 'Oxygen generator is OFF (safe mode). Oxygen is falling!' },
    { kind: 'warning', text: 'Solar panels covered in dust: only 65% power.' },
  ],

  actions: [
    {
      id: 'clean-panels',
      facility: 'power',
      title: 'Spacewalk: clean the solar panels',
      icon: '🧑‍🚀',
      description: 'Two astronauts put on spacesuits and brush the dust off the panels.',
      costText: `uses ${M2.SPACEWALK_O2_KG} kg of oxygen for the spacesuits`,
      benefitText: `Panels are ${M2.CLEAN_PANELS * 100}% clean — solar power goes from 7.8 kW to 11.4 kW.`,
      durationHours: M2.SPACEWALK_HOURS,
      canStart: (sim, run) => {
        if (actionUsed(run, 'clean-panels')) return { ok: false, reason: 'The panels are already being cleaned.' };
        if (radiationActive(sim.radiation)) return { ok: false, reason: 'Radiation alert! Nobody goes outside until it is over.' };
        if (sim.resources.oxygenKg < M2.SPACEWALK_O2_KG + 0.3)
          return { ok: false, reason: 'Not enough oxygen to fill the spacesuits safely.' };
        return { ok: true };
      },
      start: (sim) => ({ ...sim, resources: applyAmount(sim.resources, 'oxygenKg', -M2.SPACEWALK_O2_KG).resources }),
      complete: (sim) => ({ ...sim, environment: { ...sim.environment, panelCondition: M2.CLEAN_PANELS } }),
    },
  ],

  liveGoals: (sim, run) => {
    const o2 = o2Pct(sim);
    return [
      { text: 'Restart the oxygen generator (Habitat)', done: run.stats.generatorStartedAt !== null || sim.levels.oxygen > 0 },
      { text: `Oxygen to ${M2.TARGET_PCT}% (now ${Math.round(o2)}%)`, done: o2 >= M2.TARGET_PCT, primary: true, progress: Math.min(1, o2 / M2.TARGET_PCT) },
      { text: `Crew Safety above ${M2.CREW_SAFETY_GOAL}%`, done: run.stats.minCrewSafety >= M2.CREW_SAFETY_GOAL },
      { text: 'Plants healthy (70%+)', done: sim.greenhouse.health >= M2.PLANT_GOAL },
      { text: `Rover charged (${sim.resources.roverBatteryKwh.toFixed(0)}/${M2.ROVER_GOAL_KWH} kWh)`, done: sim.resources.roverBatteryKwh >= M2.ROVER_GOAL_KWH },
      { text: `Battery ${M2.BATTERY_GOAL_PCT}%+ (now ${Math.round(batteryPct(sim))}%)`, done: batteryPct(sim) >= M2.BATTERY_GOAL_PCT },
      { text: 'In contact with Earth', done: commsShare(run) >= 0.5 },
    ];
  },

  evaluate: (sim, run) => {
    if (sim.resources.oxygenKg <= 0) {
      return { status: 'failed', reason: 'The oxygen ran out! Mission Control ordered the crew into their emergency spacesuits and ended the mission.' };
    }
    if (sim.timeHours - run.startHours >= M2.DURATION_HOURS - 1e-9) {
      const o2 = o2Pct(sim);
      return o2 >= M2.TARGET_PCT
        ? { status: 'success', reason: `Oxygen is back at ${Math.round(o2)}%. The repair team has arrived — the crew is safe!` }
        : { status: 'failed', reason: `Time is up. Oxygen reached only ${Math.round(o2)}% — the goal was ${M2.TARGET_PCT}%.` };
    }
    return { status: 'running' };
  },

  score: (sim, run): ScoreItem[] => {
    const safety = run.stats.minCrewSafety;
    const o2 = sim.resources.oxygenKg > 0 ? ramp(o2Pct(sim), 10, M2.TARGET_PCT) : 0;
    return [
      scoreItem(`Oxygen restored to ${M2.TARGET_PCT}%+`, 40, o2, { detail: `ended at ${Math.round(o2Pct(sim))}%`, tip: 'Give the oxygen machine more power early, so it makes more than the crew breathes.' }),
      scoreItem(`Crew Safety stayed above ${M2.CREW_SAFETY_GOAL}%`, 20, ramp(safety, 20, M2.CREW_SAFETY_GOAL), { detail: `lowest ${Math.round(safety)}%`, tip: 'Don’t let oxygen get too low — the crew feels it.' }),
      scoreItem('Plants kept healthy', 10, ramp(sim.greenhouse.health, 0.3, M2.PLANT_GOAL), { detail: `${Math.round(sim.greenhouse.health * 100)}% health`, tip: 'Plants need some light and water — don’t switch the greenhouse off for too long.' }),
      scoreItem('Rover ready for the expedition', 10, ramp(sim.resources.roverBatteryKwh, 8, M2.ROVER_GOAL_KWH), { detail: `${sim.resources.roverBatteryKwh.toFixed(1)} of ${M2.ROVER_GOAL_KWH} kWh`, tip: 'Charge the rover once oxygen is safe.' }),
      scoreItem('Battery saved for the night', 10, ramp(batteryPct(sim), 5, M2.BATTERY_GOAL_PCT), { detail: `${Math.round(batteryPct(sim))}%`, tip: 'Turn off things you don’t need so the battery can fill up.' }),
      scoreItem('Stayed in contact with Earth', 10, ramp(commsShare(run), 0, 0.5), { detail: `${Math.round(commsShare(run) * 100)}% of the time`, tip: 'Keep the antenna on at least half of the time.' }),
    ];
  },

  insights: (sim, run) => {
    const out: Insight[] = [];
    const s = run.stats;
    const be = breakEvenPct(sim);
    out.push({ kind: 'info', text: `Oxygen went from ${Math.round((M2.START_O2_KG / SIM.O2_CAPACITY_KG) * 100)}% to ${Math.round(o2Pct(sim))}% (lowest: ${Math.round(s.minOxygenPct)}%).` });

    if (s.generatorStartedAt === null) {
      out.push({ kind: 'bad', text: 'The oxygen generator was never restarted, so no new oxygen was made.' });
    } else {
      const delay = s.generatorStartedAt - run.startHours;
      out.push(
        delay > 2
          ? { kind: 'bad', text: `It took ${delay.toFixed(1)} hours to restart the oxygen generator. Every hour without it, the crew used about 0.14 kg of oxygen.` }
          : { kind: 'good', text: `You restarted the oxygen generator quickly (after ${delay.toFixed(1)} hours).` },
      );
    }
    if (s.generatorBelowBreakEvenHours > 1 && s.generatorStartedAt !== null) {
      out.push({ kind: 'bad', text: `For ${s.generatorBelowBreakEvenHours.toFixed(0)} hours the generator ran below ${be}% — the crew breathed more oxygen than it made.` });
    }
    if (s.oxygenShortOfPowerHours > 0.5) {
      out.push({ kind: 'bad', text: `The generator was short of electricity for ${s.oxygenShortOfPowerHours.toFixed(0)} hours because the base was using more power than it had.` });
    }
    if (actionUsed(run, 'clean-panels')) {
      out.push({ kind: 'good', text: `You sent the crew to clean the panels: it cost ${M2.SPACEWALK_O2_KG} kg of oxygen, but solar power rose from 7.8 to 11.4 kW.` });
    } else {
      out.push({ kind: 'info', text: `You did not clean the solar panels, so the base had only ${solarOutputKw({ ...sim.environment, panelCondition: M2.DUSTY_PANELS }).toFixed(1)} kW of solar power the whole time.` });
    }
    // Decisions that freed power for the generator
    const turnedDown = new Set<string>();
    for (const d of run.decisions) {
      if (d.kind === 'power' && d.target !== 'oxygen' && d.from !== undefined && d.to !== undefined && d.to < d.from) turnedDown.add(d.target);
    }
    if (turnedDown.size) {
      const names = [...turnedDown].map((id) => CONSUMERS[id as keyof typeof CONSUMERS]?.name ?? id).join(', ');
      out.push({ kind: 'good', text: `You turned down ${names} to save electricity for oxygen.` });
    }
    if (s.batteryEmptyHours > 0.5) out.push({ kind: 'bad', text: `The battery was completely empty for ${s.batteryEmptyHours.toFixed(0)} hours.` });
    if (sim.greenhouse.health < M2.PLANT_GOAL) out.push({ kind: 'info', text: 'The plants got weak without enough light, water or nutrients. Healthy plants also make a little oxygen!' });
    const first = run.decisions[0];
    if (first) out.push({ kind: 'info', text: `Your first decision was at ${formatSimTime(first.timeHours)}: ${first.text}.` });
    return out;
  },

  hint: (sim, run) => {
    const p = sim.last?.power;
    const be = breakEvenPct(sim);
    if (sim.levels.oxygen === 0) return 'The oxygen generator is OFF! Go to the Habitat 🏠 and turn it back on.';
    if (sim.levels.oxygen * 100 < be) return `The generator is below ${be}%. At that level the crew breathes more oxygen than it makes. Can you give it more power?`;
    if (p && p.fraction.oxygen < 0.999) return 'The oxygen generator is not getting all its power! Something else is using it. Check the Power Station ⚡.';
    if (p && p.batteryKw < -0.5 && sim.resources.batteryKwh < SIM.BATTERY_CAPACITY_KWH * 0.3) {
      return 'The battery is draining fast. Which systems do you really need right now? Grow lights use 4 kW, the rover charger 2 kW.';
    }
    if (!actionUsed(run, 'clean-panels')) return 'Dusty panels make only 65% power. Cleaning them costs oxygen now, but gives more power later. Is it worth it? You decide!';
    return 'Oxygen is going up. Check the 24-hour forecast in the Habitat to see if you will reach 35% in time.';
  },

  failureHint: (sim, run) => {
    if (run.stats.generatorStartedAt === null) return 'Start by turning the oxygen generator back on — it is in the Habitat.';
    if (run.stats.generatorBelowBreakEvenHours > 6) return `Try to keep the oxygen generator above ${breakEvenPct(sim)}% — ideally near 100% — for most of the mission.`;
    if (run.stats.oxygenShortOfPowerHours > 1) return 'The generator ran out of power. Switch off things you don’t need right now, like the rover charger, so the generator always gets its electricity.';
    return 'Watch the 24-hour forecast in the Habitat: if oxygen won’t reach 35%, give the generator more power or clean the solar panels early.';
  },

  science: {
    title: 'How do astronauts get oxygen?',
    paragraphs: [
      'On the International Space Station, an oxygen generator uses electricity to split water (H₂O) into oxygen and hydrogen. The oxygen goes into the air the crew breathes. That is why our generator needed power AND used water!',
      'The station’s water recovery system cleans used water so about 90% of it can be used again — like our water recycler.',
      'Plants make oxygen too, using sunlight (photosynthesis). But a small greenhouse cannot make enough for a whole crew — in this mission they helped only a little.',
      'Moon soil is about 45% oxygen by weight! But it is locked inside rocks and minerals. NASA is studying ways to get it out, so future Moon bases could make their own oxygen.',
    ],
    sources: [
      { label: 'NASA — Environmental Control and Life Support Systems (ECLSS)', url: 'https://www.nasa.gov/reference/environmental-control-and-life-support-systems-eclss/' },
      { label: 'NASA SBIR — Extraction of Oxygen and Water from Lunar Regolith', url: 'https://sbir.gsfc.nasa.gov/content/extraction-oxygen-and-water-lunar-regolith' },
    ],
  },
  quiz: [
    {
      q: 'What does an oxygen generator split apart to make oxygen?',
      options: ['Moon rocks', 'Water', 'Sunlight'],
      correct: 1,
      explain: 'Yes! It splits water (H₂O) into hydrogen and oxygen using electricity.',
    },
    {
      q: 'The generator needed more electricity. What was a smart way to get it?',
      options: ['Switch off the heaters', 'Turn down things not needed right now, like the rover charger', 'Open the airlock'],
      correct: 1,
      explain: 'Exactly! Heat and computers keep the crew alive, so you free power from less urgent systems instead.',
    },
  ],
};
