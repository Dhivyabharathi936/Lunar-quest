import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useSimStore } from '../../store/simStore';
import { SIM } from '../../sim/constants';
import { dustPhase } from '../../sim/StationEngine';
import { worldFocus } from '../focus';
import * as THREE from 'three';
import { M } from './materials';

function makeCellTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0d2a6b';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#7ea6ff';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 128; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const SPARKS = 6;
const DUST_GRAINS = 22;
/** open: tilted toward the low Sun; folded: turned face-down so dust hits the back */
const OPEN_TILT = 0.75;
const FOLDED_TILT = Math.PI - 0.08;
const CLEAN = new THREE.Color('#ffffff');
const DUSTY = new THREE.Color('#9a8c74');

/**
 * Three tilted solar arrays plus a battery bank. Local -X side holds the batteries.
 * Live feedback: battery level lights, energy sparks flowing in (charging) or out
 * (draining), and grey-brown panels when they are covered in Moon dust.
 */
export function SolarStation() {
  const cellMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: makeCellTexture(),
        roughness: 0.25,
        metalness: 0.6,
        emissive: '#0a1d55',
        emissiveIntensity: 0.4,
      }),
    [],
  );
  // Battery level lights: height = charge, colour = green / amber / red
  const levelMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#5cf28a', emissive: '#5cf28a', emissiveIntensity: 1.4 }), []);
  const strips = useRef<(THREE.Mesh | null)[]>([]);
  const sparks = useRef<(THREE.Mesh | null)[]>([]);
  const sparkMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#fff3a0', emissive: '#ffd23f', emissiveIntensity: 2.5 }), []);
  const flow = useRef(0);
  const panels = useRef<(THREE.Group | null)[]>([]);
  const fold = useRef(0);
  const grains = useRef<(THREE.Mesh | null)[]>([]);
  const dustMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#b9a582', transparent: true, opacity: 0.55, roughness: 1 }), []);

  useFrame(({ clock }, dt) => {
    const { sim } = useSimStore.getState();
    // Energy sparks travel panels → battery while charging, battery → base while draining
    const bkw = sim.last?.power.batteryKw ?? 0;
    flow.current += dt * Math.min(2, 0.3 + Math.abs(bkw) * 0.25);
    sparks.current.forEach((m, i) => {
      if (!m) return;
      m.visible = Math.abs(bkw) > 0.05;
      const k = (flow.current + i / SPARKS) % 1;
      const u = bkw >= 0 ? k : 1 - k; // 0 = panels, 1 = battery
      m.position.set(-u * 4.3, 0.35 + Math.sin(u * Math.PI) * 0.6, Math.sin(i * 2.3) * 1.2);
    });
    sparkMat.color.set(bkw >= 0 ? '#fff3a0' : '#ff8a8a');
    sparkMat.emissive.set(bkw >= 0 ? '#ffd23f' : '#ff4d4d');
    const f = sim.resources.batteryKwh / SIM.BATTERY_CAPACITY_KWH;
    const color = f < SIM.CRITICAL_FRACTION ? '#ff4d4d' : f < SIM.LOW_FRACTION ? '#ffb02e' : '#5cf28a';
    levelMat.color.set(color);
    levelMat.emissive.set(color);
    // blink when critically low
    levelMat.emissiveIntensity = f < SIM.CRITICAL_FRACTION ? (Math.sin(clock.getElapsedTime() * 6) > 0 ? 2 : 0.2) : 1.4;
    const hgt = Math.max(0.02, f);
    for (const m of strips.current) {
      if (!m) continue;
      m.scale.y = hgt;
      m.position.y = 0.55 + 1.2 * hgt * 0.5;
    }
    // Fold the panels face-down while they are protected from dust (smooth motion)
    const target = sim.environment.panelsStowed ? 1 : 0;
    fold.current += (target - fold.current) * Math.min(1, dt * 2.5);
    worldFocus.solar.fold = fold.current;
    for (const g of panels.current) if (g) g.rotation.z = OPEN_TILT + (FOLDED_TILT - OPEN_TILT) * fold.current;
    // Rocket-exhaust dust cloud streaming across the panels
    const blowing = dustPhase(sim)?.phase === 'blowing';
    worldFocus.solar.dust = blowing;
    const t = clock.getElapsedTime();
    grains.current.forEach((m, i) => {
      if (!m) return;
      m.visible = blowing;
      if (!blowing) return;
      const u = (t * (0.35 + (i % 5) * 0.06) + i / DUST_GRAINS) % 1;
      m.position.set(14 - u * 28, 0.6 + ((i * 7) % 5) * 0.7 + Math.sin(t * 3 + i) * 0.3, ((i * 13) % 11) - 5.5);
      m.scale.setScalar(0.6 + ((i * 3) % 4) * 0.35);
    });
    // panels look brighter in sunlight
    cellMat.emissiveIntensity = 0.1 + 0.4 * sim.environment.sunlight * sim.environment.panelCondition;
    // Moon dust makes the panels look grey-brown
    cellMat.color.copy(CLEAN).lerp(DUSTY, Math.min(1, (1 - sim.environment.panelCondition) * 2.2));
  });

  return (
    <group>
      {[-4.2, 0, 4.2].map((z) => (
        <group key={z} position={[0, 0, z]}>
          <mesh position={[0, 1.2, 0]} material={M.metal} castShadow>
            <cylinderGeometry args={[0.12, 0.16, 2.4, 8]} />
          </mesh>
          {/* tilted toward the low lunar Sun */}
          <group ref={(g) => (panels.current[[-4.2, 0, 4.2].indexOf(z)] = g)} position={[0, 2.5, 0]} rotation={[0, 0, OPEN_TILT]}>
            <mesh material={cellMat} castShadow receiveShadow>
              <boxGeometry args={[3.4, 0.08, 3.8]} />
            </mesh>
            <mesh position={[0, -0.07, 0]} material={M.panel}>
              <boxGeometry args={[3.5, 0.05, 3.9]} />
            </mesh>
          </group>
        </group>
      ))}
      {Array.from({ length: DUST_GRAINS }, (_, i) => (
        <mesh key={`d${i}`} ref={(m) => (grains.current[i] = m)} material={dustMat} visible={false}>
          <icosahedronGeometry args={[0.35, 0]} />
        </mesh>
      ))}
      {Array.from({ length: SPARKS }, (_, i) => (
        <mesh key={i} ref={(m) => (sparks.current[i] = m)} material={sparkMat} visible={false}>
          <sphereGeometry args={[0.14, 8, 6]} />
        </mesh>
      ))}
      {/* Battery bank */}
      <group position={[-5.4, 0, 0]}>
        <mesh position={[0, 0.15, 0]} material={M.metal} receiveShadow>
          <boxGeometry args={[3, 0.3, 3.4]} />
        </mesh>
        {[-1, 0, 1].map((i) => (
          <group key={i} position={[0, 0, i * 1.05]}>
            <mesh position={[0, 1.15, 0]} material={M.white} castShadow>
              <boxGeometry args={[2.2, 1.7, 0.85]} />
            </mesh>
            <mesh position={[-1.12, 1.15, 0]} material={M.dark}>
              <boxGeometry args={[0.03, 1.24, 0.22]} />
            </mesh>
            <mesh ref={(m) => (strips.current[i + 1] = m)} position={[-1.14, 1.15, 0]} material={levelMat}>
              <boxGeometry args={[0.04, 1.2, 0.18]} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}
