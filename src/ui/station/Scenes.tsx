import { useEffect, useState, type ReactNode } from 'react';
import type { FacilityId } from '../../data/facilities';
import { SIM } from '../../sim/constants';
import { CAPACITY } from '../../sim/ResourceEngine';
import { EARTH_MOON, dustPhase, messageTrip, roverProgress } from '../../sim/StationEngine';
import type { SimState } from '../../sim/types';
import { useStationStore } from '../../store/stationStore';
import type { Snapshot } from './stations';

/**
 * Small animated illustrations of what is happening at each station.
 * They are drawn from the LIVE simulation, so they change when the child decides.
 * (These are game illustrations, not NASA images.)
 */
export function Scene({ id, sim, snap, compact = false }: { id: FacilityId; sim: SimState; snap: Snapshot; compact?: boolean }) {
  const body = (() => {
    switch (id) {
      case 'greenhouse':
        return <GreenhouseScene sim={sim} snap={snap} />;
      case 'habitat':
        return <HabitatScene sim={sim} snap={snap} />;
      case 'power':
        return <PowerScene sim={sim} snap={snap} />;
      case 'shelter':
        return <ShelterScene sim={sim} />;
      case 'comms':
        return <CommsScene sim={sim} snap={snap} />;
      case 'rover':
        return <RoverScene sim={sim} />;
    }
  })();
  return (
    <div className="overflow-hidden rounded-2xl border border-cyan-300/20 bg-gradient-to-b from-[#0b1440] to-[#151a2e]" data-testid="story-scene" data-scene={id}>
      <svg viewBox="0 0 320 120" className={`block w-full ${compact ? 'h-[96px]' : 'h-[132px] sm:h-[150px]'}`} role="img" aria-label={`Illustration of the ${id}`}>
        {/* stars */}
        {[[20, 14], [70, 30], [130, 10], [200, 24], [262, 12], [300, 34], [160, 40]].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={0.9} fill="#cfe3ff" opacity={0.7} />
        ))}
        {/* lunar ground */}
        <path d="M0 104 Q 80 98 160 103 T 320 101 V120 H0Z" fill="#6b6f7c" />
        {body}
      </svg>
    </div>
  );
}

const lerpColor = (a: [number, number, number], b: [number, number, number], t: number) =>
  `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * Math.min(1, Math.max(0, t)))).join(',')})`;
const WILTED: [number, number, number] = [154, 138, 58];
const GREEN: [number, number, number] = [63, 207, 106];

function Label({ x, y, children, color = '#e6f4ff' }: { x: number; y: number; children: ReactNode; color?: string }) {
  return (
    <text x={x} y={y} fontSize={9} fontWeight={800} fill={color} textAnchor="middle" fontFamily="Nunito, sans-serif">
      {children}
    </text>
  );
}

// ---------------------------------------------------------------- Greenhouse
function GreenhouseScene({ sim, snap }: { sim: SimState; snap: Snapshot }) {
  const light = snap.needs.light;
  const water = snap.needs.water;
  const health = sim.greenhouse.health;
  // thirsty or sick plants droop and turn yellow-brown
  const vigor = Math.min(health, 0.35 + 0.65 * Math.min(water, snap.needs.nutrients));
  const leaf = lerpColor(WILTED, GREEN, vigor * vigor);
  const droop = (1 - vigor) * 70;
  const bend = (1 - vigor) * 1.3; // how far the stem flops over
  const height = 16 + 30 * (0.35 + 0.65 * sim.greenhouse.growth) * (0.6 + 0.4 * health);
  const xs = [96, 128, 160, 192, 224];
  return (
    <g data-testid="scene-greenhouse" data-vigor={vigor.toFixed(2)} data-light={light.toFixed(2)}>
      {/* glass tunnel */}
      <path d="M70 104 V62 Q160 6 250 62 V104" fill="#7fd6ff" fillOpacity={0.08} stroke="#9fdcff" strokeOpacity={0.6} strokeWidth={2} />
      {/* grow lamps */}
      <rect x={100} y={36} width={120} height={5} rx={2} fill={light > 0.02 ? '#ff7bd5' : '#4a4058'} />
      <path d={`M100 41 L80 98 H240 L220 41Z`} fill="#e47bff" opacity={0.28 * light} className={light > 0.02 ? 'lq-glow' : ''} />
      {/* soil bed */}
      <rect x={84} y={96} width={152} height={8} rx={2} fill="#4b3a2a" />
      {xs.map((x, i) => (
        <g key={x} transform={`translate(${x} 97)`}>
          <g className="lq-sway" style={{ animationDelay: `${i * 0.3}s` }}>
            {(() => {
              const dir = i % 2 ? 1 : -1;
              const tipX = dir * bend * height * 0.45;
              const tipY = -height * (1 - bend * 0.35);
              return (
                <>
                  <path d={`M0 0 Q 0 ${-height * 0.7} ${tipX} ${tipY}`} stroke={leaf} strokeWidth={2.5} fill="none" />
                  <ellipse cx={-6} cy={-height * 0.45} rx={7} ry={3.2} fill={leaf} transform={`rotate(${-25 + droop} ${-6} ${-height * 0.45})`} />
                  <ellipse cx={6} cy={-height * 0.6} rx={7} ry={3.2} fill={leaf} transform={`rotate(${25 - droop} ${6} ${-height * 0.6})`} />
                  <circle cx={tipX} cy={tipY} r={4.5} fill={leaf} />
                </>
              );
            })()}
          </g>
        </g>
      ))}
      {/* water drops */}
      {sim.greenhouse.waterLevel > 0.05 &&
        [110, 150, 190, 210].map((x, i) => (
          <circle key={x} cx={x} cy={46} r={1.8} fill="#4aa8ff" className="lq-drip" style={{ animationDelay: `${i * 0.35}s`, animationDuration: `${2.2 - sim.greenhouse.waterLevel}s` }} />
        ))}
      {/* water tank */}
      <rect x={262} y={64} width={22} height={38} rx={4} fill="#dfe8f5" />
      <rect x={265} y={67 + 32 * (1 - sim.resources.waterL / CAPACITY.waterL)} width={16} height={32 * (sim.resources.waterL / CAPACITY.waterL)} rx={2} fill="#4aa8ff" />
      <Label x={273} y={60}>💧</Label>
      {snap.growth < 0.9 && <Label x={40} y={60} color="#fbbf24">{snap.limiting === 'light' ? '💡?' : snap.limiting === 'water' ? '💧?' : snap.limiting === 'nutrients' ? '🧪?' : ''}</Label>}
    </g>
  );
}

// ---------------------------------------------------------------- Habitat
function HabitatScene({ sim, snap }: { sim: SimState; snap: Snapshot }) {
  const o2 = sim.resources.oxygenKg / CAPACITY.oxygenKg;
  const making = sim.levels.oxygen * (sim.last?.power.fraction.oxygen ?? 1);
  const falling = snap.net.oxygenKg < -0.001;
  const low = o2 < SIM.LOW_FRACTION;
  const bubbles = Math.round(making * 6);
  return (
    <g data-testid="scene-habitat" data-falling={falling}>
      <path d="M90 104 A70 62 0 0 1 230 104Z" fill="#e9eef6" />
      {[120, 160, 200].map((x) => (
        <rect key={x} x={x - 9} y={70} width={18} height={11} rx={3} fill="#38e1ff" opacity={0.85} />
      ))}
      <Label x={160} y={64}>{low || falling ? '😟 😟' : '🙂 😄'}</Label>
      {/* oxygen tank */}
      <rect x={40} y={50} width={26} height={52} rx={8} fill="#dfe8f5" />
      <rect x={44} y={54 + 44 * (1 - o2)} width={18} height={44 * o2} rx={4} fill={low ? '#f87171' : '#38e1ff'} />
      <Label x={53} y={45}>O₂</Label>
      {Array.from({ length: bubbles }, (_, i) => (
        <circle key={i} cx={74 + (i % 3) * 5} cy={96} r={2.4} fill="#7fe9ff" className="lq-bubble" style={{ animationDelay: `${i * 0.4}s` }} />
      ))}
      {(falling || low) && (
        <g className="lq-blink">
          <path d="M262 52 L282 86 H242Z" fill="#fbbf24" />
          <text x={262} y={82} fontSize={20} fontWeight={900} textAnchor="middle" fill="#1f1300">!</text>
        </g>
      )}
      {sim.levels.water < 0.5 && <Label x={262} y={100} color="#fbbf24">💧✖</Label>}
    </g>
  );
}

// ---------------------------------------------------------------- Power
function PowerScene({ sim, snap }: { sim: SimState; snap: Snapshot }) {
  const b = sim.resources.batteryKwh / CAPACITY.batteryKwh;
  const charging = snap.net.batteryKwh > 0.01;
  const draining = snap.net.batteryKwh < -0.01;
  const sun = snap.solarKw / SIM.SOLAR_CAPACITY_KW;
  const dusty = sim.environment.panelCondition < 0.9;
  const extras = [
    { icon: '📡', on: sim.levels.comms > 0 },
    { icon: '🌱', on: sim.levels.greenhouse > 0 },
    { icon: '🚙', on: sim.levels.rover > 0 },
  ];
  return (
    <g data-testid="scene-power" data-charging={charging}>
      <circle cx={34} cy={30} r={14} fill="#ffd23f" opacity={0.15 + 0.85 * sim.environment.sunlight} className={sim.environment.sunlight > 0 ? 'lq-glow' : ''} />
      {/* panel (folded face-down = a flat grey cover) */}
      {sim.environment.panelsStowed ? (
        <rect data-testid="scene-panel-folded" x={62} y={86} width={78} height={6} rx={2} fill="#8b93a7" stroke="#cfd6e4" strokeWidth={1.2} />
      ) : (
        <g transform="translate(70 60) skewX(-20)">
          <rect width={70} height={30} fill="#1a3b8f" stroke="#7ea6ff" strokeWidth={1.5} />
          {dusty && <rect width={70} height={30} fill="#a59a86" opacity={0.55} />}
        </g>
      )}
      {/* rocket-exhaust dust cloud (simulated scenario) */}
      {dustPhase(sim)?.phase === 'blowing' &&
        [0, 1, 2, 3, 4, 5].map((i) => <circle key={i} cx={20 + i * 22} cy={74 + (i % 3) * 8} r={6 + (i % 2) * 4} fill="#b9a582" opacity={0.5} className="lq-glow" />)}
      <line x1={95} y1={90} x2={95} y2={104} stroke="#9aa3b5" strokeWidth={3} />
      {/* power flow */}
      <path d="M140 76 H196" stroke={draining ? '#f87171' : '#ffd23f'} strokeWidth={3} strokeDasharray="6 6" className={charging ? 'lq-flow' : draining ? 'lq-flow-back' : ''} opacity={sun > 0.01 ? 1 : 0.25} />
      <Label x={168} y={70}>{(snap.solarKw).toFixed(1)} kW</Label>
      {/* battery */}
      <rect x={200} y={56} width={36} height={46} rx={5} fill="#1c2236" stroke="#dfe8f5" strokeWidth={2} />
      <rect x={212} y={51} width={12} height={5} rx={1.5} fill="#dfe8f5" />
      <rect x={204} y={60 + 38 * (1 - b)} width={28} height={38 * b} rx={3} fill={b < SIM.CRITICAL_FRACTION ? '#f87171' : b < SIM.LOW_FRACTION ? '#fbbf24' : '#5cf28a'} className="transition-all" />
      <Label x={218} y={48}>{charging ? '▲' : draining ? '▼' : ''}</Label>
      {/* optional systems */}
      {extras.map((e, i) => (
        <text key={e.icon} x={262 + (i % 2) * 26} y={68 + Math.floor(i / 2) * 26} fontSize={18} opacity={e.on ? 1 : 0.25} textAnchor="middle">
          {e.icon}
        </text>
      ))}
    </g>
  );
}

// ---------------------------------------------------------------- Shelter
function ShelterScene({ sim }: { sim: SimState }) {
  const r = sim.radiation;
  const alert = r.phase !== 'clear';
  const storm = r.phase === 'storm';
  const inside = r.crewSheltered;
  return (
    <g data-testid="scene-shelter" data-inside={inside}>
      <circle cx={36} cy={28} r={15} fill={alert ? '#ff7a3d' : '#ffd23f'} className={alert ? 'lq-pulse' : ''} />
      {storm &&
        Array.from({ length: 9 }, (_, i) => (
          <circle key={i} cx={50 + i * 22} cy={30 + (i % 3) * 10} r={1.8} fill="#ff6b6b" className="lq-particle" style={{ animationDelay: `${i * 0.18}s` }} />
        ))}
      {/* shelter mound of Moon soil */}
      <path d="M150 104 Q 200 46 250 104Z" fill="#8a8d99" />
      <rect x={192} y={86} width={16} height={18} rx={2} fill="#2b2f3b" />
      {inside && <Label x={200} y={82}>🧑‍🚀🧑‍🚀</Label>}
      {!inside && (
        <g className={sim.stations.outdoorWork ? 'lq-sway' : ''}>
          <text x={96} y={100} fontSize={18} textAnchor="middle">🧑‍🚀</text>
          <text x={120} y={100} fontSize={18} textAnchor="middle">🧑‍🚀</text>
          {sim.stations.outdoorWork && <text x={140} y={100} fontSize={12} textAnchor="middle">🔬</text>}
        </g>
      )}
      <Label x={200} y={40} color={alert ? '#fca5a5' : '#86efac'}>{storm ? 'STORM' : alert ? 'ALERT' : 'CALM'}</Label>
    </g>
  );
}

// ---------------------------------------------------------------- Comms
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

const LEG_TEXT = { toEarth: 'Flying to Earth…', atEarth: 'Mission Control is reading…', toMoon: 'Reply coming back…', done: 'Reply arrived!' } as const;

function CommsScene({ sim, snap }: { sim: SimState; snap: Snapshot }) {
  const ant = sim.stations.comms.antenna;
  const message = useStationStore((s) => s.message);
  const one = EARTH_MOON.ONE_WAY_SECONDS;
  const elapsed = useElapsed(message?.sentAt ?? null);
  const trip = messageTrip(elapsed);
  const pos = !message || trip.leg === 'done' ? null : trip.pos;
  const x = pos === null ? 0 : 60 + pos * 200;
  return (
    <g data-testid="scene-comms">
      <text x={40} y={86} fontSize={44} textAnchor="middle">🌕</text>
      <text x={282} y={70} fontSize={40} textAnchor="middle">🌍</text>
      <line x1={64} y1={66} x2={258} y2={56} stroke="#b18cff" strokeOpacity={snap.link >= 0.5 ? 0.7 : 0.15} strokeWidth={2} strokeDasharray="5 5" />
      {pos !== null && (
        <text x={x} y={66 - pos * 10} fontSize={16} textAnchor="middle" data-testid="signal-dot">
          {trip.leg === 'toEarth' ? '📨' : trip.leg === 'atEarth' ? '🧑‍💻' : '📬'}
        </text>
      )}
      <Label x={160} y={96} color="#ddd6fe">
        {message ? `${LEG_TEXT[trip.leg]} ${Math.min(elapsed, trip.totalS).toFixed(1)} s` : `${EARTH_MOON.DISTANCE_KM.toLocaleString('en-US')} km · ${one.toFixed(2)} s each way`}
      </Label>
      {snap.link < 0.5 && ant !== 'broken' && <Label x={40} y={40} color="#fbbf24">💤</Label>}
      {ant === 'broken' && (
        <g data-testid="scene-comms-broken">
          <text x={160} y={70} fontSize={26} textAnchor="middle" className="lq-blink">❌</text>
          <Label x={160} y={30} color="#fca5a5">
            {sim.stations.comms.repairEndsAt !== null ? '🧑‍🚀🔧 Fixing the dish…' : 'No signal!'}
          </Label>
        </g>
      )}
      {ant === 'backup' && <Label x={60} y={36} color="#fde68a">📻 backup</Label>}
    </g>
  );
}

// ---------------------------------------------------------------- Rover
function RoverScene({ sim }: { sim: SimState }) {
  const r = sim.stations.rover;
  const t = r.trip;
  const pos = r.stuck ? 0.6 : roverProgress(sim);
  const bat = sim.resources.roverBatteryKwh / CAPACITY.roverBatteryKwh;
  const x = 60 + pos * 180;
  const route = t?.route;
  return (
    <g data-testid="scene-rover">
      <Label x={40} y={76}>🏠</Label>
      <path d="M60 98 Q 150 92 240 98" stroke="#9aa3b5" strokeWidth={2} strokeDasharray="4 5" fill="none" opacity={route === 'long' ? 0.3 : 0.8} />
      <path d="M60 98 Q 150 66 240 98" stroke="#ffb02e" strokeWidth={2} strokeDasharray="4 5" fill="none" opacity={route === 'long' ? 0.9 : 0.25} />
      <ellipse cx={272} cy={100} rx={30} ry={6} fill="#3a3d48" />
      <Label x={272} y={88}>🕳️</Label>
      <g transform={`translate(${x} ${route === 'long' ? 92 - Math.sin(pos * Math.PI) * 14 : 92})`} className={t ? 'lq-bump' : ''}>
        <text fontSize={20} textAnchor="middle" transform="scale(-1 1)">🚙</text>
        <rect x={-12} y={-26} width={24} height={4} rx={2} fill="#1c2236" />
        <rect x={-12} y={-26} width={24 * bat} height={4} rx={2} fill={bat < 0.1 ? '#f87171' : bat < 0.25 ? '#fbbf24' : '#ff5d8f'} />
        {r.stuck && <text y={-30} fontSize={12} textAnchor="middle">🪫</text>}
      </g>
      {/* rock pile at base */}
      {Array.from({ length: Math.min(8, r.samples) }, (_, i) => (
        <circle key={i} cx={22 + (i % 4) * 7} cy={101 - Math.floor(i / 4) * 5} r={3} fill="#a8a29e" />
      ))}
      {r.samples > 0 && <Label x={36} y={90}>🪨×{r.samples}</Label>}
    </g>
  );
}
