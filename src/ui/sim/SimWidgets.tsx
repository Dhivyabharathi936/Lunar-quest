import { useMemo, useState, type ReactNode } from 'react';
import { CONSUMERS, oxygenBreakEvenLevel } from '../../sim/constants';
import { CAPACITY, netPerHour } from '../../sim/ResourceEngine';
import { forecast } from '../../sim/forecast';
import { useSimStore } from '../../store/simStore';
import type { ConsumerId, RateLine, ResourceKey } from '../../sim/types';

/** stable empty array: Zustand selectors must not return a new object each time */
const NO_LINES: RateLine[] = [];

/** Shared building-panel widgets: sliders, resource rows, forecasts, consequences. */

export const RESOURCE_META: Record<ResourceKey, { name: string; icon: string; unit: string; color: string; decimals: number }> = {
  oxygenKg: { name: 'Oxygen', icon: '🫁', unit: 'kg', color: '#38e1ff', decimals: 1 },
  waterL: { name: 'Water', icon: '💧', unit: 'L', color: '#4aa8ff', decimals: 0 },
  foodMeals: { name: 'Food', icon: '🥫', unit: 'meals', color: '#ffb02e', decimals: 0 },
  nutrientsKg: { name: 'Plant nutrients', icon: '🧪', unit: 'kg', color: '#b18cff', decimals: 1 },
  batteryKwh: { name: 'Base battery', icon: '🔋', unit: 'kWh', color: '#5cf28a', decimals: 1 },
  roverBatteryKwh: { name: 'Rover battery', icon: '🚙', unit: 'kWh', color: '#ff5d8f', decimals: 1 },
};

const signed = (v: number, d: number) => `${v >= 0 ? '+' : ''}${v.toFixed(d)}`;

export function SimLabel() {
  return (
    <div className="text-[11px] text-slate-400" title="Gameplay numbers are simplified for learning. They are not NASA engineering measurements.">
      🧪 Simulated values for learning — not real NASA measurements
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-cyan-300/15 bg-space-950/50 p-3">
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-cyan-300/80">{title}</h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Bar({ value, color, marker }: { value: number; color: string; marker?: number }) {
  return (
    <div className="relative h-2.5 overflow-hidden rounded-full bg-space-950">
      <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
      {marker !== undefined && (
        <div className="absolute top-0 h-full w-0.5 bg-white/80" style={{ left: `${marker}%` }} />
      )}
    </div>
  );
}

/** Power-level slider for one system, with its electricity cost and validation feedback. */
export function LevelSlider({ id }: { id: ConsumerId }) {
  const info = CONSUMERS[id];
  const level = useSimStore((s) => s.sim.levels[id]);
  const fraction = useSimStore((s) => s.sim.last?.power.fraction[id] ?? 1);
  const crew = useSimStore((s) => s.sim.environment.crew);
  const validation = useSimStore((s) => (s.validation?.target === id ? s.validation : null));
  const setLevel = useSimStore((s) => s.setConsumerLevel);
  const requestedKw = info.maxKw * level;
  const gettingKw = requestedKw * fraction;
  const short = fraction < 0.999 && requestedKw > 0;
  const breakEven = id === 'oxygen' ? oxygenBreakEvenLevel(crew) : undefined;

  return (
    <div data-testid={`slider-${id}`}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={`lvl-${id}`} className="font-bold text-white">
          {info.icon} {info.name}
        </label>
        <span className="text-sm tabular-nums">
          <span className="font-bold text-white">{Math.round(level * 100)}%</span>
          <span className="ml-2 text-amber-200">⚡ {requestedKw.toFixed(1)} kW</span>
        </span>
      </div>
      {info.locked ? (
        <div className="mt-1 text-xs text-slate-400">🔒 Always on — {info.description}</div>
      ) : (
        <>
          <div className="relative mt-1">
            <input
              id={`lvl-${id}`}
              type="range"
              min={0}
              max={100}
              step={10}
              value={Math.round(level * 100)}
              onChange={(e) => setLevel(id, Number(e.target.value) / 100)}
              className="w-full accent-cyan-300"
              aria-label={`${info.name} power level`}
            />
            {breakEven !== undefined && (
              <div
                className="pointer-events-none absolute -bottom-1 h-2 w-0.5 bg-emerald-300"
                style={{ left: `calc(${breakEven * 100}% )` }}
                title="Break-even"
              />
            )}
          </div>
          <div className="text-xs text-slate-400">{info.description}</div>
          {breakEven !== undefined && (
            <div className={`text-xs ${level < breakEven ? 'text-amber-300' : 'text-emerald-300'}`}>
              {level < breakEven
                ? `⚠ Below ${Math.round(breakEven * 100)}%: the crew breathes more oxygen than this makes.`
                : `✓ At or above ${Math.round(breakEven * 100)}%: makes at least as much oxygen as the crew breathes.`}
            </div>
          )}
        </>
      )}
      {short && (
        <div className="mt-1 rounded-md bg-red-500/15 px-2 py-1 text-xs font-bold text-red-300">
          ⚠ Only getting {gettingKw.toFixed(1)} of {requestedKw.toFixed(1)} kW — not enough power!
        </div>
      )}
      {validation && (
        <div key={validation.id} className="animate-float-in mt-1 rounded-md bg-amber-400/15 px-2 py-1 text-xs font-bold text-amber-200">
          {validation.text}
        </div>
      )}
    </div>
  );
}

/** Non-electrical setting (greenhouse water / nutrients). */
export function SettingSlider({ label, value, onChange, cost, testId }: { label: string; value: number; onChange: (v: number) => void; cost: string; testId: string }) {
  return (
    <div data-testid={testId}>
      <div className="flex items-baseline justify-between">
        <span className="font-bold text-white">{label}</span>
        <span className="text-sm tabular-nums">
          <span className="font-bold text-white">{Math.round(value * 100)}%</span>
          <span className="ml-2 text-sky-200">{cost}</span>
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        step={10}
        value={Math.round(value * 100)}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        className="mt-1 w-full accent-cyan-300"
        aria-label={label}
      />
    </div>
  );
}

/** A stored resource with its level, rate and the "why is it changing?" breakdown. */
export function ResourceRow({ k }: { k: ResourceKey }) {
  const meta = RESOURCE_META[k];
  const amount = useSimStore((s) => s.sim.resources[k]);
  const lines = useSimStore((s) => s.sim.last?.rates[k] ?? NO_LINES);
  const [open, setOpen] = useState(false);
  const net = netPerHour(lines);
  const pct = (amount / CAPACITY[k]) * 100;
  const rateColor = Math.abs(net) < 1e-6 ? 'text-slate-400' : net > 0 ? 'text-emerald-300' : 'text-red-300';

  return (
    <div data-testid={`resource-${k}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-bold text-white">
          {meta.icon} {meta.name}
        </span>
        <span className="text-sm tabular-nums">
          <span className="font-bold text-white">
            {amount.toFixed(meta.decimals)} {meta.unit}
          </span>
          <span className="ml-1 text-slate-400">({Math.round(pct)}%)</span>
          <span className={`ml-2 font-bold ${rateColor}`}>
            {signed(net, meta.decimals + 1)}/h
          </span>
        </span>
      </div>
      <div className="mt-1">
        <Bar value={pct} color={meta.color} />
      </div>
      {lines.length > 0 && (
        <button className="mt-1 text-xs font-bold text-cyan-300 hover:underline" onClick={() => setOpen(!open)}>
          {open ? '▾' : '▸'} Why is it changing?
        </button>
      )}
      {open && (
        <ul className="mt-1 space-y-0.5 rounded-md bg-space-950/70 p-2 text-xs">
          {lines.map((l) => (
            <li key={l.label} className="flex justify-between gap-3">
              <span className="text-slate-300">{l.label}</span>
              <span className={`tabular-nums font-bold ${l.perHour >= 0 ? 'text-emerald-300' : 'text-red-300'}`}>
                {signed(l.perHour, 3)} {meta.unit}/h
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** "If nothing changes, in 24 hours…" — runs the deterministic simulation ahead on a copy. */
export function ForecastCard({ keys }: { keys: ResourceKey[] }) {
  // Recompute once per simulated half hour, not every frame.
  const slot = useSimStore((s) => Math.floor(s.sim.timeHours * 2));
  const levelsKey = useSimStore((s) => JSON.stringify([s.sim.levels, s.sim.greenhouse.waterLevel, s.sim.greenhouse.nutrientLevel, s.sim.environment]));
  const f = useMemo(() => forecast(useSimStore.getState().sim, 24), [slot, levelsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div data-testid="forecast" className="rounded-xl border border-indigo-300/20 bg-indigo-950/30 p-3">
      <div className="mb-2 text-xs font-bold uppercase tracking-wider text-indigo-200">🔮 If nothing changes, in 24 hours…</div>
      <ul className="space-y-1 text-sm">
        {keys.map((k) => {
          const d = f.later[k] - f.now[k];
          return (
            <li key={k} className="flex justify-between tabular-nums">
              <span>
                {RESOURCE_META[k].icon} {RESOURCE_META[k].name}
              </span>
              <span>
                {Math.round(f.now[k])}% → <b className={d < -0.5 ? 'text-red-300' : d > 0.5 ? 'text-emerald-300' : 'text-white'}>{Math.round(f.later[k])}%</b>
              </span>
            </li>
          );
        })}
      </ul>
      {f.firstEmpty && (
        <div className="mt-2 rounded-md bg-red-500/15 px-2 py-1 text-xs font-bold text-red-300">
          ⚠ {RESOURCE_META[f.firstEmpty.key].name} would run out in about {Math.round(f.firstEmpty.atHour)} hours!
        </div>
      )}
      {f.harvests > 0 && <div className="mt-1 text-xs text-emerald-300">🌾 {f.harvests} harvest{f.harvests > 1 ? 's' : ''} expected.</div>}
    </div>
  );
}

/** Shows the consequence of the player's most recent decision. */
export function ChangeCard({ keys }: { keys: ResourceKey[] }) {
  const change = useSimStore((s) => s.lastChange);
  if (!change) return null;
  return (
    <div key={change.id} data-testid="change-card" className="animate-float-in rounded-xl border border-amber-300/30 bg-amber-900/15 p-3">
      <div className="text-xs font-bold uppercase tracking-wider text-amber-200">Your last decision</div>
      <div className="mt-1 font-bold text-white">{change.title}</div>
      <div className="text-xs text-amber-200">Cost: {change.cost}</div>
      <ul className="mt-2 space-y-0.5 text-xs">
        {keys.map((k) => {
          const diff = change.after.later[k] - change.before.later[k];
          if (Math.abs(diff) < 0.5) return null;
          return (
            <li key={k} className={diff > 0 ? 'text-emerald-300' : 'text-red-300'}>
              {diff > 0 ? '▲' : '▼'} {RESOURCE_META[k].name} in 24 h: {Math.round(change.before.later[k])}% → {Math.round(change.after.later[k])}%
            </li>
          );
        })}
      </ul>
    </div>
  );
}
