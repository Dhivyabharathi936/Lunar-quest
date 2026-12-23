import { describe, expect, it } from 'vitest';
import { advanceMission, startMission } from '../MissionEngine';
import { m3Sol214Dust, M3 } from '../m3Sol214Dust';
import { MISSIONS } from '..';
import { setLevel } from '../../simulation';
import { solarOutputKw } from '../../PowerAllocationEngine';
import { dustPhase, stowPanels, unfoldPanels } from '../../StationEngine';
import { STATIONS } from '../../../ui/station/stations';
import { STORIES } from '../../../ui/station/story';
import { snapshot } from '../../../ui/station/stations';
import type { SimState } from '../../types';
import type { MissionRun } from '../types';

/** These tests PLAY the Sol 214 Dust Emergency with scripted strategies. */

const ctx = { visited: [] };
type P = { sim: SimState; run: MissionRun };
const begin = (): P => startMission(m3Sol214Dust);
const wait = (p: P, h: number): P => advanceMission(m3Sol214Dust, p.run, p.sim, h, ctx);
const stow = (p: P): P => {
  const o = stowPanels(p.sim);
  if (!o.ok) throw new Error(o.error);
  return { ...p, sim: o.sim };
};
const unfold = (p: P): P => {
  const o = unfoldPanels(p.sim);
  if (!o.ok) throw new Error(o.error);
  return { ...p, sim: o.sim };
};
const extrasDown = (p: P): P => ({ ...p, sim: setLevel(setLevel(p.sim, 'greenhouse', 0.3), 'rover', 0) });
const extrasUp = (p: P): P => ({ ...p, sim: setLevel(setLevel(p.sim, 'greenhouse', 0.5), 'rover', 0.5) });

/** Fold just before each dust cloud, unfold right after. */
function smartPlayer(): P {
  let p = begin();
  p = wait(p, M3.LANDING_AT - 0.25);
  p = extrasDown(stow(p));
  p = wait(p, M3.DUST_HOURS + 0.25);
  p = extrasUp(unfold(p));
  p = wait(p, M3.LIFTOFF_AT - M3.LANDING_AT - M3.DUST_HOURS - 0.25);
  p = extrasDown(stow(p));
  p = wait(p, M3.DUST_HOURS + 0.25);
  p = extrasUp(unfold(p));
  return wait(p, 30);
}

describe('Sol 214 Dust Emergency', () => {
  it('is mission 3 and playable', () => {
    expect(MISSIONS[2].id).toBe('m3');
    expect(MISSIONS[2].implemented).toBe(true);
    expect(MISSIONS[2].title).toBe('Sol 214 Dust Emergency');
  });

  it('folding the panels cuts solar power (the trade-off)', () => {
    const p = begin();
    const open = solarOutputKw(p.sim.environment);
    const folded = solarOutputKw(stow(p).sim.environment);
    expect(open).toBeCloseTo(11.4, 1);
    expect(folded).toBeLessThan(open * 0.2);
  });

  it('dust only damages panels that are open', () => {
    const open = wait(begin(), M3.LANDING_AT + M3.DUST_HOURS);
    expect(open.sim.environment.panelCondition).toBeCloseTo(M3.START_PANELS - M3.DAMAGE_PER_HOUR * M3.DUST_HOURS, 5);
    const safe = wait(stow(begin()), M3.LANDING_AT + M3.DUST_HOURS);
    expect(safe.sim.environment.panelCondition).toBe(M3.START_PANELS);
    expect(safe.sim.stations.dust.protectedHours).toBeCloseTo(M3.DUST_HOURS, 5);
  });

  it('a countdown shows when the next dust cloud arrives', () => {
    const p = begin();
    const d = dustPhase(p.sim);
    expect(d?.phase).toBe('incoming');
    expect(d?.inHours).toBeCloseTo(M3.LANDING_AT, 5);
    expect(dustPhase(wait(p, M3.LANDING_AT + 0.5).sim)?.phase).toBe('blowing');
  });

  it('doing nothing fails: the panels get coated', () => {
    const p = wait(begin(), 30);
    expect(p.run.status).toBe('failed');
    expect(p.sim.environment.panelCondition).toBeLessThan(M3.PANEL_GOAL);
    expect(m3Sol214Dust.failureHint(p.sim, p.run, ctx)).toMatch(/Fold/);
  });

  it('folding just in time succeeds with a full score', () => {
    const p = smartPlayer();
    expect(p.run.status).toBe('success');
    expect(p.sim.environment.panelCondition).toBeGreaterThanOrEqual(M3.PANEL_GOAL);
    const score = p.run.result!.items;
    expect(score.find((i) => /Battery/.test(i.label))?.achieved).toBe(true);
    expect(score.find((i) => /sunshine/.test(i.label))?.achieved).toBe(true);
  });

  it('keeping the panels folded all mission protects them but wastes sunshine and drains the battery', () => {
    const p = wait(stow(begin()), 30);
    expect(p.run.status).toBe('success'); // panels are clean...
    const score = p.run.result!.items;
    expect(score.find((i) => /sunshine/.test(i.label))?.achieved).toBe(false);
    expect(score.find((i) => /Battery/.test(i.label))?.achieved).toBe(false);
    expect(p.run.result!.score).toBeLessThan(smartPlayer().run.result!.score);
  });

  it('Power Station offers fold / unfold with an honest story (no DONKI claim)', () => {
    const p = begin();
    const vis = (s: SimState) => STATIONS.power.choices.filter((c) => c.visible?.(s, { allowsDrills: false, drillEvent: null } as never) ?? true).map((c) => c.id);
    expect(vis(p.sim)).toContain('protect');
    expect(vis(p.sim)).not.toContain('unfold');
    expect(vis(p.sim).length).toBeLessThanOrEqual(3);
    const folded = stow(p).sim;
    expect(vis(folded)).toContain('unfold');
    const beat = STORIES.power.beat(p.sim, snapshot(p.sim), {} as never);
    expect(beat.badge).toMatch(/Dust cloud in/);
    expect(beat.note).toMatch(/Simulated/);
    expect(beat.note).not.toMatch(/DONKI/);
    expect(m3Sol214Dust.science.paragraphs.join(' ')).toMatch(/not from NASA’s DONKI/);
  });
});
