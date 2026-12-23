import { DONKI_TYPES, DonkiError, fetchDonkiType, sortEvents } from './donkiClient';
import type { SpaceWeatherEvent, SpaceWeatherFeed, SpaceWeatherType } from './types';

/**
 * Loads space weather for the game:
 *   1. a recent copy saved in this browser (so we do not use up the NASA API limit), else
 *   2. live NASA DONKI data for the last 30 days, else
 *   3. the labelled archive (the game always keeps working).
 */

export const CACHE_KEY = 'lunarquest.donki.v1';
export const CACHE_MAX_AGE_MS = 6 * 60 * 60 * 1000; // 6 hours
export const LOOKBACK_DAYS = 30;

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export interface LoadOptions {
  apiKey: string;
  fetchFn?: typeof fetch;
  storage?: StorageLike | null;
  now?: Date;
  timeoutMs?: number;
}

interface CacheEntry {
  fetchedAt: string;
  rangeStart: string;
  rangeEnd: string;
  events: SpaceWeatherEvent[];
  failedTypes: SpaceWeatherType[];
}

/** "2026-11-14" in UTC */
export function utcDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function dateRange(now: Date, days = LOOKBACK_DAYS): { start: string; end: string } {
  const start = new Date(now.getTime() - days * 24 * 3600 * 1000);
  return { start: utcDate(start), end: utcDate(now) };
}

function readCache(storage: StorageLike | null | undefined, now: Date): CacheEntry | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as CacheEntry;
    if (!c || !Array.isArray(c.events) || typeof c.fetchedAt !== 'string') return null;
    const age = now.getTime() - new Date(c.fetchedAt).getTime();
    if (!(age >= 0 && age < CACHE_MAX_AGE_MS)) return null;
    return c;
  } catch {
    return null;
  }
}

function writeCache(storage: StorageLike | null | undefined, entry: CacheEntry) {
  if (!storage) return;
  try {
    storage.setItem(CACHE_KEY, JSON.stringify(entry));
  } catch {
    /* storage full or blocked — not important */
  }
}

/** Kid-friendly reason for showing archived data. */
export function fallbackReasonText(errors: unknown[]): string {
  const kinds = errors.map((e) => (e instanceof DonkiError ? e.kind : 'network'));
  if (kinds.includes('rate-limit')) return 'NASA’s free data service is busy (too many requests right now), so we are showing archived events.';
  if (kinds.includes('timeout')) return 'NASA DONKI took too long to answer, so we are showing archived events.';
  if (kinds.includes('network')) return 'We could not reach NASA DONKI (no internet?), so we are showing archived events.';
  return 'NASA DONKI could not be read right now, so we are showing archived events.';
}

export async function loadSpaceWeather(opts: LoadOptions): Promise<SpaceWeatherFeed> {
  const now = opts.now ?? new Date();
  const { start, end } = dateRange(now);

  const cached = readCache(opts.storage, now);
  if (cached) {
    return {
      origin: 'cached',
      events: cached.events,
      rangeStart: cached.rangeStart,
      rangeEnd: cached.rangeEnd,
      fetchedAt: cached.fetchedAt,
      failedTypes: cached.failedTypes ?? [],
      fallbackReason: null,
    };
  }

  const results = await Promise.allSettled(
    DONKI_TYPES.map((t) => fetchDonkiType(t, start, end, opts.apiKey, opts.fetchFn ?? fetch, opts.timeoutMs)),
  );
  const events: SpaceWeatherEvent[] = [];
  const failedTypes: SpaceWeatherType[] = [];
  const errors: unknown[] = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') events.push(...r.value);
    else {
      failedTypes.push(DONKI_TYPES[i]);
      errors.push(r.reason);
    }
  });

  if (failedTypes.length === DONKI_TYPES.length) {
    return { origin: 'archive', events: [], rangeStart: start, rangeEnd: end, fetchedAt: null, failedTypes, fallbackReason: fallbackReasonText(errors) };
  }

  const sorted = sortEvents(events);
  const fetchedAt = now.toISOString();
  // only cache complete answers, so a partial failure is retried next time
  if (!failedTypes.length) writeCache(opts.storage, { fetchedAt, rangeStart: start, rangeEnd: end, events: sorted, failedTypes });
  return { origin: 'live', events: sorted, rangeStart: start, rangeEnd: end, fetchedAt, failedTypes, fallbackReason: null };
}
