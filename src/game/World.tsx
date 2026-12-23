import { useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { FACILITIES, type Facility, type FacilityId } from '../data/facilities';
import { useGameStore } from '../store/gameStore';
import { Terrain } from './Terrain';
import { Sky, SUN_DIRECTION } from './Sky';
import { PlayerController } from './PlayerController';
import { heightAt } from './terrainMath';
import { Habitat } from './buildings/Habitat';
import { SolarStation } from './buildings/SolarStation';
import { Greenhouse } from './buildings/Greenhouse';
import { RadiationShelter } from './buildings/RadiationShelter';
import { CommsAntenna } from './buildings/CommsAntenna';
import { Rover } from './buildings/Rover';
import { ShelterCrew } from './buildings/ShelterCrew';
import { useStationStore } from '../store/stationStore';

/** Earth direction in the sky (see Sky.tsx) expressed as a yaw for the comms dish. */
const EARTH_YAW = Math.atan2(0.36, -1);

function FacilityModel({ id, rotation }: { id: FacilityId; rotation: number }): ReactNode {
  switch (id) {
    case 'habitat':
      return <Habitat />;
    case 'power':
      return <SolarStation />;
    case 'greenhouse':
      return <Greenhouse />;
    case 'shelter':
      return (
        <>
          <RadiationShelter />
          <ShelterCrew />
        </>
      );
    case 'comms':
      // the dish yaw is in world space, so undo the building's own rotation
      return <CommsAntenna earthYaw={EARTH_YAW - rotation} />;
    case 'rover':
      return <Rover />;
  }
}

const PULSE_COLOR = { good: '#5cf28a', warn: '#ffd23f', bad: '#ff5d5d' } as const;

/** A ring of light that sweeps out from a building right after the child makes a choice there. */
function ChoicePulse({ facility }: { facility: Facility }) {
  const ring = useRef<THREE.Mesh>(null);
  const started = useRef<{ id: number; t: number } | null>(null);
  useFrame(({ clock }) => {
    const m = ring.current;
    if (!m) return;
    const r = useStationStore.getState().result;
    if (r && r.station === facility.id && started.current?.id !== r.id) {
      started.current = { id: r.id, t: clock.getElapsedTime() };
      (m.material as THREE.MeshBasicMaterial).color.set(PULSE_COLOR[r.tone]);
    }
    const age = started.current ? clock.getElapsedTime() - started.current.t : Infinity;
    m.visible = age < 1.6;
    if (!m.visible) return;
    const k = age / 1.6;
    m.scale.setScalar(0.4 + k * 1.4);
    (m.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k);
  });
  return (
    <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.25, 0]} visible={false}>
      <ringGeometry args={[facility.interactRadius * 0.7, facility.interactRadius * 0.8, 64]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** Places a building, its floating name tag and its interaction ring. */
function FacilityNode({ facility }: { facility: Facility }) {
  const nearby = useGameStore((s) => s.nearbyFacility === facility.id);
  const visited = useGameStore((s) => s.visited.includes(facility.id));
  const phase = useGameStore((s) => s.phase);
  const ringRef = useRef<THREE.Mesh>(null);
  const y = heightAt(facility.x, facility.z);

  useFrame(({ clock }) => {
    const ring = ringRef.current;
    if (!ring) return;
    const mat = ring.material as THREE.MeshBasicMaterial;
    const pulse = 0.5 + 0.5 * Math.sin(clock.getElapsedTime() * 3);
    mat.opacity = nearby ? 0.45 + pulse * 0.4 : 0.14;
  });

  return (
    <group position={[facility.x, y, facility.z]}>
      <group rotation={[0, facility.rotation, 0]}>
        <FacilityModel id={facility.id} rotation={facility.rotation} />
      </group>

      <ChoicePulse facility={facility} />

      {/* Interaction zone on the ground */}
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}>
        <ringGeometry args={[facility.interactRadius - 0.35, facility.interactRadius, 64]} />
        <meshBasicMaterial color={facility.color} transparent opacity={0.15} depthWrite={false} />
      </mesh>

      {phase === 'playing' && (
        <Html position={[0, facility.labelHeight, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
          <div
            className={`whitespace-nowrap rounded-full border px-3 py-1 font-display text-sm font-bold shadow-lg transition-all duration-200 ${
              nearby ? 'scale-110 bg-space-900/90 text-white' : 'bg-space-950/70 text-slate-200'
            }`}
            style={{ borderColor: facility.color, boxShadow: nearby ? `0 0 18px ${facility.color}` : undefined }}
          >
            <span className="mr-1">{facility.icon}</span>
            {facility.name}
            {visited && <span className="ml-1 text-emerald-300">✓</span>}
          </div>
        </Html>
      )}
    </group>
  );
}

function LandingPad() {
  return (
    <group position={[-24, 0, 26]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]} receiveShadow>
        <circleGeometry args={[6, 48]} />
        <meshStandardMaterial color="#5a5f6c" roughness={0.9} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.07, 0]}>
        <ringGeometry args={[4.6, 5, 48]} />
        <meshStandardMaterial color="#ffd23f" emissive="#ffd23f" emissiveIntensity={0.3} />
      </mesh>
    </group>
  );
}

/** Small cyan lights marking the walkways from the centre to every facility. */
function PathLights() {
  const lights: [number, number][] = [];
  for (const f of FACILITIES) {
    const d = Math.hypot(f.x, f.z);
    const steps = Math.floor((d - f.interactRadius) / 3.5);
    for (let i = 1; i <= steps; i++) {
      const t = (i * 3.5) / d;
      lights.push([f.x * t, f.z * t]);
    }
  }
  return (
    <group>
      {lights.map(([x, z], i) => (
        <mesh key={i} position={[x, heightAt(x, z) + 0.05, z]}>
          <cylinderGeometry args={[0.09, 0.12, 0.1, 8]} />
          <meshStandardMaterial color="#1aa6c9" emissive="#38e1ff" emissiveIntensity={0.9} />
        </mesh>
      ))}
    </group>
  );
}

export function World() {
  const sunPos = SUN_DIRECTION.clone().multiplyScalar(80);
  return (
    <>
      <color attach="background" args={['#01020a']} />
      {/* Harsh, low sunlight with dark shadows — there is no air to scatter light on the Moon */}
      <ambientLight intensity={0.22} color="#9fb4ff" />
      <hemisphereLight args={['#b8c8ff', '#3a3d48', 0.35]} />
      <directionalLight
        position={sunPos}
        intensity={2.6}
        color="#fff6e6"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-50}
        shadow-camera-right={50}
        shadow-camera-top={50}
        shadow-camera-bottom={-50}
        shadow-camera-near={1}
        shadow-camera-far={200}
        shadow-bias={-0.0004}
      />
      <Sky />
      <Terrain />
      <LandingPad />
      <PathLights />
      {FACILITIES.map((f) => (
        <FacilityNode key={f.id} facility={f} />
      ))}
      <PlayerController />
    </>
  );
}
