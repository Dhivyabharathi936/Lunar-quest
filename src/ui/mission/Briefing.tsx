import { MISSION_BY_ID } from '../../sim/missions';
import { useMissionStore } from '../../store/missionStore';
import { useGameStore } from '../../store/gameStore';
import { useSpaceWeatherStore } from '../../store/spaceWeatherStore';

export function Briefing() {
  const id = useMissionStore((s) => s.selectedId);
  const launch = useMissionStore((s) => s.launch);
  const setPhase = useGameStore((s) => s.setPhase);
  const m = MISSION_BY_ID[id];
  const feed = useSpaceWeatherStore((s) => s.feed);
  // The real NASA record this mission will use (same choice as when the mission starts).
  const source = m.pickSource?.({ spaceWeather: feed?.events ?? [], spaceWeatherOrigin: feed?.origin });

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-space-950/75 p-4 backdrop-blur-sm" data-testid="briefing">
      <div className="glass-panel animate-float-in my-auto w-full max-w-2xl p-6">
        <div className="text-xs font-bold uppercase tracking-[0.25em] text-cyan-300/80">
          Chapter {m.chapter} · Mission {m.number} · Briefing
        </div>
        <h1 className="mt-1 flex items-center gap-3 font-display text-4xl font-extrabold text-white">
          <span>{m.icon}</span>
          {m.title}
        </h1>

        <div className="mt-4 space-y-2">
          <div className="text-xs font-bold text-slate-400">📻 {m.briefing.from}</div>
          {m.briefing.lines.map((line, i) => (
            <div key={i} className="flex gap-2 animate-float-in" style={{ animationDelay: `${i * 0.12}s` }}>
              <div className="mt-0.5 text-xl">{i === m.briefing.lines.length - 1 ? '🤖' : '📡'}</div>
              <p className="rounded-xl rounded-tl-none bg-space-800/80 px-3 py-2 text-[15px] leading-relaxed text-slate-100">{line}</p>
            </div>
          ))}
        </div>

        {source && (
          <div className="mt-4 rounded-xl border border-amber-300/40 bg-amber-400/10 p-3 text-sm text-slate-100" data-testid="briefing-source">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-200">🌞 Today’s real NASA event</div>
            <div className="font-display text-lg font-bold text-white">{source.label}</div>
            <div className="text-xs text-slate-300">
              Source: {source.origin}
              {source.link && (
                <>
                  {' · '}
                  <a className="underline hover:text-cyan-200" href={source.link} target="_blank" rel="noreferrer">
                    {source.linkLabel ?? 'NASA record'}
                  </a>
                </>
              )}
            </div>
            <div className="mt-1 text-xs text-slate-400">The alert at our base is a simulated practice inspired by this event — NASA did not measure radiation at our base.</div>
          </div>
        )}

        <div className="mt-4 rounded-xl border-2 border-cyan-300/60 bg-cyan-400/10 p-3">
          <div className="text-xs font-bold uppercase tracking-wider text-cyan-200">🎯 Your objective</div>
          <div className="font-display text-lg font-bold text-white">{m.objective}</div>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl bg-space-950/60 p-3">
            <div className="mb-1 text-xs font-bold uppercase tracking-wider text-amber-200">Starting situation</div>
            <ul className="space-y-1 text-sm text-slate-200">
              {m.conditions.map((c) => (
                <li key={c.text}>
                  {c.icon} {c.text}
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl bg-space-950/60 p-3">
            <div className="mb-1 text-xs font-bold uppercase tracking-wider text-emerald-200">Ways to score</div>
            <ul className="space-y-1 text-sm text-slate-200">
              {m.goals.map((g) => (
                <li key={g.text} className="flex justify-between gap-2">
                  <span>{g.text}</span>
                  <span className="shrink-0 font-bold text-emerald-300">{g.points}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        {m.durationHours ? (
          <p className="mt-2 text-xs text-slate-400">
            ⏱ The mission lasts {m.durationHours} simulated hours. At normal speed, 1 hour passes every 2 seconds — you can pause or speed up time.
            You cannot get every bonus at once: choose what matters most!
          </p>
        ) : null}

        <div className="mt-5 flex items-center justify-between">
          <button className="btn-ghost" onClick={() => setPhase('missionSelect')}>
            ← Missions
          </button>
          <button className="btn-primary animate-bob" onClick={launch} data-testid="start-mission" autoFocus>
            🚀 Start mission
          </button>
        </div>
      </div>
    </div>
  );
}
