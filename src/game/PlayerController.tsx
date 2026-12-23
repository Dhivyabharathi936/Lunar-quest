import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Astronaut } from './Astronaut';
import { heightAt, WALK_RADIUS } from './terrainMath';
import { JUMP_BUFFER_MS, keysDown, playerState } from './playerState';
import { FACILITIES, FACILITY_BY_ID, WORLD_COLLIDERS } from '../data/facilities';
import { FOCUS_DISTANCE, FOCUS_LIFT, worldFocus } from './focus';
import { useGameStore } from '../store/gameStore';

/** Real lunar surface gravity (m/s²) — about 1/6 of Earth's 9.81 m/s². */
export const MOON_GRAVITY = 1.62;
const JUMP_SPEED = 2.6; // m/s  -> about a 2 m high, ~3 s long Moon hop
const WALK_SPEED = 5;
const RUN_SPEED = 8.5;
const PLAYER_RADIUS = 0.6;
const CAMERA_TARGET_HEIGHT = 1.6;

const MIN_PITCH = 0.08;
const MAX_PITCH = 1.25;
const MIN_DIST = 4.5;
const MAX_DIST = 20;
const MAX_STEP = 1 / 60;
const DEFAULT_PITCH = 0.28;

/**
 * Shortens the camera distance if a building is between the astronaut and the
 * camera, so the view never ends up inside a wall.
 */
function cameraDistanceClear(tx: number, ty: number, tz: number, dirX: number, dirY: number, dirZ: number, dist: number): number {
  const SAMPLES = 16;
  for (let i = 1; i <= SAMPLES; i++) {
    const d = (dist * i) / SAMPLES;
    const px = tx + dirX * d;
    const py = ty + dirY * d;
    const pz = tz + dirZ * d;
    for (const c of WORLD_COLLIDERS) {
      if (c.id === 'rover' && worldFocus.rover.away) continue; // the rover is out driving
      if (py < c.h + 0.5 && Math.hypot(px - c.x, pz - c.z) < c.r + 0.4) {
        return Math.max(MIN_DIST * 0.5, (dist * (i - 1)) / SAMPLES);
      }
    }
  }
  return dist;
}

function angleLerp(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function PlayerController() {
  const bodyRef = useRef<THREE.Group>(null);
  const { camera, gl } = useThree();

  const cam = useRef({ yaw: 0, pitch: DEFAULT_PITCH, dist: 10 });
  const vel = useRef({ x: 0, y: 0, z: 0 });
  const tmpTarget = useRef(new THREE.Vector3());
  const lookAt = useRef(new THREE.Vector3());
  const tmpCamPos = useRef(new THREE.Vector3());
  const initialised = useRef(false);
  const resetSeen = useRef(playerState.resetVersion);

  // ---- Mouse camera control: drag to rotate, wheel to zoom ----
  useEffect(() => {
    const el = gl.domElement;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      el.setPointerCapture(e.pointerId);
      el.style.cursor = 'grabbing';
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      cam.current.yaw -= dx * 0.006;
      cam.current.pitch = THREE.MathUtils.clamp(cam.current.pitch + dy * 0.004, MIN_PITCH, MAX_PITCH);
    };
    const onUp = (e: PointerEvent) => {
      dragging = false;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      el.style.cursor = 'grab';
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cam.current.dist = THREE.MathUtils.clamp(cam.current.dist + e.deltaY * 0.01, MIN_DIST, MAX_DIST);
    };

    el.style.cursor = 'grab';
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel);
    };
  }, [gl]);

  // Fixed-size physics sub-steps: the game runs at the same speed on slow and fast computers.
  useFrame((_, rawDt) => {
    const frameDt = Math.min(rawDt, 0.25); // avoid huge jumps after tab switches
    const steps = Math.max(1, Math.ceil(frameDt / MAX_STEP));
    for (let i = 0; i < steps; i++) step(frameDt / steps);
  });

  function step(dt: number) {
    const body = bodyRef.current;
    if (!body) return;

    // A new game was started: put the camera back behind the astronaut.
    if (resetSeen.current !== playerState.resetVersion) {
      resetSeen.current = playerState.resetVersion;
      cam.current = { yaw: 0, pitch: DEFAULT_PITCH, dist: 10 };
      vel.current = { x: 0, y: 0, z: 0 };
      initialised.current = false;
    }

    const { phase, openPanel, setNearby } = useGameStore.getState();
    const canMove = phase === 'playing' && openPanel === null;

    // ---- Keyboard camera rotation (accessibility: arrow keys) ----
    if (canMove) {
      if (keysDown.has('ArrowLeft')) cam.current.yaw += 1.8 * dt;
      if (keysDown.has('ArrowRight')) cam.current.yaw -= 1.8 * dt;
      if (keysDown.has('ArrowUp')) cam.current.pitch = Math.min(MAX_PITCH, cam.current.pitch + 1.2 * dt);
      if (keysDown.has('ArrowDown')) cam.current.pitch = Math.max(MIN_PITCH, cam.current.pitch - 1.2 * dt);
    }
    if (phase === 'welcome') cam.current.yaw += 0.06 * dt; // slow cinematic orbit on title screen

    // ---- Movement input relative to the camera ----
    const yaw = cam.current.yaw;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    let inF = 0;
    let inR = 0;
    if (canMove) {
      if (keysDown.has('KeyW')) inF += 1;
      if (keysDown.has('KeyS')) inF -= 1;
      if (keysDown.has('KeyD')) inR += 1;
      if (keysDown.has('KeyA')) inR -= 1;
    }
    let mx = fwdX * inF + rightX * inR;
    let mz = fwdZ * inF + rightZ * inR;
    const len = Math.hypot(mx, mz);
    if (len > 0) {
      mx /= len;
      mz /= len;
    }
    const running = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight');
    const speed = running ? RUN_SPEED : WALK_SPEED;

    // Less grip in the air: low gravity means you keep drifting while jumping.
    const accel = playerState.grounded ? 10 : 2.5;
    const blend = 1 - Math.exp(-accel * dt);
    vel.current.x += (mx * speed - vel.current.x) * blend;
    vel.current.z += (mz * speed - vel.current.z) * blend;

    // ---- Jump & lunar gravity ----
    const jumpBuffered = performance.now() - playerState.jumpPressedAt < JUMP_BUFFER_MS;
    if (canMove && playerState.grounded && (keysDown.has('Space') || jumpBuffered)) {
      vel.current.y = JUMP_SPEED;
      playerState.grounded = false;
      playerState.jumpPressedAt = -Infinity; // consume the buffered press
    }
    vel.current.y -= MOON_GRAVITY * dt;

    let nx = playerState.x + vel.current.x * dt;
    let nz = playerState.z + vel.current.z * dt;
    let ny = playerState.y + vel.current.y * dt;

    // ---- Collisions with buildings (circle push-out) ----
    for (const c of WORLD_COLLIDERS) {
      if (c.id === 'rover' && worldFocus.rover.away) continue; // parking spot is empty
      const dx = nx - c.x;
      const dz = nz - c.z;
      const d = Math.hypot(dx, dz);
      const minD = c.r + PLAYER_RADIUS;
      if (d < minD && d > 1e-4) {
        nx = c.x + (dx / d) * minD;
        nz = c.z + (dz / d) * minD;
      }
    }

    // ---- Stay inside the explorable area ----
    const r = Math.hypot(nx, nz);
    if (r > WALK_RADIUS) {
      nx = (nx / r) * WALK_RADIUS;
      nz = (nz / r) * WALK_RADIUS;
    }

    // ---- Ground following ----
    const ground = heightAt(nx, nz);
    if (ny <= ground) {
      ny = ground;
      vel.current.y = 0;
      playerState.grounded = true;
    } else if (playerState.grounded && ny - ground < 0.35 && vel.current.y <= 0) {
      ny = ground; // stick to gentle downhill slopes instead of floating off them
      vel.current.y = 0;
    } else {
      playerState.grounded = false;
    }

    playerState.x = nx;
    playerState.y = ny;
    playerState.z = nz;
    const horizSpeed = Math.hypot(vel.current.x, vel.current.z);
    playerState.moveAmount = Math.min(1, horizSpeed / WALK_SPEED);
    if (len > 0) {
      playerState.heading = angleLerp(playerState.heading, Math.atan2(mx, mz), 1 - Math.exp(-12 * dt));
    }
    playerState.cameraYaw = yaw;

    body.position.set(nx, ny, nz);
    body.rotation.y = playerState.heading;

    // ---- Nearest facility within interaction range ----
    let nearest: (typeof FACILITIES)[number] | null = null;
    let best = Infinity;
    for (const f of FACILITIES) {
      const d = Math.hypot(nx - f.x, nz - f.z);
      if (d < f.interactRadius && d < best) {
        best = d;
        nearest = f;
      }
    }
    setNearby(phase === 'playing' ? (nearest?.id ?? null) : null);

    // ---- Third-person camera ----
    const { pitch, dist } = cam.current;
    const target = tmpTarget.current.set(nx, ny + CAMERA_TARGET_HEIGHT, nz);
    const dirX = Math.sin(yaw) * Math.cos(pitch);
    const dirY = Math.sin(pitch);
    const dirZ = Math.cos(yaw) * Math.cos(pitch);
    const clearDist = cameraDistanceClear(target.x, target.y, target.z, dirX, dirY, dirZ, dist);
    const camPos = tmpCamPos.current.set(nx + dirX * clearDist, target.y + dirY * clearDist, nz + dirZ * clearDist);
    const minCamY = heightAt(camPos.x, camPos.z) + 0.6;
    if (camPos.y < minCamY) camPos.y = minCamY;

    // ---- Story-card focus: frame the building above the card so the child sees it react ----
    let posRate = 14;
    if (openPanel && phase === 'playing') {
      const f = FACILITY_BY_ID[openPanel];
      const rv = worldFocus.rover;
      const fx = openPanel === 'rover' && rv.away ? rv.x : f.x;
      const fz = openPanel === 'rover' && rv.away ? rv.z : f.z;
      // stand on the astronaut's side of the building, a little higher
      let ax = nx - f.x;
      let az = nz - f.z;
      const al = Math.hypot(ax, az) || 1;
      ax /= al;
      az /= al;
      const R = FOCUS_DISTANCE[openPanel] ?? 18;
      const fy = heightAt(fx, fz);
      camPos.set(fx + ax * R, fy + R * 0.5, fz + az * R);
      // looking at a point below the building lifts it into the top of the screen, above the card
      const lift = FOCUS_LIFT[openPanel] ?? 0;
      camPos.y += lift * 0.6;
      target.set(fx, fy + lift - R * 0.3, fz);
      posRate = 4;
    }

    if (!initialised.current) {
      camera.position.copy(camPos);
      lookAt.current.copy(target);
      initialised.current = true;
    } else {
      camera.position.lerp(camPos, 1 - Math.exp(-posRate * dt));
      lookAt.current.lerp(target, 1 - Math.exp(-(posRate === 14 ? 30 : 5) * dt));
    }
    camera.lookAt(lookAt.current);
  }

  return (
    <group ref={bodyRef}>
      <Astronaut />
    </group>
  );
}
