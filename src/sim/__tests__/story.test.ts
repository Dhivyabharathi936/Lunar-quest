import { describe, expect, it } from 'vitest';
import { createInitialState } from '../initialState';
import { stepSimulation } from '../simulation';
import { scheduleAlert } from '../RadiationEventEngine';
import { startRoverTrip } from '../StationEngine';
import { STORIES } from '../../ui/station/story';
import { STATIONS, snapshot, type ChoiceContext } from '../../ui/station/stations';
import type { SimState } from '../types';

const ctx: ChoiceContext = { allowsDrills: true, drillEvent: null, commsBusy: false, localWorkDone: false };
const beat = (id: keyof typeof STORIES, s: SimState, c = ctx) => STORIES[id].beat(s, snapshot(s), c);
const sentences = (t: string) => (t.match(/[.!?](\s|$)/g) ?? []).length;

describe('Station stories (Discover → Understand)', () => {
  it('greenhouse: thirsty plants → the guide asks for water', () => {
    const s = createInitialState({ greenhouse: { ...createInitialState().greenhouse, waterLevel: 0.2 } });
    const b = beat('greenhouse', s);
    expect(b.mood).toBe('problem');
    expect(b.guide).toMatch(/water/);
  });

  it('greenhouse: the Balance choice fixes the problem the story describes', () => {
    const s0 = createInitialState({ greenhouse: { ...createInitialState().greenhouse, waterLevel: 0.2 } });
    const choice = STATIONS.greenhouse.choices.find((c) => c.id === 'balance')!;
    const s1 = choice.run(s0, ctx).sim;
    expect(snapshot(s1).growth).toBeGreaterThan(snapshot(s0).growth);
    expect(snapshot(s1).needs.water).toBeCloseTo(s1.levels.greenhouse);
  });

  it('greenhouse: wilting plants are the first problem mentioned', () => {
    const s = createInitialState({ greenhouse: { ...createInitialState().greenhouse, health: 0.3 } });
    expect(beat('greenhouse', s).guide).toMatch(/wilting/);
  });

  it('habitat: generator off → oxygen is going down', () => {
    const s = createInitialState({ levels: { ...createInitialState().levels, oxygen: 0 } });
    expect(beat('habitat', s).badge).toMatch(/Oxygen/);
    expect(beat('habitat', s).mood).toBe('problem');
  });

  it('power: night → no sunlight', () => {
    const s = createInitialState({ environment: { sunlight: 0, panelCondition: 1, crew: 4 } });
    expect(beat('power', s).badge).toMatch(/No sunlight/);
  });

  it('shelter: an alert names the real NASA event and says it is simulated', () => {
    const s = scheduleAlert(createInitialState(), { level: 'warning', leadHours: 2, durationHours: 6, sourceLabel: 'X9.0 solar flare · 3 Oct 2024' });
    const b = beat('shelter', s);
    expect(b.mood).toBe('problem');
    expect(b.note).toMatch(/simulated/i);
    expect(b.note).toMatch(/X9\.0/);
  });

  it('rover: driving → exploring', () => {
    const o = startRoverTrip(createInitialState(), 'short');
    if (!o.ok) throw new Error(o.error);
    expect(beat('rover', o.sim).badge).toMatch(/exploring/);
  });

  it('every guide line is one or two short sentences, in every situation', () => {
    const states: SimState[] = [
      stepSimulation(createInitialState(), 0.1),
      stepSimulation(createInitialState({ levels: { ...createInitialState().levels, oxygen: 0, water: 0, comms: 0 } }), 0.1),
      stepSimulation(createInitialState({ environment: { sunlight: 0, panelCondition: 0.6, crew: 4 }, greenhouse: { ...createInitialState().greenhouse, health: 0.2 } }), 0.1),
    ];
    for (const s of states)
      for (const [id, story] of Object.entries(STORIES))
        for (const c of [ctx, { ...ctx, commsBusy: true }]) {
          const b = story.beat(s, snapshot(s), c);
          expect(sentences(b.guide), `${id}: ${b.guide}`).toBeLessThanOrEqual(2);
          expect(b.guide.length, `${id}: ${b.guide}`).toBeLessThan(130);
        }
  });

  it('each station shows at most two focus meters', () => {
    for (const story of Object.values(STORIES)) expect(story.focus.length).toBeLessThanOrEqual(2);
  });
});
