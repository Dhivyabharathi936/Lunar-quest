import { ramp, scoreItem } from './ScoringEngine';
import { archiveEvents, archiveInfo } from '../../nasa/archive';
import type { SpaceWeatherEvent } from '../../nasa/types';
import { createInitialState } from '../initialState';
import { planFromEvent, RADIATION, scheduleAlert, type RadiationPlan } from '../RadiationEventEngine';
import { initialStations, STATION } from '../StationEngine';
import type { SimState } from '../types';
import type { Insight, MissionDef, MissionEnv, MissionRun, MissionSource, ScoreItem } from './types';

/**
 * Mission 5 — Radiation Alert
 *
 * The crew is outside doing science. Partway through the mission, the base raises a
 * SIMULATED radiation alert that is built from a REAL space-weather event recorded by
 * NASA (live DONKI data when it loads, otherwise the labelled NASA archive).
 *
 * Trade-off: every hour outside earns science points, but the crew must be inside the
 * Radiation Shelter before the simulated storm starts — and should go back to work after.
 *
 * Honesty: DONKI records events on the Sun and near Earth. It does not measure radiation at
 * our pretend Moon base. The warning time and storm length are game rules
 * (see RadiationEventEngine), and the game never shows a radiation dose.
 */

export const M5 = {
  START_HOUR: 9,
  /** hours after the start when the alert is raised */
  ALERT_AT: 1.5,
  DURATION_HOURS: 14,
  SCIENCE_GOAL: 20,
  /** hours outside during the storm that end the mission */
  FAIL_EXPOSED_HOURS: 1,
  CREW_SAFETY_GOAL: 60,
};

const LEVEL_RANK = { warning: 2, watch: 1 } as const;

/** Pick the most serious event that gives an alert; the most recent one wins a tie. */
export function pickAlertEvent(events: SpaceWeatherEvent[]): { event: SpaceWeatherEvent; plan: RadiationPlan; explanation: string } | null {
  let best: { event: SpaceWeatherEvent; plan: RadiationPlan; explanation: string } | null = null;
  for (const event of events) {
    const { plan, explanation } = planFromEvent(event);
    if (!plan) continue;
    if (!best || LEVEL_RANK[plan.level] > LEVEL_RANK[best.plan.level] || (LEVEL_RANK[plan.level] === LEVEL_RANK[best.plan.level] && event.time > best.event.time))
      best = { event, plan, explanation };
  }
  return best;
}

export function pickRadiationSource(env: MissionEnv): MissionSource {
  const live = pickAlertEvent(env.spaceWeather ?? []);
  const chosen = live ?? pickAlertEvent(archiveEvents());
  if (!chosen) throw new Error('The NASA archive has no event strong enough for an alert');
  const origin = live ? (env.spaceWeatherOrigin === 'cached' ? 'NASA DONKI (saved in this browser)' : 'NASA DONKI (live data)') : archiveInfo().label;
  return {
    label: chosen.plan.sourceLabel,
    origin,
    explanation: chosen.explanation,
    link: chosen.event.link,
    linkLabel: chosen.event.linkLabel,
    event: chosen.event,
  };
}

const alertAt = (run: MissionRun) => run.startHours + M5.ALERT_AT;
const planOf = (run: MissionRun): RadiationPlan | null => (run.source ? planFromEvent(run.source.event).plan : null);
const outside = (sim: SimState) => !sim.radiation.crewSheltered;
const science = (sim: SimState) => Math.floor(sim.stations.science);
const stormOver = (sim: SimState, run: MissionRun) => {
  const p = planOf(run);
  return !!p && sim.radiation.phase === 'clear' && sim.timeHours >= alertAt(run) + p.leadHours + p.durationHours - 1e-9;
};
const exposed = (sim: SimState) => sim.failures.radiationExposedHours;

function createSim(): SimState {
  return createInitialState({
    timeHours: M5.START_HOUR,
    resources: { oxygenKg: 9, waterL: 110, foodMeals: 80, nutrientsKg: 8, batteryKwh: 30, roverBatteryKwh: 12 },
    levels: { essentials: 1, oxygen: 0.8, water: 1, comms: 1, greenhouse: 0.6, rover: 0.3 },
    stations: { ...initialStations(), outdoorWork: true },
  });
}

export const m5Radiation: MissionDef = {
  id: 'm5',
  number: 5,
  chapter: 2,
  chapterName: 'Lunar Commander',
  title: 'Radiation Alert',
  icon: '☢️',
  tagline: 'A solar storm is coming — protect the crew',
  implemented: true,
  briefing: {
    from: 'Mission Control & ASTRA',
    lines: [
      '👷 The crew is outside, collecting Moon science. Every hour outside earns science points!',
      '🌞 NASA watches the Sun all the time. Its DONKI database records real solar flares and storms.',
      'Today our base will practise with a REAL event from NASA’s records. When the alert sounds, you have a little time before the storm reaches us.',
      'ASTRA says: get the crew into the Radiation Shelter 🛡️ before the storm starts — and back outside when it is over. The alert at our base is a simulated practice.',
    ],
  },
  objective: 'Keep the crew safe from the solar storm — and still collect science.',
  conditions: [
    { icon: '👷', text: 'Crew: outside doing science work' },
    { icon: '🔬', text: `Outdoor work earns ${STATION.OUTDOOR_SCIENCE_PER_HOUR} science points per hour` },
    { icon: '⏰', text: `Alert expected about ${M5.ALERT_AT} h after the start` },
    { icon: '🛡️', text: 'The Radiation Shelter is covered by thick Moon soil' },
  ],
  goals: [
    { text: 'Crew inside during the whole storm', points: 45 },
    { text: `Collect ${M5.SCIENCE_GOAL}+ science points`, points: 25 },
    { text: 'Back to work after the storm', points: 15 },
    { text: `Crew Safety never below ${M5.CREW_SAFETY_GOAL}%`, points: 15 },
  ],
  durationHours: M5.DURATION_HOURS,
  createInitialSim: createSim,
  pickSource: pickRadiationSource,
  openingEvents: [{ kind: 'info', text: '👷 The crew is outside doing science work. Mission Control is watching the Sun.' }],

  onStep: (sim, run) => {
    const t = alertAt(run);
    if (sim.radiation.phase !== 'clear' || sim.timeHours < t || sim.timeHours >= t + 0.5) return sim;
    const plan = planOf(run) ?? { level: 'warning' as const, ...RADIATION.WARNING, sourceLabel: run.source?.label ?? 'NASA space-weather record' };
    return scheduleAlert(sim, plan);
  },

  liveGoals: (sim, run) => {
    const r = sim.radiation;
    const before = sim.timeHours < alertAt(run);
    let step: { text: string; done: boolean };
    if (before) step = { text: 'Collect science — and listen for the alert', done: outside(sim) };
    else if (r.phase === 'incoming') step = { text: `☢️ Storm in ${(r.startsAt - sim.timeHours).toFixed(1)} h — get the crew to the Shelter 🛡️`, done: !outside(sim) };
    else if (r.phase === 'storm') step = { text: outside(sim) ? '☢️ Storm! Crew is OUTSIDE — go to the Shelter!' : '🛡️ Storm — crew is safe inside', done: !outside(sim) };
    else step = { text: 'Storm over — back to work outside!', done: sim.stations.outdoorWork && outside(sim) };
    return [
      step,
      { text: `Crew safe during the storm`, done: exposed(sim) < 0.01, primary: true, progress: exposed(sim) < 0.01 ? 1 : 0 },
      { text: `Science ${science(sim)} / ${M5.SCIENCE_GOAL} points`, done: sim.stations.science >= M5.SCIENCE_GOAL, progress: Math.min(1, sim.stations.science / M5.SCIENCE_GOAL) },
    ];
  },

  evaluate: (sim, run) => {
    if (sim.resources.oxygenKg <= 0) return { status: 'failed', reason: 'The oxygen ran out! The crew had to put on emergency spacesuits.' };
    if (exposed(sim) >= M5.FAIL_EXPOSED_HOURS)
      return { status: 'failed', reason: 'The crew stayed outside during the simulated radiation storm. Mission Control ordered everyone inside and ended the mission.' };
    if (sim.timeHours - run.startHours >= M5.DURATION_HOURS - 1e-9) {
      const safe = exposed(sim) < 0.01;
      return safe
        ? { status: 'success', reason: `The storm has passed and the whole crew is safe. You collected ${science(sim)} science points!` }
        : { status: 'success', reason: `The crew made it through, but spent ${Math.round(exposed(sim) * 60)} minutes outside during the storm. Next time, go inside sooner!` };
    }
    return { status: 'running' };
  },

  score: (sim, run): ScoreItem[] => {
    const back = stormOver(sim, run) && sim.stations.outdoorWork && outside(sim);
    const safety = run.stats.minCrewSafety;
    return [
      scoreItem('Crew inside during the whole storm', 45, ramp(exposed(sim), M5.FAIL_EXPOSED_HOURS, 0), { detail: exposed(sim) < 0.01 ? 'no time outside' : `${Math.round(exposed(sim) * 60)} min outside`, tip: 'Move the crew into the Shelter before the storm starts.' }),
      scoreItem(`${M5.SCIENCE_GOAL}+ science points`, 25, ramp(sim.stations.science, 0, M5.SCIENCE_GOAL), { detail: `${science(sim)} points`, tip: 'Science happens outside — work before the alert and after the storm.' }),
      scoreItem('Back to work after the storm', 15, back ? 1 : 0, { tip: 'When the storm is over, send the crew back outside.' }),
      scoreItem(`Crew Safety stayed above ${M5.CREW_SAFETY_GOAL}%`, 15, ramp(safety, 20, M5.CREW_SAFETY_GOAL), { detail: `lowest ${Math.round(safety)}%`, tip: 'The shelter keeps Crew Safety high during a storm.' }),
    ];
  },

  insights: (sim, run) => {
    const out: Insight[] = [];
    const src = run.source;
    if (src) {
      out.push({ kind: 'info', text: `This practice alert was inspired by a real event: ${src.label} (source: ${src.origin}).` });
      out.push({ kind: 'info', text: src.explanation });
    }
    if (exposed(sim) < 0.01) out.push({ kind: 'good', text: 'The crew was safe inside the shelter for the whole storm.' });
    else out.push({ kind: 'bad', text: `The crew was outside for ${Math.round(exposed(sim) * 60)} minutes of the storm. The thick Moon soil of the shelter is what protects them.` });
    if (sim.stations.science >= M5.SCIENCE_GOAL) out.push({ kind: 'good', text: `You collected ${science(sim)} science points by working outside when it was safe.` });
    else out.push({ kind: 'bad', text: `Only ${science(sim)} science points. The crew can keep working until the storm is close, and go back out when it is over.` });
    out.push({ kind: 'info', text: 'NASA’s DONKI database records events on the Sun. It does not measure radiation at our pretend base — the alert, warning time and storm length here are game rules.' });
    return out;
  },

  hint: (sim, run) => {
    const r = sim.radiation;
    if (sim.timeHours < alertAt(run)) return outside(sim) ? 'The crew is earning science outside. Keep an eye on the alerts!' : 'There is no alert yet — the crew could be outside doing science.';
    if (r.phase === 'incoming' && outside(sim)) return `A storm arrives in ${(r.startsAt - sim.timeHours).toFixed(1)} hours! Go to the Radiation Shelter 🛡️ and move the crew inside.`;
    if (r.phase === 'storm' && outside(sim)) return 'The storm is here and the crew is outside! Go to the Radiation Shelter 🛡️ now!';
    if (r.phase !== 'clear') return 'The crew is safe inside. Wait until the storm is over.';
    if (!outside(sim) || !sim.stations.outdoorWork) return 'The storm is over! Send the crew back outside from the Radiation Shelter 🛡️ to collect more science.';
    return 'Great — the crew is back at work. Every hour outside earns science points.';
  },

  failureHint: () => 'When the alert sounds, walk to the Radiation Shelter 🛡️ and choose “Move crew inside” before the countdown reaches zero.',

  science: {
    title: 'Why does a shelter protect astronauts?',
    paragraphs: [
      'Sometimes the Sun shoots out flares and huge clouds of solar gas. These can send tiny particles flying through space at incredible speeds.',
      'On Earth, our thick air and our planet’s magnetic field act like a shield. The Moon has almost no air and no global magnetic field — so astronauts there need another shield.',
      'Thick layers of material — like Moon soil piled over a shelter, or water and supplies stacked around a room — slow down and stop many of those particles.',
      'NASA scientists watch the Sun with spacecraft and record events in the DONKI database, so that astronauts can get warnings and take cover in time.',
    ],
    sources: [
      { label: 'NASA — How NASA tracked the most intense solar storm in decades', url: 'https://science.nasa.gov/science-research/heliophysics/how-nasa-tracked-the-most-intense-solar-storm-in-decades/' },
      { label: 'NASA CCMC — DONKI', url: 'https://kauai.ccmc.gsfc.nasa.gov/DONKI/' },
    ],
  },
  quiz: [
    {
      q: 'Why do Moon astronauts need a radiation shelter?',
      options: ['The Moon has no thick air or magnetic field to block solar particles', 'To stay warm at night', 'To hide from Moon animals'],
      correct: 0,
      explain: 'Right! Earth’s air and magnetic field protect us. On the Moon, thick soil does that job.',
    },
    {
      q: 'Does NASA’s DONKI database measure radiation at our Moon base?',
      options: ['Yes, every second', 'No — it records events on the Sun and in space near Earth'],
      correct: 1,
      explain: 'Correct! DONKI records real solar events. The alert at our base is a simulated practice inspired by them.',
    },
  ],
};
