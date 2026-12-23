import { describe, expect, it } from 'vitest';
import { MISSIONS } from '..';
import { advanceMission, startMission } from '../MissionEngine';
import { computeResult, ramp, sanitizeItems, scoreItem, starsFor, totalScore } from '../ScoringEngine';
import { m1Welcome } from '../m1Welcome';
import { FACILITIES, type FacilityId } from '../../../data/facilities';
import type { Decision, MissionContext } from '../types';

const ALL: FacilityId[] = FACILITIES.map((f) => f.id);
const choice = (station: string, id = 'x', t = 0): Decision => ({ timeHours: t, kind: 'action', target: `${station}:${id}`, text: id });

describe('Scoring rules (all missions)', () => {
  it('stars: 85–100 = 3, 60–84 = 2, below 60 = 1; an unfinished mission gets none', () => {
    expect(starsFor(true, 100)).toBe(3);
    expect(starsFor(true, 85)).toBe(3);
    expect(starsFor(true, 84)).toBe(2);
    expect(starsFor(true, 60)).toBe(2);
    expect(starsFor(true, 59)).toBe(1);
    expect(starsFor(true, 0)).toBe(1);
    expect(starsFor(false, 95)).toBe(0);
  });

  it('partial credit: halfway earns about half the points', () => {
    expect(scoreItem('a', 20, 0.5).points).toBe(10);
    expect(scoreItem('a', 20, 0.5).achieved).toBe(false);
    expect(scoreItem('a', 20, 1).achieved).toBe(true);
    expect(ramp(15, 10, 20)).toBeCloseTo(0.5);
    expect(ramp(1, 2, 0)).toBeCloseTo(0.5); // reversed: fewer empty hours is better
  });

  it('no duplicate scoring, no negative points, never above an item max or 100 in total', () => {
    const items = sanitizeItems([
      { label: 'A', points: 70, max: 60, achieved: true },
      { label: 'A', points: 60, max: 60, achieved: true },
      { label: 'B', points: -5, max: 20, achieved: false },
      { label: 'C', points: 90, max: 90, achieved: true },
    ]);
    expect(items.map((i) => i.label)).toEqual(['A', 'B', 'C']);
    expect(items[0].points).toBe(60);
    expect(items[1].points).toBe(0);
    expect(totalScore(items)).toBe(100);
  });

  it.each(MISSIONS.map((m) => [m.id, m] as const))('%s: its own objectives add up to exactly 100 points', (_id, def) => {
    const { sim, run } = startMission(def);
    const items = sanitizeItems(def.score(sim, run, { visited: [] }));
    expect(items.length).toBeGreaterThanOrEqual(4);
    expect(items.reduce((s, i) => s + i.max, 0)).toBe(100);
    expect(def.goals.reduce((s, g) => s + g.points, 0)).toBe(100);
    expect(new Set(items.map((i) => i.label)).size).toBe(items.length);
  });

  it.each(MISSIONS.map((m) => [m.id, m] as const))('%s: doing nothing never earns full marks', (_id, def) => {
    const { sim, run } = startMission(def);
    const out = advanceMission(def, run, sim, 48, { visited: [] });
    const result = out.run.result ?? computeResult(def, out.sim, out.run, { visited: [] }, false, '');
    expect(result.score).toBeLessThan(60);
  });
});

describe('Mission 1 scoring: objectives, not just visiting', () => {
  const play = (ctx: MissionContext, decisions: Decision[] = []) => {
    const { sim, run } = startMission(m1Welcome);
    return advanceMission(m1Welcome, run, sim, 0.5, ctx, decisions).run;
  };

  it('visiting all 6 buildings is worth 30 points, not 100 — and the tour waits for “Finish”', () => {
    const waiting = play({ visited: ALL });
    expect(waiting.status).toBe('running');
    expect(m1Welcome.canFinish!(startMission(m1Welcome).sim, waiting, { visited: ALL })).toBe(true);

    const r = play({ visited: ALL, finishRequested: true });
    expect(r.status).toBe('success');
    const explore = r.result!.items.find((i) => /Explored/.test(i.label))!;
    expect(explore.points).toBe(30);
    expect(r.result!.score).toBe(40); // 30 explore + 10 for a safe base, nothing else done
    expect(r.result!.stars).toBe(1);
  });

  it('cannot finish before visiting every building', () => {
    const r = play({ visited: ALL.slice(0, 5), finishRequested: true });
    expect(r.status).toBe('running');
    expect(m1Welcome.canFinish!(startMission(m1Welcome).sim, r, { visited: ALL.slice(0, 5) })).toBe(false);
  });

  it('partial: decisions and science in some buildings give part of those points', () => {
    const r = play({ visited: ALL, learned: ['habitat'], finishRequested: true }, [choice('habitat'), choice('power')]);
    const items = r.result!.items;
    expect(items.find((i) => /decisions/.test(i.label))!.points).toBe(20);
    expect(items.find((i) => /science/.test(i.label))!.points).toBe(7);
    expect(r.result!.score).toBe(30 + 20 + 7 + 10);
    expect(r.result!.stars).toBe(2);
  });

  it('no duplicate scoring: many choices in one building, or visiting twice, count once', () => {
    const r = play(
      { visited: [...ALL, 'habitat', 'habitat'], learned: ['power', 'power', 'power'], finishRequested: true },
      [choice('habitat', 'a'), choice('habitat', 'b'), choice('habitat', 'c')],
    );
    const items = r.result!.items;
    expect(items.find((i) => /Explored/.test(i.label))!.points).toBe(30);
    expect(items.find((i) => /decisions/.test(i.label))!.points).toBe(10);
    expect(items.find((i) => /science/.test(i.label))!.points).toBe(7);
  });

  it('a curious explorer gets 3 stars without the bonus drill; doing everything gives 100 and ends by itself', () => {
    const ctx = { visited: ALL, learned: ['habitat', 'power', 'greenhouse'] as FacilityId[] };
    const decisions = [choice('habitat'), choice('power'), choice('greenhouse')];
    const curious = play({ ...ctx, finishRequested: true }, decisions);
    expect(curious.result!.score).toBe(90);
    expect(curious.result!.stars).toBe(3);

    const drill: Decision[] = [
      ...decisions,
      { timeHours: 1, kind: 'action', target: 'radiation-drill', text: 'drill' },
      { timeHours: 1.1, kind: 'action', target: 'shelter:inside', text: 'inside' },
    ];
    const all = play(ctx, drill);
    expect(all.status).toBe('success');
    expect(all.result!.score).toBe(100);
  });

  it('starting the drill but not sheltering earns half of the drill points', () => {
    const r = play({ visited: ALL, finishRequested: true }, [{ timeHours: 1, kind: 'action', target: 'radiation-drill', text: 'drill' }]);
    expect(r.result!.items.find((i) => /drill/.test(i.label))!.points).toBe(5);
  });

  it('every missed point comes with a tip', () => {
    const r = play({ visited: ALL, finishRequested: true });
    for (const i of r.result!.items) if (i.points < i.max) expect(i.tip).toBeTruthy();
  });
});
