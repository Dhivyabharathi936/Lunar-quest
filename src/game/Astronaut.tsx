import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { playerState } from './playerState';

/**
 * Stylised astronaut built from simple shapes (no external model files).
 * Faces +Z in local space. Feet at y = 0, about 1.8 m tall.
 */
const suit = new THREE.MeshStandardMaterial({ color: '#f2f4f8', roughness: 0.65 });
const suitDark = new THREE.MeshStandardMaterial({ color: '#9aa3b5', roughness: 0.7 });
const accent = new THREE.MeshStandardMaterial({ color: '#38e1ff', emissive: '#38e1ff', emissiveIntensity: 0.6 });
const visor = new THREE.MeshStandardMaterial({
  color: '#f5b82e',
  metalness: 0.9,
  roughness: 0.15,
  emissive: '#5a3a00',
  emissiveIntensity: 0.4,
});
const flagRed = new THREE.MeshStandardMaterial({ color: '#ff5d5d' });

export function Astronaut() {
  const root = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const torso = useRef<THREE.Group>(null);
  const phase = useRef(0);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.25);
    const move = playerState.moveAmount;
    // Moon walk: slow, big bounding steps
    phase.current += dt * (3.2 + move * 4.5) * (move > 0.05 ? 1 : 0);
    const swing = Math.sin(phase.current) * 0.7 * move;
    const airborne = !playerState.grounded;

    if (legL.current && legR.current) {
      legL.current.rotation.x = airborne ? -0.35 : swing;
      legR.current.rotation.x = airborne ? 0.25 : -swing;
    }
    if (armL.current && armR.current) {
      armL.current.rotation.x = airborne ? -0.9 : -swing * 0.8;
      armR.current.rotation.x = airborne ? -0.9 : swing * 0.8;
      armL.current.rotation.z = airborne ? 0.5 : 0.12;
      armR.current.rotation.z = airborne ? -0.5 : -0.12;
    }
    if (torso.current) {
      // Gentle breathing bob when idle, bounce when walking
      const t = performance.now() / 1000;
      torso.current.position.y = airborne ? 0 : Math.abs(Math.sin(phase.current)) * 0.06 * move + Math.sin(t * 2) * 0.01;
    }
  });

  return (
    <group ref={root}>
      {/* Legs (pivot at hip) */}
      <group ref={legL} position={[-0.2, 0.85, 0]}>
        <mesh position={[0, -0.4, 0]} material={suit} castShadow>
          <capsuleGeometry args={[0.15, 0.5, 4, 10]} />
        </mesh>
        <mesh position={[0, -0.78, 0.06]} material={suitDark} castShadow>
          <boxGeometry args={[0.28, 0.16, 0.42]} />
        </mesh>
      </group>
      <group ref={legR} position={[0.2, 0.85, 0]}>
        <mesh position={[0, -0.4, 0]} material={suit} castShadow>
          <capsuleGeometry args={[0.15, 0.5, 4, 10]} />
        </mesh>
        <mesh position={[0, -0.78, 0.06]} material={suitDark} castShadow>
          <boxGeometry args={[0.28, 0.16, 0.42]} />
        </mesh>
      </group>

      <group ref={torso}>
        {/* Body */}
        <mesh position={[0, 1.15, 0]} material={suit} castShadow>
          <capsuleGeometry args={[0.36, 0.42, 6, 14]} />
        </mesh>
        {/* Chest control box */}
        <mesh position={[0, 1.2, 0.33]} material={suitDark} castShadow>
          <boxGeometry args={[0.36, 0.22, 0.1]} />
        </mesh>
        <mesh position={[-0.08, 1.22, 0.39]} material={accent}>
          <boxGeometry args={[0.07, 0.07, 0.02]} />
        </mesh>
        <mesh position={[0.08, 1.22, 0.39]} material={flagRed}>
          <boxGeometry args={[0.07, 0.07, 0.02]} />
        </mesh>
        {/* Life-support backpack */}
        <mesh position={[0, 1.22, -0.4]} material={suit} castShadow>
          <boxGeometry args={[0.62, 0.78, 0.3]} />
        </mesh>
        <mesh position={[0, 1.45, -0.56]} material={accent}>
          <boxGeometry args={[0.4, 0.05, 0.02]} />
        </mesh>
        {/* Helmet */}
        <mesh position={[0, 1.78, 0]} material={suit} castShadow>
          <sphereGeometry args={[0.33, 24, 18]} />
        </mesh>
        <mesh position={[0, 1.79, 0.1]} material={visor}>
          <sphereGeometry args={[0.27, 24, 18, Math.PI / 2 - 0.9, 1.8, 0.75, 1.3]} />
        </mesh>
        {/* Helmet lamp */}
        <mesh position={[0.22, 1.98, 0.12]} material={accent}>
          <sphereGeometry args={[0.05, 10, 8]} />
        </mesh>
        {/* Arms (pivot at shoulder) */}
        <group ref={armL} position={[-0.46, 1.42, 0]}>
          <mesh position={[0, -0.32, 0]} material={suit} castShadow>
            <capsuleGeometry args={[0.12, 0.42, 4, 10]} />
          </mesh>
          <mesh position={[0, -0.64, 0]} material={suitDark}>
            <sphereGeometry args={[0.12, 10, 8]} />
          </mesh>
        </group>
        <group ref={armR} position={[0.46, 1.42, 0]}>
          <mesh position={[0, -0.32, 0]} material={suit} castShadow>
            <capsuleGeometry args={[0.12, 0.42, 4, 10]} />
          </mesh>
          <mesh position={[0, -0.64, 0]} material={suitDark}>
            <sphereGeometry args={[0.12, 10, 8]} />
          </mesh>
        </group>
      </group>

      {/* Position marker ring under the feet so kids can always spot themselves */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
        <ringGeometry args={[0.55, 0.68, 32]} />
        <meshBasicMaterial color="#38e1ff" transparent opacity={0.55} />
      </mesh>
    </group>
  );
}
