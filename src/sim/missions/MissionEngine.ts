import { oxygenBreakEvenLevel, SIM } from '../constants';
import { computeIndicators } from '../indicators';
import { addEvent, stepSimulation } from '../simulation';
import type { SimState } from '../types';
import { computeResult } from './ScoringEngine';
import type { Decision, MissionContext, MissionDef, MissionEnv, MissionRun, MissionStats } from './types';

/**
 * MissionEngine — runs any mission on top of the time-step simulation.
 *
 *   startMission(def)                 → fresh sim + run (with opening events)
 *   advanceMission(def, run, sim, h)  → steps the simulation, tracks stats,
 *                                       finishes timed actions, checks win/lose
 *   startAction / recordDecision      → player choices
 *
 * Everything is pure and deterministic, so whole missions can be unit-tested.
 */

const STEP_HOURS = 0.25;

export function emptyStats(sim: SimState): MissionStats {
  return {
    hours: 0,
    minOxygenPct: (sim.resources.oxygenKg / SIM.O2_CAPACITY_KG) * 100,
    minCrewSafety: 100,
    generatorBelowBreakEvenHours: 0,
    oxygenShortOfPowerHours: 0,
    batteryEmptyHours: 0,
    commsOnHours: 0,
    generatorStartedAt: null,
    minPlantHealth: sim.greenhouse.health,
    minWaterPct: (sim.resources.waterL / SIM.WATER_CAPACITY_L) * 100,
  };
}

export function startMission(def: MissionDef, env: MissionEnv = {}): { sim: SimState; run: MissionRun } {
  let sim = def.createInitialSim();
  const source = def.pickSource?.(env);
  for (const e of def.openingEvents ?? []) sim = addEvent(sim, e.kind, e.text);
  const run: MissionRun = {
    missionId: def.id,
    startHours: sim.timeHours,
    status: 'running',
    stats: emptyStats(sim),
    actions: [],
    decisions: [],
    result: null,
    ...(source ? { source } : {}),
  };
  return { sim, run };
}

export function elapsedHours(run: MissionRun, sim: SimState): number {
  return sim.timeHours - run.startHours;
}

export function hoursLeft(def: MissionDef, run: MissionRun, sim: SimState): number | null {
  return def.durationHours === null ? null : Math.max(0, def.durationHours - elapsedHours(run, sim));
}

function updateStats(stats: MissionStats, sim: SimState, dt: number): MissionStats {
  const p = sim.last?.power;
  const s = { ...stats, hours: stats.hours + dt };
  s.minOxygenPct = Math.min(s.minOxygenPct, (sim.resources.oxygenKg / SIM.O2_CAPACITY_KG) * 100);
  s.minCrewSafety = Math.min(s.minCrewSafety, computeIndicators(sim).crewSafety.value);
  s.minPlantHealth = Math.min(s.minPlantHealth, sim.greenhouse.health);
  s.minWaterPct = Math.min(s.minWaterPct, (sim.resources.waterL / SIM.WATER_CAPACITY_L) * 100);
  if (p) {
    const effective = sim.levels.oxygen * p.fraction.oxygen;
    if (effective < oxygenBreakEvenLevel(sim.environment.crew) - 1e-9) s.generatorBelowBreakEvenHours += dt;
    if (sim.levels.oxygen > 0 && p.fraction.oxygen < 0.999) s.oxygenShortOfPowerHours += dt;
    if (effective > 0 && s.generatorStartedAt === null) s.generatorStartedAt = sim.timeHours - dt;
    if (sim.levels.comms * p.fraction.comms >= 0.5) s.commsOnHours += dt;
  }
  if (sim.resources.batteryKwh <= 0) s.batteryEmptyHours += dt;
  return s;
}

/**
 * Advance a running mission by `hours` of simulated time.
 * Stops exactly at the mission's end time, or as soon as it succeeds/fails.
 */
export function advanceMission(
  def: MissionDef,
  run: MissionRun,
  sim: SimState,
  hours: number,
  ctx: MissionContext,
  decisions: Decision[] = run.decisions,
): { run: MissionRun; sim: SimState } {
  if (run.status !== 'running') return { run, sim };
  let r: MissionRun = { ...run, decisions };
  let s = sim;
  let remaining = hours;

  // Missions without simulated pressure (e.g. the base tour) may still finish with 0 time passing
  const check = () => {
    const ev = def.evaluate(s, r, ctx);
    if (ev.status !== 'running') {
      r = { ...r, status: ev.status, result: computeResult(def, s, { ...r, status: ev.status }, ctx, ev.status === 'success', ev.reason ?? '') };
      return true;
    }
    return false;
  };
  if (check()) return { run: r, sim: s };

  while (remaining > 1e-9) {
    let dt = Math.min(STEP_HOURS, remaining);
    const left = hoursLeft(def, r, s);
    if (left !== null) dt = Math.min(dt, left);
    if (dt <= 1e-9) {
      check();
      break;
    }
    s = stepSimulation(s, dt);
    if (def.onStep) s = def.onStep(s, r);
    remaining -= dt;
    r = { ...r, stats: updateStats(r.stats, s, dt) };

    // finish timed actions
    for (const a of r.actions) {
      if (!a.done && s.timeHours >= a.completesAt - 1e-9) {
        const action = def.actions?.find((x) => x.id === a.id);
        if (action) {
          s = action.complete(s);
          s = addEvent(s, 'success', `${action.icon} ${action.title}: done! ${action.benefitText}`);
        }
        r = { ...r, actions: r.actions.map((x) => (x.id === a.id ? { ...x, done: true } : x)) };
      }
    }
    if (check()) break;
  }
  return { run: r, sim: s };
}

export function startAction(
  def: MissionDef,
  run: MissionRun,
  sim: SimState,
  actionId: string,
): { run: MissionRun; sim: SimState; error?: string } {
  const action = def.actions?.find((a) => a.id === actionId);
  if (!action || run.status !== 'running') return { run, sim, error: 'Not available.' };
  const can = action.canStart(sim, run);
  if (!can.ok) return { run, sim, error: can.reason };
  let s = action.start(sim);
  s = addEvent(s, 'info', `${action.icon} ${action.title} started (${action.costText}). Ready in ${action.durationHours} hours.`);
  const r: MissionRun = {
    ...run,
    actions: [...run.actions, { id: action.id, startedAt: sim.timeHours, completesAt: sim.timeHours + action.durationHours, done: false }],
    decisions: [...run.decisions, { timeHours: sim.timeHours, kind: 'action', target: action.id, text: `${action.icon} ${action.title}` }],
  };
  return { run: r, sim: s };
}

export function actionUsed(run: MissionRun, id: string): boolean {
  return run.actions.some((a) => a.id === id);
}
