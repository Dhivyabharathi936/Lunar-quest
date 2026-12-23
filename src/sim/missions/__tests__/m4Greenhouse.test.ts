import { describe, expect, it } from 'vitest';
import { advanceMission, startMission } from '../MissionEngine';
import { m4Greenhouse, M4 } from '../m4Greenhouse';
import { MISSIONS } from '..';
import { setGreenhouseSetting, setLevel } from '../../simulation';
import { STATIONS, snapshot } from '../../../ui/station/stations';
import { STORIES } from '../../../ui/station/story';
import type { SimState } from '../../types';
import type { MissionRun } from '../types';

/** These tests PLAY the Space Greenhouse mission with scripted strategies. */

const ctx = { visited: [] };
const cctx = { allowsDrills: false, drillEvent: null, commsBusy: false, localWorkDone: false };
type P = { sim: SimState; run: MissionRun };
const begin = (): P => startMission(m4Greenhouse);
const wait = (p: P, h: number): P => advanceMission(m4Greenhouse, p.run, p.sim, h, ctx);
const act = (p: P, f: (s: SimState) => SimState): P => ({ ...p, sim: f(p.sim) });
const balance = (l: number) => (s: SimState) => setGreenhouseSetting(setGreenhouseSetting(setLevel(s, 'greenhouse', l), 'waterLevel', l), 'nutrientLevel', l);
const finish = (p: P) => wait(p, 40);

describe('Space Greenhouse (Mission 4)', () => {
  it('is mission 4 and playable', () => {
    expect(MISSIONS[3].id).toBe('m4');
    expect(MISSIONS[3].implemented).toBe(true);
  });

  it('starts with wilting, slow plants — the story shows the problem', () => {
    const p = begin();
    const snap = snapshot(p.sim);
    expect(snap.growth).toBeLessThan(0.25);
    const beat = STORIES.greenhouse.beat(p.sim, snap, cctx);
    expect(beat.mood).toBe('problem');
    expect(beat.badge).toMatch(/wilting/);
  });

  it('doing nothing fails: no harvest in time', () => {
    const p = finish(begin());
    expect(p.run.status).toBe('failed');
    expect(p.sim.greenhouse.harvests).toBe(0);
  });

  it('bright lights alone are not enough (law of the minimum)', () => {
    const p = finish(act(begin(), (s) => setLevel(s, 'greenhouse', 1)));
    expect(p.run.status).toBe('failed');
  });

  it('balancing light, water and plant food gives a harvest', () => {
    const p = finish(act(wait(begin(), 0.5), balance(0.8)));
    expect(p.run.status).toBe('success');
    expect(p.sim.greenhouse.harvests).toBe(1);
    expect(p.run.result!.reason).toMatch(/Harvest!/);
  });

  it('trade-off: full lights + recycler with the rover charger on drain the battery', () => {
    const greedy = finish(act(wait(begin(), 0.5), (s) => setLevel(balance(1)(s), 'water', 1)));
    expect(greedy.run.status).toBe('success');
    expect(greedy.run.stats.batteryEmptyHours).toBeGreaterThan(0);
  });

  it('trade-off: watering with a weak recycler misses the water goal; turning the recycler up (power) saves it', () => {
    const dry = finish(act(wait(begin(), 0.5), (s) => setLevel(balance(0.8)(s), 'rover', 0)));
    expect(dry.run.stats.minWaterPct).toBeLessThan(M4.WATER_GOAL * 100);
    const wet = finish(act(wait(begin(), 0.5), (s) => setLevel(setLevel(balance(0.8)(s), 'rover', 0), 'water', 1)));
    expect(wet.run.stats.minWaterPct).toBeGreaterThanOrEqual(M4.WATER_GOAL * 100);
    expect(wet.run.result!.score).toBeGreaterThan(dry.run.result!.score);
  });

  it('the greenhouse station choices work in this mission', () => {
    const sim0 = begin().sim;
    const light = STATIONS.greenhouse.choices.find((x) => x.id === 'more-light')!.run(sim0, cctx);
    expect(light.sim.levels.greenhouse).toBeGreaterThan(sim0.levels.greenhouse);
    const bal = STATIONS.greenhouse.choices.find((x) => x.id === 'balance')!.run(light.sim, cctx);
    expect(snapshot(bal.sim).growth).toBeGreaterThan(snapshot(sim0).growth);
  });

  it('goals, hints and the debrief are always filled in', () => {
    const p = wait(begin(), 1);
    expect(m4Greenhouse.liveGoals(p.sim, p.run, ctx).length).toBeGreaterThan(2);
    expect(m4Greenhouse.hint(p.sim, p.run, ctx).length).toBeGreaterThan(10);
    expect(finish(p).run.result!.insights.length).toBeGreaterThan(2);
  });
});
