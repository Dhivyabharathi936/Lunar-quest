import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { M } from './materials';
import { seededRandom } from '../terrainMath';
import { useSimStore } from '../../store/simStore';
import { worldFocus } from '../focus';

const HEALTHY = new THREE.Color('#3fcf6a');
const HEALTHY_DARK = new THREE.Color('#2ea852');
const WILTED = new THREE.Color('#8a7a3a');

/**
 * Glass tunnel greenhouse. Live simulation feedback:
 *  - plants grow taller as the crop grows; they sag and turn yellow-brown when
 *    thirsty/hungry or unhealthy, and perk up again when cared for;
 *  - grow-light brightness follows the electricity actually delivered.
 */
export function Greenhouse() {
  const plants = useMemo(() => {
    const rand = seededRandom(7);
    const list: { x: number; z: number; s: number; kind: number }[] = [];
    for (const x of [-1.4, 1.4]) {
      for (let z = -5.2; z <= 5.2; z += 0.8) {
        list.push({ x: x + (rand() - 0.5) * 0.3, z, s: 0.35 + rand() * 0.3, kind: Math.floor(rand() * 2) });
      }
    }
    return list;
  }, []);

  const leafA = useMemo(() => new THREE.MeshStandardMaterial({ color: HEALTHY, roughness: 0.8 }), []);
  const leafB = useMemo(() => new THREE.MeshStandardMaterial({ color: HEALTHY_DARK, roughness: 0.8 }), []);
  const lampMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ff7bd5', emissive: '#e04dff', emissiveIntensity: 2.2 }), []);
  const plantRefs = useRef<(THREE.Mesh | null)[]>([]);
  const light = useRef<THREE.PointLight>(null);

  const vigor = useRef(1);

  useFrame(({ clock }, dt) => {
    const { sim } = useSimStore.getState();
    const lightPower = sim.levels.greenhouse * (sim.last?.power.fraction.greenhouse ?? 1);
    lampMat.emissiveIntensity = 0.05 + 2.2 * lightPower;
    lampMat.color.set(lightPower > 0.02 ? '#ff7bd5' : '#4a4058');
    if (light.current) light.current.intensity = 10 * lightPower;

    const h = sim.greenhouse.health;
    // Thirsty or hungry plants look tired straight away (before their health drops).
    const f = sim.last?.greenhouse;
    // before the first simulation step (mission start), read the greenhouse settings directly
    const fed = f ? Math.min(f.waterFactor, f.nutrientFactor) : Math.min(sim.greenhouse.waterLevel, sim.greenhouse.nutrientLevel);
    // Watered, fed plants perk up straight away; weak (low-health) plants still look a bit tired.
    const target = (0.35 + 0.65 * fed) * (0.45 + 0.55 * h);
    vigor.current += (target - vigor.current) * Math.min(1, dt * 1.5); // smooth change, so the child sees it happen
    const v = vigor.current;
    worldFocus.greenhouse.vigor = v;
    worldFocus.greenhouse.light = lightPower;
    leafA.color.copy(WILTED).lerp(HEALTHY, v * v);
    leafB.color.copy(WILTED).lerp(HEALTHY_DARK, v * v);
    const grow = 0.35 + 0.65 * sim.greenhouse.growth;
    const t = clock.getElapsedTime();
    plantRefs.current.forEach((m, i) => {
      if (!m) return;
      const p = plants[i];
      const sc = p.s * grow * (0.75 + 0.25 * h);
      const droop = 0.4 + 0.6 * v; // wilting plants sag
      m.scale.set(sc * (1.15 - 0.15 * v), sc * droop, sc * (1.15 - 0.15 * v));
      m.position.y = 0.7 + sc * droop * 0.5;
      m.rotation.z = (1 - v) * 0.7 * (i % 2 ? 1 : -1) + Math.sin(t * 1.3 + i) * 0.03 * v;
    });
  });

  return (
    <group>
      {/* Floor */}
      <mesh position={[0, 0.1, 0]} material={M.metal} receiveShadow>
        <boxGeometry args={[6.4, 0.2, 12.4]} />
      </mesh>
      {/* Plant beds */}
      {[-1.4, 1.4].map((x) => (
        <mesh key={x} position={[x, 0.45, 0]} material={M.dark} receiveShadow>
          <boxGeometry args={[1.3, 0.5, 11]} />
        </mesh>
      ))}
      {plants.map((p, i) => (
        <mesh
          key={i}
          ref={(m) => (plantRefs.current[i] = m)}
          position={[p.x, 0.75 + p.s * 0.5, p.z]}
          scale={p.s}
          material={p.kind === 0 ? leafA : leafB}
        >
          {p.kind === 0 ? <sphereGeometry args={[0.6, 8, 6]} /> : <coneGeometry args={[0.5, 1.3, 6]} />}
        </mesh>
      ))}
      {/* Grow lights */}
      {[-1.4, 1.4].map((x) => (
        <mesh key={x} position={[x, 2.45, 0]} material={lampMat}>
          <boxGeometry args={[0.25, 0.08, 10.5]} />
        </mesh>
      ))}
      <pointLight ref={light} position={[0, 2, 0]} color="#e47bff" intensity={10} distance={9} />
      {/* Frame arches */}
      {[-6, -3, 0, 3, 6].map((z) => (
        <mesh key={z} position={[0, 0.2, z]} material={M.white} castShadow>
          <torusGeometry args={[3.12, 0.08, 6, 32, Math.PI]} />
        </mesh>
      ))}
      {/* Glass half-tube (drawn last because it is transparent) */}
      <mesh position={[0, 0.2, 0]} rotation={[Math.PI / 2, 0, 0]} material={M.glass}>
        <cylinderGeometry args={[3.1, 3.1, 12, 32, 1, true, -Math.PI / 2, Math.PI]} />
      </mesh>
      {[-6.05, 6.05].map((z) => (
        <mesh key={z} position={[0, 0.2, z]} material={M.glass}>
          <circleGeometry args={[3.1, 32, 0, Math.PI]} />
        </mesh>
      ))}
      {/* Water tank */}
      <mesh position={[3.8, 1.0, -4.6]} material={M.white} castShadow>
        <cylinderGeometry args={[0.7, 0.7, 2, 16]} />
      </mesh>
      <mesh position={[3.8, 1.0, -3.88]} material={M.cyanGlow}>
        <boxGeometry args={[0.5, 0.12, 0.05]} />
      </mesh>
    </group>
  );
}
