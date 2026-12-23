import { useEffect, useMemo, useState } from 'react';
import { FACILITY_BY_ID, type FacilityId } from '../data/facilities';
import { useGameStore } from '../store/gameStore';
import { useSimStore } from '../store/simStore';
import { useMissionStore } from '../store/missionStore';
import { useSpaceWeatherStore } from '../store/spaceWeatherStore';
import { useStationStore, type StationResult } from '../store/stationStore';
import { MISSION_BY_ID } from '../sim/missions';
import { planFromEvent } from '../sim/RadiationEventEngine';
import { FacilityControls } from './sim/FacilityControls';
import { SimLabel } from './sim/SimWidgets';
import { MissionActions } from './mission/MissionHUD';
import { meterView, snapshot, STATIONS, type ChoiceContext, type MeterKey, type Snapshot, type StationChoice } from './station/stations';
import { STORIES } from './station/story';
import { Scene } from './station/Scenes';
import { GuideSays } from './station/Guide';
import { ScienceDiscovery } from './station/Science';
import type { SimState } from '../sim/types';

/**
 * Station story card: DISCOVER → UNDERSTAND → DECIDE → EXPERIENCE → LEARN.
 *   story   → animated scene of the problem + ASTRA explains it
 *   choose  → 2–3 big illustrated decision cards (cost + consequence)
 *   result  → the scene and the 3D building react, ASTRA explains what happened
 *   science → optional "Discover the science"
 *   details → the detailed sliders/forecasts from earlier milestones (nothing removed)
 * Every choice calls the real simulation (see station/stations.ts).
 */
export function FacilityPanel() {
  const openId = useGameStore((s) => s.openPanel);
  if (!openId) return null;
  return <StationCard key={openId} id={openId} />;
}

type Step = 'story' | 'choose' | 'science' | 'details';
type View = Step | 'result';

function useChoiceContext(): ChoiceContext {
  const run = useMissionStore((s) => s.run);
  const feed = useSpaceWeatherStore((s) => s.feed);
  const message = useStationStore((s) => s.message);
  const epoch = useSimStore((s) => s.epoch);
  return useMemo(() => {
    const drillEvent = feed?.events.find((ev) => planFromEvent(ev).plan) ?? null;
    const busy = !!message && message.epoch === epoch;
    return {
      allowsDrills: !!run && run.status === 'running' && !!MISSION_BY_ID[run.missionId].allowsDrills,
      drillEvent,
      commsBusy: busy,
      localWorkDone: busy && message!.localWorkDone,
    };
  }, [run, feed, message, epoch]);
}

const STEP_LABELS: { key: View; label: string }[] = [
  { key: 'story', label: 'Discover' },
  { key: 'choose', label: 'Decide' },
  { key: 'result', label: 'Result' },
  { key: 'science', label: 'Learn' },
];

function StationCard({ id }: { id: FacilityId }) {
  const f = FACILITY_BY_ID[id];
  const def = STATIONS[id];
  const story = STORIES[id];
  const close = useGameStore((s) => s.closePanel);
  const markLearned = useGameStore((s) => s.markLearned);
  const sim = useSimStore((s) => s.sim);
  const snap = useMemo(() => snapshot(sim), [sim]);
  const ctx = useChoiceContext();
  const result = useStationStore((s) => (s.result?.station === id ? s.result : null));
  const choose = useStationStore((s) => s.choose);
  const clearResult = useStationStore((s) => s.clearResult);
  const [step, setStep] = useState<Step>('story');
  const [scienceFrom, setScienceFrom] = useState<Step>('story');

  // a fresh story every time a station is opened
  useEffect(() => {
    clearResult();
  }, [clearResult]);

  const view: View = step === 'science' || step === 'details' ? step : result ? 'result' : step;
  const visible = def.choices.filter((c) => c.visible?.(sim, ctx) ?? true);
  const beat = story.beat(sim, snap, ctx);
  const objective = def.objective(sim, snap);

  const backToChoices = () => {
    clearResult();
    setStep('choose');
  };
  const openScience = () => {
    setScienceFrom(view === 'result' || view === 'choose' ? 'choose' : 'story');
    if (view === 'result') clearResult();
    markLearned(id);
    setStep('science');
  };
  const back =
    view === 'choose' ? () => setStep('story') : view === 'result' ? backToChoices : view === 'science' ? () => setStep(scienceFrom) : view === 'details' ? () => setStep('story') : null;

  // keyboard: Enter = next, 1–3 = pick a card
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (view === 'story' && e.key === 'Enter') setStep('choose');
      if (view !== 'choose') return;
      const c = visible[Number(e.key) - 1];
      if (c && !c.blocked(useSimStore.getState().sim, ctx)) choose(id, c.id, ctx);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, visible, ctx, choose, id]);

  return (
    <div className="absolute inset-0 z-20 flex items-end justify-center p-2 sm:p-4" onClick={close} role="dialog" aria-modal="true" aria-labelledby="facility-title">
      <div
        className="glass-panel animate-float-in flex max-h-[72vh] w-full max-w-[640px] flex-col overflow-hidden bg-space-900/95"
        style={{ borderColor: f.color }}
        onClick={(e) => e.stopPropagation()}
        data-testid="facility-panel"
        data-view={view}
      >
        {/* Header: station + where we are in the story */}
        <div className="flex items-center gap-2 px-3 py-2" style={{ background: `linear-gradient(90deg, ${f.color}40, transparent)` }}>
          <span className="text-2xl" aria-hidden>
            {f.icon}
          </span>
          <h2 id="facility-title" className="min-w-0 flex-1 truncate font-display text-xl font-extrabold text-white">
            {f.name}
          </h2>
          <ol className="hidden items-center gap-1 sm:flex" aria-label="Story steps">
            {STEP_LABELS.map((s) => (
              <li key={s.label} className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${s.key === view ? 'bg-white text-space-950' : 'bg-space-950/60 text-slate-400'}`}>
                {s.label}
              </li>
            ))}
          </ol>
          <button className="btn-ghost h-10 w-10 shrink-0 p-0 text-lg" onClick={close} aria-label="Close" data-testid="station-close-x">
            ✕
          </button>
        </div>

        <div className="space-y-2.5 overflow-y-auto px-3 pb-3 pt-1">
          {view === 'story' && (
            <div className="space-y-2.5" data-testid="story-step">
              <Scene id={id} sim={sim} snap={snap} />
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-3 py-1 text-sm font-extrabold ${beat.mood === 'problem' ? 'bg-amber-400/20 text-amber-100 ring-2 ring-amber-300/60' : 'bg-emerald-400/20 text-emerald-100 ring-2 ring-emerald-300/50'}`}
                  data-testid="story-badge"
                  data-mood={beat.mood}
                >
                  {beat.badge}
                </span>
                <Objective text={objective.text} done={objective.done} />
              </div>
              <GuideSays mood={beat.mood === 'problem' ? 'worried' : 'happy'} testId="guide-story">
                {beat.guide}
              </GuideSays>
              {beat.note && <div className="text-[11px] text-slate-400">{beat.note}</div>}
              <div className="flex gap-2">
                <button className="btn-primary flex-1 py-2.5 text-lg" onClick={() => setStep('choose')} data-testid="story-next">
                  {beat.mood === 'problem' ? 'Let’s help! →' : 'What can we do? →'}
                </button>
                <button className="btn-ghost px-3 text-sm" onClick={openScience} data-testid="open-science">
                  🔭 Discover the science
                </button>
              </div>
            </div>
          )}

          {view === 'choose' && (
            <div className="space-y-2.5" data-testid="station-choices">
              <GuideSays mood="thinking" testId="guide-ask">
                {story.ask}
              </GuideSays>
              <FocusMeters keys={story.focus} sim={sim} snap={snap} result={null} />
              <MissionActions facility={id} />
              <div className={`grid gap-2 ${visible.length >= 3 ? 'sm:grid-cols-3' : visible.length === 2 ? 'sm:grid-cols-2' : ''}`}>
                {visible.map((c, i) => (
                  <DecisionCard key={c.id} n={i + 1} choice={c} sim={sim} ctx={ctx} color={f.color} onPick={() => choose(id, c.id, ctx)} />
                ))}
              </div>
            </div>
          )}

          {view === 'result' && result && (
            <ResultView
              result={result}
              scene={<Scene id={id} sim={sim} snap={snap} compact />}
              meters={<FocusMeters keys={story.focus} sim={sim} snap={snap} result={result} />}
              onAgain={backToChoices}
              onScience={openScience}
              onDone={close}
            />
          )}

          {view === 'science' && <ScienceDiscovery id={id} sim={sim} snap={snap} />}

          {view === 'details' && (
            <div className="space-y-3" data-testid="expert-view">
              <SimLabel />
              <FacilityControls id={id} />
              <p className="rounded-xl bg-space-950/60 p-3 text-sm text-slate-200">💡 {f.fact}</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-2 border-t border-cyan-300/15 px-3 py-2">
          {back && (
            <button className="btn-ghost px-4 py-1.5 text-base" onClick={back} data-testid="station-back">
              ← Back
            </button>
          )}
          {view !== 'details' && (
            <button className="px-2 py-1 text-xs font-bold text-slate-400 underline hover:text-cyan-200" onClick={() => setStep('details')} data-testid="show-expert">
              🔧 Details
            </button>
          )}
          <span className="flex-1" />
          <button className="btn-primary px-5 py-1.5 text-base" onClick={close} data-testid="station-close">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function Objective({ text, done }: { text: string; done: boolean }) {
  return (
    <span
      className={`rounded-full px-2.5 py-1 text-xs font-bold ${done ? 'bg-emerald-400/15 text-emerald-200' : 'bg-space-950/70 text-slate-200'}`}
      data-testid="station-objective"
      data-done={done}
      title="Your goal at this station"
    >
      {done ? '✅' : '🎯'} {text}
    </span>
  );
}

/** One or two small meters — only the ones that matter at this station. */
function FocusMeters({ keys, sim, snap, result }: { keys: MeterKey[]; sim: SimState; snap: Snapshot; result: StationResult | null }) {
  return (
    <div className="grid grid-cols-2 gap-2" data-testid="station-meters">
      {keys.map((k) => {
        const m = meterView(k, sim, snap);
        const change = result?.changes.find((c) => c.key === k);
        const low = m.pct < 25 && k !== 'science' && k !== 'growth' && k !== 'solar';
        const color = low ? (m.pct < 10 ? '#f87171' : '#fbbf24') : m.color;
        return (
          <div
            key={change ? `${k}-${result!.id}` : k}
            className={`relative rounded-xl bg-space-950/70 px-2.5 py-1.5 ${change ? (change.better ? 'animate-meter-good' : 'animate-meter-bad') : ''}`}
            data-testid={`meter-${k}`}
          >
            <div className="flex items-center justify-between gap-1 text-xs font-bold sm:text-sm">
              <span className="truncate text-white">
                {m.icon} {m.name}
              </span>
              <span className="flex items-center gap-1 tabular-nums" style={{ color }}>
                {m.value}
                {m.trend !== 'flat' && <span className={m.trend === 'up' ? 'text-emerald-300' : 'text-red-300'}>{m.trend === 'up' ? '▲' : '▼'}</span>}
              </span>
            </div>
            <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-space-900">
              <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(100, m.pct))}%`, background: color }} />
            </div>
            {change && (
              <span className={`animate-delta absolute -right-1 -top-2 rounded-full px-1.5 text-xs font-extrabold text-space-950 ${change.better ? 'bg-emerald-400' : 'bg-red-400'}`}>
                {change.better ? '▲' : '▼'}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function DecisionCard({ n, choice, sim, ctx, color, onPick }: { n: number; choice: StationChoice; sim: SimState; ctx: ChoiceContext; color: string; onPick: () => void }) {
  const reason = choice.blocked(sim, ctx);
  const warning = choice.warning?.(sim) ?? null;
  return (
    <div className="flex flex-col">
      <button
        className="group relative flex flex-1 items-center gap-3 rounded-2xl border-2 border-cyan-300/40 bg-gradient-to-b from-space-700 to-space-800 p-2.5 text-left transition hover:-translate-y-0.5 hover:border-cyan-200 hover:brightness-125 focus:outline-none focus-visible:ring-4 focus-visible:ring-cyan-300/60 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:translate-y-0 disabled:hover:brightness-100 sm:flex-col sm:items-stretch sm:text-center"
        onClick={onPick}
        disabled={!!reason}
        data-testid={`choice-${choice.id}`}
      >
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-4xl sm:mx-auto sm:h-16 sm:w-16 sm:text-5xl" style={{ background: `radial-gradient(circle, ${color}55, ${color}11)` }} aria-hidden>
          <span className="transition group-hover:scale-110">{choice.icon}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-lg font-extrabold leading-tight text-white">{choice.label(sim)}</span>
          <span className="mt-0.5 block text-xs leading-snug text-slate-300">{choice.effect(sim)}</span>
          <span className="mt-1 inline-block rounded-lg bg-amber-300/15 px-2 py-0.5 text-xs font-extrabold text-amber-100" data-testid="choice-cost">
            Cost: {choice.cost(sim)}
          </span>
          {warning && <span className="mt-1 block rounded-lg bg-red-400/20 px-2 py-0.5 text-[11px] font-bold text-red-200">{warning}</span>}
        </span>
        <span className="key absolute right-1.5 top-1.5 hidden sm:inline-flex">{n}</span>
      </button>
      {reason && (
        <div className="mt-0.5 px-1 text-xs font-bold text-amber-200" data-testid={`blocked-${choice.id}`}>
          {reason}
        </div>
      )}
    </div>
  );
}

const TONE = {
  good: { mood: 'happy' as const, chip: '🎉 Nice choice!' },
  warn: { mood: 'thinking' as const, chip: '🤔 There’s a trade-off' },
  bad: { mood: 'worried' as const, chip: '⚠️ Uh-oh' },
};

function ResultView({
  result,
  scene,
  meters,
  onAgain,
  onScience,
  onDone,
}: {
  result: StationResult;
  scene: React.ReactNode;
  meters: React.ReactNode;
  onAgain: () => void;
  onScience: () => void;
  onDone: () => void;
}) {
  const t = TONE[result.tone];
  return (
    <div className="space-y-2.5" data-testid="station-result" data-tone={result.tone}>
      {scene}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-extrabold text-white">{t.chip}</span>
        <span className="text-xs font-bold text-slate-300">You chose: {result.title}</span>
      </div>
      <GuideSays mood={t.mood} testId="guide-result">
        <span data-testid="station-result-text">{result.text}</span>
      </GuideSays>
      {meters}
      <div className="grid grid-cols-3 gap-2">
        <button className="btn-ghost py-2 text-sm" onClick={onAgain} data-testid="try-another">
          🔁 Try again
        </button>
        <button className="btn-ghost py-2 text-sm" onClick={onScience} data-testid="open-science">
          🔭 Science
        </button>
        <button className="btn-primary py-2 text-sm" onClick={onDone} data-testid="result-done">
          ✅ Done
        </button>
      </div>
    </div>
  );
}
