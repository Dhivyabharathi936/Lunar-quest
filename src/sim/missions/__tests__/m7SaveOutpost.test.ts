import { describe, expect, it } from 'vitest';
import { advanceMission, startMission } from '../MissionEngine';
import { m7SaveOutpost, M7, currentChallenge } from '../m7SaveOutpost';
import { MISSIONS } from '..';
import { setGreenhouseSetting, setLevel } from '../../simulation';
import {
  doLocalWork,
  moveCrewInside,
  receiveEarthReply,
  sendEarthMessage,
  startOutdoorWork,
  startRoverTrip,
  stowPanels,
  switchToBackupAntenna,
  unfoldPanels,
} from '../../StationEngine';
import type { SpaceWeatherEvent } from '../../../nasa/types';
import type { SimState } from '../../types';
import type { MissionEnv, MissionRun } from '../types';

/** These tests PLAY the final mission with scripted strategies. */

const ctx = { visited: [] };
type P = { sim: SimState; run: MissionRun };
type O = { ok: true; sim: SimState } | { ok: false; error: string };
const begin = (env: MissionEnv = {}): P => startMission(m7SaveOutpost, env);
const wait = (p: P, h: number): P => advanceMission(m7SaveOutpost, p.run, p.sim, h, ctx);
const act = (p: P, f: (s: SimState) => SimState): P => ({ ...p, sim: f(p.sim) });
const ok = (o: O): SimState => {
  if (!o.ok) throw new Error(o.error);
  return o.sim;
};
const until = (p: P, h: number): P => wait(p, p.run.startHours + h - p.sim.timeHours);

interface Plan {
  oxygen?: boolean;
  fold?: boolean;
  extrasDown?: boolean;
  contact?: boolean;
  shelter?: boolean;
  backToWork?: boolean;
}

/** A configurable commander, so each test can leave out one good habit. */
function play(plan: Plan, env: MissionEnv = {}): P {
  const { oxygen = true, fold = true, extrasDown = true, contact = true, shelter = true, backToWork = true } = plan;
  let p = wait(begin(env), 0.25);
  if (oxygen) p = act(p, (s) => setLevel(s, 'oxygen', 0.8));
  p = act(p, (s) => setGreenhouseSetting(setGreenhouseSetting(s, 'waterLevel', 0.6), 'nutrientLevel', 0.6));
  p = act(p, (s) => ok(startRoverTrip(s, 'short')));
  p = until(p, M7.DUST_AT - 0.25);
  if (fold) {
    p = act(p, (s) => ok(stowPanels(s)));
    if (extrasDown) p = act(p, (s) => setLevel(setLevel(s, 'greenhouse', 0.3), 'rover', 0));
    p = until(p, M7.DUST_AT + M7.DUST_HOURS + 0.25);
    p = act(p, (s) => setLevel(setLevel(ok(unfoldPanels(s)), 'greenhouse', 0.6), 'rover', 0.5));
  }
  p = until(p, M7.DISH_FAULT_AT + 0.25);
  if (contact) p = act(p, (s) => receiveEarthReply(doLocalWork(ok(sendEarthMessage(ok(switchToBackupAntenna(s)))))).sim);
  p = until(p, M7.ALERT_AT + 1);
  if (shelter) {
    p = act(p, moveCrewInside);
    p = wait(p, p.sim.radiation.endsAt - p.sim.timeHours + 0.25);
    if (backToWork) p = act(p, startOutdoorWork);
  }
  return wait(p, 40);
}
const item = (p: P, re: RegExp) => p.run.result!.items.find((i) => re.test(i.label))!;

describe('Save the Lunar Outpost (Mission 7)', () => {
  it('is mission 7, the final mission, and playable', () => {
    expect(MISSIONS[6].id).toBe('m7');
    expect(MISSIONS[6].implemented).toBe(true);
    expect(MISSIONS.every((m) => m.implemented)).toBe(true);
  });

  it('starts with the oxygen problem; the challenges arrive in order', () => {
    let p = begin();
    expect(currentChallenge(p.sim, p.run)).toBe('oxygen');
    p = until(p, M7.DUST_AT - 1);
    expect(currentChallenge(p.sim, p.run)).toBe('dust');
    p = until(p, M7.DISH_FAULT_AT + 0.3);
    expect(p.sim.stations.comms.antenna).toBe('broken');
    expect(p.sim.events.some((e) => /space rock.*simulated/.test(e.text))).toBe(true);
    p = until(p, M7.ALERT_AT + 0.3);
    expect(p.sim.radiation.phase).toBe('incoming');
    expect(currentChallenge(p.sim, p.run)).toBe('storm');
  });

  it('doing nothing fails (crew left outside in the storm)', () => {
    const p = wait(begin(), 40);
    expect(p.run.status).toBe('failed');
  });

  it('a careful commander saves the outpost with 3 stars and 100 points', () => {
    const p = play({});
    expect(p.run.status).toBe('success');
    expect(p.run.result!.score).toBe(100);
    expect(p.run.result!.stars).toBe(3);
  });

  it('trade-off: leaving the oxygen generator low costs the oxygen goal', () => {
    const p = play({ oxygen: false });
    expect(p.run.status).toBe('success');
    expect(item(p, /Oxygen/).achieved).toBe(false);
  });

  it('trade-off: not folding the panels lets the dust coat them', () => {
    const p = play({ fold: false });
    expect(p.sim.environment.panelCondition).toBeLessThan(M7.PANEL_GOAL);
    expect(item(p, /Panels/).achieved).toBe(false);
  });

  it('connected systems: folded panels drain the battery; keeping extras on leaves the base much shorter of power', () => {
    const midFold = (down: boolean) => {
      let p = wait(begin(), 0.25);
      p = act(p, (s) => setLevel(s, 'oxygen', 0.8));
      p = until(p, M7.DUST_AT - 0.25);
      const battery = p.sim.resources.batteryKwh;
      p = act(p, (s) => ok(stowPanels(s)));
      if (down) p = act(p, (s) => setLevel(setLevel(s, 'greenhouse', 0.3), 'rover', 0));
      p = wait(p, 1.5);
      return { used: battery - p.sim.resources.batteryKwh, shortage: p.sim.last!.power.shortageKw };
    };
    const careful = midFold(true);
    const greedy = midFold(false);
    expect(careful.used).toBeGreaterThan(5);
    expect(greedy.shortage).toBeGreaterThan(careful.shortage + 1);
  });

  it('no contact after the dish fault loses those points', () => {
    expect(item(play({ contact: false }), /Contact/).achieved).toBe(false);
  });

  it('staying out in the storm fails the mission', () => {
    const p = play({ shelter: false });
    expect(p.run.status).toBe('failed');
    expect(p.run.result!.reason).toMatch(/outside/);
  });

  it('forgetting to go back to work after the storm misses the science goal', () => {
    expect(item(play({ backToWork: false }), /science/).achieved).toBe(false);
  });

  it('the solar alert uses a real NASA event (live when loaded) and the debrief labels what was simulated', () => {
    const live: SpaceWeatherEvent = { id: '2026-11-02T10:00:00-SEP-001', type: 'SEP', time: '2026-11-02T10:00:00Z', title: 'SEP', link: 'https://ccmc.gsfc.nasa.gov/DONKI/view/SEP/1/-1', linkLabel: 'NASA DONKI record' };
    const p = play({}, { spaceWeather: [live], spaceWeatherOrigin: 'live' });
    expect(p.run.status).toBe('success');
    const text = p.run.result!.insights.map((i) => i.text).join(' ');
    expect(text).toMatch(/Fast solar particles · 2 Nov 2026/);
    expect(text).toMatch(/NASA DONKI \(live data\)/);
    expect(text).toMatch(/simulated practice scenarios/);
  });

  it('hints always point at the current problem', () => {
    const p = begin();
    expect(m7SaveOutpost.hint(p.sim, p.run, ctx)).toMatch(/oxygen/i);
  });
});
