import { FACILITIES, type FacilityId } from '../../data/facilities';
import { createInitialState } from '../initialState';
import { ramp, scoreItem } from './ScoringEngine';
import type { MissionContext, MissionDef, MissionRun } from './types';

/**
 * Mission 1 scoring (100 points), all from real play:
 *   Explore  - visit the 6 buildings              30 (5 each)
 *   Decide   - make a choice in 3 buildings        30 (10 each)
 *   Learn    - "Discover the science" in 3         20
 *   Care     - oxygen, battery, crew stay OK       10
 *   Practice - radiation drill + shelter           10
 * The tour ends when the player presses "Finish tour" (after visiting all 6),
 * or by itself once every objective is complete.
 */
export const M1 = {
  DECIDE_GOAL: 3,
  LEARN_GOAL: 3,
  POINTS: { explore: 30, decide: 30, learn: 20, care: 10, drill: 10 },
} as const;

const ALL = FACILITIES.length;
const visitedCount = (ctx: MissionContext) => new Set(ctx.visited).size;
/** distinct buildings where the player made a story-card decision */
export function decidedAt(run: MissionRun): FacilityId[] {
  const ids = new Set<FacilityId>();
  for (const d of run.decisions) {
    const [station, choice] = d.target.split(':');
    if (choice && FACILITIES.some((f) => f.id === station)) ids.add(station as FacilityId);
  }
  return [...ids];
}
const learnedCount = (ctx: MissionContext) => new Set(ctx.learned ?? []).size;
/** 0 = no drill, 0.5 = drill started, 1 = crew sheltered during a drill */
export function drillProgress(run: MissionRun): number {
  const start = run.decisions.find((d) => d.target === 'radiation-drill');
  if (!start) return 0;
  const sheltered = run.decisions.some(
    (d) => d.timeHours >= start.timeHours && (d.target === 'shelter:inside' || (d.target === 'shelter' && /moved into/i.test(d.text))),
  );
  return sheltered ? 1 : 0.5;
}
/** 0..1: oxygen, battery and crew safety all stayed in good shape */
function careFraction(run: MissionRun): number {
  const s = run.stats;
  return (ramp(s.minOxygenPct, 20, 50) + ramp(s.batteryEmptyHours, 2, 0) + ramp(s.minCrewSafety, 30, 60)) / 3;
}
const fullMarks = (run: MissionRun, ctx: MissionContext) =>
  visitedCount(ctx) >= ALL && decidedAt(run).length >= M1.DECIDE_GOAL && learnedCount(ctx) >= M1.LEARN_GOAL && drillProgress(run) >= 1;

/** Mission 1 — Welcome to the Moon: explore the base and learn why a habitat is needed. */
export const m1Welcome: MissionDef = {
  id: 'm1',
  number: 1,
  chapter: 1,
  chapterName: 'Moon Academy',
  title: 'Welcome to the Moon',
  icon: '🌙',
  tagline: 'Explore your new base',
  implemented: true,
  allowsDrills: true,
  briefing: {
    from: 'ASTRA, your base assistant',
    lines: [
      'Hello, Commander! I am ASTRA, the outpost’s helper robot. 🤖',
      'Welcome to your lunar research outpost. The Moon has almost no air, and it gets hotter than boiling water in sunlight and colder than a freezer at night.',
      'Your base keeps 4 astronauts alive. Every building has an important job.',
      'Walk to each building and press E to look inside. Find out what each one does!',
    ],
  },
  objective: 'Visit all 6 buildings, try their decisions and discover the science.',
  conditions: [
    { icon: '👩‍🚀', text: '4 astronauts living on the base' },
    { icon: '☀️', text: 'Lunar daytime — full sunlight' },
    { icon: '✅', text: 'All systems working normally' },
  ],
  goals: [
    { text: 'Visit all 6 buildings (5 points each)', points: M1.POINTS.explore },
    { text: `Make a decision in ${M1.DECIDE_GOAL} different buildings`, points: M1.POINTS.decide },
    { text: `Discover the science in ${M1.LEARN_GOAL} buildings`, points: M1.POINTS.learn },
    { text: 'Keep oxygen, battery and crew safe', points: M1.POINTS.care },
    { text: 'Bonus: practise a radiation drill and shelter the crew', points: M1.POINTS.drill },
  ],
  durationHours: null,
  createInitialSim: () => createInitialState(),
  openingEvents: [{ kind: 'info', text: 'Welcome, Commander! Explore the base and visit every building.' }],

  liveGoals: (_sim, run, ctx) => {
    const v = visitedCount(ctx);
    const d = Math.min(M1.DECIDE_GOAL, decidedAt(run).length);
    const l = Math.min(M1.LEARN_GOAL, learnedCount(ctx));
    const drill = drillProgress(run);
    return [
      { text: `Visit all 6 buildings (${v}/${ALL})`, done: v >= ALL, primary: true, progress: v / ALL },
      { text: `Make a decision in ${M1.DECIDE_GOAL} buildings (${d}/${M1.DECIDE_GOAL})`, done: d >= M1.DECIDE_GOAL, progress: d / M1.DECIDE_GOAL },
      { text: `Discover the science 🔭 (${l}/${M1.LEARN_GOAL})`, done: l >= M1.LEARN_GOAL, progress: l / M1.LEARN_GOAL },
      { text: 'Bonus: radiation drill + shelter', done: drill >= 1, progress: drill },
    ];
  },
  canFinish: (_sim, _run, ctx) => visitedCount(ctx) >= ALL,
  evaluate: (_sim, run, ctx) => {
    if (visitedCount(ctx) < ALL) return { status: 'running' };
    if (fullMarks(run, ctx)) return { status: 'success', reason: 'You explored the whole outpost, made decisions, learned the science and practised a drill!' };
    if (ctx.finishRequested) return { status: 'success', reason: 'You finished your tour of the outpost!' };
    return { status: 'running' };
  },
  score: (_sim, run, ctx) => {
    const v = visitedCount(ctx);
    const d = decidedAt(run).length;
    const l = learnedCount(ctx);
    const care = careFraction(run);
    const drill = drillProgress(run);
    const missing = FACILITIES.filter((f) => !ctx.visited.includes(f.id));
    return [
      scoreItem('🧭 Explored the buildings', M1.POINTS.explore, v / ALL, {
        detail: `${v} of ${ALL} visited · 5 points each`,
        tip: missing.length ? `Visit ${missing.map((f) => f.name).join(', ')}.` : undefined,
      }),
      scoreItem('🤔 Made decisions', M1.POINTS.decide, d / M1.DECIDE_GOAL, {
        detail: `choices made in ${Math.min(d, M1.DECIDE_GOAL)} of ${M1.DECIDE_GOAL} buildings`,
        tip: 'Inside a building, press the big button and pick a decision card.',
      }),
      scoreItem('🔭 Discovered the science', M1.POINTS.learn, l / M1.LEARN_GOAL, {
        detail: `${Math.min(l, M1.LEARN_GOAL)} of ${M1.LEARN_GOAL} buildings`,
        tip: 'Press “🔭 Discover the science” inside a building.',
      }),
      scoreItem('💚 Kept the base safe', M1.POINTS.care, care, {
        detail: `oxygen lowest ${Math.round(run.stats.minOxygenPct)}% · crew safety lowest ${Math.round(run.stats.minCrewSafety)}%`,
        tip: 'Keep oxygen and the battery up, and move the crew inside if a storm comes.',
      }),
      scoreItem('☢️ Radiation drill', M1.POINTS.drill, drill, {
        detail: drill >= 1 ? 'crew sheltered in time' : drill > 0 ? 'drill started, crew not sheltered' : 'not tried',
        tip: 'Open ☀️ Space weather, start a drill, then move the crew into the Shelter.',
      }),
    ];
  },
  insights: () => [
    { kind: 'good', text: 'The Habitat keeps air in and keeps the crew warm.' },
    { kind: 'good', text: 'The Solar Power Station makes the electricity every other building needs.' },
    { kind: 'good', text: 'The Greenhouse grows food — but it needs light, water and nutrients.' },
    { kind: 'info', text: 'Next mission: what happens when the oxygen generator stops working?' },
  ],
  hint: (_sim, run, ctx) => {
    const missing = FACILITIES.filter((f) => !ctx.visited.includes(f.id));
    if (missing.length) return `You still need to visit: ${missing.map((f) => `${f.icon} ${f.name}`).join(', ')}. Look at the map in the corner!`;
    if (decidedAt(run).length < M1.DECIDE_GOAL) return 'Go into a building and pick one of its decision cards. Every choice changes the base!';
    if (learnedCount(ctx) < M1.LEARN_GOAL) return 'Press “🔭 Discover the science” in a building to learn how it works.';
    if (drillProgress(run) < 1) return 'Bonus: start a radiation drill (☀️ Space weather), then move the crew into the Shelter.';
    return 'Amazing — you did everything! Press “Finish tour”.';
  },
  failureHint: () => 'Walk to each building and press E.',
  science: {
    title: 'Why do astronauts need a habitat?',
    paragraphs: [
      'The Moon has no air to breathe. Its very thin layer of gas, called an exosphere, is far too thin to protect anyone.',
      'Without air to spread the Sun’s heat around, the Moon’s surface near the equator can get hotter than 121 °C in daylight and colder than −133 °C at night.',
      'A habitat keeps air inside at the right pressure, keeps the crew at a comfortable temperature, and protects them from tiny meteoroids and radiation.',
      'NASA’s Artemis program plans to send astronauts back to the Moon, including to the region near its south pole, to explore and learn how to live there for longer.',
    ],
    sources: [
      { label: 'NASA Science — Weather on the Moon', url: 'https://science.nasa.gov/moon/weather-on-the-moon/' },
      { label: 'NASA — Artemis', url: 'https://www.nasa.gov/humans-in-space/artemis/' },
    ],
  },
  quiz: [
    {
      q: 'Why can’t astronauts just walk around the Moon without a spacesuit or habitat?',
      options: ['There is no air to breathe', 'The Moon is too small', 'It is always dark'],
      correct: 0,
      explain: 'Right! The Moon has almost no atmosphere, so there is no air to breathe and nothing to keep temperatures comfortable.',
    },
  ],
};
