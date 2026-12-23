import type { SimState } from '../types';
import type { MissionContext, MissionDef, MissionResult, MissionRun, ScoreItem } from './types';

/**
 * ScoringEngine — turns a finished mission into a score, stars and a debrief.
 *
 * Rules (the same for every mission):
 *  - Every mission lists its own objectives; their maximum points add up to 100.
 *  - Points come from the real game state and the player's actions — never a flat
 *    "you finished" bonus.
 *  - Objectives give PARTIAL points: getting halfway earns about half the points.
 *  - Each objective is counted once (duplicate labels are ignored), points never go
 *    below 0 or above that objective's maximum, and the total never exceeds 100.
 *
 * Stars (for a completed mission):
 *   ★★★  85–100
 *   ★★   60–84
 *   ★    below 60
 * A mission that is not completed gets no stars (it can be retried), but the
 * partial score and breakdown are still shown so the player sees what worked.
 */
export const STAR_THRESHOLDS = { two: 60, three: 85 } as const;
export const MAX_SCORE = 100;

export function starsFor(success: boolean, score: number): 0 | 1 | 2 | 3 {
  if (!success) return 0;
  if (score >= STAR_THRESHOLDS.three) return 3;
  if (score >= STAR_THRESHOLDS.two) return 2;
  return 1;
}

export const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/**
 * How far `value` got from `zeroAt` (0 credit) to `fullAt` (full credit), as 0..1.
 * Works both ways: ramp(battery, 0, 25) or ramp(hoursEmpty, 3, 0).
 */
export function ramp(value: number, zeroAt: number, fullAt: number): number {
  if (zeroAt === fullAt) return value >= fullAt ? 1 : 0;
  return clamp01((value - zeroAt) / (fullAt - zeroAt));
}

/** Build one objective's score line from how much of it was achieved (0..1). */
export function scoreItem(label: string, max: number, fraction: number, extra: { detail?: string; tip?: string } = {}): ScoreItem {
  const f = clamp01(fraction);
  return { label, max, points: Math.round(max * f), achieved: f >= 0.999, ...extra };
}

/** Clamp, de-duplicate and keep the order of the score lines. */
export function sanitizeItems(items: ScoreItem[]): ScoreItem[] {
  const seen = new Set<string>();
  const out: ScoreItem[] = [];
  for (const i of items) {
    if (seen.has(i.label)) continue;
    seen.add(i.label);
    const max = Math.max(0, Math.round(i.max));
    const points = Math.min(max, Math.max(0, Math.round(Number.isFinite(i.points) ? i.points : 0)));
    out.push({ ...i, max, points, achieved: i.achieved && points >= max });
  }
  return out;
}

export function totalScore(items: ScoreItem[]): number {
  return Math.min(MAX_SCORE, items.reduce((s, i) => s + i.points, 0));
}

export function computeResult(
  def: MissionDef,
  sim: SimState,
  run: MissionRun,
  ctx: MissionContext,
  success: boolean,
  reason: string,
): MissionResult {
  const items = sanitizeItems(def.score(sim, run, ctx));
  const score = totalScore(items);
  return {
    success,
    reason,
    score,
    stars: starsFor(success, score),
    items,
    insights: def.insights(sim, run, ctx),
    hint: success ? null : def.failureHint(sim, run, ctx),
  };
}
