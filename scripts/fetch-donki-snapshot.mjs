// Downloads REAL NASA DONKI records and saves them as the game's archived
// fallback (src/nasa/donki-snapshot.json). Uses the same normaliser as the game.
//
//   npm run donki:snapshot                          (May 2024 — the big "Gannon" storm period)
//   npm run donki:snapshot -- 2024-10-01 2024-10-10 (any UTC date range)
//
// API key: NASA_API_KEY from the environment or from .env.local in the project root.
// This is a Node-only variable: it has no VITE_ prefix, so it never reaches the
// browser bundle. The key is never printed. Get a free key at https://api.nasa.gov/ .
// Without a key the script falls back to NASA's shared DEMO_KEY (very low rate limit).
//
// Safety:
//  - SEP (solar energetic particle) records are REQUIRED: if they fail, nothing is written.
//  - Other types (FLR, CME, GST) are attempted too. If one of them fails (e.g. NASA's FLR
//    endpoint answering 404), the snapshot is still written, the type is listed in
//    `failedTypes`, and the game fills that type from its labelled hand-curated 2024
//    archive (src/nasa/archive.ts) instead of showing nothing.
//  - On any required failure the existing file is left untouched.
//
// Requires Node 22.18+ / 23.6+ (runs the TypeScript normaliser directly).

import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { DONKI_BASE_URL, DONKI_TYPES, fetchDonkiType, sortEvents } from '../src/nasa/donkiClient.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function keyFromEnvFile() {
  const f = join(root, '.env.local');
  if (!existsSync(f)) return undefined;
  const m = /^\s*NASA_API_KEY\s*=\s*(.*?)\s*$/m.exec(readFileSync(f, 'utf8'));
  const v = m?.[1]?.replace(/^["']|["']$/g, '').trim();
  return v || undefined;
}

const envKey = process.env.NASA_API_KEY?.trim() || keyFromEnvFile();
const apiKey = envKey || 'DEMO_KEY';
/** Remove the key from any text before it is printed. */
const redact = (text) => (envKey ? String(text).split(envKey).join('[NASA_API_KEY]') : String(text));
const log = (...a) => console.log(...a.map(redact));
const fail = (...a) => console.error(...a.map(redact));

const [start = '2024-05-01', end = '2024-05-31'] = process.argv.slice(2);
if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
  fail('Dates must look like 2024-05-01, and the start must not be after the end.');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Validation: keep only records that are clearly genuine, complete DONKI records
// ---------------------------------------------------------------------------
const DONKI_LINK = /^https:\/\/([a-z0-9-]+\.)?ccmc\.gsfc\.nasa\.gov\/DONKI\//;
const ID_SHAPE = { FLR: /-FLR-\d+$/, CME: /-CME-\d+$/, GST: /-GST-\d+$/, SEP: /-SEP-\d+$/ };

/** @returns {string | null} why the record is rejected, or null when it is valid */
function problem(ev, type) {
  if (ev.type !== type) return `type ${ev.type} != ${type}`;
  if (typeof ev.id !== 'string' || !ID_SHAPE[type].test(ev.id)) return `unexpected id "${ev.id}"`;
  const t = Date.parse(ev.time);
  if (!Number.isFinite(t)) return 'missing time';
  if (t < Date.parse(`${start}T00:00:00Z`) - 86400000 || t > Date.parse(`${end}T23:59:59Z`) + 86400000) return `time ${ev.time} outside ${start}…${end}`;
  if (!ev.link || !DONKI_LINK.test(ev.link)) return 'missing NASA DONKI source link';
  if (type === 'FLR' && ev.classType !== undefined && !/^[ABCMX]\d+(\.\d+)?$/.test(ev.classType)) return `odd flare class ${ev.classType}`;
  if (type === 'CME' && ev.speedKmS !== undefined && !(ev.speedKmS > 0 && ev.speedKmS < 5000)) return `odd CME speed ${ev.speedKmS}`;
  if (type === 'GST' && ev.maxKp !== undefined && !(ev.maxKp >= 0 && ev.maxKp <= 9)) return `odd Kp ${ev.maxKp}`;
  return null;
}

log(`Fetching NASA DONKI ${DONKI_TYPES.join(', ')} for ${start} … ${end} (key: ${envKey ? 'personal NASA_API_KEY from ' + (process.env.NASA_API_KEY ? 'environment' : '.env.local') : 'DEMO_KEY'})`);

const REQUIRED = ['SEP'];
const events = [];
const counts = {};
const failedTypes = [];
let ok = true;
for (const type of DONKI_TYPES) {
  try {
    const raw = await fetchDonkiType(type, start, end, apiKey, fetch, 30000);
    const seen = new Set();
    let rejected = 0;
    for (const ev of raw) {
      const why = problem(ev, type);
      if (why || seen.has(ev.id)) {
        rejected++;
        if (why && rejected <= 3) fail(`    skipped ${type} record ${ev.id}: ${why}`);
        continue;
      }
      seen.add(ev.id);
      events.push(ev);
    }
    counts[type] = seen.size;
    log(`  ${type}: ${raw.length} records, ${seen.size} valid${rejected ? `, ${rejected} skipped` : ''}`);
  } catch (e) {
    if (REQUIRED.includes(type)) {
      fail(`  ${type}: FAILED — ${e?.message ?? e}. ${type} records are required: snapshot NOT written; the existing archive is kept.`);
      ok = false;
      break;
    }
    fail(`  ${type}: FAILED — ${e?.message ?? e}. Continuing; the game will use its labelled 2024 archive for ${type}.`);
    failedTypes.push(type);
  }
}

if (ok && !counts.SEP) log('Note: NASA DONKI recorded no SEP events in this date range.');
if (ok && events.length === 0) {
  fail('NASA DONKI returned no valid records for this range. Snapshot NOT written; the existing archive is kept.');
  ok = false;
}

if (!ok) {
  process.exitCode = 1;
} else {
  const out = {
    capturedAt: new Date().toISOString(),
    rangeStart: start,
    rangeEnd: end,
    source: {
      name: 'NASA DONKI — Space Weather Database Of Notifications, Knowledge, Information',
      provider: 'Community Coordinated Modeling Center (CCMC), NASA Goddard Space Flight Center',
      api: DONKI_BASE_URL,
      website: 'https://kauai.ccmc.gsfc.nasa.gov/DONKI/',
      note: 'Unmodified DONKI records (normalised for the game). Each event links to its NASA DONKI record.',
    },
    counts,
    failedTypes,
    events: sortEvents(events),
  };
  const file = join(root, 'src', 'nasa', 'donki-snapshot.json');
  // write to a temporary file first so a crash can never leave a half-written snapshot
  writeFileSync(file + '.tmp', JSON.stringify(out, null, 2) + '\n');
  renameSync(file + '.tmp', file);
  log(`Saved ${events.length} real DONKI records (${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}) to src/nasa/donki-snapshot.json`);
  if (failedTypes.length) log(`Not in this snapshot (NASA request failed): ${failedTypes.join(', ')} — the game uses its labelled 2024 archive for these.`);
}
