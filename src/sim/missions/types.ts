import type { FacilityId } from '../../data/facilities';
import type { EventKind, SimState } from '../types';
import type { FeedOrigin, SpaceWeatherEvent } from '../../nasa/types';

/**
 * Mission definitions are DATA + small pure rule functions.
 * The same MissionEngine runs every mission; missions only change the
 * starting conditions, events, goals, scoring and explanations.
 */

export type MissionId = 'm1' | 'm2' | 'm3' | 'm4' | 'm5' | 'm6' | 'm7';
export type MissionStatus = 'running' | 'success' | 'failed';

/** A player decision, recorded for the debrief ("which decisions mattered?"). */
export interface Decision {
  timeHours: number;
  kind: 'power' | 'greenhouse' | 'action';
  target: string;
  text: string;
  from?: number;
  to?: number;
}

/** Numbers tracked during a mission so the debrief can explain what happened. */
export interface MissionStats {
  hours: number;
  minOxygenPct: number;
  minCrewSafety: number;
  generatorBelowBreakEvenHours: number;
  oxygenShortOfPowerHours: number;
  batteryEmptyHours: number;
  commsOnHours: number;
  /** simulated time when the oxygen generator first had power, or null */
  generatorStartedAt: number | null;
  minPlantHealth: number;
  /** lowest water tank level, % */
  minWaterPct: number;
}

/** Facts from outside the simulation (e.g. which buildings were visited). */
export interface MissionContext {
  visited: FacilityId[];
  /** buildings where the player opened "Discover the science" */
  learned?: FacilityId[];
  /** the player pressed "Finish" (open-ended missions only) */
  finishRequested?: boolean;
}

/** A one-off action with an explicit cost and a delayed benefit. */
export interface MissionAction {
  id: string;
  facility: FacilityId;
  title: string;
  icon: string;
  description: string;
  costText: string;
  benefitText: string;
  durationHours: number;
  canStart: (sim: SimState, run: MissionRun) => { ok: boolean; reason?: string };
  /** applies the immediate cost */
  start: (sim: SimState) => SimState;
  /** applies the benefit when the action finishes */
  complete: (sim: SimState) => SimState;
}

export interface ActiveAction {
  id: string;
  startedAt: number;
  completesAt: number;
  done: boolean;
}

export interface LiveGoal {
  text: string;
  done: boolean;
  primary?: boolean;
  /** 0..1 */
  progress?: number;
}

export interface ScoreItem {
  label: string;
  points: number;
  max: number;
  achieved: boolean;
  detail?: string;
  /** how to earn the missing points next time (shown when not full) */
  tip?: string;
}

export interface Insight {
  kind: 'good' | 'bad' | 'info';
  text: string;
}

export interface QuizQuestion {
  q: string;
  options: string[];
  correct: number;
  explain: string;
}

export interface ScienceNote {
  title: string;
  paragraphs: string[];
  sources: { label: string; url: string }[];
}

/** Outside data a mission may use when it starts (e.g. real NASA DONKI events). */
export interface MissionEnv {
  /** space-weather events from the live/cached NASA DONKI feed (may be empty) */
  spaceWeather?: SpaceWeatherEvent[];
  spaceWeatherOrigin?: FeedOrigin;
}

/** The real-world record a mission scenario is based on (shown to the player). */
export interface MissionSource {
  /** e.g. "X9.0 solar flare · 3 Oct 2024" */
  label: string;
  /** where it came from, e.g. "NASA DONKI (live)" or "NASA archive" */
  origin: string;
  /** kid-friendly reason the base raised this alert */
  explanation: string;
  link?: string;
  linkLabel?: string;
  /** the event itself, so the mission can build its alert from it */
  event: SpaceWeatherEvent;
}

export interface MissionDef {
  id: MissionId;
  number: number;
  chapter: 1 | 2 | 3;
  chapterName: string;
  title: string;
  icon: string;
  tagline: string;
  /** false = shown as "coming soon" in mission select */
  implemented: boolean;
  briefing: { from: string; lines: string[] };
  objective: string;
  conditions: { icon: string; text: string }[];
  goals: { text: string; points: number }[];
  /** simulated hours the mission lasts (null = until the objective is done) */
  durationHours: number | null;
  /** true = the player may start practice radiation drills from NASA events (free exploration) */
  allowsDrills?: boolean;
  createInitialSim: () => SimState;
  /** pick the real-world record this mission is based on (optional) */
  pickSource?: (env: MissionEnv) => MissionSource;
  /** called after every simulation step (e.g. to raise a timed alert) */
  onStep?: (sim: SimState, run: MissionRun) => SimState;
  openingEvents?: { kind: EventKind; text: string }[];
  actions?: MissionAction[];
  liveGoals: (sim: SimState, run: MissionRun, ctx: MissionContext) => LiveGoal[];
  evaluate: (sim: SimState, run: MissionRun, ctx: MissionContext) => { status: MissionStatus; reason?: string };
  /** open-ended missions: true when the player may press "Finish" */
  canFinish?: (sim: SimState, run: MissionRun, ctx: MissionContext) => boolean;
  score: (sim: SimState, run: MissionRun, ctx: MissionContext) => ScoreItem[];
  insights: (sim: SimState, run: MissionRun, ctx: MissionContext) => Insight[];
  /** ASTRA's in-mission hint — guides without making the decision */
  hint: (sim: SimState, run: MissionRun, ctx: MissionContext) => string;
  failureHint: (sim: SimState, run: MissionRun, ctx: MissionContext) => string;
  /** what Mission Control says when a reply from Earth arrives during this mission (optional) */
  earthReply?: (sim: SimState) => string;
  science: ScienceNote;
  quiz: QuizQuestion[];
}

export interface MissionResult {
  success: boolean;
  reason: string;
  score: number;
  stars: 0 | 1 | 2 | 3;
  items: ScoreItem[];
  insights: Insight[];
  hint: string | null;
}

export interface MissionRun {
  missionId: MissionId;
  startHours: number;
  status: MissionStatus;
  stats: MissionStats;
  actions: ActiveAction[];
  decisions: Decision[];
  result: MissionResult | null;
  /** the real-world record this run is based on, if any */
  source?: MissionSource;
}
