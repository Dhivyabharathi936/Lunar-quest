import { MISSIONS } from '../../sim/missions';
import { isUnlocked, useMissionStore } from '../../store/missionStore';
import { useGameStore } from '../../store/gameStore';

function Stars({ n, size = 'text-base' }: { n: number; size?: string }) {
  return (
    <span className={size} aria-label={`${n} of 3 stars`}>
      {[1, 2, 3].map((i) => (
        <span key={i} className={i <= n ? 'text-yellow-300' : 'text-slate-600'}>
          ★
        </span>
      ))}
    </span>
  );
}
export { Stars };

export function MissionSelect() {
  const progress = useMissionStore((s) => s.progress);
  const select = useMissionStore((s) => s.select);
  const toTitle = useGameStore((s) => s.returnToTitle);
  const chapters = [1, 2, 3] as const;

  return (
    <div className="absolute inset-0 z-30 overflow-y-auto bg-space-950/80 p-4 backdrop-blur-sm" data-testid="mission-select">
      <div className="mx-auto max-w-4xl animate-float-in">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h1 className="font-display text-4xl font-extrabold text-white drop-shadow-[0_0_14px_rgba(56,225,255,0.6)]">Mission Select</h1>
            <p className="text-slate-300">Complete a mission to unlock the next one.</p>
          </div>
          <button className="btn-ghost" onClick={toTitle}>
            ← Title
          </button>
        </div>

        {chapters.map((ch) => {
          const list = MISSIONS.filter((m) => m.chapter === ch);
          return (
            <section key={ch} className="mb-5">
              <h2 className="mb-2 text-sm font-bold uppercase tracking-[0.2em] text-cyan-300">
                Chapter {ch}: {list[0].chapterName}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((m) => {
                  const unlocked = isUnlocked(progress, m.id);
                  const p = progress[m.id];
                  const playable = unlocked && m.implemented;
                  return (
                    <button
                      key={m.id}
                      data-testid={`mission-card-${m.id}`}
                      disabled={!playable}
                      onClick={() => select(m.id)}
                      className={`glass-panel group relative p-4 text-left transition ${
                        playable ? 'hover:-translate-y-1 hover:border-cyan-300 focus-visible:ring-4 focus-visible:ring-cyan-300/50' : 'cursor-not-allowed opacity-50'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="text-4xl">{playable ? m.icon : !m.implemented ? '🚧' : '🔒'}</div>
                        <div className="flex-1">
                          <div className="text-xs font-bold text-cyan-300/80">MISSION {m.number}</div>
                          <div className="font-display text-lg font-bold leading-tight text-white">{m.title}</div>
                          <div className="text-sm text-slate-300">{m.tagline}</div>
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between text-xs">
                        {!m.implemented ? (
                          <span className="text-slate-400">Coming soon</span>
                        ) : !unlocked ? (
                          <span className="text-slate-400">Finish Mission {m.number - 1} first</span>
                        ) : p?.completed ? (
                          <span className="text-emerald-300">✓ Completed · best {p.bestScore} pts</span>
                        ) : (
                          <span className="font-bold text-cyan-200">▶ Play</span>
                        )}
                        <Stars n={p?.bestStars ?? 0} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
