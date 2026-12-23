import { describe, expect, it } from 'vitest';
import { advanceMission, startMission } from '../MissionEngine';
import { m6LostComms, M6, roverInDanger } from '../m6LostComms';
import { MISSIONS } from '..';
import {
  antennaLink,
  doLocalWork,
  receiveEarthReply,
  rescueRover,
  returnRover,
  sendEarthMessage,
  startAntennaRepair,
  EARTH_MOON,
  MISSION_CONTROL_THINK_S,
  messageTrip,
  STATION,
  switchToBackupAntenna,
} from '../../StationEngine';
import { STATIONS } from '../../../ui/station/stations';
import { STORIES } from '../../../ui/station/story';
import { snapshot } from '../../../ui/station/stations';
import type { SimState } from '../../types';
import type { MissionRun } from '../types';

/** These tests PLAY Lost Communication with scripted strategies. */

const ctx = { visited: [] };
const cctx = { allowsDrills: false, drillEvent: null, commsBusy: false, localWorkDone: false };
type P = { sim: SimState; run: MissionRun };
const begin = (): P => startMission(m6LostComms);
const wait = (p: P, h: number): P => advanceMission(m6LostComms, p.run, p.sim, h, ctx);
const ok = (p: P, o: { ok: true; sim: SimState } | { ok: false; error: string }): P => {
  if (!o.ok) throw new Error(o.error);
  return { ...p, sim: o.sim };
};
/** a message round trip: send, work while waiting, hear the reply (a few real seconds ≈ no sim time) */
const talk = (p: P): P => {
  const sent = ok(p, sendEarthMessage(p.sim));
  return { ...sent, sim: receiveEarthReply(doLocalWork(sent.sim)).sim };
};

describe('Lost Communication (Mission 6)', () => {
  it('is mission 6 and playable', () => {
    expect(MISSIONS[5].id).toBe('m6');
    expect(MISSIONS[5].implemented).toBe(true);
  });

  it('starts with no signal and a rover that cannot make it home', () => {
    const p = begin();
    expect(p.sim.stations.comms.antenna).toBe('broken');
    expect(antennaLink(p.sim)).toBe(0);
    expect(sendEarthMessage(p.sim).ok).toBe(false);
    expect(roverInDanger(p.sim)).toBe(true);
    const beat = STORIES.comms.beat(p.sim, snapshot(p.sim), cctx);
    expect(beat.badge).toMatch(/Signal lost/);
    expect(beat.note).toMatch(/Simulated/);
  });

  it('the comms card offers the repair and the backup antenna', () => {
    const p = begin();
    const ids = STATIONS.comms.choices.filter((c) => c.visible?.(p.sim, cctx) ?? true).map((c) => c.id);
    expect(ids).toEqual(['repair', 'backup']);
  });

  it('doing nothing fails: no contact, and the rover gets stuck', () => {
    const p = wait(begin(), 20);
    expect(p.run.status).toBe('failed');
    expect(p.sim.stations.rover.stuck).toBe(true);
  });

  it('backup antenna: instant link, but each message costs much more battery', () => {
    const p = ok(begin(), switchToBackupAntenna(begin().sim));
    const before = p.sim.resources.batteryKwh;
    const sent = ok(p, sendEarthMessage(p.sim));
    expect(before - sent.sim.resources.batteryKwh).toBeCloseTo(STATION.BACKUP_MESSAGE_KWH, 5);
    expect(STATION.BACKUP_MESSAGE_KWH).toBeGreaterThan(STATION.MESSAGE_KWH * 3);
  });

  it('repair spacewalk: costs oxygen and fixes the dish after 2 hours', () => {
    let p = begin();
    const o2 = p.sim.resources.oxygenKg;
    p = ok(p, startAntennaRepair(p.sim));
    expect(o2 - p.sim.resources.oxygenKg).toBeCloseTo(STATION.REPAIR_OXYGEN_KG, 5);
    p = wait(p, 1.5);
    expect(p.sim.stations.comms.antenna).toBe('broken');
    p = wait(p, 0.75);
    expect(p.sim.stations.comms.antenna).toBe('ok');
    expect(sendEarthMessage(p.sim).ok).toBe(true);
  });

  it('Mission Control’s reply warns about the rover when it is in danger', () => {
    const p = ok(begin(), switchToBackupAntenna(begin().sim));
    expect(m6LostComms.earthReply!(p.sim)).toMatch(/Turn it around/);
    const back = ok(p, returnRover(p.sim));
    expect(m6LostComms.earthReply!(back.sim)).toMatch(/right call/);
  });

  it('smart commander: turn the rover back, use the backup, talk to Earth → success, 3 stars', () => {
    let p = wait(begin(), 0.5);
    p = ok(p, returnRover(p.sim));
    p = ok(p, switchToBackupAntenna(p.sim));
    p = talk(p);
    p = wait(p, 20);
    expect(p.run.status).toBe('success');
    expect(p.sim.stations.rover.stuck).toBe(false);
    expect(p.run.result!.stars).toBe(3);
  });

  it('repair path also works (slower, uses oxygen)', () => {
    let p = wait(begin(), 0.5);
    p = ok(p, returnRover(p.sim));
    p = ok(p, startAntennaRepair(p.sim));
    p = wait(p, 2.25);
    p = talk(p);
    p = wait(p, 20);
    expect(p.run.status).toBe('success');
    expect(p.run.result!.items.find((i) => /within/.test(i.label))!.achieved).toBe(true);
  });

  it('pressing on: samples at the crater, then the rover gets stuck; a rescue saves it but costs oxygen and battery', () => {
    let p = ok(begin(), switchToBackupAntenna(begin().sim));
    p = talk(p);
    p = wait(p, 7);
    expect(p.sim.stations.rover.stuck).toBe(true);
    const before = p.sim.resources;
    p = ok(p, rescueRover(p.sim));
    expect(p.sim.resources.oxygenKg).toBeLessThan(before.oxygenKg);
    expect(p.sim.resources.batteryKwh).toBeLessThan(before.batteryKwh);
    p = wait(p, 20);
    expect(p.run.status).toBe('success');
    expect(p.run.result!.items.find((i) => /without a rescue/.test(i.label))!.achieved).toBe(false);
  });

  it('turning back too late is not enough', () => {
    let p = wait(begin(), M6.TRIP_HOURS / 2 - M6.TRIP_STARTED_AGO - 0.25);
    p = ok(p, returnRover(p.sim));
    p = wait(p, 20);
    expect(p.sim.stations.rover.stuck).toBe(true);
  });

  it('message timing: real light delay each way, labelled answer time at Earth in between', () => {
    const one = EARTH_MOON.ONE_WAY_SECONDS;
    expect(one).toBeCloseTo(1.28, 2);
    expect(messageTrip(one / 2)).toMatchObject({ leg: 'toEarth', pos: 0.5 });
    expect(messageTrip(one + 1).leg).toBe('atEarth');
    expect(messageTrip(one + MISSION_CONTROL_THINK_S + one / 2)).toMatchObject({ leg: 'toMoon', pos: 0.5 });
    expect(messageTrip(2 * one + MISSION_CONTROL_THINK_S + 0.01).leg).toBe('done');
  });
});
