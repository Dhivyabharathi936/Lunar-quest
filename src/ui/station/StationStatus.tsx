import { useEffect, useState } from 'react';
import type { FacilityId } from '../../data/facilities';
import { SIM } from '../../sim/constants';
import { solarOutputKw, totalRequestedKw } from '../../sim/PowerAllocationEngine';
import { EARTH_MOON, ROVER_ROUTES, messageTrip } from '../../sim/StationEngine';
import { useSimStore } from '../../store/simStore';
import { useStationStore } from '../../store/stationStore';

/** Small, visual "what is happening now" strip shown under the objective. */
export function StationStatus({ id }: { id: FacilityId }) {
  switch (id) {
    case 'power':
      return <PowerStatus />;
    case 'greenhouse':
      return <GreenhouseStatus />;
    case 'shelter':
      return <ShelterStatus />;
    case 'comms':
      return <CommsStatus />;
    case 'rover':
      return <RoverStatus />;
    default:
      return null;
  }
}

const hm = (h: number) => {
  const hh = Math.floor(Math.max(0, h));
  const mm = Math.floor((Math.max(0, h) % 1) * 60);
  return hh > 0 ? `${hh} h ${String(mm).padStart(2, '0')} min` : `${mm} min`;
};

function Strip({ children, testId, tone = 'info' }: { children: React.ReactNode; testId: string; tone?: 'info' | 'warn' | 'bad' }) {
  const cls = tone === 'bad' ? 'border-red-300/60 bg-red-500/15' : tone === 'warn' ? 'border-amber-300/60 bg-amber-400/10' : 'border-cyan-300/20 bg-space-950/60';
  return (
    <div className={`rounded-xl border px-3 py-2 text-sm ${cls}`} data-testid={testId}>
      {children}
    </div>
  );
}

function PowerStatus() {
  const sim = useSimStore((s) => s.sim);
  const solar = solarOutputKw(sim.environment);
  const use = totalRequestedKw(sim.levels);
  const extra = solar - use;
  return (
    <Strip testId="power-status" tone={extra < 0 ? 'warn' : 'info'}>
      <div className="flex items-center justify-around gap-2 text-center font-bold">
        <span>
          ☀️ Panels make
          <br />
          <b className="text-lg text-yellow-200 tabular-nums">{solar.toFixed(1)} kW</b>
        </span>
        <span className="text-2xl" aria-hidden>
          {extra >= 0 ? '➡️' : '⬅️'}
        </span>
        <span>
          🏠 Base uses
          <br />
          <b className="text-lg text-white tabular-nums">{use.toFixed(1)} kW</b>
        </span>
      </div>
      <div className={`mt-1 text-center text-xs font-bold ${extra >= 0 ? 'text-emerald-300' : 'text-amber-200'}`}>
        {extra >= 0 ? `${extra.toFixed(1)} kW spare goes into the battery` : `${(-extra).toFixed(1)} kW is taken from the battery`}
      </div>
    </Strip>
  );
}

function GreenhouseStatus() {
  const gh = useSimStore((s) => s.sim.greenhouse);
  const light = useSimStore((s) => s.sim.levels.greenhouse);
  return (
    <Strip testId="greenhouse-status">
      <div className="flex items-center justify-between font-bold">
        <span>🌾 Next harvest</span>
        <span className="tabular-nums text-emerald-200">{Math.round(gh.growth * 100)}% ready</span>
      </div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-space-900">
        <div className="h-full rounded-full bg-emerald-400 transition-[width] duration-500" style={{ width: `${gh.growth * 100}%` }} />
      </div>
      <div className="mt-1 text-xs text-slate-300">
        💡 Light {Math.round(light * 100)}% · 💧 Water {Math.round(gh.waterLevel * 100)}% · 🧪 Plant food {Math.round(gh.nutrientLevel * 100)}%
      </div>
    </Strip>
  );
}

function ShelterStatus() {
  const sim = useSimStore((s) => s.sim);
  const r = sim.radiation;
  const t = sim.timeHours;
  const storm =
    r.phase === 'storm'
      ? { text: `☢️ Storm now! Ends in ${hm(r.endsAt - t)}`, tone: 'bad' as const }
      : r.phase === 'incoming'
        ? { text: `⚠️ Storm coming in ${hm(r.startsAt - t)}`, tone: 'warn' as const }
        : { text: '✅ No storm right now', tone: 'info' as const };
  const where = r.crewSheltered ? '🛡️ Crew is inside the shelter' : sim.stations.outdoorWork ? '👷 Crew is working outside' : '🏠 Crew is in the habitat';
  return (
    <Strip testId="shelter-status" tone={storm.tone}>
      <div className="flex flex-wrap items-center justify-between gap-1 font-bold">
        <span>{storm.text}</span>
        <span className="text-slate-100">{where}</span>
      </div>
      {r.sourceLabel && <div className="text-[11px] text-slate-300">Simulated alert, inspired by a real NASA event: {r.sourceLabel}</div>}
      {sim.failures.radiationExposedHours > 0 && (
        <div className="text-[11px] text-red-200">Time outside during storms: {sim.failures.radiationExposedHours.toFixed(1)} h (a game number, not a dose)</div>
      )}
    </Strip>
  );
}

/** Live timer for the message flying between the Moon and Earth. */
function useElapsed(since: number | null) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (since === null) return;
    let raf = 0;
    const loop = () => {
      setNow(performance.now());
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [since]);
  return since === null ? 0 : (now - since) / 1000;
}

function CommsStatus() {
  const message = useStationStore((s) => s.message);
  const one = EARTH_MOON.ONE_WAY_SECONDS;
  const elapsed = useElapsed(message?.sentAt ?? null);
  const trip = messageTrip(elapsed);
  // position of the signal dot: 0 = Moon, 1 = Earth
  const pos = !message || trip.leg === 'done' ? null : trip.pos;
  return (
    <Strip testId="comms-status-strip">
      <div className="flex items-center gap-2">
        <span className="text-3xl" aria-label="Moon">
          🌕
        </span>
        <div className="relative h-2 flex-1 rounded-full bg-space-900">
          <div className="absolute inset-y-0 left-0 right-0 m-auto h-0.5 border-t-2 border-dashed border-violet-300/50" />
          {pos !== null && (
            <span
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-lg"
              style={{ left: `${pos * 100}%` }}
              data-testid="signal-dot"
              aria-hidden
            >
              {trip.leg === 'toEarth' ? '📨' : trip.leg === 'atEarth' ? '🧑‍💻' : '📬'}
            </span>
          )}
        </div>
        <span className="text-3xl" aria-label="Earth">
          🌍
        </span>
      </div>
      <div className="mt-1 text-center text-xs font-bold" data-testid="comms-delay">
        {message ? (
          <span className="text-violet-200">
            {trip.leg === 'toEarth' ? 'Flying to Earth…' : trip.leg === 'atEarth' ? 'Mission Control is reading…' : 'Reply coming back…'}{' '}
            <span className="tabular-nums">{Math.min(elapsed, trip.totalS).toFixed(1)} s</span>
          </span>
        ) : (
          <span className="text-slate-300">
            {EARTH_MOON.DISTANCE_KM.toLocaleString('en-US')} km away · {one.toFixed(2)} s each way at the speed of light
          </span>
        )}
      </div>
    </Strip>
  );
}

function RoverStatus() {
  const sim = useSimStore((s) => s.sim);
  const r = sim.stations.rover;
  if (r.stuck)
    return (
      <Strip testId="rover-status" tone="bad">
        <b>🪫 The rover ran out of battery and is stuck out on the Moon!</b>
      </Strip>
    );
  if (!r.trip)
    return (
      <Strip testId="rover-status">
        <div className="flex justify-between font-bold">
          <span>🚙 Parked at base {sim.levels.rover > 0 ? '· 🔌 charging' : ''}</span>
          <span className="text-slate-300">🪨 Rocks found: {r.samples}</span>
        </div>
      </Strip>
    );
  const t = r.trip;
  // map the trip onto a base (0) → crater (1) line
  const half = ROVER_ROUTES[t.route].hours / 2;
  const turnAt = t.turnedBack ? (t.startedAt + t.endsAt) / 2 : t.startedAt + half;
  const now = Math.min(sim.timeHours, t.endsAt);
  const pos = now <= turnAt ? (now - t.startedAt) / half : ((turnAt - t.startedAt) / half) * ((t.endsAt - now) / Math.max(1e-6, t.endsAt - turnAt));
  const going = !t.collected && !t.turnedBack;
  return (
    <Strip testId="rover-status" tone={sim.resources.roverBatteryKwh < 2 ? 'warn' : 'info'}>
      <div className="flex justify-between font-bold">
        <span>{going ? `🚙 Driving to the crater (${ROVER_ROUTES[t.route].name.toLowerCase()})` : '🚙 Driving home'}</span>
        <span className="tabular-nums text-slate-200">{hm(t.endsAt - sim.timeHours)} left</span>
      </div>
      <div className="mt-1 flex items-center gap-2">
        <span aria-label="Base">🏠</span>
        <div className="relative h-2.5 flex-1 rounded-full bg-slate-600/50">
          <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-base transition-[left] duration-500" style={{ left: `${Math.max(0, Math.min(1, pos)) * 100}%` }} aria-hidden>
            🚙
          </div>
        </div>
        <span aria-label="Crater">🕳️</span>
      </div>
      {sim.resources.roverBatteryKwh < SIM.ROVER_BATTERY_CAPACITY_KWH * 0.1 && going && (
        <div className="mt-1 text-xs font-bold text-amber-200">⚠ Rover battery is very low — think about turning back!</div>
      )}
    </Strip>
  );
}
