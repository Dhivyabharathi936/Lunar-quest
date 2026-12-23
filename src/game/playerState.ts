/**
 * Fast-changing per-frame data lives here as plain mutable objects instead of
 * React/Zustand state, so 60 fps movement never triggers React re-renders.
 * The minimap reads it with requestAnimationFrame.
 */

export const START_POSITION = { x: 0, z: 0 };

export const playerState = {
  x: START_POSITION.x,
  y: 0,
  z: START_POSITION.z,
  /** direction the astronaut body faces (radians) */
  heading: Math.PI,
  /** camera yaw (radians) */
  cameraYaw: 0,
  /** 0..1 how fast the astronaut is moving, for walk animation */
  moveAmount: 0,
  grounded: true,
  /** incremented on every reset so the controller also resets its camera */
  resetVersion: 0,
  /** time (ms) the jump key was last pressed; buffered so quick taps are never lost between frames */
  jumpPressedAt: -Infinity,
};

/** A jump press stays valid this long, so short taps work even on slow computers. */
export const JUMP_BUFFER_MS = 200;

export function resetPlayer(): void {
  playerState.x = START_POSITION.x;
  playerState.z = START_POSITION.z;
  playerState.y = 0;
  playerState.heading = Math.PI;
  playerState.cameraYaw = 0;
  playerState.moveAmount = 0;
  playerState.grounded = true;
  playerState.resetVersion++;
}

/** Currently held keys, by KeyboardEvent.code */
export const keysDown = new Set<string>();

export function installKeyboardTracking(): () => void {
  const down = (e: KeyboardEvent) => {
    keysDown.add(e.code);
    if (e.code === 'Space' && !e.repeat) playerState.jumpPressedAt = performance.now();
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
  };
  const up = (e: KeyboardEvent) => keysDown.delete(e.code);
  const clear = () => keysDown.clear();
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', clear);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', clear);
  };
}
