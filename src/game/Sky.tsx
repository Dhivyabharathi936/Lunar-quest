import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Stars } from '@react-three/drei';
import * as THREE from 'three';
import { seededRandom } from './terrainMath';

/** Direction of the Sun (used by the main light and the sun disc). */
export const SUN_DIRECTION = new THREE.Vector3(-0.55, 0.42, 0.35).normalize();
/** Low in the sky, to the right of the Habitat, so players see Earth from the start. */
export const EARTH_DIRECTION = new THREE.Vector3(0.36, 0.09, -1).normalize();

/** Procedural Earth texture (oceans, continents, clouds) — no image files needed. */
function makeEarthTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const rand = seededRandom(42);
  // random blobs approximating continents
  // ~70% of Earth's surface is ocean, so continents are kept small and few
  const blobs = Array.from({ length: 16 }, () => ({
    x: rand() * w,
    y: h * 0.2 + rand() * h * 0.6,
    r: 6 + rand() * 11,
  }));
  const clouds = Array.from({ length: 70 }, () => ({ x: rand() * w, y: rand() * h, r: 3 + rand() * 7 }));
  const field = (list: { x: number; y: number; r: number }[], x: number, y: number) => {
    let v = 0;
    for (const b of list) {
      let dx = Math.abs(x - b.x);
      dx = Math.min(dx, w - dx); // wrap horizontally
      const dy = y - b.y;
      v += Math.exp(-(dx * dx + dy * dy) / (b.r * b.r));
    }
    return v;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const lat = Math.abs(y / h - 0.5) * 2;
      const land = field(blobs, x, y) + Math.sin(x * 0.3 + y * 0.2) * 0.08;
      const cloud = field(clouds, x, y);
      let r = 18, g = 70, b = 165; // ocean
      if (land > 0.85) {
        const desert = land > 1.6 && Math.abs(y / h - 0.5) < 0.2;
        [r, g, b] = desert ? [176, 150, 100] : [58, 122, 64];
      }
      if (lat > 0.84) [r, g, b] = [235, 242, 250]; // ice caps
      const cl = Math.min(0.9, Math.max(0, cloud - 0.45) * 1.2);
      img.data[i] = r + (255 - r) * cl;
      img.data[i + 1] = g + (255 - g) * cl;
      img.data[i + 2] = b + (255 - b) * cl;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeGlowTexture(color: string): THREE.CanvasTexture {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, color);
  g.addColorStop(0.45, color.replace(/[\d.]+\)$/, '0.25)'));
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function Sky() {
  const earthRef = useRef<THREE.Mesh>(null);
  const earthTex = useMemo(makeEarthTexture, []);
  const halo = useMemo(() => makeGlowTexture('rgba(110,180,255,0.9)'), []);
  const sunGlow = useMemo(() => makeGlowTexture('rgba(255,250,230,1)'), []);
  const earthPos = useMemo(() => EARTH_DIRECTION.clone().multiplyScalar(420), []);
  const sunPos = useMemo(() => SUN_DIRECTION.clone().multiplyScalar(450), []);

  useFrame((_, dt) => {
    if (earthRef.current) earthRef.current.rotation.y += dt * 0.02;
  });

  return (
    <group>
      {/* No atmosphere on the Moon -> black sky full of stars, even in daytime */}
      <Stars radius={500} depth={60} count={6000} factor={6} saturation={0.15} fade speed={0.4} />

      {/* Earth hanging in the lunar sky */}
      <group position={earthPos}>
        <mesh ref={earthRef} rotation={[0.4, 0, 0.2]}>
          <sphereGeometry args={[24, 48, 32]} />
          <meshStandardMaterial map={earthTex} emissiveMap={earthTex} emissive="#ffffff" emissiveIntensity={0.25} roughness={0.8} />
        </mesh>
        <sprite scale={[78, 78, 1]}>
          <spriteMaterial map={halo} transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0.55} />
        </sprite>
      </group>

      {/* The Sun */}
      <group position={sunPos}>
        <mesh>
          <sphereGeometry args={[9, 24, 16]} />
          <meshBasicMaterial color="#fffbe8" />
        </mesh>
        <sprite scale={[90, 90, 1]}>
          <spriteMaterial map={sunGlow} transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0.8} />
        </sprite>
      </group>
    </group>
  );
}
