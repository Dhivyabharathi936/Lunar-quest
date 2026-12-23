import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { heightAt, seededRandom, WORLD_SIZE } from './terrainMath';
import { WORLD_COLLIDERS } from '../data/facilities';

const SEGMENTS = 180;

/** Lunar regolith ground with vertex-coloured shading and scattered rocks. */
export function Terrain() {
  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, SEGMENTS, SEGMENTS);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const base = new THREE.Color('#8d909b');
    const dark = new THREE.Color('#5d606b');
    const light = new THREE.Color('#b9bcc6');
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = heightAt(x, z);
      pos.setY(i, h);
      // Deterministic speckle so the surface looks like dusty regolith
      const n = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
      const speckle = n - Math.floor(n);
      const t = THREE.MathUtils.clamp(0.5 + h * 0.12 + (speckle - 0.5) * 0.25, 0, 1);
      c.copy(dark).lerp(base, Math.min(1, t * 1.6));
      if (t > 0.62) c.lerp(light, (t - 0.62) * 1.6);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }, []);

  const rocks = useMemo(() => {
    const rand = seededRandom(1969);
    const list: { x: number; y: number; z: number; s: number; rx: number; ry: number }[] = [];
    while (list.length < 140) {
      const x = (rand() - 0.5) * WORLD_SIZE * 0.85;
      const z = (rand() - 0.5) * WORLD_SIZE * 0.85;
      // keep rocks off the paths near buildings and the spawn point
      if (Math.hypot(x, z) < 8) continue;
      if (WORLD_COLLIDERS.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 4)) continue;
      const s = 0.15 + rand() * rand() * 1.4;
      list.push({ x, y: heightAt(x, z), z, s, rx: rand() * 3, ry: rand() * 3 });
    }
    return list;
  }, []);

  // All rocks share one draw call (instancing) to keep the game fast on ordinary computers.
  const rocksRef = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = rocksRef.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    rocks.forEach((r, i) => {
      q.setFromEuler(e.set(r.rx, r.ry, 0));
      m.compose(new THREE.Vector3(r.x, r.y + r.s * 0.25, r.z), q, new THREE.Vector3(r.s, r.s * 0.7, r.s * 0.9));
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [rocks]);

  return (
    <group>
      <mesh geometry={geometry} receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.97} metalness={0} flatShading />
      </mesh>
      <instancedMesh ref={rocksRef} args={[undefined, undefined, rocks.length]} castShadow receiveShadow>
        <dodecahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#6f727c" roughness={1} flatShading />
      </instancedMesh>
    </group>
  );
}
