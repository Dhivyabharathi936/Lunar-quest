import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useSimStore } from '../../store/simStore';
import { M } from './materials';
import { worldFocus } from '../focus';

/** Shelter door (local coords of the shelter model, door faces +Z). */
const DOOR = new THREE.Vector3(0, 0, 5.6);
/** Where the crew works when they are outside doing science. */
const WORK_SPOTS = [new THREE.Vector3(-6.6, 0, 2.6), new THREE.Vector3(6.4, 0, 1.4)];
const WALK_SPEED = 2.2;

/**
 * Two small crew members next to the Radiation Shelter.
 *  - "Continue outdoor work": they walk out and work at the science spots.
 *  - "Move crew inside": they walk to the door and disappear inside.
 */
export function ShelterCrew() {
  const refs = useRef<(THREE.Group | null)[]>([]);
  const pos = useMemo(() => WORK_SPOTS.map(() => DOOR.clone()), []);
  const visor = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffb02e', metalness: 0.8, roughness: 0.2, emissive: '#7a4a00', emissiveIntensity: 0.4 }), []);

  useFrame(({ clock }, dt) => {
    const { sim } = useSimStore.getState();
    const outside = sim.stations.outdoorWork && !sim.radiation.crewSheltered;
    const storm = sim.radiation.phase === 'storm';
    let visible = 0;
    pos.forEach((p, i) => {
      const g = refs.current[i];
      if (!g) return;
      const target = outside ? WORK_SPOTS[i] : DOOR;
      const d = target.clone().sub(p);
      const len = d.length();
      const stepLen = Math.min(len, WALK_SPEED * Math.min(dt, 0.1));
      if (len > 1e-3) {
        p.addScaledVector(d.normalize(), stepLen);
        g.rotation.y = Math.atan2(d.x, d.z);
      }
      const walking = len > 0.05;
      const atDoor = p.distanceTo(DOOR) < 0.25;
      g.visible = outside || !atDoor;
      if (g.visible) visible++;
      const t = clock.getElapsedTime();
      // walking bob, or a little "working" bend at the science spot
      g.position.set(p.x, walking ? Math.abs(Math.sin(t * 8 + i)) * 0.12 : 0, p.z);
      g.children[0].rotation.x = !walking && outside ? 0.25 + Math.sin(t * 2 + i) * 0.1 : 0;
      // visor glows red when the crew is outside during a storm
      visor.emissive.set(storm && outside ? '#ff2a2a' : '#7a4a00');
      visor.emissiveIntensity = storm && outside ? (Math.sin(t * 8) > 0 ? 2 : 0.4) : 0.4;
    });
    worldFocus.shelter.crewOutside = visible;
  });

  return (
    <group>
      {WORK_SPOTS.map((_, i) => (
        <group key={i} ref={(g) => (refs.current[i] = g)} visible={false}>
          <group>
            <mesh position={[0, 0.75, 0]} material={M.white} castShadow>
              <capsuleGeometry args={[0.32, 0.7, 4, 10]} />
            </mesh>
            <mesh position={[0, 1.55, 0]} material={M.white} castShadow>
              <sphereGeometry args={[0.32, 14, 10]} />
            </mesh>
            <mesh position={[0, 1.57, 0.2]} material={visor}>
              <sphereGeometry args={[0.2, 12, 8]} />
            </mesh>
          </group>
          {/* science instrument */}
          <mesh position={[0.45, 0.3, 0.3]} material={M.gold}>
            <boxGeometry args={[0.35, 0.6, 0.35]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
