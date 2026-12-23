import { describe, expect, it } from 'vitest';
import { createInitialState } from '../initialState';
import {
  allocatePower,
  batteryDeltaKwh,
  powerCapacityKw,
  solarOutputKw,
  totalRequestedKw,
  validateLevel,
} from '../PowerAllocationEngine';
import { CONSUMER_IDS, SIM } from '../constants';

describe('PowerAllocationEngine', () => {
  it('solar output = capacity × sunlight × panel condition', () => {
    expect(solarOutputKw({ sunlight: 1, panelCondition: 1, crew: 4 })).toBeCloseTo(12);
    expect(solarOutputKw({ sunlight: 0.5, panelCondition: 1, crew: 4 })).toBeCloseTo(6);
    expect(solarOutputKw({ sunlight: 1, panelCondition: 0.25, crew: 4 })).toBeCloseTo(3);
    expect(solarOutputKw({ sunlight: 0, panelCondition: 1, crew: 4 })).toBe(0);
  });

  it('default plan: every system fully powered, spare solar charges the battery', () => {
    const s = createInitialState();
    const p = allocatePower(s, 1);
    // 2 + 0.8×4 + 1.5 + 1 + 0.7×4 + 0 = 10.5 kW
    expect(p.totalDemandKw).toBeCloseTo(10.5);
    expect(p.totalSuppliedKw).toBeCloseTo(10.5);
    expect(p.shed).toEqual([]);
    expect(p.batteryKw).toBeCloseTo(1.5);
    expect(p.spilledKw).toBeCloseTo(0);
    for (const id of CONSUMER_IDS) expect(p.fraction[id]).toBe(1);
  });

  it('battery covers the gap when demand is higher than solar', () => {
    const s = createInitialState({ levels: { essentials: 1, oxygen: 1, water: 1, comms: 1, greenhouse: 1, rover: 1 } });
    const p = allocatePower(s, 1);
    expect(p.totalDemandKw).toBeCloseTo(14.5);
    expect(p.totalSuppliedKw).toBeCloseTo(14.5);
    expect(p.batteryKw).toBeCloseTo(-2.5);
    expect(batteryDeltaKwh(p, 1)).toBeCloseTo(-2.5);
  });

  it('at night with an empty battery, the least important systems lose power first', () => {
    const s = createInitialState({
      environment: { sunlight: 0, panelCondition: 1, crew: 4 },
      resources: { oxygenKg: 9, waterL: 110, foodMeals: 90, nutrientsKg: 8, batteryKwh: 0, roverBatteryKwh: 10 },
    });
    const p = allocatePower(s, 1);
    expect(p.totalSuppliedKw).toBe(0);
    expect(p.shortageKw).toBeCloseTo(10.5);
    expect(p.fraction.essentials).toBe(0);
  });

  it('priority order: with 6 kW available, essentials + oxygen are full, grow lights cut', () => {
    const s = createInitialState({
      environment: { sunlight: 0.5, panelCondition: 1, crew: 4 }, // 6 kW solar
      resources: { oxygenKg: 9, waterL: 110, foodMeals: 90, nutrientsKg: 8, batteryKwh: 0, roverBatteryKwh: 10 },
    });
    const p = allocatePower(s, 1);
    expect(p.solarKw).toBeCloseTo(6);
    expect(p.fraction.essentials).toBe(1); // 2 kW
    expect(p.fraction.oxygen).toBe(1); // 3.2 kW → 5.2 used
    expect(p.suppliedKw.water).toBeCloseTo(0.8); // only 0.8 of 1.5 kW left
    expect(p.fraction.comms).toBe(0);
    expect(p.fraction.greenhouse).toBe(0);
    expect(p.shed).toEqual(['water', 'comms', 'greenhouse']);
    expect(p.totalSuppliedKw).toBeCloseTo(6);
  });

  it('never supplies more than solar + battery can give', () => {
    for (const sunlight of [0, 0.2, 0.5, 0.8, 1]) {
      for (const battery of [0, 0.3, 5, 40]) {
        const s = createInitialState({
          environment: { sunlight, panelCondition: 1, crew: 4 },
          resources: { oxygenKg: 9, waterL: 110, foodMeals: 90, nutrientsKg: 8, batteryKwh: battery, roverBatteryKwh: 10 },
          levels: { essentials: 1, oxygen: 1, water: 1, comms: 1, greenhouse: 1, rover: 1 },
        });
        const dt = 0.25;
        const p = allocatePower(s, dt);
        const limit = p.solarKw + Math.min(SIM.BATTERY_MAX_RATE_KW, battery / dt);
        expect(p.totalSuppliedKw).toBeLessThanOrEqual(limit + 1e-9);
        // battery can never be drained below zero
        expect(battery + batteryDeltaKwh(p, dt)).toBeGreaterThanOrEqual(-1e-9);
      }
    }
  });

  it('full battery: spare solar power is wasted, not stored beyond capacity', () => {
    const s = createInitialState({
      resources: { oxygenKg: 9, waterL: 110, foodMeals: 90, nutrientsKg: 8, batteryKwh: SIM.BATTERY_CAPACITY_KWH, roverBatteryKwh: 10 },
    });
    const p = allocatePower(s, 1);
    expect(p.batteryKw).toBe(0);
    expect(p.spilledKw).toBeCloseTo(1.5);
  });

  it('charging loses 10 % as heat', () => {
    const s = createInitialState();
    const p = allocatePower(s, 1);
    expect(batteryDeltaKwh(p, 1)).toBeCloseTo(1.5 * 0.9);
  });
});

describe('Power allocation validation', () => {
  it('essentials cannot be switched off', () => {
    const s = createInitialState();
    const v = validateLevel(s, 'essentials', 0);
    expect(v.ok).toBe(false);
    expect(v.level).toBe(1);
  });

  it('turning a system down is always allowed', () => {
    const s = createInitialState();
    expect(validateLevel(s, 'greenhouse', 0.2)).toEqual({ level: 0.2, ok: true, message: null });
  });

  it('a plan can never exceed available power (solar + battery)', () => {
    // night, small battery → capacity = 0 + min(6, 3) = 3 kW
    const s = createInitialState({
      environment: { sunlight: 0, panelCondition: 1, crew: 4 },
      resources: { oxygenKg: 9, waterL: 110, foodMeals: 90, nutrientsKg: 8, batteryKwh: 3, roverBatteryKwh: 10 },
      levels: { essentials: 1, oxygen: 0.2, water: 0, comms: 0, greenhouse: 0, rover: 0 },
    });
    expect(powerCapacityKw(s)).toBeCloseTo(3);
    // 2 kW essentials + 0.8 kW oxygen = 2.8 kW → only 0.2 kW free
    const v = validateLevel(s, 'greenhouse', 1);
    expect(v.ok).toBe(false);
    expect(v.level).toBeCloseTo(0);
    expect(v.message).toMatch(/Not enough power/);
    const v2 = validateLevel(s, 'oxygen', 1);
    expect(v2.level).toBeCloseTo(0.2); // 0.25 affordable → rounded down to 0.2 step
  });

  it('accepted plans always fit within capacity', () => {
    let s = createInitialState({ environment: { sunlight: 0.6, panelCondition: 1, crew: 4 } });
    for (const id of ['greenhouse', 'rover', 'oxygen', 'comms', 'water'] as const) {
      const v = validateLevel(s, id, 1);
      s = { ...s, levels: { ...s.levels, [id]: v.level } };
      expect(totalRequestedKw(s.levels)).toBeLessThanOrEqual(powerCapacityKw(s) + 1e-9);
    }
  });
});
