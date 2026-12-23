import type { FacilityId } from '../../data/facilities';
import { crewO2PerHour, SIM } from '../../sim/constants';
import { EARTH_MOON } from '../../sim/StationEngine';
import type { SimState } from '../../sim/types';
import type { Snapshot } from './stations';
import { STORIES } from './story';

/** "Discover the science": three picture steps, a live example from the game, and a fact. */
export function ScienceDiscovery({ id, sim, snap }: { id: FacilityId; sim: SimState; snap: Snapshot }) {
  const card = STORIES[id].science;
  return (
    <div className="animate-pop space-y-2" data-testid="science-discovery">
      <div className="font-display text-xl font-extrabold text-amber-200">🔭 {card.title}</div>
      <ol className="grid gap-2 sm:grid-cols-3">
        {card.steps.map((st, i) => (
          <li key={i} className="flex items-start gap-2 rounded-xl bg-space-950/70 p-2 sm:flex-col sm:items-center sm:text-center">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-amber-300/15 text-2xl">{st.icon}</span>
            <span className="text-sm font-bold leading-snug text-slate-100">
              <span className="mr-1 text-amber-300">{i + 1}.</span>
              {st.text}
            </span>
          </li>
        ))}
      </ol>
      <LiveExample id={id} sim={sim} snap={snap} />
      <p className="rounded-xl bg-cyan-400/10 px-3 py-2 text-sm font-bold text-cyan-50">💡 {card.fact}</p>
      {card.source && (
        <a className="block text-xs font-bold text-cyan-300 underline" href={card.source.url} target="_blank" rel="noreferrer" data-testid="science-source">
          Learn more: {card.source.label} ↗
        </a>
      )}
      <p className="text-[11px] text-slate-400">🧪 Numbers in the game are simplified for learning — they are not NASA measurements.</p>
    </div>
  );
}

function Bars({ rows }: { rows: { icon: string; label: string; value: number; color: string; highlight?: boolean }[] }) {
  return (
    <div className="space-y-1">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2 text-xs font-bold">
          <span className="w-28 shrink-0 truncate">
            {r.icon} {r.label}
          </span>
          <div className={`h-3 flex-1 overflow-hidden rounded-full bg-space-900 ${r.highlight ? 'ring-2 ring-amber-300' : ''}`}>
            <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, r.value * 100)}%`, background: r.color }} />
          </div>
          <span className="w-9 text-right tabular-nums">{Math.round(r.value * 100)}%</span>
        </div>
      ))}
    </div>
  );
}

function LiveExample({ id, sim, snap }: { id: FacilityId; sim: SimState; snap: Snapshot }) {
  const box = (title: string, body: React.ReactNode) => (
    <div className="rounded-xl border border-amber-300/30 bg-amber-400/5 p-2" data-testid="science-live">
      <div className="mb-1 text-[11px] font-extrabold uppercase tracking-wider text-amber-200">In your base right now</div>
      <div className="mb-1 text-sm font-bold text-white">{title}</div>
      {body}
    </div>
  );
  switch (id) {
    case 'greenhouse': {
      const n = snap.needs;
      const min = Math.min(n.light, n.water, n.nutrients);
      return box(
        `Your plants grow at ${Math.round(snap.growth * 100)}% speed — set by their smallest need:`,
        <Bars
          rows={[
            { icon: '💡', label: 'Light', value: n.light, color: '#e47bff', highlight: n.light === min },
            { icon: '💧', label: 'Water', value: n.water, color: '#4aa8ff', highlight: n.water === min },
            { icon: '🧪', label: 'Plant food', value: n.nutrients, color: '#b18cff', highlight: n.nutrients === min },
          ]}
        />,
      );
    }
    case 'habitat': {
      const make = sim.levels.oxygen * (sim.last?.power.fraction.oxygen ?? 1) * SIM.O2_GENERATOR_MAX_KG_PER_HOUR;
      const breathe = crewO2PerHour(sim.environment.crew);
      const scale = Math.max(make, breathe) * 1.2 || 1;
      return box(
        make >= breathe ? 'The machine makes more oxygen than the crew breathes. 👍' : 'The crew breathes more oxygen than the machine makes! 😟',
        <Bars
          rows={[
            { icon: '⚙️', label: 'Machine makes', value: make / scale, color: '#38e1ff' },
            { icon: '🧑‍🚀', label: `${sim.environment.crew} crew breathe`, value: breathe / scale, color: '#fbbf24' },
          ]}
        />,
      );
    }
    case 'power': {
      const scale = Math.max(snap.solarKw, snap.useKw, 1);
      return box(
        snap.solarKw >= snap.useKw ? 'Panels make more than the base uses — the extra charges the battery.' : 'The base uses more than the panels make — the battery fills the gap.',
        <>
        <Bars
          rows={[
            { icon: '☀️', label: `Panels ${snap.solarKw.toFixed(1)} kW`, value: snap.solarKw / scale, color: '#ffd23f' },
            { icon: '🏠', label: `Base ${snap.useKw.toFixed(1)} kW`, value: snap.useKw / scale, color: '#f87171' },
          ]}
        />
        <p className="mt-1 text-[11px] text-slate-400" data-testid="units-help">
          💡 kW = how fast power flows right now. kWh = how much energy is saved up, like water in a bottle.
        </p>
        </>,
      );
    }
    case 'shelter':
      return box(
        sim.radiation.crewSheltered ? 'The crew is behind thick Moon soil — protected.' : 'The crew is outside the shelter — not protected from storms.',
        <Bars rows={[{ icon: '🛡️', label: 'Crew safety', value: snap.crewSafety / 100, color: '#5cf28a' }]} />,
      );
    case 'comms':
      return box(
        `${EARTH_MOON.DISTANCE_KM.toLocaleString('en-US')} km ÷ 299,792 km/s = ${EARTH_MOON.ONE_WAY_SECONDS.toFixed(2)} s`,
        <div className="text-xs text-slate-300">
          Messages sent: {sim.stations.comms.messagesSent} · replies heard: {sim.stations.comms.repliesReceived} · missed: {sim.stations.comms.repliesMissed}
        </div>,
      );
    case 'rover':
      return box(
        `Rocks collected so far: ${sim.stations.rover.samples} 🪨`,
        <Bars rows={[{ icon: '🔋', label: 'Rover battery', value: sim.resources.roverBatteryKwh / SIM.ROVER_BATTERY_CAPACITY_KWH, color: '#ff5d8f' }]} />,
      );
  }
}
