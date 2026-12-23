import { describe, expect, it } from 'vitest';
import { DonkiError, donkiUrl, fetchDonkiType, normalizeDonki, parseDonkiTime, parseFlareClass } from '../donkiClient';
import { CACHE_KEY, CACHE_MAX_AGE_MS, dateRange, loadSpaceWeather, type StorageLike } from '../spaceWeatherService';
import { archiveEvents, archiveInfo, CURATED_EVENTS } from '../archive';

/**
 * NOTE: the records below are SYNTHETIC test fixtures shaped like DONKI
 * responses. They are only used to test parsing and are never shown in the game.
 */
const FLR = [
  { flrID: 'TEST-FLR-1', beginTime: '2030-01-02T03:00Z', peakTime: '2030-01-02T03:10Z', classType: 'X2.1', sourceLocation: 'N10W20', activeRegionNum: 99999, link: 'https://example.test/flr1' },
  { flrID: 'TEST-FLR-2', beginTime: '2030-01-03T00:00Z', peakTime: null, classType: 'M1.0', activeRegionNum: null },
  { flrID: null, peakTime: '2030-01-04T00:00Z' }, // no id → skipped
  { flrID: 'TEST-FLR-BAD', peakTime: 'not a date' }, // bad time → skipped
  'garbage',
  null,
];
const CME = [
  {
    activityID: 'TEST-CME-1',
    startTime: '2030-01-05T10:00Z',
    cmeAnalyses: [
      { isMostAccurate: false, speed: 400 },
      { isMostAccurate: true, speed: 1234.5 },
    ],
  },
  { activityID: 'TEST-CME-2', startTime: '2030-01-06T10:00Z', cmeAnalyses: null },
];
const GST = [{ gstID: 'TEST-GST-1', startTime: '2030-01-07T00:00Z', allKpIndex: [{ kpIndex: 6 }, { kpIndex: 7.67 }, { kpIndex: null }] }];
const SEP = [{ sepID: 'TEST-SEP-1', eventTime: '2030-01-08T12:00Z', instruments: [{ displayName: 'TEST' }] }];

function response(status: number, body: string): Response {
  return new Response(body, { status, headers: { 'content-type': 'application/json' } });
}

const BODIES: Record<string, unknown> = { FLR, CME, GST, SEP };
/** fake fetch that answers each DONKI endpoint; `fail` lists types to fail with `status` */
function fakeFetch(fail: string[] = [], status = 429, calls: string[] = []): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const type = /DONKI\/(\w+)\?/.exec(url)![1];
    if (fail.includes(type)) return response(status, '{"error":"x"}');
    return response(200, JSON.stringify(BODIES[type]));
  }) as typeof fetch;
}

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

const NOW = new Date('2030-01-10T12:00:00Z');

describe('DONKI normalisation', () => {
  it('parses DONKI time strings', () => {
    expect(parseDonkiTime('2024-05-11T01:10Z')).toBe('2024-05-11T01:10:00.000Z');
    expect(parseDonkiTime('nope')).toBeUndefined();
    expect(parseDonkiTime(null)).toBeUndefined();
  });

  it('parses flare classes', () => {
    expect(parseFlareClass('X9.0')).toEqual({ letter: 'X', magnitude: 9 });
    expect(parseFlareClass('m1.5')).toEqual({ letter: 'M', magnitude: 1.5 });
    expect(parseFlareClass('???')).toBeNull();
    expect(parseFlareClass(undefined)).toBeNull();
  });

  it('normalises flares and skips malformed records', () => {
    const ev = normalizeDonki('FLR', FLR);
    expect(ev.map((e) => e.id)).toEqual(['TEST-FLR-1', 'TEST-FLR-2']);
    expect(ev[0]).toMatchObject({ type: 'FLR', classType: 'X2.1', time: '2030-01-02T03:10:00.000Z', activeRegion: 99999, title: 'Very strong solar flare (class X2.1)' });
    // falls back to beginTime when peakTime is missing
    expect(ev[1].time).toBe('2030-01-03T00:00:00.000Z');
    expect(ev[1].activeRegion).toBeUndefined();
  });

  it('uses the most accurate CME speed', () => {
    const ev = normalizeDonki('CME', CME);
    expect(ev[0].speedKmS).toBe(1234.5);
    expect(ev[1].speedKmS).toBeUndefined();
  });

  it('takes the highest Kp of a geomagnetic storm', () => {
    expect(normalizeDonki('GST', GST)[0].maxKp).toBe(7.67);
  });

  it('normalises SEP events', () => {
    expect(normalizeDonki('SEP', SEP)[0]).toMatchObject({ id: 'TEST-SEP-1', type: 'SEP' });
  });
});

describe('DONKI client', () => {
  it('builds the API URL with dates and key', () => {
    const u = donkiUrl('FLR', '2030-01-01', '2030-01-31', 'KEY123');
    expect(u).toBe('https://api.nasa.gov/DONKI/FLR?startDate=2030-01-01&endDate=2030-01-31&api_key=KEY123');
  });

  it('treats an empty body as "no events"', async () => {
    const f = (async () => response(200, '')) as typeof fetch;
    await expect(fetchDonkiType('SEP', 'a', 'b', 'k', f)).resolves.toEqual([]);
  });

  it('reports rate limits, HTTP errors, network errors and bad data', async () => {
    const kindOf = async (f: typeof fetch) => {
      try {
        await fetchDonkiType('FLR', 'a', 'b', 'k', f);
        return 'no error';
      } catch (e) {
        return (e as DonkiError).kind;
      }
    };
    expect(await kindOf((async () => response(429, '')) as typeof fetch)).toBe('rate-limit');
    expect(await kindOf((async () => response(503, '')) as typeof fetch)).toBe('http');
    expect(await kindOf((async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch)).toBe('network');
    expect(await kindOf((async () => response(200, '{"not":"an array"}')) as typeof fetch)).toBe('format');
    expect(await kindOf((async () => response(200, '<html>')) as typeof fetch)).toBe('format');
  });

  it('times out instead of hanging', async () => {
    const hang = ((_: unknown, init?: RequestInit) =>
      new Promise((_r, reject) => init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))))) as typeof fetch;
    await expect(fetchDonkiType('FLR', 'a', 'b', 'k', hang, 20)).rejects.toMatchObject({ kind: 'timeout' });
  });
});

describe('space-weather service', () => {
  it('asks for the last 30 days', () => {
    expect(dateRange(NOW)).toEqual({ start: '2029-12-11', end: '2030-01-10' });
  });

  it('loads live data from all four DONKI endpoints, newest first, and caches it', async () => {
    const storage = memoryStorage();
    const calls: string[] = [];
    const feed = await loadSpaceWeather({ apiKey: 'K', fetchFn: fakeFetch([], 429, calls), storage, now: NOW });
    expect(calls).toHaveLength(4);
    expect(feed.origin).toBe('live');
    expect(feed.events).toHaveLength(6);
    expect(feed.events[0].id).toBe('TEST-SEP-1');
    expect(feed.fallbackReason).toBeNull();
    expect(storage.data.has(CACHE_KEY)).toBe(true);
  });

  it('uses the saved copy for 6 hours, then asks NASA again', async () => {
    const storage = memoryStorage();
    await loadSpaceWeather({ apiKey: 'K', fetchFn: fakeFetch(), storage, now: NOW });
    const calls: string[] = [];
    const later = new Date(NOW.getTime() + 60 * 60 * 1000);
    const cached = await loadSpaceWeather({ apiKey: 'K', fetchFn: fakeFetch([], 429, calls), storage, now: later });
    expect(cached.origin).toBe('cached');
    expect(calls).toHaveLength(0);
    const expired = new Date(NOW.getTime() + CACHE_MAX_AGE_MS + 1000);
    const fresh = await loadSpaceWeather({ apiKey: 'K', fetchFn: fakeFetch([], 429, calls), storage, now: expired });
    expect(fresh.origin).toBe('live');
    expect(calls).toHaveLength(4);
  });

  it('falls back to the labelled archive when NASA is rate-limited', async () => {
    const feed = await loadSpaceWeather({ apiKey: 'K', fetchFn: fakeFetch(['FLR', 'CME', 'GST', 'SEP'], 429), storage: memoryStorage(), now: NOW });
    expect(feed.origin).toBe('archive');
    expect(feed.events).toEqual([]);
    expect(feed.fallbackReason).toMatch(/busy/);
  });

  it('falls back to the archive when offline', async () => {
    const offline = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    const feed = await loadSpaceWeather({ apiKey: 'K', fetchFn: offline, storage: null, now: NOW });
    expect(feed.origin).toBe('archive');
    expect(feed.fallbackReason).toMatch(/could not reach/i);
  });

  it('shows partial live data, says what is missing, and does not cache it', async () => {
    const storage = memoryStorage();
    const feed = await loadSpaceWeather({ apiKey: 'K', fetchFn: fakeFetch(['CME'], 500), storage, now: NOW });
    expect(feed.origin).toBe('live');
    expect(feed.failedTypes).toEqual(['CME']);
    expect(feed.events.some((e) => e.type === 'CME')).toBe(false);
    expect(storage.data.has(CACHE_KEY)).toBe(false);
  });

  it('survives broken browser storage', async () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const feed = await loadSpaceWeather({ apiKey: 'K', fetchFn: fakeFetch(), storage: broken, now: NOW });
    expect(feed.origin).toBe('live');
  });

  it('ignores a corrupted saved copy', async () => {
    const storage = memoryStorage();
    storage.setItem(CACHE_KEY, '{oops');
    const feed = await loadSpaceWeather({ apiKey: 'K', fetchFn: fakeFetch(), storage, now: NOW });
    expect(feed.origin).toBe('live');
  });
});

describe('archive', () => {
  it('is clearly labelled as archived', () => {
    expect(archiveInfo().label).toMatch(/Archived/);
    expect(archiveInfo().description).toMatch(/not live/);
  });

  it('every curated event is dated, typed and links to a NASA page', () => {
    expect(CURATED_EVENTS.length).toBeGreaterThanOrEqual(4);
    for (const ev of CURATED_EVENTS) {
      expect(['FLR', 'CME', 'GST', 'SEP']).toContain(ev.type);
      expect(Number.isNaN(new Date(ev.time).getTime())).toBe(false);
      expect(ev.link).toMatch(/^https:\/\/(www\.|science\.)?nasa\.gov\//);
    }
    // ids are unique
    expect(new Set(CURATED_EVENTS.map((e) => e.id)).size).toBe(CURATED_EVENTS.length);
    expect(archiveEvents().length).toBeGreaterThan(0);
  });
});
