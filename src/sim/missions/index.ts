import { createInitialState } from '../initialState';
import { m1Welcome } from './m1Welcome';
import { m2Oxygen } from './m2Oxygen';
import { m3Sol214Dust } from './m3Sol214Dust';
import { m4Greenhouse } from './m4Greenhouse';
import { m5Radiation } from './m5Radiation';
import { m6LostComms } from './m6LostComms';
import { m7SaveOutpost } from './m7SaveOutpost';
import type { MissionDef, MissionId } from './types';

/** Placeholder for missions that are planned but not built yet (shown as "coming soon"). Kept for future missions. */
export function upcoming(id: MissionId, number: number, chapter: 1 | 2 | 3, chapterName: string, title: string, icon: string, tagline: string): MissionDef {
  return {
    id,
    number,
    chapter,
    chapterName,
    title,
    icon,
    tagline,
    implemented: false,
    briefing: { from: 'ASTRA', lines: [] },
    objective: '',
    conditions: [],
    goals: [],
    durationHours: 0,
    createInitialSim: () => createInitialState(),
    liveGoals: () => [],
    evaluate: () => ({ status: 'running' }),
    score: () => [],
    insights: () => [],
    hint: () => '',
    failureHint: () => '',
    science: { title: '', paragraphs: [], sources: [] },
    quiz: [],
  };
}

export const MISSIONS: MissionDef[] = [
  m1Welcome,
  m2Oxygen,
  m3Sol214Dust,
  m4Greenhouse,
  m5Radiation,
  m6LostComms,
  m7SaveOutpost,
];

export const MISSION_BY_ID = Object.fromEntries(MISSIONS.map((m) => [m.id, m])) as Record<MissionId, MissionDef>;

export function nextMission(id: MissionId): MissionDef | null {
  const i = MISSIONS.findIndex((m) => m.id === id);
  return MISSIONS[i + 1] ?? null;
}

export type { MissionDef, MissionId } from './types';
