import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { M } from './materials';
import { useSimStore } from '../../store/simStore';

const PHASE_COLOR = { clear: '#ffb02e', incoming: '#ffb02e', storm: '#ff3b3b' } as const;

/** Status light: steady when all is clear, blinking during a (simulated) radiation alert. */
function AlertLight() {
  const phase = useSimStore((s) => s.sim.radiation.phase);
  const sheltered = useSimStore((s) => s.sim.radiation.crewSheltered);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#000000', emissive: PHASE_COLOR.clear, emissiveIntensity: 2 }), []);
  const light = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    const alert = phase !== 'clear';
    const on = !alert || Math.sin(clock.elapsedTime * (phase === 'storm' ? 10 : 5)) > 0;
    mat.emissive.set(PHASE_COLOR[phase]);
    mat.emissiveIntensity = on ? (alert ? 4 : 2) : 0.2;
    if (light.current) {
      light.current.color.set(alert && sheltered ? '#5cf28a' : PHASE_COLOR[phase]);
      light.current.intensity = alert ? (on ? 14 : 3) : 5;
      light.current.distance = alert ? 16 : 8;
    }
  });
  return (
    <>
      <mesh position={[0, 2.65, 4.6]} material={mat} scale={phase === 'clear' ? 1 : 1.6}>
        <sphereGeometry args={[0.18, 12, 8]} />
      </mesh>
      <pointLight ref={light} position={[0, 2.5, 6]} color="#ffb02e" intensity={5} distance={8} />
    </>
  );
}

/** Low bunker buried under a thick berm of lunar soil. Door faces local +Z. */
export function RadiationShelter() {
  return (
    <group>
      {/* Regolith berm (shielding) */}
      <mesh position={[0, -0.2, 0]} scale={[1, 0.62, 1]} material={M.regolith} castShadow receiveShadow>
        <sphereGeometry args={[5.2, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      {/* Sandbag ring */}
      {Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * Math.PI * 2;
        return (
          <mesh key={i} position={[Math.sin(a) * 4.9, 0.3, Math.cos(a) * 4.9]} rotation={[0, a, 0]} material={M.regolith} castShadow>
            <boxGeometry args={[2.0, 0.6, 0.9]} />
          </mesh>
        );
      })}
      {/* Entrance frame */}
      <mesh position={[0, 1.2, 4.3]} material={M.metal} castShadow>
        <boxGeometry args={[2.6, 2.4, 1.6]} />
      </mesh>
      <mesh position={[0, 1.1, 5.12]} material={M.dark}>
        <boxGeometry args={[1.5, 1.9, 0.05]} />
      </mesh>
      {/* Hazard stripes */}
      {[-0.9, -0.3, 0.3, 0.9].map((x, i) => (
        <mesh key={x} position={[x, 2.25, 5.12]} rotation={[0, 0, 0.6]} material={i % 2 ? M.dark : M.hazard}>
          <boxGeometry args={[0.32, 0.5, 0.04]} />
        </mesh>
      ))}
      {/* Status light (blinks during a simulated radiation alert) */}
      <AlertLight />
      {/* Radiation sensor mast */}
      <mesh position={[2.4, 3, 1.5]} material={M.metal}>
        <cylinderGeometry args={[0.06, 0.06, 2.4, 6]} />
      </mesh>
      <mesh position={[2.4, 4.3, 1.5]} material={M.gold}>
        <boxGeometry args={[0.45, 0.3, 0.45]} />
      </mesh>
    </group>
  );
}
