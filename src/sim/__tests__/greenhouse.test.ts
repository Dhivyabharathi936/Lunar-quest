import { describe, expect, it } from 'vitest';
import { createInitialState } from '../initialState';
import { computeGrowthFactors } from '../GreenhouseEngine';
import { SIM } from '../constants';
import { allocatePower } from '../PowerAllocationEngine';
import { runFor } from '../simulation';
import type { SimState } from '../types';

const gh = (water: number, nutrients: number) => ({ growth: 0, health: 1, waterLevel: water, nutrientLevel: nutrients, harvests: 0 });

function fullCare(): SimState {
  const s = createInitialState();
  return {
    ...s,
    levels: { ...s.levels, greenhouse: 1 },
    greenhouse: { growth: 0, health: 1, waterLevel: 1, nutrientLevel: 1, harvests: 0 },
  };
}

describe('GreenhouseEngine', () => {
  it('law of the minimum: growth is limited by the scarcest need', () => {
    const r = { waterL: 100, nutrientsKg: 5 };
    expect(computeGrowthFactors(gh(1, 1), 1, r)).toMatchObject({ growthFactor: 1, limiting: 'none' });
    expect(computeGrowthFactors(gh(1, 1), 0.4, r)).toMatchObject({ growthFactor: 0.4, limiting: 'light' });
    expect(computeGrowthFactors(gh(0.3, 1), 0.9, r)).toMatchObject({ growthFactor: 0.3, limiting: 'water' });
    expect(computeGrowthFactors(gh(1, 0.2), 0.9, r)).toMatchObject({ growthFactor: 0.2, limiting: 'nutrients' });
  });

  it('no water in the tank → plants cannot grow', () => {
    expect(computeGrowthFactors(gh(1, 1), 1, { waterL: 0, nutrientsKg: 5 }).growthFactor).toBe(0);
    expect(computeGrowthFactors(gh(1, 1), 1, { waterL: 50, nutrientsKg: 0 }).growthFactor).toBe(0);
  });

  it('with everything at 100 %, a crop is ready after 48 simulated hours', () => {
    const s = fullCare();
    const before = runFor(s, 47.5);
    expect(before.greenhouse.harvests).toBe(0);
    const after = runFor(s, 48.5);
    expect(after.greenhouse.harvests).toBe(1);
    expect(after.events.some((e) => e.text.startsWith('Harvest!'))).toBe(true);
  });

  it('harvest gives 20 meals × plant health', () => {
    const s = fullCare();
    const after = runFor(s, 48);
    const eaten = (4 * 3 * 48) / 24;
    expect(after.resources.foodMeals).toBeCloseTo(90 - eaten + SIM.HARVEST_MEALS * 1, 4);
  });

  it('TRADE-OFF: brighter grow lights → faster growth, but more electricity used', () => {
    // battery starts low so it does not hit its 40 kWh limit during the test
    const base = createInitialState({ resources: { ...createInitialState().resources, batteryKwh: 5 } });
    const dim = { ...base, levels: { ...base.levels, greenhouse: 0.4 } };
    const bright = { ...base, levels: { ...base.levels, greenhouse: 0.7 } };
    expect(allocatePower(bright, 1).totalDemandKw - allocatePower(dim, 1).totalDemandKw).toBeCloseTo(1.2);
    const d = runFor(dim, 10);
    const b = runFor(bright, 10);
    expect(b.greenhouse.growth).toBeGreaterThan(d.greenhouse.growth);
    expect(b.resources.batteryKwh).toBeLessThan(d.resources.batteryKwh);
    // exact: 1.2 kW less charging × 0.9 efficiency × 10 h = 10.8 kWh
    expect(d.resources.batteryKwh - b.resources.batteryKwh).toBeCloseTo(10.8, 6);
  });

  it('plants in the dark lose health; well-cared-for plants recover', () => {
    const s = createInitialState();
    const dark = runFor({ ...s, levels: { ...s.levels, greenhouse: 0 } }, 10);
    expect(dark.greenhouse.health).toBeCloseTo(0.9 - 0.15, 6);
    const recovered = runFor({ ...dark, levels: { ...dark.levels, greenhouse: 1 }, greenhouse: { ...dark.greenhouse, waterLevel: 1, nutrientLevel: 1 } }, 10);
    expect(recovered.greenhouse.health).toBeCloseTo(0.75 + 0.05, 6);
  });

  it('greenhouse uses water and nutrients in proportion to the settings', () => {
    const s = createInitialState();
    const after = runFor({ ...s, greenhouse: { ...s.greenhouse, nutrientLevel: 0.5 } }, 10);
    expect(after.resources.nutrientsKg).toBeCloseTo(8 - SIM.GREENHOUSE_MAX_NUTRIENTS_KG_PER_HOUR * 0.5 * 10, 6);
  });
});
