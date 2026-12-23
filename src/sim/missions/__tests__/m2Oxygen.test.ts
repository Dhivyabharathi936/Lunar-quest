import { describe, expect, it } from 'vitest';
import { advanceMission, startAction, startMission } from '../MissionEngine';
import { m2Oxygen, M2 } from '../m2Oxygen';
import { setGreenhouseSetting, setLevel } from '../../simulation';
import type { ConsumerId, SimState } from '../../types';
import type { Decision, MissionRun } from '../types';

/**
 * These tests PLAY the Oxygen Emergency mission with scripted strategies.
 * They prove the mission is winnable in more than one way, that ignoring the
 * problem fails, and that results are explained.
 */

const ctx = { visited: [] };

interface Player {
  sim: SimState;
  run: MissionRun;
  decisions: Decision[];
}

function begin(): Player {
  const { sim, run } = startMission(m2Oxygen);
  return { sim, run, decisions: [] };
}
function set(p: Player, id: ConsumerId, level: number): Player {
  const from = p.sim.levels[id];
  return {
    ...p,
    sim: setLevel(p.sim, id, level),
    decisions: [...p.decisions, { timeHours: p.sim.timeHours, kind: 'power', target: id, text: `${id} → ${level}`, from, to: level }],
  };
}
function wait(p: Player, hours: number): Player {
  const r = advanceMission(m2Oxygen, { ...p.run, decisions: [...p.run.decisions.filter((d) => d.kind === 'action'), ...p.decisions] }, p.sim, hours, ctx);
  return { ...p, sim: r.sim, run: r.run };
}
function act(p: Player, id: string): Player {
  const r = startAction(m2Oxygen, p.run, p.sim, id);
  expect(r.error).toBeUndefined();
  return { ...p, sim: r.sim, run: r.run };
}
const finish = (p: Player) => wait(p, 100);

describe('Mission 2 — Oxygen Emergency', () => {
  it('starts with the documented conditions', () => {
    const { sim, run } = startMission(m2Oxygen);
    expect(sim.resources.oxygenKg).toBe(3);
    expect(sim.levels.oxygen).toBe(0);
    expect(sim.environment.panelCondition).toBe(0.65);
    expect(run.status).toBe('running');
    expect(sim.events.map((e) => e.text)).toContain('Oxygen generator is OFF (safe mode). Oxygen is falling!');
  });

  it('doing nothing fails: the oxygen runs out, with an explanation and a hint', () => {
    const p = finish(begin());
    expect(p.run.status).toBe('failed');
    expect(p.run.result!.reason).toMatch(/oxygen ran out/i);
    expect(p.run.result!.stars).toBe(0);
    expect(p.run.result!.insights.some((i) => /never restarted/.test(i.text))).toBe(true);
    expect(p.run.result!.hint).toMatch(/turning the oxygen generator back on/);
    // 3 kg ÷ 0.137 kg/h ≈ 22 h (+ a little from plants)
    expect(p.sim.timeHours - p.run.startHours).toBeGreaterThan(20);
    expect(p.sim.timeHours - p.run.startHours).toBeLessThan(26);
  });

  it('a half-hearted generator (50%) does not reach the goal in time', () => {
    const p = finish(set(begin(), 'oxygen', 0.5));
    expect(p.run.status).toBe('failed');
    expect(p.run.result!.reason).toMatch(/Time is up/);
    expect(p.run.result!.insights.some((i) => /below 68%/.test(i.text))).toBe(true);
  });

  it('STRATEGY A — "Oxygen first": generator 100%, rover charger off → success', () => {
    let p = begin();
    p = set(p, 'oxygen', 1);
    p = set(p, 'rover', 0);
    p = finish(p);
    expect(p.run.status).toBe('success');
    expect(p.run.result!.stars).toBeGreaterThanOrEqual(1);
    expect(p.sim.resources.oxygenKg / 12).toBeGreaterThanOrEqual(0.35);
    expect(p.run.result!.insights.some((i) => /turned down Rover Charger/.test(i.text))).toBe(true);
  });

  it('STRATEGY B — "Clean the panels": spacewalk early, keep everything running → success with more bonuses', () => {
    let p = begin();
    p = set(p, 'oxygen', 1);
    p = act(p, 'clean-panels');
    expect(p.sim.resources.oxygenKg).toBeCloseTo(3 - M2.SPACEWALK_O2_KG);
    p = wait(p, M2.SPACEWALK_HOURS + 0.25);
    expect(p.sim.environment.panelCondition).toBe(M2.CLEAN_PANELS);
    expect(p.sim.events.some((e) => /clean the solar panels: done/.test(e.text))).toBe(true);
    p = finish(p);
    expect(p.run.status).toBe('success');
    const items = Object.fromEntries(p.run.result!.items.map((i) => [i.label, i.achieved]));
    expect(items['Plants kept healthy']).toBe(true);
    expect(items['Rover ready for the expedition']).toBe(true);
    expect(items['Stayed in contact with Earth']).toBe(true);
    expect(p.run.result!.stars).toBeGreaterThanOrEqual(2);
  });

  it('STRATEGY C — "Save the battery": generator 100%, greenhouse, rover and radio off → success, different bonuses', () => {
    let p = begin();
    p = set(p, 'oxygen', 1);
    p = set(p, 'rover', 0);
    p = set(p, 'greenhouse', 0);
    p = set(p, 'comms', 0);
    p = finish(p);
    expect(p.run.status).toBe('success');
    const items = Object.fromEntries(p.run.result!.items.map((i) => [i.label, i.achieved]));
    expect(items['Battery saved for the night']).toBe(true);
    // the trade-offs: plants suffered and Earth could not hear us
    expect(items['Plants kept healthy']).toBe(false);
    expect(items['Stayed in contact with Earth']).toBe(false);
  });

  it('without cleaning the panels, the best possible is 2 stars; cleaning unlocks 3 stars', () => {
    const noClean = finish(set(set(set(begin(), 'oxygen', 1), 'rover', 0), 'greenhouse', 0));
    expect(noClean.run.result!.stars).toBeLessThanOrEqual(2);
    const clean = finish(act(set(begin(), 'oxygen', 1), 'clean-panels'));
    expect(clean.run.result!.stars).toBe(3);
    // but the spacewalk had a real cost: crew safety dipped
    expect(clean.run.stats.minCrewSafety).toBeLessThan(noClean.run.stats.minCrewSafety);
  });

  it('no strategy gets every bonus for free: strategies A and C earn different bonus sets', () => {
    const a = finish(set(set(begin(), 'oxygen', 1), 'rover', 0));
    const c = finish(set(set(set(set(begin(), 'oxygen', 1), 'rover', 0), 'greenhouse', 0), 'comms', 0));
    const bonus = (p: Player) => p.run.result!.items.filter((i) => i.achieved).map((i) => i.label).sort().join('|');
    expect(bonus(a)).not.toBe(bonus(c));
  });

  it('cannot start a spacewalk without enough oxygen for the suits', () => {
    let p = begin();
    p = { ...p, sim: { ...p.sim, resources: { ...p.sim.resources, oxygenKg: 0.7 } } };
    const r = startAction(m2Oxygen, p.run, p.sim, 'clean-panels');
    expect(r.error).toMatch(/Not enough oxygen/);
  });

  it('the mission ends exactly at 36 simulated hours', () => {
    const p = finish(set(set(begin(), 'oxygen', 1), 'rover', 0));
    expect(p.sim.timeHours - p.run.startHours).toBeCloseTo(36, 6);
  });

  it('is deterministic: replaying the same decisions gives the same score', () => {
    const play = () => finish(act(set(begin(), 'oxygen', 1), 'clean-panels'));
    expect(play().run.result).toEqual(play().run.result);
  });

  it('greenhouse settings are respected inside missions', () => {
    let p = begin();
    p = { ...p, sim: setGreenhouseSetting(p.sim, 'waterLevel', 0) };
    p = wait(set(p, 'oxygen', 1), 1);
    expect(p.sim.last!.greenhouse.limiting).toBe('water');
  });
});
