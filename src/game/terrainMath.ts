/**
 * Deterministic lunar terrain.
 * The same height function drives the rendered mesh AND the astronaut's
 * ground-following, so what you see is exactly what you walk on.
 * No randomness: every player gets the identical Moon.
 */

export const WORLD_SIZE = 260;
/** The astronaut cannot walk beyond this radius from the base centre. */
export const WALK_RADIUS = 105;
/** Inside this radius the ground is levelled for the outpost. */
const BASE_FLAT_INNER = 34;
const BASE_FLAT_OUTER = 48;

interface Crater {
  x: number;
  z: number;
  r: number;
  depth: number;
}

/** Hand-placed craters (all outside the levelled outpost area). */
export const CRATERS: Crater[] = [
  { x: 62, z: -40, r: 14, depth: 3.2 },
  { x: -58, z: 44, r: 18, depth: 4.0 },
  { x: -70, z: -55, r: 11, depth: 2.6 },
  { x: 38, z: 72, r: 9, depth: 2.0 },
  { x: 85, z: 30, r: 16, depth: 3.6 },
  { x: -20, z: -82, r: 20, depth: 4.4 },
  { x: 20, z: -64, r: 7, depth: 1.6 },
  { x: -88, z: 2, r: 12, depth: 2.8 },
  { x: -40, z: 88, r: 8, depth: 1.8 },
  { x: 70, z: -88, r: 10, depth: 2.2 },
  { x: 55, z: 8, r: 5, depth: 1.1 },
  { x: -54, z: -18, r: 6, depth: 1.3 },
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

/** Gentle rolling hills built from layered sine waves. */
function hills(x: number, z: number): number {
  return (
    1.6 * Math.sin(x * 0.031 + 0.4) * Math.cos(z * 0.027 - 0.8) +
    0.7 * Math.sin(x * 0.083 + 1.3) * Math.sin(z * 0.071 + 0.7) +
    0.22 * Math.sin(x * 0.21 + z * 0.17) +
    0.12 * Math.cos(x * 0.37 - z * 0.29)
  );
}

function craterShape(x: number, z: number, c: Crater): number {
  const d = Math.hypot(x - c.x, z - c.z) / c.r;
  if (d > 1.8) return 0;
  const bowl = d < 1 ? -c.depth * (1 - d * d) : 0;
  const rim = c.depth * 0.38 * Math.exp(-(((d - 1) / 0.28) ** 2));
  return bowl + rim;
}

export function heightAt(x: number, z: number): number {
  let h = hills(x, z);
  for (const c of CRATERS) h += craterShape(x, z, c);

  // Level the outpost area so buildings sit flat.
  const dist = Math.hypot(x, z);
  const t = smoothstep(BASE_FLAT_INNER, BASE_FLAT_OUTER, dist);
  // Ground under the base sits at a gentle constant height
  return h * t;
}

/** Tiny deterministic pseudo-random generator (mulberry32) for scattering rocks. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
