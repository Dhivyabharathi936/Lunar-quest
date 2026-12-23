import { ramp, scoreItem } from './ScoringEngine';
import { SIM } from '../constants';
import { createInitialState, formatSimTime } from '../initialState';
import type { SimState } from '../types';
import type { Insight, MissionDef, ScoreItem } from './types';

/**
 * Mission 4 — Space Greenhouse (SIMULATED scenario)
 *
 * The food store is running low and the plants are wilting: the grow lights are
 * dim and the plants are thirsty. The child must get a harvest before the food
 * runs out.
 *
 * Trade-offs (all real simulation rules):
 *  - Brighter grow lights → faster growth, but they use electricity, and the
 *    dusty panels cannot power everything: something else must be turned down.
 *  - More water → faster growth, but the water tank is shared with the crew.
 *  - Plants grow only as fast as their SMALLEST need allows (law of the minimum),
 *    so light, water and plant food must be balanced.
 */

export const M4 = {
  DURATION_HOURS: 30,
  START_HOUR: 7,
  START_GROWTH: 0.6,
  START_HEALTH: 0.48,
  START_FOOD: 16,
  START_WATER_L: 48,
  /** water must not fall below this share of the tank */
  WATER_GOAL: 0.25,
  /** harvest before this many hours for the speed bonus */
  FAST_HOURS: 24,
  HEALTH_GOAL: 0.55,
};

const pct = (v: number) => Math.round(v * 100);
const waterFrac = (sim: SimState) => sim.resources.waterL / SIM.WATER_CAPACITY_L;
const harvested = (sim: SimState) => sim.greenhouse.harvests > 0;
const harvestHours = (sim: SimState, startHours: number) => {
  const ev = sim.events.find((e) => e.text.startsWith('Harvest!'));
  return ev ? ev.timeHours - startHours : null;
};

function createSim(): SimState {
  return createInitialState({
    timeHours: M4.START_HOUR,
    resources: { oxygenKg: 9, waterL: M4.START_WATER_L, foodMeals: M4.START_FOOD, nutrientsKg: 6, batteryKwh: 22, roverBatteryKwh: 8 },
    levels: { essentials: 1, oxygen: 0.8, water: 0.4, comms: 1, greenhouse: 0.3, rover: 0.5 },
    environment: { sunlight: 1, panelCondition: 0.85, crew: 4 },
    greenhouse: { growth: M4.START_GROWTH, health: M4.START_HEALTH, waterLevel: 0.2, nutrientLevel: 0.5, harvests: 0 },
  });
}

export const m4Greenhouse: MissionDef = {
  id: 'm4',
  number: 4,
  chapter: 2,
  chapterName: 'Lunar Commander',
  title: 'Space Greenhouse',
  icon: '🌱',
  tagline: 'Save the wilting plants and grow food',
  implemented: true,
  briefing: {
    from: 'Mission Control & ASTRA',
    lines: [
      '🥫 The food store is running low — only a day and a half of meals are left.',
      '🥀 Our greenhouse plants are wilting! Their lights are dim and they are thirsty.',
      'If the plants grow fast enough, they will be ready to harvest before the food runs out.',
      '💧 To save power, the water recycler in the Habitat is turned down — so every drop the plants drink is hard to get back.',
      'ASTRA says: plants need light, water AND plant food. But light uses electricity, and the crew needs water too. Go to the Greenhouse 🌱 and decide!',
    ],
  },
  objective: 'Harvest the greenhouse before the food runs out.',
  conditions: [
    { icon: '🥫', text: `Food: ${M4.START_FOOD} meals (the crew eats 12 a day)` },
    { icon: '🌱', text: `Plants: ${pct(M4.START_GROWTH)}% grown, wilting (${pct(M4.START_HEALTH)}% health)` },
    { icon: '💡', text: 'Grow lights: 30% · Watering: 20%' },
    { icon: '💧', text: `Water tank: ${pct(M4.START_WATER_L / SIM.WATER_CAPACITY_L)}% (shared with the crew) · recycler at 40%` },
    { icon: '☀️', text: 'Dusty solar panels: not enough power for everything' },
  ],
  goals: [
    { text: 'Harvest before the food runs out', points: 40 },
    { text: `Keep the water tank above ${pct(M4.WATER_GOAL)}%`, points: 20 },
    { text: `Fast harvest (within ${M4.FAST_HOURS} hours)`, points: 15 },
    { text: `Healthy plants (${pct(M4.HEALTH_GOAL)}%+ health at harvest)`, points: 15 },
    { text: 'The battery never runs empty', points: 10 },
  ],
  durationHours: M4.DURATION_HOURS,
  createInitialSim: createSim,
  openingEvents: [
    { kind: 'warning', text: '🥀 The greenhouse plants are wilting — the lights are dim and the plants are thirsty!' },
    { kind: 'info', text: '🥫 Food store: 16 meals left. Grow a harvest before it runs out.' },
  ],

  liveGoals: (sim, run) => [
    {
      text: harvested(sim) ? '🌾 Harvest done!' : `Plants ${pct(sim.greenhouse.growth)}% grown — harvest at 100%`,
      done: harvested(sim),
      primary: true,
      progress: harvested(sim) ? 1 : sim.greenhouse.growth,
    },
    { text: `Food: ${Math.floor(sim.resources.foodMeals)} meals left`, done: sim.resources.foodMeals > 6 },
    { text: `Water ${pct(waterFrac(sim))}% (keep above ${pct(M4.WATER_GOAL)}%)`, done: run.stats.minWaterPct >= M4.WATER_GOAL * 100 },
    { text: `Plant health ${pct(sim.greenhouse.health)}%`, done: sim.greenhouse.health >= M4.HEALTH_GOAL },
  ],

  evaluate: (sim, run) => {
    if (sim.resources.oxygenKg <= 0) return { status: 'failed', reason: 'The oxygen ran out! The crew had to put on emergency spacesuits.' };
    if (harvested(sim)) {
      const meals = sim.events.find((e) => e.text.startsWith('Harvest!'));
      return { status: 'success', reason: `${meals ? meals.text : 'Harvest!'} The crew has fresh food again — great farming, Commander!` };
    }
    if (sim.resources.foodMeals <= 0) return { status: 'failed', reason: 'The food store is empty and the plants were not ready yet. Mission Control sent an emergency food delivery.' };
    if (sim.timeHours - run.startHours >= M4.DURATION_HOURS - 1e-9)
      return { status: 'failed', reason: `Time is up: the plants were only ${pct(sim.greenhouse.growth)}% grown. They did not get enough light, water and plant food.` };
    return { status: 'running' };
  },

  score: (sim, run): ScoreItem[] => {
    const h = harvestHours(sim, run.startHours);
    // not harvested yet: up to half the points for how much the plants grew
    const harvestF = harvested(sim) ? 1 : 0.5 * ramp(sim.greenhouse.growth, M4.START_GROWTH, 1);
    return [
      scoreItem('Harvest before the food ran out', 40, harvestF, { detail: harvested(sim) ? `after ${h?.toFixed(1)} h` : `${pct(sim.greenhouse.growth)}% grown`, tip: 'Give the plants light, water and nutrients so they grow faster.' }),
      scoreItem(`Water stayed above ${pct(M4.WATER_GOAL)}%`, 20, ramp(run.stats.minWaterPct, 5, M4.WATER_GOAL * 100), { detail: `lowest ${Math.round(run.stats.minWaterPct)}%`, tip: 'Keep the water recycler running when you water a lot.' }),
      scoreItem(`Harvest within ${M4.FAST_HOURS} hours`, 15, h === null ? 0 : ramp(h, M4.DURATION_HOURS, M4.FAST_HOURS), { detail: h === null ? 'no harvest' : `${h.toFixed(1)} h`, tip: 'Turn up the grow lights early for a faster harvest.' }),
      scoreItem('Healthy plants', 15, ramp(sim.greenhouse.health, M4.START_HEALTH, M4.HEALTH_GOAL), { detail: `${pct(sim.greenhouse.health)}% health (started at ${pct(M4.START_HEALTH)}%)`, tip: 'Water the wilting plants and give them nutrients.' }),
      scoreItem('Battery never ran empty', 10, ramp(run.stats.batteryEmptyHours, 3, 0), { detail: `empty for ${run.stats.batteryEmptyHours.toFixed(1)} h`, tip: 'Bright grow lights use lots of power — watch the battery.' }),
    ];
  },

  insights: (sim, run) => {
    const out: Insight[] = [];
    const h = harvestHours(sim, run.startHours);
    if (h !== null) out.push({ kind: 'good', text: `The plants were ready after ${h.toFixed(1)} hours.` });
    else out.push({ kind: 'bad', text: `The plants reached ${pct(sim.greenhouse.growth)}% — they needed to reach 100%.` });
    if (sim.levels.greenhouse <= 0.3) out.push({ kind: 'bad', text: 'The grow lights stayed dim. Without light, plants cannot make food.' });
    if (run.stats.minWaterPct < M4.WATER_GOAL * 100)
      out.push({ kind: 'bad', text: `The water tank fell to ${Math.round(run.stats.minWaterPct)}%. Plants and crew share the same water — the recycler can clean used water, but it needs power.` });
    else out.push({ kind: 'good', text: `The crew always had enough water (lowest ${Math.round(run.stats.minWaterPct)}%).` });
    if (run.stats.batteryEmptyHours > 0.1) out.push({ kind: 'bad', text: 'The battery ran empty. Bright grow lights need power — turning down extras like the rover charger frees some.' });
    if (run.stats.minPlantHealth < 0.4) out.push({ kind: 'bad', text: `The plants got very weak (${pct(run.stats.minPlantHealth)}% health). Weak plants give a smaller harvest.` });
    const first = run.decisions[0];
    if (first) out.push({ kind: 'info', text: `Your first decision was at ${formatSimTime(first.timeHours)}: ${first.text}.` });
    out.push({ kind: 'info', text: 'Plants grow only as fast as their smallest need allows — light, water and plant food must all be there.' });
    return out;
  },

  hint: (sim) => {
    const g = sim.greenhouse;
    const light = sim.levels.greenhouse * (sim.last?.power.fraction.greenhouse ?? 1);
    if (g.waterLevel < 0.5 && light >= 0.5) return 'The plants are thirsty! At the Greenhouse 🌱, try balancing light, water and plant food.';
    if (sim.levels.greenhouse < 0.6) return 'The plants need more light to grow. Visit the Greenhouse 🌱 — but remember, lights use electricity!';
    if (light < sim.levels.greenhouse - 0.05) return 'The grow lights are not getting all their power. Turn down extras like the rover charger at the Power Station ⚡.';
    if (Math.min(g.waterLevel, g.nutrientLevel) < sim.levels.greenhouse - 0.05) return 'The plants have light, but not enough water or plant food. Try “Balance” at the Greenhouse 🌱.';
    if (waterFrac(sim) < M4.WATER_GOAL + 0.05)
      return sim.levels.water < 0.9
        ? 'The water tank is getting low! Turning up the water recycler in the Habitat 🏠 gets water back — but it uses electricity.'
        : 'The water tank is getting low! The crew needs water too.';
    return 'The plants are growing well. Keep an eye on the water tank and the battery!';
  },

  failureHint: (sim) =>
    sim.levels.greenhouse < 0.6
      ? 'Turn the grow lights up early, then press “Balance” so the plants get matching water and plant food.'
      : 'Bright lights alone are not enough: the plants also need water and plant food. Turn down extras at the Power Station ⚡ so the lights keep their power.',

  science: {
    title: 'How do plants grow in space?',
    paragraphs: [
      'Plants make their own food using light, water and carbon dioxide from the air. This is called photosynthesis — and it releases oxygen as a bonus!',
      'On the Moon there is no soil full of worms and no rain. Space farmers grow plants under special LED lamps, often red and blue, because those colours are what plants use most.',
      'A plant can only grow as fast as its scarcest need allows. Bright light does not help if the plant is thirsty — scientists call this the “law of the minimum”.',
      'On the International Space Station, NASA’s Veggie experiment has grown lettuce, cabbage and even chili peppers. Astronauts got to eat some of them!',
    ],
    sources: [
      { label: 'NASA — Growing Plants in Space', url: 'https://www.nasa.gov/exploration-research-and-technology/growing-plants-in-space/' },
      { label: 'NASA Science — Earth’s Moon', url: 'https://science.nasa.gov/moon/' },
    ],
  },
  quiz: [
    {
      q: 'Your plants have bright lights but are still growing slowly. Why?',
      options: ['They need music', 'They are missing water or plant food', 'Plants do not grow on the Moon'],
      correct: 1,
      explain: 'Right! A plant grows only as fast as its smallest need allows — light, water AND plant food.',
    },
    {
      q: 'What is the trade-off of brighter grow lights?',
      options: ['They use more electricity', 'They use more oxygen', 'There is no trade-off'],
      correct: 0,
      explain: 'Yes! Brighter lamps help plants grow, but the electricity must come from somewhere else.',
    },
  ],
};
