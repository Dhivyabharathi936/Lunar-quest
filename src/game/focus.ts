/**
 * Live world positions shared between 3D components (no React re-renders).
 * The rover model writes its position here while it drives, so the camera
 * can follow it when the Rover station card is open.
 */
export const worldFocus = {
  rover: { x: 0, y: 0, z: 0, away: false },
  /** how healthy the 3D greenhouse plants currently look (0 = wilted, 1 = lush) */
  greenhouse: { vigor: 1, light: 1 },
  /** solar panels: 0 = open toward the Sun, 1 = folded face-down; dust = a dust cloud is blowing */
  solar: { fold: 0, dust: false },
  /** how many 3D crew members are visible outside the Radiation Shelter */
  shelter: { crewOutside: 0 },
  /** comms dish: 0 = aimed at Earth, 1 = knocked off target; backup = small backup antenna in use */
  comms: { tilt: 0, backup: false },
};

/** How far the camera stands back from each building while its story card is open. */
export const FOCUS_DISTANCE: Record<string, number> = {
  habitat: 21,
  power: 18,
  greenhouse: 17,
  shelter: 15,
  comms: 24,
  rover: 19,
};

/** Extra look height for tall buildings (the comms dish sits ~10 m up). */
export const FOCUS_LIFT: Record<string, number> = { comms: 8 };
