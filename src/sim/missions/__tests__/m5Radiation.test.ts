import { describe, expect, it } from 'vitest';
import { advanceMission, startMission } from '../MissionEngine';
import { m5Radiation, M5, pickAlertEvent, pickRadiationSource } from '../m5Radiation';
import { MISSIONS } from '..';
import { moveCrewInside, startOutdoorWork } from '../../StationEngine';
import { archiveEvents } from '../../../nasa/archive';
import type { SpaceWeatherEvent } from '../../../nasa/types';
import type { SimState } from '../../types';
import type { MissionEnv, MissionRun } from '../types';

/** These tests PLAY the Radiation Alert mission with scripted strategies. */

const ctx = { visited: [] };
type P = { sim: SimState; run: MissionRun };
const begin = (env: MissionEnv = {}): P => startMission(m5Radiation, env);
const wait = (p: P, h: number): P => advanceMission(m5Radiation, p.run, p.sim, h, ctx);
const inside = (p: P): P => ({ ...p, sim: moveCrewInside(p.sim) });
const outside = (p: P): P => ({ ...p, sim: startOutdoorWork(p.sim) });

// Test fixtures shaped like DONKI records (not shown to players).
const liveX: SpaceWeatherEvent = { id: '2026-11-01T10:00:00-FLR-001', type: 'FLR', time: '2026-11-01T10:00:00Z', classType: 'X1.2', title: 'flare' };
const liveGST: SpaceWeatherEvent = { id: '2026-11-05T00:00:00-GST-001', type: 'GST', time: '2026-11-05T00:00:00Z', maxKp: 7, title: 'storm' };
const LIVE: MissionEnv = { spaceWeather: [liveGST, liveX], spaceWeatherOrigin: 'live' };

/** Work until the storm is close, shelter, then go back out when it is over. */
function smart(env: MissionEnv = {}): P {
  let p = wait(begin(env), M5.ALERT_AT + 0.25);
  p = wait(p, p.sim.radiation.startsAt - p.sim.timeHours - 0.5);
  p = inside(p);
  p = wait(p, p.sim.radiation.endsAt - p.sim.timeHours + 0.25);
  p = outside(p);
  return wait(p, 20);
}

describe('Radiation Alert (Mission 5)', () => {
  it('is mission 5 and playable', () => {
    expect(MISSIONS[4].id).toBe('m5');
    expect(MISSIONS[4].implemented).toBe(true);
  });

  it('uses a live DONKI event when one is loaded, and ignores geomagnetic storms', () => {
    const src = pickRadiationSource(LIVE);
    expect(src.event.id).toBe(liveX.id);
    expect(src.origin).toMatch(/DONKI \(live data\)/);
    expect(pickAlertEvent([liveGST])).toBeNull();
  });

  it('falls back to the labelled NASA archive — never an invented event', () => {
    const src = pickRadiationSource({});
    expect(archiveEvents().map((e) => e.id)).toContain(src.event.id);
    expect(src.origin).toMatch(/Archived NASA/);
  });

  it('the alert comes partway through, is labelled simulated and names the real event', () => {
    let p = begin(LIVE);
    p = wait(p, M5.ALERT_AT - 0.5);
    expect(p.sim.radiation.phase).toBe('clear');
    p = wait(p, 0.75);
    expect(p.sim.radiation.phase).toBe('incoming');
    expect(p.sim.radiation.sourceLabel).toMatch(/X1\.2 solar flare/);
    expect(p.sim.events.some((e) => /simulated, inspired by: X1\.2/.test(e.text))).toBe(true);
  });

  it('raises only one alert', () => {
    const p = smart();
    expect(p.sim.events.filter((e) => e.text.includes('Storm expected')).length).toBe(1);
  });

  it('staying outside fails the mission', () => {
    const p = wait(begin(), 20);
    expect(p.run.status).toBe('failed');
    expect(p.run.result!.reason).toMatch(/outside/);
  });

  it('hiding all mission long is safe but earns little science (the trade-off)', () => {
    const p = wait(inside(begin()), 20);
    expect(p.run.status).toBe('success');
    expect(p.sim.stations.science).toBeLessThan(M5.SCIENCE_GOAL);
    expect(p.run.result!.items.find((i) => /science/.test(i.label))!.achieved).toBe(false);
  });

  it('a smart crew is safe AND collects science (archive and live)', () => {
    for (const env of [{}, LIVE]) {
      const p = smart(env);
      expect(p.run.status).toBe('success');
      expect(p.sim.failures.radiationExposedHours).toBe(0);
      expect(p.sim.stations.science).toBeGreaterThanOrEqual(M5.SCIENCE_GOAL);
      expect(p.run.result!.stars).toBe(3);
    }
  });

  it('the debrief names the real event and says the base alert is simulated', () => {
    const text = smart(LIVE).run.result!.insights.map((i) => i.text).join(' ');
    expect(text).toMatch(/X1\.2 solar flare/);
    expect(text).toMatch(/NASA DONKI \(live data\)/);
    expect(text).toMatch(/does not measure radiation/);
  });
});
