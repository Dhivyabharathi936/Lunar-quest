import { describe, expect, it } from 'vitest';
import { createInitialState } from '../initialState';
import { crewO2PerHour, oxygenBreakEvenLevel, SIM } from '../constants';
import { netPerHour } from '../ResourceEngine';
import { runFor, stepSimulation } from '../simulation';

const withLevels = (levels: Partial<ReturnType<typeof createInitialState>['levels']>) =>
  createInitialState({ levels: { ...createInitialState().levels, ...levels } });

describe('LifeSupportEngine', () => {
  it('crew of 4 breathes 4 × 0.82 / 24 kg of oxygen per hour', () => {
    expect(crewO2PerHour(4)).toBeCloseTo((4 * 0.82) / 24);
  });

  it('break-even level: generator output equals crew breathing', () => {
    const be = oxygenBreakEvenLevel(4);
    expect(be).toBeCloseTo(0.6833, 3);
    // without plants (greenhouse off), oxygen stays constant at break-even
    const s = createInitialState({
      levels: { ...createInitialState().levels, oxygen: be, greenhouse: 0 },
    });
    const after = runFor(s, 10);
    expect(after.resources.oxygenKg).toBeCloseTo(s.resources.oxygenKg, 6);
  });

  it('TRADE-OFF: reducing life-support power saves electricity but loses oxygen', () => {
    const high = runFor(withLevels({ oxygen: 1 }), 12);
    const low = runFor(withLevels({ oxygen: 0.3 }), 12);
    expect(low.resources.oxygenKg).toBeLessThan(high.resources.oxygenKg);
    expect(low.resources.batteryKwh).toBeGreaterThan(high.resources.batteryKwh);
    // exact oxygen difference: 0.7 × 0.2 kg/h × 12 h = 1.68 kg
    expect(high.resources.oxygenKg - low.resources.oxygenKg).toBeCloseTo(1.68, 2);
  });

  it('a power shortage reduces oxygen production', () => {
    const dark = createInitialState({
      environment: { sunlight: 0, panelCondition: 1, crew: 4 },
      resources: { ...createInitialState().resources, batteryKwh: 0 },
    });
    const next = stepSimulation(dark, 1);
    const o2Lines = next.last!.rates.oxygenKg;
    expect(o2Lines.find((l) => l.label === 'Oxygen generator')).toBeUndefined();
    expect(netPerHour(o2Lines)).toBeCloseTo(-crewO2PerHour(4));
  });

  it('water recycler: off → water drains much faster', () => {
    const on = runFor(withLevels({ water: 1 }), 24);
    const off = runFor(withLevels({ water: 0 }), 24);
    expect(off.resources.waterL).toBeLessThan(on.resources.waterL);
    // crew 0.5 L/h + plants 0.42 L/h; recycler recovers 90 % of that.
    // The oxygen generator (80 % → 0.16 kg O2/h) splits 0.16 × 1.125 = 0.18 L/h of water, which is not recovered.
    const used = 0.5 + SIM.GREENHOUSE_MAX_WATER_L_PER_HOUR * 0.7;
    const split = 0.16 * SIM.WATER_PER_KG_O2;
    expect(on.resources.waterL).toBeCloseTo(110 - (used * 0.1 + split) * 24, 4);
    expect(off.resources.waterL).toBeCloseTo(110 - (used + split) * 24, 4);
  });

  it('the oxygen generator uses water: 1.125 L per kg of oxygen (H2O → O2 mass ratio)', () => {
    const s = stepSimulation(withLevels({ oxygen: 1 }), 1);
    const line = s.last!.rates.waterL.find((l) => l.label.startsWith('Oxygen generator'));
    expect(line?.perHour).toBeCloseTo(-0.2 * 1.125);
  });

  it('no water → the oxygen generator cannot make oxygen', () => {
    const s = createInitialState({ resources: { ...createInitialState().resources, waterL: 0 } });
    const next = stepSimulation(s, 1);
    expect(next.last!.rates.oxygenKg.find((l) => l.label === 'Oxygen generator')).toBeUndefined();
  });

  it('food: the crew eats 12 meals per day', () => {
    const s = withLevels({ greenhouse: 0 });
    const after = runFor({ ...s, greenhouse: { ...s.greenhouse, growth: 0 } }, 24);
    expect(after.resources.foodMeals).toBeCloseTo(90 - 12, 6);
  });
});
