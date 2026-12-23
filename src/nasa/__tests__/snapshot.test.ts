import { describe, expect, it } from 'vitest';
import snapshot from '../donki-snapshot.json';
import { archiveEvents, archiveHighlights, archiveInfo, CURATED_EVENTS, curatedFillTypes } from '../archive';
import type { SpaceWeatherEvent } from '../types';

/** Checks the saved DONKI snapshot (made by `npm run donki:snapshot`). */

const snap = snapshot as { capturedAt: string | null; events: SpaceWeatherEvent[]; failedTypes?: string[]; source?: { name: string; provider: string } };
const hasSnapshot = snap.events.length > 0;

describe('DONKI snapshot', () => {
  it.runIf(hasSnapshot)('every record is a genuine DONKI record with a NASA DONKI source link', () => {
    for (const e of snap.events) {
      expect(e.link).toMatch(/^https:\/\/([a-z0-9-]+\.)?ccmc\.gsfc\.nasa\.gov\/DONKI\//);
      expect(e.id).toMatch(new RegExp(`-${e.type}-\\d+$`));
      expect(Number.isFinite(Date.parse(e.time))).toBe(true);
      expect(e.linkLabel).toBe('NASA DONKI record');
    }
  });

  it.runIf(hasSnapshot)('contains SEP records and names its source', () => {
    expect(snap.events.some((e) => e.type === 'SEP')).toBe(true);
    expect(snap.source?.name).toMatch(/DONKI/);
    expect(snap.source?.provider).toMatch(/Community Coordinated Modeling Center/);
  });

  it.runIf(hasSnapshot)('never contains an API key', () => {
    expect(JSON.stringify(snapshot)).not.toMatch(/api_key|DEMO_KEY/);
  });

  it('types NASA could not supply are filled from the labelled curated archive', () => {
    const fill = curatedFillTypes();
    const events = archiveEvents();
    for (const t of fill) expect(events.some((e) => e.type === t && CURATED_EVENTS.includes(e))).toBe(true);
    // curated events only appear for the missing types
    for (const e of events) if (CURATED_EVENTS.includes(e) && hasSnapshot) expect(fill).toContain(e.type);
    if (fill.length) expect(archiveInfo().description).toMatch(/summarised from NASA web pages/);
  });

  it('highlights put one notable event of each type first', () => {
    const top = archiveHighlights().slice(0, 4).map((e) => e.type);
    expect(new Set(top).size).toBe(top.length);
    expect(archiveHighlights().length).toBe(archiveEvents().length);
  });
});
