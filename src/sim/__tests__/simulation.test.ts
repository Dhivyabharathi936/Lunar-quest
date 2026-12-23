import { describe, expect, it } from 'vitest';
import { createInitialState } from '../initialState';
import { applyChanges, CAPACITY, RESOURCE_KEYS } from '../ResourceEngine';
import { runFor, stepSimulation } from '../simulation';
import { computeIndicators } from '../indicators';
import { forecast } from '../forecast';
import { SIM } from '../constants';
import type { SimState } from '../types';

const allOn = (s: SimState): SimState => ({ ...s, levels: { essentials: 1, oxygen: 1, water: 1, comms: 1, greenhouse: 1, rover: 1 } });

describe('ResourceEngine', () => {
  it('never lets a resource go below zero, and reports the shortfall', () => {
    const s = createInitialState();
    const r = applyChanges(s.resources, { oxygenKg: -20 });
    expect(r.resources.oxygenKg).toBe(0);
    expect(r.shortfall.oxygenKg).toBeCloseTo(11);
  });

  it('never fills a tank above its capacity, and reports the overflow', () => {
    const s = createInitialState();
    const r = applyChanges(s.resources, { foodMeals: 500 });
    expect(r.resources.foodMeals).toBe(CAPACITY.foodMeals);
    expect(r.overflow.foodMeals).toBeCloseTo(90 + 500 - 150);
  });
});

describe('Time-step simulation', () => {
  it('is deterministic: the same decisions always give the same result', () => {
    const a = runFor(allOn(createInitialState()), 30);
    const b = runFor(allOn(createInitialState()), 30);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('advances simulated time', () => {
    expect(runFor(createInitialState(), 5).timeHours).toBeCloseTo(11);
  });

  it('keeps every resource within [0, capacity] in extreme scenarios', () => {
    const extreme: SimState[] = [
      allOn(createInitialState({ environment: { sunlight: 0, panelCondition: 1, crew: 4 } })),
      createInitialState({ levels: { essentials: 1, oxygen: 0, water: 0, comms: 0, greenhouse: 0, rover: 0 } }),
      allOn(createInitialState({ environment: { sunlight: 1, panelCondition: 1, crew: 8 } })),
    ];
    for (const s of extreme) {
      let cur = s;
      for (let i = 0; i < 400; i++) {
        cur = stepSimulation(cur, 0.5);
        for (const k of RESOURCE_KEYS) {
          expect(cur.resources[k]).toBeGreaterThanOrEqual(0);
          expect(cur.resources[k]).toBeLessThanOrEqual(CAPACITY[k] + 1e-9);
          expect(Number.isFinite(cur.resources[k])).toBe(true);
        }
      }
    }
  });

  it('energy bookkeeping balances: solar = used + stored + wasted (when not using the battery)', () => {
    const s = stepSimulation(createInitialState(), 1);
    const p = s.last!.power;
    expect(p.solarKw).toBeCloseTo(p.totalSuppliedKw + p.batteryKw + p.spilledKw);
  });

  it('oxygen running out is handled explicitly: failure time is tracked and an event fires once', () => {
    const s = createInitialState({
      resources: { ...createInitialState().resources, oxygenKg: 0.5 },
      levels: { ...createInitialState().levels, oxygen: 0, greenhouse: 0 },
    });
    const after = runFor(s, 10);
    expect(after.resources.oxygenKg).toBe(0);
    // 0.5 kg lasts 0.5 / 0.1367 ≈ 3.66 h, then empty for ≈ 6.3 h (counted in 0.25 h steps)
    expect(after.failures.oxygenEmptyHours).toBeGreaterThan(6);
    expect(after.failures.oxygenEmptyHours).toBeLessThan(6.6);
    expect(after.events.filter((e) => e.text === 'Oxygen has run out!').length).toBe(1);
    expect(computeIndicators(after).crewSafety.value).toBeLessThanOrEqual(30);
  });

  it('a power shortage creates one clear event, and another when it ends', () => {
    const night = createInitialState({
      environment: { sunlight: 0, panelCondition: 1, crew: 4 },
      resources: { ...createInitialState().resources, batteryKwh: 1 },
    });
    let s = runFor(night, 2);
    expect(s.events.some((e) => e.text.startsWith('Not enough power!'))).toBe(true);
    s = runFor({ ...s, environment: { ...s.environment, sunlight: 1 } }, 1);
    expect(s.events[s.events.length - 1]?.text).toMatch(/Power is back to normal/);
  });

  it('rate breakdown explains every change ("why did this change?")', () => {
    const s = stepSimulation(createInitialState(), 1);
    const labels = s.last!.rates.oxygenKg.map((l) => l.label);
    expect(labels).toContain('Oxygen generator');
    expect(labels).toContain('Crew breathing (4 astronauts)');
    expect(labels).toContain('Plants breathing out');
    // the breakdown matches the actual change
    const net = s.last!.rates.oxygenKg.reduce((a, l) => a + l.perHour, 0);
    expect(s.resources.oxygenKg - 9).toBeCloseTo(net, 9);
  });
});

describe('Indicators', () => {
  it('Life Support shows the weakest of oxygen, water and food', () => {
    const s = createInitialState({ resources: { ...createInitialState().resources, waterL: 15 } });
    const ind = computeIndicators(stepSimulation(s, 0.1));
    expect(ind.lifeSupport.weakest).toBe('water');
    expect(ind.lifeSupport.value).toBeLessThanOrEqual(10);
  });

  it('Crew Safety is 100 when everything is fine and drops with low oxygen', () => {
    expect(computeIndicators(stepSimulation(createInitialState(), 0.1)).crewSafety.value).toBe(100);
    const low = createInitialState({ resources: { ...createInitialState().resources, oxygenKg: SIM.O2_CAPACITY_KG * 0.08 } });
    const ind = computeIndicators(stepSimulation(low, 0.1));
    expect(ind.crewSafety.value).toBeLessThan(70);
    expect(ind.crewSafety.risks).toContain('Oxygen critically low');
  });
});

describe('Forecast', () => {
  it('does not change the real state and predicts the first resource to run out', () => {
    const s = createInitialState({
      resources: { ...createInitialState().resources, oxygenKg: 1 },
      levels: { ...createInitialState().levels, oxygen: 0, greenhouse: 0 },
    });
    const copy = JSON.stringify(s);
    const f = forecast(s, 24);
    expect(JSON.stringify(s)).toBe(copy);
    expect(f.firstEmpty?.key).toBe('oxygenKg');
    // 1 kg / 0.1367 kg/h ≈ 7.3 h
    expect(f.firstEmpty!.atHour).toBeGreaterThan(7);
    expect(f.firstEmpty!.atHour).toBeLessThanOrEqual(8);
  });
});
