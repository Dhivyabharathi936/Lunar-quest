import { formatSimTime } from '../sim/initialState';
import { useSimStore, type SimSpeed } from '../store/simStore';

const SPEEDS: { v: SimSpeed; label: string; title: string }[] = [
  { v: 0, label: '⏸', title: 'Pause time' },
  { v: 1, label: '1×', title: 'Normal speed: 1 hour every 2 seconds' },
  { v: 2, label: '2×', title: 'Fast' },
  { v: 4, label: '4×', title: 'Very fast' },
];

/** Simulated mission clock with speed buttons. */
export function SimClock({ compact = false }: { compact?: boolean }) {
  const time = useSimStore((s) => s.sim.timeHours);
  const speed = useSimStore((s) => s.speed);
  const setSpeed = useSimStore((s) => s.setSpeed);
  return (
    <div className="pointer-events-auto flex items-center gap-2" data-testid="sim-clock">
      <span className={`font-display font-bold tabular-nums text-white ${compact ? 'text-sm' : 'text-base'}`} data-testid="sim-time">
        <span className="whitespace-nowrap">🕒 {formatSimTime(time)}</span>
      </span>
      <div className="flex overflow-hidden rounded-lg border border-cyan-400/30">
        {SPEEDS.map((s) => (
          <button
            key={s.v}
            title={s.title}
            aria-label={s.title}
            aria-pressed={speed === s.v}
            data-testid={`speed-${s.v}`}
            onClick={() => setSpeed(s.v)}
            className={`px-2 py-0.5 text-xs font-bold transition ${speed === s.v ? 'bg-cyan-300 text-space-950' : 'text-cyan-100 hover:bg-cyan-400/15'}`}
          >
            {s.label}
          </button>
        ))}
      </div>
      {speed === 0 && <span className="text-xs font-bold text-amber-300">PAUSED</span>}
    </div>
  );
}
