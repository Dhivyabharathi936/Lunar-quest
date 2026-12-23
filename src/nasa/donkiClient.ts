import type { SpaceWeatherEvent, SpaceWeatherType } from './types';

/**
 * Minimal NASA DONKI client.
 * API documentation: https://api.nasa.gov/ (section "DONKI").
 *
 * The data is normalised defensively: DONKI records are produced by
 * forecasters and some fields can be missing or null, so every field is
 * checked and bad records are skipped instead of crashing the game.
 */

export const DONKI_BASE_URL = 'https://api.nasa.gov/DONKI';
export const DONKI_TYPES: SpaceWeatherType[] = ['FLR', 'CME', 'GST', 'SEP'];

export type DonkiErrorKind = 'rate-limit' | 'http' | 'network' | 'timeout' | 'format';

export class DonkiError extends Error {
  readonly status: number | null;
  readonly kind: DonkiErrorKind;
  constructor(message: string, status: number | null, kind: DonkiErrorKind) {
    super(message);
    this.name = 'DonkiError';
    this.status = status;
    this.kind = kind;
  }
}

export function donkiUrl(type: SpaceWeatherType, startDate: string, endDate: string, apiKey: string): string {
  const q = new URLSearchParams({ startDate, endDate, api_key: apiKey });
  return `${DONKI_BASE_URL}/${type}?${q.toString()}`;
}

/** Fetch one DONKI endpoint and return its normalised events. */
export async function fetchDonkiType(
  type: SpaceWeatherType,
  startDate: string,
  endDate: string,
  apiKey: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs = 10000,
): Promise<SpaceWeatherEvent[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetchFn(donkiUrl(type, startDate, endDate, apiKey), { signal: ctrl.signal });
  } catch (e) {
    const aborted = (e as { name?: string })?.name === 'AbortError';
    throw new DonkiError(aborted ? 'NASA DONKI did not answer in time' : 'Could not reach NASA DONKI', null, aborted ? 'timeout' : 'network');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 429) throw new DonkiError('NASA API rate limit reached', 429, 'rate-limit');
  if (!res.ok) throw new DonkiError(`NASA DONKI answered with HTTP ${res.status}`, res.status, 'http');

  let body: unknown;
  try {
    // DONKI returns an empty body (not "[]") when there are no events
    const text = await res.text();
    body = text.trim() === '' ? [] : JSON.parse(text);
  } catch {
    throw new DonkiError('NASA DONKI sent data the game could not read', res.status, 'format');
  }
  if (!Array.isArray(body)) throw new DonkiError('NASA DONKI sent an unexpected answer', res.status, 'format');
  return normalizeDonki(type, body);
}

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** DONKI times look like "2024-05-11T01:10Z"; returns a full ISO string or undefined. */
export function parseDonkiTime(v: unknown): string | undefined {
  const s = str(v);
  if (!s) return undefined;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/** "X9.0" → { letter: 'X', magnitude: 9 } */
export function parseFlareClass(classType: string | undefined): { letter: string; magnitude: number } | null {
  if (!classType) return null;
  const m = /^([ABCMX])\s*(\d+(?:\.\d+)?)?/i.exec(classType.trim());
  if (!m) return null;
  return { letter: m[1].toUpperCase(), magnitude: m[2] ? parseFloat(m[2]) : 1 };
}

const FLARE_WORD: Record<string, string> = { X: 'Very strong', M: 'Medium', C: 'Small', B: 'Tiny', A: 'Tiny' };

function normalizeOne(type: SpaceWeatherType, r: Rec): SpaceWeatherEvent | null {
  const link = str(r.link);
  const linkLabel = link ? 'NASA DONKI record' : undefined;
  const sourceLocation = str(r.sourceLocation);
  const activeRegion = num(r.activeRegionNum);

  switch (type) {
    case 'FLR': {
      const id = str(r.flrID);
      const time = parseDonkiTime(r.peakTime) ?? parseDonkiTime(r.beginTime);
      if (!id || !time) return null;
      const classType = str(r.classType);
      const cls = parseFlareClass(classType);
      const word = cls ? FLARE_WORD[cls.letter] ?? 'A' : 'A';
      return {
        id, type, time, classType, sourceLocation, activeRegion, link, linkLabel,
        title: `${word} solar flare${classType ? ` (class ${classType})` : ''}`,
      };
    }
    case 'CME': {
      const id = str(r.activityID);
      const time = parseDonkiTime(r.startTime);
      if (!id || !time) return null;
      const analyses = Array.isArray(r.cmeAnalyses) ? r.cmeAnalyses.filter(isRec) : [];
      const best = analyses.find((a) => a.isMostAccurate === true) ?? analyses[0];
      const speedKmS = best ? num(best.speed) : undefined;
      return {
        id, type, time, speedKmS, sourceLocation, activeRegion, link, linkLabel,
        title: `Cloud of solar gas (CME)${speedKmS ? ` — ${Math.round(speedKmS).toLocaleString('en-US')} km/s` : ''}`,
      };
    }
    case 'GST': {
      const id = str(r.gstID);
      const time = parseDonkiTime(r.startTime);
      if (!id || !time) return null;
      const kps = (Array.isArray(r.allKpIndex) ? r.allKpIndex : []).filter(isRec).map((k) => num(k.kpIndex)).filter((k): k is number => k !== undefined);
      const maxKp = kps.length ? Math.max(...kps) : undefined;
      return {
        id, type, time, maxKp, link, linkLabel,
        title: `Geomagnetic storm on Earth${maxKp !== undefined ? ` (Kp ${maxKp})` : ''}`,
      };
    }
    case 'SEP': {
      const id = str(r.sepID);
      const time = parseDonkiTime(r.eventTime);
      if (!id || !time) return null;
      return { id, type, time, link, linkLabel, title: 'Burst of fast solar particles (SEP)' };
    }
  }
}

/** Turn a raw DONKI array into game events. Malformed records are skipped. */
export function normalizeDonki(type: SpaceWeatherType, raw: unknown[]): SpaceWeatherEvent[] {
  const out: SpaceWeatherEvent[] = [];
  for (const r of raw) {
    if (!isRec(r)) continue;
    const ev = normalizeOne(type, r);
    if (ev) out.push(ev);
  }
  return out;
}

/** Newest first. */
export function sortEvents(events: SpaceWeatherEvent[]): SpaceWeatherEvent[] {
  return [...events].sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
}
