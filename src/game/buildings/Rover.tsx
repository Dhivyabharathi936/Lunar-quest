import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { M } from './materials';
import { FACILITY_BY_ID } from '../../data/facilities';
import { CRATERS, heightAt } from '../terrainMath';
import { useSimStore } from '../../store/simStore';
import { roverProgress } from '../../sim/StationEngine';
import { SIM } from '../../sim/constants';
import { worldFocus } from '../focus';
import type { RoverRoute } from '../../sim/types';

const BASE = FACILITY_BY_ID.rover;

/** Stop on the crater rim (not in the middle), coming from the base side. */
function rimPoint(cx: number, cz: number, r: number): [number, number] {
  const dx = cx - BASE.x;
  const dz = cz - BASE.z;
  const d = Math.hypot(dx, dz);
  return [cx - (dx / d) * (r + 3), cz - (dz / d) * (r + 3)];
}
const SMALL = CRATERS.find((c) => c.x === 38 && c.z === 72)!;
const BIG = CRATERS.find((c) => c.x === -58 && c.z === 44)!;
/** World-space routes: the long route goes further, to the big crater, around a hill. */
const ROUTES: Record<RoverRoute, [number, number][]> = {
  short: [[BASE.x, BASE.z], [BASE.x + 12, BASE.z + 14], rimPoint(SMALL.x, SMALL.z, SMALL.r)],
  long: [[BASE.x, BASE.z], [BASE.x - 10, BASE.z + 22], [-34, 66], rimPoint(BIG.x, BIG.z, BIG.r)],
};

/** Point at fraction u (0..1) along a polyline, plus the travel direction. */
function along(path: [number, number][], u: number): { x: number; z: number; dx: number; dz: number } {
  const lens = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]));
  let left = u * lens.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lens.length; i++) {
    if (left <= lens[i] || i === lens.length - 1) {
      const k = Math.min(1, left / lens[i]);
      const [ax, az] = path[i];
      const [bx, bz] = path[i + 1];
      return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, dx: bx - ax, dz: bz - az };
    }
    left -= lens[i];
  }
  return { x: path[0][0], z: path[0][1], dx: 0, dz: 1 };
}

const WHEEL_POSITIONS: [number, number][] = [
  [-1.25, -1.6],
  [1.25, -1.6],
  [-1.25, 0],
  [1.25, 0],
  [-1.25, 1.6],
  [1.25, 1.6],
];

/**
 * Six-wheeled pressurised exploration rover. Front faces local +Z.
 * Live feedback: it really drives out to a crater on the route the child chose
 * (and back), a light on the roof shows its battery, it stops where its battery
 * runs out, and collected rock samples pile up next to its parking spot.
 */
export function Rover() {
  const body = useRef<THREE.Group>(null);
  const batteryMat = useMemo(() => M.greenGlow.clone(), []);
  const lastRoute = useRef<RoverRoute>('short');
  const samples = useSimStore((s) => s.sim.stations.rover.samples);
  const c = Math.cos(BASE.rotation);
  const sn = Math.sin(BASE.rotation);
  const baseY = heightAt(BASE.x, BASE.z);

  useFrame(({ clock }) => {
    const g = body.current;
    if (!g) return;
    const { sim } = useSimStore.getState();
    const r = sim.stations.rover;
    if (r.trip) lastRoute.current = r.trip.route;
    const f = worldFocus.rover;

    // battery light: green / amber / red, blinking when nearly empty
    const b = sim.resources.roverBatteryKwh / SIM.ROVER_BATTERY_CAPACITY_KWH;
    const col = b < 0.1 ? '#ff4d4d' : b < 0.25 ? '#ffb02e' : '#5cf28a';
    batteryMat.color.set(col);
    batteryMat.emissive.set(col);
    batteryMat.emissiveIntensity = b < 0.1 ? (Math.sin(clock.getElapsedTime() * 6) > 0 ? 2.2 : 0.2) : 1.6;

    if (r.stuck && f.away) return; // stays where the battery ran out
    if (!r.trip) {
      g.position.set(0, 0, 0);
      g.rotation.set(0, 0, 0);
      f.away = false;
      return;
    }
    const p = along(ROUTES[r.trip.route], roverProgress(sim));
    const homeward = r.trip.collected || r.trip.turnedBack;
    // world → the rover building's local frame
    const wx = p.x - BASE.x;
    const wz = p.z - BASE.z;
    const lx = wx * c - wz * sn;
    const lz = wx * sn + wz * c;
    const ldx = (homeward ? -p.dx : p.dx) * c - (homeward ? -p.dz : p.dz) * sn;
    const ldz = (homeward ? -p.dx : p.dx) * sn + (homeward ? -p.dz : p.dz) * c;
    const ground = heightAt(p.x, p.z) - baseY;
    g.position.set(lx, ground + Math.abs(Math.sin(clock.getElapsedTime() * 9)) * 0.05, lz);
    g.rotation.y = Math.atan2(ldx, ldz);
    f.x = p.x;
    f.z = p.z;
    f.y = heightAt(p.x, p.z);
    f.away = Math.hypot(wx, wz) > 3;
  });

  return (
    <group>
      {/* Rock samples brought home */}
      {Array.from({ length: Math.min(12, samples) }, (_, i) => (
        <mesh key={i} position={[3.2 + (i % 4) * 0.55, 0.22 + Math.floor(i / 4) * 0.3, -2 + Math.floor(i / 4) * 0.2]} rotation={[i, i * 2, 0]} material={M.regolith} castShadow>
          <dodecahedronGeometry args={[0.28, 0]} />
        </mesh>
      ))}
      {samples > 0 && (
        <mesh position={[4, 0.06, -1.8]} rotation={[-Math.PI / 2, 0, 0]} material={M.metal}>
          <circleGeometry args={[1.4, 24]} />
        </mesh>
      )}
    <group ref={body}>
      {/* Battery light */}
      <mesh position={[-0.7, 2.6, -1]} material={batteryMat}>
        <boxGeometry args={[0.3, 0.25, 0.3]} />
      </mesh>
      {WHEEL_POSITIONS.map(([x, z], i) => (
        <group key={i} position={[x, 0.55, z]}>
          <mesh rotation={[0, 0, Math.PI / 2]} material={M.dark} castShadow>
            <cylinderGeometry args={[0.55, 0.55, 0.45, 16]} />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]} material={M.metal}>
            <cylinderGeometry args={[0.25, 0.25, 0.47, 10]} />
          </mesh>
        </group>
      ))}
      {/* Chassis */}
      <mesh position={[0, 1.0, 0]} material={M.metal} castShadow>
        <boxGeometry args={[2.2, 0.35, 4.4]} />
      </mesh>
      {/* Cabin */}
      <mesh position={[0, 1.75, 0.2]} material={M.white} castShadow>
        <boxGeometry args={[2.0, 1.2, 3.2]} />
      </mesh>
      <mesh position={[0, 1.9, 1.81]} material={M.window}>
        <boxGeometry args={[1.6, 0.6, 0.05]} />
      </mesh>
      {/* Headlights */}
      {[-0.7, 0.7].map((x) => (
        <mesh key={x} position={[x, 1.1, 2.22]} material={M.cyanGlow}>
          <boxGeometry args={[0.35, 0.15, 0.04]} />
        </mesh>
      ))}
      {/* Roof solar panel */}
      <mesh position={[0, 2.42, 0.2]} material={M.dark}>
        <boxGeometry args={[1.9, 0.06, 3]} />
      </mesh>
      {/* Camera mast */}
      <mesh position={[0.7, 2.9, 1.2]} material={M.metal}>
        <cylinderGeometry args={[0.05, 0.05, 1, 6]} />
      </mesh>
      <mesh position={[0.7, 3.45, 1.2]} material={M.gold}>
        <boxGeometry args={[0.35, 0.22, 0.25]} />
      </mesh>
      {/* Accent stripes */}
      {[-1.01, 1.01].map((x) => (
        <mesh key={x} position={[x, 1.55, 0.2]}>
          <boxGeometry args={[0.02, 0.12, 3]} />
          <meshStandardMaterial color="#ff5d8f" emissive="#ff5d8f" emissiveIntensity={0.8} />
        </mesh>
      ))}
    </group>
    </group>
  );
}
