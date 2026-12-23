/**
 * Space-weather data as used by the game.
 *
 * Events come from NASA's DONKI (Space Weather Database Of Notifications,
 * Knowledge, Information), run by the Community Coordinated Modeling Center
 * at NASA Goddard — or from the labelled archive in archive.ts when the
 * live service cannot be reached.
 *
 * IMPORTANT: DONKI describes events on the Sun and in space near Earth.
 * It does NOT measure radiation at our (pretend) Moon base, and it contains
 * no astronaut dose readings. The game never claims otherwise.
 */

/** DONKI event types the game understands. */
export type SpaceWeatherType = 'FLR' | 'CME' | 'GST' | 'SEP';

export interface SpaceWeatherEvent {
  /** DONKI id (e.g. "2024-05-11T01:10:00-FLR-001") or archive id */
  id: string;
  type: SpaceWeatherType;
  /** ISO 8601 time in UTC (flare peak, CME start, storm start, SEP time) */
  time: string;
  /** true when only the date is known (archive summaries) */
  dateOnly?: boolean;
  /** kid-friendly one-line title */
  title: string;
  /** flare class, e.g. "X9.0" (FLR only) */
  classType?: string;
  /** CME speed in km/s, from the most accurate DONKI analysis (CME only) */
  speedKmS?: number;
  /** highest Kp index reported (GST only, 0–9) */
  maxKp?: number;
  /** extra plain-language detail (archive summaries) */
  detail?: string;
  /** where on the Sun, e.g. "S16E61" */
  sourceLocation?: string;
  activeRegion?: number;
  /** link to the DONKI record or NASA page */
  link?: string;
  /** link text, e.g. "NASA DONKI record" */
  linkLabel?: string;
}

/** Where the events shown to the player came from. */
export type FeedOrigin = 'live' | 'cached' | 'archive';

export interface SpaceWeatherFeed {
  origin: FeedOrigin;
  /** live / cached events (empty when origin is 'archive') */
  events: SpaceWeatherEvent[];
  /** UTC date range that was asked for, e.g. 2026-10-15 … 2026-11-14 */
  rangeStart: string;
  rangeEnd: string;
  /** when the live data was downloaded (ISO), or null */
  fetchedAt: string | null;
  /** event types that failed to load (partial live data) */
  failedTypes: SpaceWeatherType[];
  /** why live data is not shown (for the 'archive' origin) */
  fallbackReason: string | null;
}
