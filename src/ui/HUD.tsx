import { FACILITY_BY_ID } from '../data/facilities';
import { MissionHUD } from './mission/MissionHUD';
import { useMissionStore } from '../store/missionStore';
import { useGameStore } from '../store/gameStore';
import { Minimap } from './Minimap';
import { SimClock } from './SimClock';
import { useSimStore } from '../store/simStore';
import { computeIndicators } from '../sim/indicators';
import { formatSimTime } from '../sim/initialState';
import { SIM } from '../sim/constants';
import { RadiationBanner } from './space/SpaceWeatherPanel';

/** The three headline indicators, computed live from the simulation. */
const INDICATOR_STYLE = {
  lifeSupport: { label: 'Life Support', icon: '🫁', color: '#38e1ff' },
  power: { label: 'Power', icon: '⚡', color: '#ffd23f' },
  crewSafety: { label: 'Crew Safety', icon: '🛡️', color: '#5cf28a' },
} as const;

function barColor(base: string, value: number) {
  if (value < SIM.CRITICAL_FRACTION * 100) return '#f87171';
  if (value < SIM.LOW_FRACTION * 100) return '#fbbf24';
  return base;
}

function Indicators() {
  const sim = useSimStore((s) => s.sim);
  const ind = computeIndicators(sim);
  return (
    <div className="glass-panel w-64 p-3" data-testid="indicators">
      <div className="mb-2 space-y-1">
        <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-300/80">Base Status</div>
        <SimClock compact />
      </div>
      <div className="space-y-2">
        {(Object.keys(INDICATOR_STYLE) as (keyof typeof INDICATOR_STYLE)[]).map((k) => {
          const st = INDICATOR_STYLE[k];
          const v = ind[k];
          const color = barColor(st.color, v.value);
          return (
            <div key={k} data-testid={`indicator-${k}`}>
              <div className="flex items-center justify-between text-sm font-bold">
                <span>
                  <span className="mr-1">{st.icon}</span>
                  {st.label}
                </span>
                <span className="tabular-nums" style={{ color }}>{v.value}%</span>
              </div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-space-950">
                <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${v.value}%`, background: color }} />
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">{v.note}</div>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-cyan-300/10 pt-1.5 text-sm font-bold" data-testid="hud-science">
        <span>🔬 Science points</span>
        <span className="tabular-nums text-violet-200">{Math.floor(sim.stations.science)}</span>
      </div>
    </div>
  );
}

const EVENT_STYLE = {
  info: 'border-cyan-400/40 text-cyan-100',
  success: 'border-emerald-400/50 text-emerald-200',
  warning: 'border-amber-400/60 text-amber-200',
  danger: 'border-red-400/70 text-red-200',
};

/** The latest simulation events ("Outpost Log"). */
function OutpostLog() {
  const events = useSimStore((s) => s.sim.events);
  const recent = events.slice(-4).reverse();
  if (!recent.length) return null;
  return (
    <div className="w-72 space-y-1" data-testid="outpost-log">
      <div className="text-right text-[11px] font-bold uppercase tracking-wider text-cyan-300/70">Outpost log</div>
      {recent.map((e, i) => (
        <div
          key={e.id}
          className={`glass-panel border px-3 py-1.5 text-xs font-bold ${EVENT_STYLE[e.kind]} ${i === 0 ? 'animate-float-in' : 'opacity-75'}`}
        >
          <span className="mr-1 text-slate-400">{formatSimTime(e.timeHours).replace('Day ', 'D')}</span>
          {e.text}
        </div>
      ))}
    </div>
  );
}

function InteractPrompt() {
  const nearby = useGameStore((s) => s.nearbyFacility);
  const open = useGameStore((s) => s.openPanel);
  if (!nearby || open) return null;
  const f = FACILITY_BY_ID[nearby];
  return (
    <div className="pointer-events-none absolute bottom-24 left-1/2 -translate-x-1/2">
      <div
        className="glass-panel animate-float-in flex items-center gap-3 px-5 py-3 font-display text-lg font-bold"
        style={{ borderColor: f.color }}
      >
        <span className="key animate-bob text-base">E</span>
        <span>
          Open <span style={{ color: f.color }}>{f.icon} {f.name}</span>
        </span>
      </div>
    </div>
  );
}

function Toast() {
  const toast = useGameStore((s) => s.toast);
  if (!toast) return null;
  return (
    <div key={toast.id} className="pointer-events-none absolute left-1/2 top-24 -translate-x-1/2">
      <div className="glass-panel animate-float-in px-6 py-3 font-display text-lg font-bold text-emerald-200">{toast.text}</div>
    </div>
  );
}

function ControlsHint() {
  return (
    <div className="glass-panel flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-xs text-slate-300">
      <span><span className="key">WASD</span> walk</span>
      <span><span className="key">Shift</span> run</span>
      <span><span className="key">Space</span> jump</span>
      <span><span className="key">Drag</span> / <span className="key">← →</span> camera</span>
      <span><span className="key">E</span> interact</span>
    </div>
  );
}

export function HUD() {
  const abandon = useMissionStore((s) => s.abandon);
  // On phones, a story card needs the space: hide the busy HUD so the 3D building stays visible.
  const cardOpen = useGameStore((s) => s.openPanel !== null);
  const phoneHide = cardOpen ? 'max-md:hidden' : '';
  return (
    <div className="pointer-events-none absolute inset-0 z-10 select-none">
      {/* top-left: title + objective */}
      <div className="absolute left-4 top-4 space-y-3">
        <div className="pointer-events-auto flex items-center gap-3">
          <div className="font-display text-2xl font-extrabold tracking-wide text-white drop-shadow-[0_0_10px_rgba(56,225,255,0.7)]">
            🌙 LUNAR QUEST
          </div>
          <button className="btn-ghost py-1 text-xs" onClick={abandon} data-testid="menu" title="Leave this mission and go back to Mission Select">
            Missions
          </button>
        </div>
        <div className={phoneHide} data-testid="hud-mission-wrap">
          <MissionHUD />
        </div>
      </div>

      {/* top-right: indicators + map */}
      <div className={`absolute right-4 top-4 flex flex-col items-end gap-3 ${phoneHide}`} data-testid="hud-right">
        <Indicators />
        <Minimap />
      </div>

      {/* bottom-right: event log */}
      <div className={`absolute bottom-4 right-4 ${phoneHide}`}>
        <OutpostLog />
      </div>

      {/* bottom-left: controls */}
      <div className={`absolute bottom-4 left-4 ${phoneHide}`}>
        <ControlsHint />
      </div>

      {/* top-centre: simulated radiation alert */}
      <div className="absolute left-1/2 top-2 w-[28rem] max-w-[calc(100vw-2rem)] -translate-x-1/2">
        <RadiationBanner />
      </div>

      <InteractPrompt />
      <Toast />
    </div>
  );
}
