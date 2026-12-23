import { useState } from 'react';
import { MISSION_BY_ID, nextMission } from '../../sim/missions';
import { isUnlocked, useMissionStore } from '../../store/missionStore';
import { useGameStore } from '../../store/gameStore';
import type { QuizQuestion } from '../../sim/missions/types';
import { Stars } from './MissionSelect';

const INSIGHT_ICON = { good: '✅', bad: '⚠️', info: '💬' };
const INSIGHT_COLOR = { good: 'text-emerald-200', bad: 'text-amber-200', info: 'text-slate-200' };

function Quiz({ questions }: { questions: QuizQuestion[] }) {
  const [answers, setAnswers] = useState<Record<number, number>>({});
  if (!questions.length) return null;
  return (
    <section className="rounded-xl border border-violet-300/25 bg-violet-950/20 p-4" data-testid="quiz">
      <h3 className="mb-2 font-display text-lg font-bold text-violet-100">🧠 Quick check (optional)</h3>
      <div className="space-y-3">
        {questions.map((q, qi) => {
          const chosen = answers[qi];
          return (
            <div key={qi}>
              <div className="font-bold text-white">{q.q}</div>
              <div className="mt-1 flex flex-wrap gap-2">
                {q.options.map((o, oi) => {
                  const state = chosen === undefined ? 'idle' : oi === q.correct ? 'correct' : oi === chosen ? 'wrong' : 'idle';
                  return (
                    <button
                      key={oi}
                      disabled={chosen !== undefined}
                      onClick={() => setAnswers({ ...answers, [qi]: oi })}
                      className={`rounded-lg border px-3 py-1.5 text-sm font-bold transition ${
                        state === 'correct'
                          ? 'border-emerald-300 bg-emerald-400/20 text-emerald-100'
                          : state === 'wrong'
                            ? 'border-red-300 bg-red-400/20 text-red-100'
                            : 'border-cyan-300/30 text-slate-100 hover:bg-cyan-400/10'
                      }`}
                    >
                      {o}
                    </button>
                  );
                })}
              </div>
              {chosen !== undefined && (
                <div className={`mt-1 text-sm ${chosen === q.correct ? 'text-emerald-200' : 'text-amber-200'}`}>
                  {chosen === q.correct ? '🎉 ' : 'Not quite. '}
                  {q.explain}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function ResultScreen() {
  const run = useMissionStore((s) => s.run);
  const progress = useMissionStore((s) => s.progress);
  const launch = useMissionStore((s) => s.launch);
  const select = useMissionStore((s) => s.select);
  const setPhase = useGameStore((s) => s.setPhase);
  if (!run?.result) return null;
  const m = MISSION_BY_ID[run.missionId];
  const r = run.result;
  const next = nextMission(m.id);
  const canNext = r.success && next && next.implemented && isUnlocked(progress, next.id);

  return (
    <div className="absolute inset-0 z-30 overflow-y-auto bg-space-950/80 p-4 backdrop-blur-sm" data-testid="result">
      <div className="glass-panel animate-float-in mx-auto max-w-3xl p-6" style={{ borderColor: r.success ? '#5cf28a' : '#fbbf24' }}>
        <div className="text-center">
          <div className="text-xs font-bold uppercase tracking-[0.25em] text-cyan-300/80">
            Mission {m.number} · {m.title}
          </div>
          <h1 className={`font-display text-5xl font-extrabold ${r.success ? 'text-emerald-300' : 'text-amber-300'}`} data-testid="result-title">
            {r.success ? 'Mission Complete!' : 'Mission Not Complete'}
          </h1>
          <p className="mx-auto mt-2 max-w-xl text-lg text-slate-100">{r.reason}</p>
          <div className="mt-3 flex items-center justify-center gap-4">
            <Stars n={r.stars} size="text-5xl" />
            <div className="text-left">
              <div className="text-xs text-slate-400">Score</div>
              <div className="font-display text-4xl font-extrabold text-white" data-testid="result-score">
                {r.score}
                <span className="text-lg text-slate-400"> / 100</span>
              </div>
            </div>
          </div>
        </div>

        {!r.success && r.hint && (
          <div className="mt-4 rounded-xl border-2 border-amber-300/60 bg-amber-400/10 p-3" data-testid="result-hint">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-200">🤖 ASTRA’s hint for next time</div>
            <div className="text-base font-bold text-white">{r.hint}</div>
          </div>
        )}

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <section className="rounded-xl bg-space-950/60 p-3" data-testid="result-score-items">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-cyan-300/80">Where your points came from</h3>
            <ul className="space-y-1.5 text-sm">
              {r.items.map((i) => {
                const full = i.points >= i.max;
                const none = i.points === 0;
                return (
                  <li key={i.label} data-testid="score-item" data-full={full ? 'yes' : 'no'}>
                    <div className="flex justify-between gap-2">
                      <span className={full ? 'text-emerald-200' : none ? 'text-slate-400' : 'text-amber-100'}>
                        {full ? '✅' : none ? '⬜' : '🟡'} {i.label}
                      </span>
                      <span className="shrink-0 font-bold tabular-nums text-white">
                        {i.points}/{i.max}
                      </span>
                    </div>
                    <div className="ml-6 mt-0.5 h-1.5 overflow-hidden rounded-full bg-space-900">
                      <div className={`h-full rounded-full ${full ? 'bg-emerald-400' : 'bg-amber-300'}`} style={{ width: `${(i.points / Math.max(1, i.max)) * 100}%` }} />
                    </div>
                    {i.detail && <div className="ml-6 text-[11px] text-slate-400">{i.detail}</div>}
                    {!full && i.tip && (
                      <div className="ml-6 text-[11px] text-cyan-200" data-testid="score-tip">
                        💡 {i.tip}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="mt-2 border-t border-white/10 pt-1.5 text-[11px] text-slate-400" data-testid="star-rules">
              ⭐⭐⭐ 85–100 · ⭐⭐ 60–84 · ⭐ under 60
              {r.score < 100 && <span> · {100 - r.score} points still to find</span>}
            </div>
          </section>
          <section className="rounded-xl bg-space-950/60 p-3" data-testid="result-insights">
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-cyan-300/80">What happened & which decisions mattered</h3>
            <ul className="space-y-1.5 text-sm">
              {r.insights.map((ins, i) => (
                <li key={i} className={INSIGHT_COLOR[ins.kind]}>
                  {INSIGHT_ICON[ins.kind]} {ins.text}
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="mt-3 rounded-xl border border-cyan-300/20 bg-space-950/60 p-4" data-testid="science">
          <h3 className="font-display text-lg font-bold text-cyan-100">🔬 Science Corner: {m.science.title}</h3>
          <div className="mt-1 space-y-2 text-[15px] leading-relaxed text-slate-200">
            {m.science.paragraphs.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
          <div className="mt-2 text-xs text-slate-400">
            Sources:{' '}
            {m.science.sources.map((s, i) => (
              <span key={s.url}>
                {i > 0 && ' · '}
                <a href={s.url} target="_blank" rel="noreferrer" className="text-cyan-300 underline hover:text-cyan-100">
                  {s.label}
                </a>
              </span>
            ))}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Game numbers are simulated for learning; the facts above come from the NASA sources listed.</div>
        </section>

        <div className="mt-3">
          <Quiz questions={m.quiz} />
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          <button className="btn-ghost" onClick={() => setPhase('missionSelect')} data-testid="to-missions">
            ← Missions
          </button>
          <div className="flex gap-2">
            <button className={r.success ? 'btn-ghost' : 'btn-primary'} onClick={launch} data-testid="retry">
              🔁 {r.success ? 'Play again' : 'Try again'}
            </button>
            {canNext && (
              <button className="btn-primary" onClick={() => select(next!.id)} data-testid="next-mission">
                Next: {next!.title} →
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
