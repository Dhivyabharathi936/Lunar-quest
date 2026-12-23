import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { M } from './materials';
import { useSimStore } from '../../store/simStore';
import { useStationStore } from '../../store/stationStore';
import { messageTrip } from '../../sim/StationEngine';
import { worldFocus } from '../focus';

/** Lattice tower with a dish pointed toward Earth and a blinking beacon. */
export function CommsAntenna({ earthYaw }: { earthYaw: number }) {
  const beacon = useRef<THREE.Mesh>(null);
  const signal = useRef<THREE.Mesh>(null);
  const packet = useRef<THREE.Mesh>(null);
  const aim = useRef<THREE.Group>(null);
  const backup = useRef<THREE.Mesh>(null);
  const tilt = useRef(0);

  useFrame(({ clock }, dt) => {
    const t = clock.getElapsedTime();
    const c = useSimStore.getState().sim.stations.comms;
    // Knocked off target: the dish droops; after the repair it swings back toward Earth
    tilt.current += ((c.antenna === 'broken' ? 1 : 0) - tilt.current) * Math.min(1, dt * 1.2);
    if (aim.current) {
      aim.current.rotation.x = -0.09 + tilt.current * 0.85;
      aim.current.rotation.z = c.antenna === 'broken' && c.repairEndsAt === null ? Math.sin(t * 9) * 0.02 : 0;
    }
    if (backup.current) {
      backup.current.visible = c.antenna !== 'ok';
      (backup.current.material as THREE.MeshBasicMaterial).color.set(c.antenna === 'backup' ? (Math.sin(t * 6) > 0 ? '#fde047' : '#a16207') : '#4b5563');
    }
    worldFocus.comms.tilt = tilt.current;
    worldFocus.comms.backup = c.antenna === 'backup';
    // A message flies out of the dish toward Earth (1.28 s) and the reply comes back (1.28 s)
    const msg = useStationStore.getState().message;
    if (packet.current) {
      packet.current.visible = !!msg;
      if (msg) {
        const trip = messageTrip((performance.now() - msg.sentAt) / 1000);
        const k = trip.pos;
        // while Mission Control is answering, the packet waits far away (out of sight, "at Earth")
        packet.current.visible = trip.leg !== 'atEarth' && trip.leg !== 'done';
        packet.current.position.set(0, 0, 2.3 + k * 70);
        packet.current.scale.setScalar(1 + k * 2);
        (packet.current.material as THREE.MeshBasicMaterial).color.set(trip.leg === 'toEarth' ? '#d9c8ff' : '#7dffb0');
      }
    }
    if (beacon.current) beacon.current.visible = Math.sin(t * 4) > 0;
    const { sim } = useSimStore.getState();
    const strength = sim.levels.comms * (sim.last?.power.fraction.comms ?? 1);
    const linked = strength > 0.01 && c.antenna === 'ok';
    if (signal.current) signal.current.visible = linked;
    if (signal.current && linked) {
      const k = (t * 0.6) % 1;
      signal.current.scale.setScalar(0.5 + k * 3);
      (signal.current.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - k) * strength;
    }
  });

  return (
    <group>
      <mesh position={[0, 0.2, 0]} material={M.metal} receiveShadow>
        <cylinderGeometry args={[2.2, 2.4, 0.4, 6]} />
      </mesh>
      {/* Tower legs */}
      {[0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2;
        return (
          <mesh key={i} position={[Math.sin(a) * 0.7, 4.7, Math.cos(a) * 0.7]} material={M.white} castShadow>
            <cylinderGeometry args={[0.1, 0.13, 9, 6]} />
          </mesh>
        );
      })}
      {[1.5, 3.5, 5.5, 7.5].map((y) => (
        <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]} material={M.metal}>
          <torusGeometry args={[0.75, 0.05, 4, 12]} />
        </mesh>
      ))}
      {/* Dish, aimed toward Earth: local +Z is the dish's pointing direction */}
      <group position={[0, 9.4, 0]} rotation={[0, earthYaw, 0]}>
        <group ref={aim} rotation={[-0.09, 0, 0]}>
          <mesh position={[0, 0, 2.4]} rotation={[Math.PI / 2, 0, 0]} material={M.white} castShadow>
            <sphereGeometry args={[2.6, 32, 12, 0, Math.PI * 2, Math.PI - 0.75, 0.75]} />
          </mesh>
          <mesh position={[0, 0, 0.95]} rotation={[Math.PI / 2, 0, 0]} material={M.metal}>
            <cylinderGeometry args={[0.04, 0.04, 1.5, 6]} />
          </mesh>
          <mesh position={[0, 0, 1.75]} material={M.gold}>
            <sphereGeometry args={[0.18, 10, 8]} />
          </mesh>
          {/* message pulse travelling to Earth and back */}
          <mesh ref={packet} visible={false}>
            <sphereGeometry args={[0.45, 12, 10]} />
            <meshBasicMaterial color="#d9c8ff" />
          </mesh>
          {/* expanding signal ring */}
          <mesh ref={signal} position={[0, 0, 2.3]}>
            <ringGeometry args={[0.8, 0.95, 32]} />
            <meshBasicMaterial color="#b18cff" transparent opacity={0.5} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        </group>
      </group>
      <mesh ref={beacon} position={[1.9, 1.55, 1.4]} material={M.redGlow}>
        <sphereGeometry args={[0.16, 10, 8]} />
      </mesh>
      {/* Small backup antenna on the cabinet (shown when the dish is broken) */}
      <mesh ref={backup} position={[1.9, 2.4, 1.4]} visible={false}>
        <cylinderGeometry args={[0.04, 0.06, 1.6, 6]} />
        <meshBasicMaterial color="#4b5563" />
      </mesh>
      {/* Equipment cabinet */}
      <mesh position={[1.9, 0.8, 1.4]} material={M.white} castShadow>
        <boxGeometry args={[1, 1.2, 0.8]} />
      </mesh>
      <mesh position={[1.9, 1.0, 1.82]} material={M.cyanGlow}>
        <boxGeometry args={[0.6, 0.1, 0.02]} />
      </mesh>
    </group>
  );
}
