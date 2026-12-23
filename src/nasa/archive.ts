import type { SpaceWeatherEvent } from './types';
import snapshot from './donki-snapshot.json';
import { parseFlareClass } from './donkiClient';

/**
 * ARCHIVED space-weather events — shown when live NASA DONKI data cannot be
 * loaded, and always available as "famous storms" for practice drills.
 *
 * Two possible sources, both clearly labelled in the game:
 *
 * 1. donki-snapshot.json — real DONKI records downloaded by
 *    `npm run donki:snapshot` (scripts/fetch-donki-snapshot.mjs). Used when
 *    it contains events.
 * 2. CURATED_EVENTS below — real 2024 events summarised by hand from NASA
 *    web pages. Every number below appears on the linked NASA page; nothing
 *    is estimated or invented. Times are converted from the US Eastern
 *    times NASA quotes into UTC (EDT = UTC−4).
 */

export interface ArchiveInfo {
  /** short label shown on the badge */
  label: string;
  /** one sentence explaining what the archive is */
  description: string;
}

export const CURATED_EVENTS: SpaceWeatherEvent[] = [
  {
    id: 'archive-2024-10-03-X9.0',
    type: 'FLR',
    time: '2024-10-03T12:18:00.000Z',
    classType: 'X9.0',
    activeRegion: 13842,
    title: 'Very strong solar flare (class X9.0)',
    detail: 'The most powerful flare of Solar Cycle 25 so far, as of NASA and NOAA’s solar-maximum announcement in October 2024.',
    link: 'https://science.nasa.gov/science-research/heliophysics/nasa-noaa-sun-reaches-maximum-phase-in-11-year-solar-cycle/',
    linkLabel: 'NASA Science',
  },
  {
    id: 'archive-2024-05-14-X8.7',
    type: 'FLR',
    time: '2024-05-14T16:51:00.000Z',
    classType: 'X8.7',
    title: 'Very strong solar flare (class X8.7)',
    detail: 'NASA’s Solar Dynamics Observatory saw this flare peak at 12:51 p.m. US Eastern time.',
    link: 'https://science.nasa.gov/blogs/solar-cycle-25/2024/05/14/strong-solar-flare-erupts-from-sun-15/',
    linkLabel: 'NASA Solar Cycle 25 blog',
  },
  {
    id: 'archive-2024-05-11-X5.8',
    type: 'FLR',
    time: '2024-05-11T01:23:00.000Z',
    classType: 'X5.8',
    title: 'Very strong solar flare (class X5.8)',
    detail: 'The strongest of eight X-class flares during the big storm of early May 2024 (9:23 p.m. US Eastern time on May 10).',
    link: 'https://science.nasa.gov/science-research/heliophysics/how-nasa-tracked-the-most-intense-solar-storm-in-decades/',
    linkLabel: 'NASA Science',
  },
  {
    id: 'archive-2024-05-10-CMEs',
    type: 'CME',
    time: '2024-05-10T00:00:00.000Z',
    dateOnly: true,
    speedKmS: 1340,
    title: 'At least seven clouds of solar gas (CMEs)',
    detail: 'From May 7 to 11, 2024, at least seven CMEs travelled toward Earth at up to 3 million mph (about 1,340 km/s) and reached Earth starting May 10.',
    link: 'https://science.nasa.gov/science-research/heliophysics/how-nasa-tracked-the-most-intense-solar-storm-in-decades/',
    linkLabel: 'NASA Science',
  },
  {
    id: 'archive-2024-05-10-G5',
    type: 'GST',
    time: '2024-05-10T00:00:00.000Z',
    dateOnly: true,
    title: 'Extreme geomagnetic storm on Earth (level G5)',
    detail: 'The highest level on the geomagnetic storm scale — not seen since 2003. Auroras were seen unusually far from the poles. NASA’s BioSentinel spacecraft found it was only a moderate solar RADIATION storm.',
    link: 'https://www.nasa.gov/general/nasas-biosentinel-studies-solar-radiation-as-earth-watches-aurora/',
    linkLabel: 'NASA BioSentinel',
  },
  {
    id: 'archive-2024-05-20-SEP',
    type: 'SEP',
    time: '2024-05-20T00:00:00.000Z',
    dateOnly: true,
    title: 'Fast solar particles reach Mars (SEP)',
    detail: 'NASA’s Curiosity rover recorded the biggest radiation surge since it landed on Mars in 2012.',
    link: 'https://science.nasa.gov/resource/curiosity-sees-streaks-and-specks-during-2024-solar-storm/',
    linkLabel: 'NASA Science',
  },
];

interface Snapshot {
  capturedAt: string | null;
  rangeStart: string | null;
  rangeEnd: string | null;
  /** event types NASA could not supply when the snapshot was made */
  failedTypes?: SpaceWeatherEvent['type'][];
  events: SpaceWeatherEvent[];
}

const snap = snapshot as Snapshot;
const TYPE_NAMES: Record<SpaceWeatherEvent['type'], string> = { FLR: 'solar flares', CME: 'solar gas clouds (CMEs)', GST: 'geomagnetic storms', SEP: 'solar particle events' };

/** Types missing from the DONKI snapshot, filled from the hand-curated NASA reports instead. */
export function curatedFillTypes(): SpaceWeatherEvent['type'][] {
  return snap.events.length ? (snap.failedTypes ?? []) : [];
}

export function archiveEvents(): SpaceWeatherEvent[] {
  if (!snap.events.length) return CURATED_EVENTS;
  const fill = curatedFillTypes();
  return [...snap.events, ...CURATED_EVENTS.filter((e) => fill.includes(e.type))].sort((a, b) => b.time.localeCompare(a.time));
}

const LETTER_RANK: Record<string, number> = { A: 0, B: 1, C: 2, M: 3, X: 4 };
/** How notable an event is within its own type (bigger = more notable). */
function notability(e: SpaceWeatherEvent): number {
  switch (e.type) {
    case 'FLR': {
      const c = parseFlareClass(e.classType);
      return c ? LETTER_RANK[c.letter] * 100 + c.magnitude : -1;
    }
    case 'CME':
      return e.speedKmS ?? -1;
    case 'GST':
      return e.maxKp ?? -1;
    case 'SEP':
      return Date.parse(e.time);
  }
}

/**
 * Archive events for display: the most notable event of each type first
 * (strongest flare, fastest CME, strongest geomagnetic storm, latest SEP),
 * then everything else, newest first. A long snapshot of similar CMEs would
 * otherwise hide the interesting events.
 */
export function archiveHighlights(): SpaceWeatherEvent[] {
  const all = archiveEvents();
  const top: SpaceWeatherEvent[] = [];
  for (const type of ['FLR', 'CME', 'GST', 'SEP'] as const) {
    const best = all.filter((e) => e.type === type).sort((a, b) => notability(b) - notability(a))[0];
    if (best) top.push(best);
  }
  return [...top, ...all.filter((e) => !top.includes(e))];
}

export function archiveInfo(): ArchiveInfo {
  if (snap.events.length && snap.capturedAt) {
    const fill = curatedFillTypes();
    return {
      label: `Archived NASA DONKI data (saved ${snap.capturedAt.slice(0, 10)})`,
      description:
        `Real DONKI records from ${snap.rangeStart} to ${snap.rangeEnd}, saved earlier — not live.` +
        (fill.length ? ` NASA could not supply ${fill.map((t) => TYPE_NAMES[t]).join(' or ')} at that time, so those come from real 2024 events summarised from NASA web pages.` : ''),
    };
  }
  return {
    label: 'Archived NASA reports (2024)',
    description: 'Real 2024 space-weather events summarised from NASA web pages — not live data.',
  };
}
