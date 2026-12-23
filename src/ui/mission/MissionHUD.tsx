import { useState } from 'react';
import { MISSION_BY_ID } from '../../sim/missions';
import { hoursLeft } from '../../sim/missions/MissionEngine';
import { useMissionStore } from '../../store/missionStore';
import { useSimStore } from '../../store/simStore';
import { useGameStore } from '../../store/gameStore';
import type { FacilityId } from '../../data/facilities';
import { formatSimTime } from '../../sim/initialState';

/** Mission title, time left, live goals and ASTRA's hint button. */
export function MissionHUD() {
  const run = useMissionStore((s) => s.run);
  const sim = useSimStore((s) => s.sim);
  const visited = useGameStore((s) => s.visited);
  const learned = useGameStore((s) => s.learned);
  const finish = useMissionStore((s) => s.finish);
  const [hint, setHint] = useState<string | null>(null);
  if (!run) return null;
  const m = MISSION_BY_ID[run.missionId];
  const ctx = { visited, learned };
  const finishable = run.status === 'running' && !!m.canFinish?.(sim, run, ctx);
  const goals = m.liveGoals(sim, run, ctx);
  const left = hoursLeft(m, run, sim);

  return (
    <div className="glass-panel pointer-events-auto w-72 p-3" data-testid="mission-hud">
      <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-cyan-300/80">
        <span>
          Mission {m.number} · {m.title}
        </span>
      </div>
      {left !== null && (
        <div className="mt-1 flex items-center justify-between">
          <span className="text-xs text-slate-400">Time left</span>
          <span className={`font-display text-lg font-bold tabular-nums ${left < 6 ? 'text-amber-300' : 'text-white'}`} data-testid="time-left">
            ⏱ {Math.floor(left)}h {String(Math.floor((left % 1) * 60)).padStart(2, '0')}m
          </span>
        </div>
      )}
      <ul className="mt-2 space-y-1 text-xs" data-testid="live-goals">
        {goals.map((g) => (
          <li key={g.text}>
            <div className={`flex gap-1 ${g.primary ? 'text-sm font-bold text-white' : g.done ? 'text-emerald-300' : 'text-slate-300'}`}>
              <span>{g.done ? '✅' : g.primary ? '🎯' : '⬜'}</span>
              <span>{g.text}</span>
            </div>
            {g.progress !== undefined && (
              <div className="ml-5 mt-1 h-2 overflow-hidden rounded-full bg-space-950">
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${g.done ? 'bg-emerald-400' : 'bg-cyan-300'}`}
                  style={{ width: `${g.progress * 100}%` }}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      {finishable && (
        <button className="btn-primary mt-2 w-full py-1.5 text-sm" data-testid="finish-mission" onClick={finish}>
          🏁 Finish tour — see my score
        </button>
      )}
      <button
        className="btn-ghost mt-2 w-full py-1.5 text-sm"
        data-testid="ask-astra"
        onClick={() => setHint(hint ? null : m.hint(sim, run, ctx))}
      >
        🤖 {hint ? 'Thanks, ASTRA!' : 'Ask ASTRA for a hint'}
      </button>
      {hint && (
        <div className="animate-float-in mt-2 rounded-xl rounded-tl-none border border-cyan-300/40 bg-cyan-400/10 p-2 text-sm text-cyan-50" data-testid="astra-hint">
          {hint}
        </div>
      )}
    </div>
  );
}

/** One-off mission actions available at a building (e.g. the panel-cleaning spacewalk). */
export function MissionActions({ facility }: { facility: FacilityId }) {
  const run = useMissionStore((s) => s.run);
  const msg = useMissionStore((s) => s.actionMessage);
  const perform = useMissionStore((s) => s.performAction);
  const sim = useSimStore((s) => s.sim);
  if (!run || run.status !== 'running') return null;
  const actions = MISSION_BY_ID[run.missionId].actions?.filter((a) => a.facility === facility) ?? [];
  if (!actions.length) return null;

  return (
    <>
      {actions.map((a) => {
        const active = run.actions.find((x) => x.id === a.id);
        const can = a.canStart(sim, run);
        return (
          <section key={a.id} className="rounded-xl border-2 border-amber-300/50 bg-amber-400/10 p-3" data-testid={`action-${a.id}`}>
            <div className="text-xs font-bold uppercase tracking-wider text-amber-200">Mission decision</div>
            <div className="font-display text-lg font-bold text-white">
              {a.icon} {a.title}
            </div>
            <p className="text-sm text-slate-200">{a.description}</p>
            <ul className="mt-1 text-sm">
              <li className="text-red-200">➖ Cost: {a.costText}, takes {a.durationHours} hours</li>
              <li className="text-emerald-200">➕ Benefit: {a.benefitText}</li>
            </ul>
            {active ? (
              <div className="mt-2 font-bold text-cyan-200">
                {active.done ? '✅ Done!' : `⏳ In progress — ready at ${formatSimTime(active.completesAt)}`}
              </div>
            ) : (
              <button className="btn-primary mt-2 px-4 py-2 text-base" onClick={() => perform(a.id)} disabled={!can.ok} data-testid={`do-${a.id}`}>
                {can.ok ? 'Do it!' : 'Not possible'}
              </button>
            )}
            {!active && !can.ok && can.reason && <div className="mt-1 text-xs text-amber-200">{can.reason}</div>}
            {msg && !msg.ok && <div className="mt-1 text-xs text-red-300">{msg.text}</div>}
          </section>
        );
      })}
    </>
  );
}
