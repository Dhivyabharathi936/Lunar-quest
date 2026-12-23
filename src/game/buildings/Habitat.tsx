import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { M } from './materials';
import { useSimStore } from '../../store/simStore';
import { SIM } from '../../sim/constants';

/**
 * Dome-shaped living module with an airlock tunnel facing +Z (toward the base centre).
 * Live feedback: windows dim when heating & computers lack power; the door light
 * flashes red when oxygen is low; oxygen bubbles rise from the O₂ tank as fast as
 * the generator really works, and the tank light shows if oxygen is rising or falling.
 */
const BUBBLES = 7;

export function Habitat() {
  const windowMat = useMemo(() => M.window.clone(), []);
  const doorMat = useMemo(() => M.cyanGlow.clone(), []);
  const bubbleMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#9ff3ff', emissive: '#38e1ff', emissiveIntensity: 1.2, transparent: true, opacity: 0.85 }), []);
  const tankLight = useMemo(() => M.greenGlow.clone(), []);
  const bubbles = useRef<(THREE.Mesh | null)[]>([]);
  const phase = useRef(0);

  useFrame(({ clock }, dt) => {
    const { sim } = useSimStore.getState();
    // O₂ bubbles: speed and number follow the oxygen the generator actually makes
    const making = sim.levels.oxygen * (sim.last?.power.fraction.oxygen ?? 1);
    phase.current += dt * (0.4 + 1.2 * making);
    bubbles.current.forEach((b, i) => {
      if (!b) return;
      const k = (phase.current + i / BUBBLES) % 1;
      b.visible = i < Math.round(making * BUBBLES);
      b.position.set(-6.6 + Math.sin(i * 2.1 + k * 6) * 0.25, 2.0 + k * 3.2, -2.2 + Math.cos(i * 1.7) * 0.25);
      b.scale.setScalar(0.6 + k * 0.8);
    });
    const net = (sim.last?.rates.oxygenKg ?? []).reduce((a, l) => a + l.perHour, 0);
    const tankColor = net < -0.001 ? '#ff4d4d' : '#5cf28a';
    tankLight.color.set(tankColor);
    tankLight.emissive.set(tankColor);
    tankLight.emissiveIntensity = net < -0.001 ? (Math.sin(clock.getElapsedTime() * 4) > 0 ? 2.2 : 0.3) : 1.6;
    const essentials = sim.last?.power.fraction.essentials ?? 1;
    windowMat.emissiveIntensity = 0.1 + 0.8 * essentials;
    const o2 = sim.resources.oxygenKg / SIM.O2_CAPACITY_KG;
    if (o2 < SIM.LOW_FRACTION) {
      doorMat.color.set('#ff4d4d');
      doorMat.emissive.set('#ff4d4d');
      doorMat.emissiveIntensity = Math.sin(clock.getElapsedTime() * (o2 < SIM.CRITICAL_FRACTION ? 8 : 3)) > 0 ? 2.2 : 0.2;
    } else {
      doorMat.color.set('#38e1ff');
      doorMat.emissive.set('#38e1ff');
      doorMat.emissiveIntensity = 1.4;
    }
  });

  return (
    <group>
      {/* Foundation ring */}
      <mesh position={[0, 0.25, 0]} material={M.metal} receiveShadow castShadow>
        <cylinderGeometry args={[6.3, 6.6, 0.5, 40]} />
      </mesh>
      {/* Main dome */}
      <mesh position={[0, 0.5, 0]} material={M.white} castShadow receiveShadow>
        <sphereGeometry args={[6, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      {/* Dome ribs */}
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <mesh key={i} position={[0, 0.5, 0]} rotation={[0, (i * Math.PI) / 6, 0]} material={M.panel}>
          <torusGeometry args={[6.04, 0.07, 6, 40, Math.PI]} />
        </mesh>
      ))}
      {/* Window band */}
      {[-0.9, -0.3, 0.3, 0.9].map((a, i) => (
        <mesh key={i} position={[Math.sin(a) * 5.55, 2.6, Math.cos(a) * 5.55]} rotation={[0, a, 0]} material={windowMat}>
          <boxGeometry args={[1.2, 0.7, 0.4]} />
        </mesh>
      ))}
      {/* Airlock tunnel */}
      <mesh position={[0, 1.6, 6.4]} rotation={[Math.PI / 2, 0, 0]} material={M.panel} castShadow receiveShadow>
        <cylinderGeometry args={[1.4, 1.4, 3, 24]} />
      </mesh>
      <mesh position={[0, 1.5, 7.92]} material={M.dark}>
        <boxGeometry args={[1.4, 2.1, 0.06]} />
      </mesh>
      <mesh position={[0, 2.75, 7.95]} material={doorMat}>
        <boxGeometry args={[1.2, 0.1, 0.04]} />
      </mesh>
      {/* Rooftop hatch + mast */}
      <mesh position={[0, 6.55, 0]} material={M.metal} castShadow>
        <cylinderGeometry args={[0.9, 1.1, 0.4, 20]} />
      </mesh>
      <mesh position={[1.2, 7.4, 0]} material={M.metal}>
        <cylinderGeometry args={[0.05, 0.05, 2.2, 6]} />
      </mesh>
      <mesh position={[1.2, 8.55, 0]} material={M.redGlow}>
        <sphereGeometry args={[0.13, 10, 8]} />
      </mesh>
      {/* Side utility tanks (oxygen & water) */}
      <mesh position={[-6.6, 1.0, -2.2]} rotation={[Math.PI / 2, 0, 0]} material={M.white} castShadow>
        <capsuleGeometry args={[0.7, 1.6, 6, 16]} />
      </mesh>
      <mesh position={[-6.6, 1.0, 0.6]} rotation={[Math.PI / 2, 0, 0]} material={M.panel} castShadow>
        <capsuleGeometry args={[0.7, 1.6, 6, 16]} />
      </mesh>
      {/* O₂ tank status light + rising oxygen bubbles */}
      <mesh position={[-6.6, 2.0, -2.2]} material={tankLight}>
        <sphereGeometry args={[0.18, 10, 8]} />
      </mesh>
      {Array.from({ length: BUBBLES }, (_, i) => (
        <mesh key={i} ref={(m) => (bubbles.current[i] = m)} material={bubbleMat}>
          <sphereGeometry args={[0.16, 8, 6]} />
        </mesh>
      ))}
      <pointLight position={[0, 3, 9]} color="#7fe9ff" intensity={6} distance={10} />
    </group>
  );
}
