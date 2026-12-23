import { describe, expect, it } from 'vitest';
import { createInitialState } from '../initialState';
import { runFor, stepSimulation } from '../simulation';
import { scheduleAlert } from '../RadiationEventEngine';
import { computeIndicators } from '../indicators';
import {
  EARTH_MOON,
  ROVER_ROUTES,
  STATION,
  freeUpSolar,
  moveCrewInside,
  planLevels,
  receiveEarthReply,
  rescueRover,
  returnRover,
  sendEarthMessage,
  spareSolarKw,
  startOutdoorWork,
  startRoverTrip,
} from '../StationEngine';
import { STATIONS, snapshot, type ChoiceContext } from '../../ui/station/stations';
import type { SimState } from '../types';

const ok = (o: ReturnType<typeof startRoverTrip>): SimState => {
  if (!o.ok) throw new Error(o.error);
  return o.sim;
};
const ctx: ChoiceContext = { allowsDrills: true, drillEvent: null, commsBusy: false, localWorkDone: false };
const run = (station: keyof typeof STATIONS, id: string, s: SimState, c: ChoiceContext = ctx) => {
  const choice = STATIONS[station].choices.find((x) => x.id === id)!;
  expect(choice.blocked(s, c)).toBeNull();
  return choice.run(s, c);
};

describe('StationEngine — rover', () => {
  it('short trip uses rover battery, collects a sample and earns science', () => {
    const s0 = createInitialState({ resources: { ...createInitialState().resources, roverBatteryKwh: 10 } });
    let s = ok(startRoverTrip(s0, 'short'));
    expect(s.levels.rover).toBe(0);
    s = runFor(s, ROVER_ROUTES.short.hours + 0.25);
    expect(s.stations.rover.trip).toBeNull();
    expect(s.stations.rover.samples).toBe(1);
    expect(s.stations.science).toBe(STATION.SCIENCE_PER_SAMPLE);
    expect(s.resources.roverBatteryKwh).toBeCloseTo(10 - ROVER_ROUTES.short.kwh, 0);
  });

  it('long trip with too little battery gets stuck, and can be rescued', () => {
    const s0 = createInitialState({ resources: { ...createInitialState().resources, roverBatteryKwh: 5 } });
    let s = runFor(ok(startRoverTrip(s0, 'long')), ROVER_ROUTES.long.hours);
    expect(s.stations.rover.stuck).toBe(true);
    expect(s.stations.rover.samples).toBe(0);
    expect(computeIndicators(s).crewSafety.risks).toContain('The rover is stuck out on the Moon');
    expect(startRoverTrip(s, 'short').ok).toBe(false);
    const before = s.resources.batteryKwh;
    s = ok(rescueRover(s));
    expect(s.stations.rover.stuck).toBe(false);
    expect(s.resources.batteryKwh).toBeCloseTo(before - STATION.RESCUE_BATTERY_KWH);
    expect(s.resources.roverBatteryKwh).toBeCloseTo(STATION.RESCUE_ROVER_KWH);
  });

  it('turning back before the crater returns home with no samples', () => {
    let s = ok(startRoverTrip(createInitialState(), 'short'));
    s = runFor(s, 1);
    s = ok(returnRover(s));
    expect(s.stations.rover.trip!.endsAt).toBeCloseTo(s.timeHours + 1);
    s = runFor(s, 1.25);
    expect(s.stations.rover.trip).toBeNull();
    expect(s.stations.rover.samples).toBe(0);
  });

  it('no trips during a radiation alert', () => {
    const s = scheduleAlert(createInitialState(), { level: 'warning', leadHours: 2, durationHours: 6, sourceLabel: 'test' });
    expect(startRoverTrip(s, 'short').ok).toBe(false);
  });
});

describe('StationEngine — shelter and comms', () => {
  it('outdoor work earns science only while the crew is outside', () => {
    let s = runFor(startOutdoorWork(createInitialState()), 2);
    expect(s.stations.science).toBeCloseTo(2 * STATION.OUTDOOR_SCIENCE_PER_HOUR);
    s = runFor(moveCrewInside(s), 2);
    expect(s.radiation.crewSheltered).toBe(true);
    expect(s.stations.science).toBeCloseTo(2 * STATION.OUTDOOR_SCIENCE_PER_HOUR);
  });

  it('crew safety is higher inside the shelter during a storm', () => {
    const storm = scheduleAlert(createInitialState(), { level: 'warning', leadHours: 0.5, durationHours: 6, sourceLabel: 'test' });
    const outside = runFor(startOutdoorWork(storm), 1);
    const inside = runFor(moveCrewInside(storm), 1);
    expect(computeIndicators(inside).crewSafety.value).toBeGreaterThan(computeIndicators(outside).crewSafety.value);
    expect(outside.stations.science).toBeGreaterThan(inside.stations.science);
  });

  it('Earth–Moon delay is about 1.28 s each way', () => {
    expect(EARTH_MOON.ONE_WAY_SECONDS).toBeGreaterThan(1.27);
    expect(EARTH_MOON.ONE_WAY_SECONDS).toBeLessThan(1.29);
  });

  it('sending costs battery; a reply is heard only if the antenna is on', () => {
    const s0 = stepSimulation(createInitialState(), 0.1);
    const sent = sendEarthMessage(s0);
    expect(sent.ok).toBe(true);
    const s1 = (sent as { sim: SimState }).sim;
    expect(s1.resources.batteryKwh).toBeCloseTo(s0.resources.batteryKwh - STATION.MESSAGE_KWH);
    expect(receiveEarthReply(s1).heard).toBe(true);
    const off = planLevels(s1, { comms: 0 }).sim;
    const r = receiveEarthReply(off);
    expect(r.heard).toBe(false);
    expect(r.sim.stations.comms.repliesMissed).toBe(1);
    expect(sendEarthMessage(off).ok).toBe(false);
  });
});

describe('StationEngine — power helpers', () => {
  it('planLevels never plans more power than the base can deliver', () => {
    const s = createInitialState({ environment: { sunlight: 0, panelCondition: 1, crew: 4 }, resources: { ...createInitialState().resources, batteryKwh: 8 } });
    const out = planLevels(s, { greenhouse: 1, rover: 1 });
    expect(out.limited.length).toBeGreaterThan(0);
  });

  it('freeUpSolar turns extras down so the battery charges', () => {
    const s = createInitialState({ levels: { ...createInitialState().levels, rover: 1, greenhouse: 1 } });
    expect(spareSolarKw(s)).toBeLessThan(1.5);
    const out = freeUpSolar(s, 1.5);
    expect(out.reached).toBe(true);
    expect(out.sim.levels.oxygen).toBe(s.levels.oxygen); // life support untouched
    expect(snapshot(out.sim).net.batteryKwh).toBeGreaterThan(0);
  });
});

describe('Station choices change the real game state', () => {
  it('habitat: more oxygen raises the generator level and explains the trade-off', () => {
    const s = createInitialState({ levels: { ...createInitialState().levels, oxygen: 0.4 } });
    const r = run('habitat', 'more-oxygen', s);
    expect(r.sim.levels.oxygen).toBe(0.6);
    expect(r.text.length).toBeLessThan(160);
  });

  it('habitat: saving power too much warns that oxygen is falling', () => {
    const s = createInitialState({ levels: { ...createInitialState().levels, oxygen: 0.6 } });
    const r = run('habitat', 'save-power', s);
    expect(r.sim.levels.oxygen).toBe(0.4);
    expect(r.tone).toBe('warn');
  });

  it('greenhouse: more light then balance reaches the 90% objective', () => {
    let s = run('greenhouse', 'more-light', createInitialState()).sim;
    s = run('greenhouse', 'balance', s).sim;
    expect(STATIONS.greenhouse.objective(s, snapshot(s)).done).toBe(true);
  });

  it('greenhouse: more light alone is limited by water (law of the minimum)', () => {
    const r = run('greenhouse', 'more-light', createInitialState());
    expect(r.tone).toBe('warn');
  });

  it('power: switch off extras turns comms and rover charger off', () => {
    const s = createInitialState({ levels: { ...createInitialState().levels, rover: 1 } });
    const r = run('power', 'extras-off', s);
    expect(r.sim.levels.comms).toBe(0);
    expect(r.sim.levels.rover).toBe(0);
  });

  it('power: charge battery is refused at night', () => {
    const s = createInitialState({ environment: { sunlight: 0, panelCondition: 1, crew: 4 } });
    const c = STATIONS.power.choices.find((x) => x.id === 'charge')!;
    expect(c.blocked(s, ctx)).toMatch(/No sunlight/);
  });

  it('every visible choice in every station either changes the state or explains why not', () => {
    const s = stepSimulation(createInitialState(), 0.1);
    for (const [station, def] of Object.entries(STATIONS)) {
      for (const c of def.choices) {
        if (!(c.visible?.(s, ctx) ?? true) || c.blocked(s, ctx)) continue;
        if (c.id === 'drill') continue; // needs a NASA event (covered in e2e)
        const r = c.run(s, ctx);
        expect(r.text, `${station}:${c.id}`).toBeTruthy();
        if (r.tone !== 'bad') expect(r.sim, `${station}:${c.id}`).not.toBe(s);
      }
    }
  });
});
