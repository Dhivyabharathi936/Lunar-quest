import { useGameStore } from '../store/gameStore';
import { resetPlayer } from '../game/playerState';
import { useSimStore } from '../store/simStore';

export function WelcomeScreen() {
  const startGame = useGameStore((s) => s.startGame);

  const start = () => {
    resetPlayer();
    useSimStore.getState().reset();
    startGame();
  };

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-gradient-to-b from-space-950/40 via-space-950/30 to-space-950/90 p-4">
      <div className="glass-panel animate-float-in w-full max-w-xl p-8 text-center">
        <div className="mb-1 text-sm font-bold uppercase tracking-[0.3em] text-cyan-300/80">
          Junior Astronaut Mission Trainer
        </div>
        <h1 className="font-display text-6xl font-extrabold leading-none text-white drop-shadow-[0_0_18px_rgba(56,225,255,0.6)]">
          LUNAR QUEST
        </h1>
        <p className="mt-2 font-display text-xl font-semibold text-cyan-200">Explore. Decide. Survive. Learn.</p>

        <p className="mx-auto mt-5 max-w-md text-base leading-relaxed text-slate-200">
          You are the new commander of a research outpost on the Moon. Walk around your base, visit every building and
          find out how it keeps your crew alive.
        </p>

        <div className="mx-auto mt-6 grid max-w-sm grid-cols-2 gap-2 text-left text-sm text-slate-200">
          <div><span className="key">W</span><span className="key ml-1">A</span><span className="key ml-1">S</span><span className="key ml-1">D</span> Walk</div>
          <div><span className="key">🖱 Drag</span> Look around</div>
          <div><span className="key">E</span> Use a building</div>
          <div><span className="key">Space</span> Moon jump</div>
          <div><span className="key">Shift</span> Run</div>
          <div><span className="key">Scroll</span> Zoom</div>
        </div>

        <button className="btn-primary mt-8 animate-bob" onClick={start} autoFocus>
          🚀 Start Exploring
        </button>

        <p className="mt-6 text-xs text-slate-400">
          NASA Space Apps Challenge 2026 · All in-game numbers are simulated for learning, not real NASA measurements.
        </p>
      </div>
    </div>
  );
}
