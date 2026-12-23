import { describe, expect, it } from 'vitest';
import { createInitialState } from '../initialState';
import { runFor } from '../simulation';
import { computeIndicators } from '../indicators';
import { planFromEvent, RADIATION, radiationRisk, scheduleAlert, setCrewSheltered, stormOverlap } from '../RadiationEventEngine';
import { startAction, startMission } from '../missions/MissionEngine';
import { m2Oxygen } from '../missions/m2Oxygen';
import { CURATED_EVENTS } from '../../nasa/archive';
import type { SpaceWeatherEvent } from '../../nasa/types';

const ev = (e: Partial<SpaceWeatherEvent>): SpaceWeatherEvent => ({ id: 't', type: 'FLR', time: '2024-10-03T12:18:00.000Z', title: 't', ...e });

describe('RadiationEventEngine — alert rules', () => {
  it('X-class flare → warning, M → watch, C → no alert', () => {
    expect(planFromEvent(ev({ classType: 'X9.0' })).plan?.level).toBe('warning');
    expect(planFromEvent(ev({ classType: 'M2.4' })).plan?.level).toBe('watch');
    const c = planFromEvent(ev({ classType: 'C5.0' }));
    expect(c.plan).toBeNull();
    expect(c.explanation).toMatch(/small/);
  });

  it('SEP → warning; CME depends on speed; geomagnetic storm → no shelter needed', () => {
    expect(planFromEvent(ev({ type: 'SEP' })).plan?.level).toBe('warning');
    expect(planFromEvent(ev({ type: 'CME', speedKmS: 1500 })).plan?.level).toBe('warning');
    expect(planFromEvent(ev({ type: 'CME', speedKmS: 700 })).plan?.level).toBe('watch');
    expect(planFromEvent(ev({ type: 'CME', speedKmS: 300 })).plan).toBeNull();
    expect(planFromEvent(ev({ type: 'CME' })).plan).toBeNull();
    const g = planFromEvent(ev({ type: 'GST', maxKp: 9 }));
    expect(g.plan).toBeNull();
    expect(g.explanation).toMatch(/not the same as a radiation storm/);
  });

  it('names the real event that inspired the alert', () => {
    expect(planFromEvent(ev({ classType: 'X9.0' })).plan?.sourceLabel).toBe('X9.0 solar flare · 3 Oct 2024');
  });

  it('works for every archived event without crashing', () => {
    for (const e of CURATED_EVENTS) expect(planFromEvent(e).explanation.length).toBeGreaterThan(10);
  });
});

describe('RadiationEventEngine — simulation', () => {
  const warning = planFromEvent(ev({ classType: 'X9.0' })).plan!;
  const { leadHours, durationHours } = RADIATION.WARNING;

  it('goes incoming → storm → clear at the right simulated times', () => {
    const s0 = scheduleAlert(createInitialState(), warning);
    expect(s0.radiation.phase).toBe('incoming');
    expect(s0.radiation.startsAt).toBe(s0.timeHours + leadHours);
    expect(s0.events[s0.events.length - 1].text).toMatch(/RADIATION WARNING \(simulated/);

    const s1 = runFor(s0, leadHours + 0.25);
    expect(s1.radiation.phase).toBe('storm');
    const s2 = runFor(s1, durationHours);
    expect(s2.radiation.phase).toBe('clear');
    expect(s2.events.some((e) => /storm is over/.test(e.text))).toBe(true);
  });

  it('counts the whole storm as unsafe when the crew stays outside', () => {
    const s = runFor(scheduleAlert(createInitialState(), warning), leadHours + durationHours + 1);
    expect(s.failures.radiationExposedHours).toBeCloseTo(durationHours, 6);
  });

  it('counts nothing when the crew shelters in time', () => {
    const s = runFor(setCrewSheltered(scheduleAlert(createInitialState(), warning), true), leadHours + durationHours + 1);
    expect(s.failures.radiationExposedHours).toBe(0);
  });

  it('counts only the time before the crew reached the shelter', () => {
    let s = runFor(scheduleAlert(createInitialState(), warning), leadHours + 1.5);
    s = setCrewSheltered(s, true);
    s = runFor(s, durationHours);
    expect(s.failures.radiationExposedHours).toBeCloseTo(1.5, 6);
  });

  it('lowers Crew Safety only while unsheltered', () => {
    const base = createInitialState();
    const before = computeIndicators(runFor(base, 0.25)).crewSafety.value;
    const storm = runFor(scheduleAlert(base, warning), leadHours + 0.5);
    expect(computeIndicators(storm).crewSafety.value).toBe(before - RADIATION.RISK_STORM.warning);
    expect(computeIndicators(setCrewSheltered(storm, true)).crewSafety.value).toBe(before);
    expect(radiationRisk(setCrewSheltered(storm, true).radiation)).toBeNull();
  });

  it('stormOverlap measures the overlap of a time window with the storm', () => {
    const r = { phase: 'storm' as const, level: 'warning' as const, startsAt: 10, endsAt: 16, crewSheltered: false, sourceLabel: null };
    expect(stormOverlap(r, 8, 11)).toBe(1);
    expect(stormOverlap(r, 12, 13)).toBe(1);
    expect(stormOverlap(r, 15.5, 20)).toBe(0.5);
    expect(stormOverlap(r, 0, 5)).toBe(0);
  });

  it('is deterministic', () => {
    const a = runFor(scheduleAlert(createInitialState(), warning), 12);
    const b = runFor(scheduleAlert(createInitialState(), warning), 12);
    expect(a).toEqual(b);
  });

  it('blocks the Mission 2 spacewalk while a radiation alert is active', () => {
    const { sim, run } = startMission(m2Oxygen);
    const alerted = scheduleAlert(sim, warning);
    const r = startAction(m2Oxygen, run, alerted, 'clean-panels');
    expect(r.error).toMatch(/Radiation alert/);
  });
});
