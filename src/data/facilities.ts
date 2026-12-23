/**
 * The six interactive outpost locations.
 * This is the single source of truth used by the 3D world (placement, collision,
 * interaction range), the minimap and the UI panels.
 *
 * Later milestones attach simulation systems to these ids
 * (e.g. 'power' -> PowerAllocationEngine, 'greenhouse' -> GreenhouseEngine).
 */

export type FacilityId = 'habitat' | 'power' | 'greenhouse' | 'shelter' | 'comms' | 'rover';

export interface Collider {
  /** offset from facility position (x, z) */
  x: number;
  z: number;
  r: number;
  /** height of the solid part (used to stop the camera clipping inside) */
  h: number;
}

export interface Facility {
  id: FacilityId;
  name: string;
  /** one-word name for compact UI such as the checklist */
  shortName: string;
  icon: string;
  color: string;
  /** world position (x, z). Height comes from the terrain. */
  x: number;
  z: number;
  /** Y rotation of the model in radians */
  rotation: number;
  /** distance from the facility centre at which "Press E" appears */
  interactRadius: number;
  /** circles the astronaut cannot walk through */
  colliders: Collider[];
  /** height of the floating name label */
  labelHeight: number;
  tagline: string;
  whatItDoes: string;
  /** engineering system(s) this building will control in later milestones */
  systems: string[];
  /** a short, accurate science fact for kids */
  fact: string;
}

export const FACILITIES: Facility[] = [
  {
    id: 'habitat',
    shortName: 'Habitat',
    name: 'Habitat',
    icon: '🏠',
    color: '#38e1ff',
    x: 0,
    z: -16,
    rotation: 0,
    interactRadius: 9,
    colliders: [
      { x: 0, z: 0, r: 6.2, h: 6.5 },
      { x: 0, z: 6.6, r: 1.6, h: 6.5 },
    ],
    labelHeight: 8.5,
    tagline: 'Home sweet Moon home',
    whatItDoes:
      'The Habitat is where the crew lives, eats and sleeps. It keeps air inside, keeps the crew warm and makes oxygen and clean water.',
    systems: ['Life Support', 'Oxygen', 'Water'],
    fact:
      'The Moon has almost no air. In sunlight its surface can get hotter than boiling water, and at night colder than −130 °C. A habitat protects astronauts from all of that.',
  },
  {
    id: 'power',
    shortName: 'Power',
    name: 'Solar Power Station',
    icon: '⚡',
    color: '#ffd23f',
    x: 21,
    z: -4,
    rotation: -Math.PI / 2,
    interactRadius: 9,
    colliders: [
      { x: 0, z: -4.2, r: 2.6, h: 4.2 },
      { x: 0, z: 0, r: 2.6, h: 4.2 },
      { x: 0, z: 4.2, r: 2.6, h: 4.2 },
      { x: -5.4, z: 0, r: 2.0, h: 4.2 },
    ],
    labelHeight: 6.5,
    tagline: 'Sunlight in, electricity out',
    whatItDoes:
      'Solar panels turn sunlight into electricity. The big batteries store extra energy so the base still has power when the Sun is hidden.',
    systems: ['Power', 'Battery Storage'],
    fact:
      'One day on the Moon (sunrise to sunrise) lasts about 29.5 Earth days. Most places on the Moon get about two weeks of sunlight and then about two weeks of darkness!',
  },
  {
    id: 'greenhouse',
    shortName: 'Greenhouse',
    name: 'Greenhouse',
    icon: '🌱',
    color: '#5cf28a',
    x: -21,
    z: -4,
    rotation: Math.PI / 2,
    interactRadius: 9,
    colliders: [
      { x: 0, z: -3.6, r: 3.2, h: 3.4 },
      { x: 0, z: 0, r: 3.2, h: 3.4 },
      { x: 0, z: 3.6, r: 3.2, h: 3.4 },
    ],
    labelHeight: 6,
    tagline: 'Fresh food grown in space',
    whatItDoes:
      'The Greenhouse grows plants under special lights. Plants need water, nutrients and electricity for their lights — and they give the crew food.',
    systems: ['Food Production', 'Water', 'Power'],
    fact:
      'Plants take in carbon dioxide and give out oxygen. NASA astronauts have grown lettuce and other leafy greens on the International Space Station using a plant chamber called Veggie.',
  },
  {
    id: 'shelter',
    shortName: 'Shelter',
    name: 'Radiation Shelter',
    icon: '🛡️',
    color: '#ff9f43',
    x: -13,
    z: 17,
    rotation: Math.PI * 0.8,
    interactRadius: 8,
    colliders: [{ x: 0, z: 0, r: 5.0, h: 3.2 }],
    labelHeight: 6,
    tagline: 'Safe place during solar storms',
    whatItDoes:
      'The Radiation Shelter is covered with thick layers of Moon soil. When the Sun sends out a storm of fast particles, the crew hides here to stay safe.',
    systems: ['Radiation Protection', 'Crew Safety'],
    fact:
      'Earth has a magnetic field and a thick atmosphere that protect us from fast particles from the Sun. The Moon has neither, so astronauts need shielding.',
  },
  {
    id: 'comms',
    shortName: 'Comms',
    name: 'Comms Antenna',
    icon: '📡',
    color: '#b18cff',
    x: 15,
    z: 17,
    rotation: 0,
    interactRadius: 8,
    colliders: [{ x: 0, z: 0, r: 2.6, h: 11.5 }],
    labelHeight: 13,
    tagline: 'Talk to Mission Control on Earth',
    whatItDoes:
      'The big dish sends and receives radio messages with Mission Control on Earth. It needs electricity to work, and messages always take a little time to travel.',
    systems: ['Communication', 'Power'],
    fact:
      'Radio signals travel at the speed of light, but the Moon is so far away that a message takes about 1.3 seconds to reach Earth — and another 1.3 seconds for the reply to come back.',
  },
  {
    id: 'rover',
    shortName: 'Rover',
    name: 'Exploration Rover',
    icon: '🚙',
    color: '#ff5d8f',
    x: 1,
    z: 25,
    rotation: Math.PI * 0.15,
    interactRadius: 7,
    colliders: [
      { x: 0, z: -1.4, r: 1.9, h: 3.0 },
      { x: 0, z: 1.4, r: 1.9, h: 3.0 },
    ],
    labelHeight: 4.5,
    tagline: 'Drive out and explore',
    whatItDoes:
      'The Rover carries astronauts and science tools across the Moon. Driving uses battery power, so explorers must plan their trips carefully.',
    systems: ['Exploration', 'Power'],
    fact:
      'Gravity on the Moon is about one-sixth of Earth’s. That is why astronauts can make big, bouncy jumps — try pressing SPACE!',
  },
];

export const FACILITY_BY_ID: Record<FacilityId, Facility> = Object.fromEntries(
  FACILITIES.map((f) => [f.id, f]),
) as Record<FacilityId, Facility>;

/** World-space colliders of all facilities, precomputed (rotation applied). */
export const WORLD_COLLIDERS: { id: FacilityId; x: number; z: number; r: number; h: number }[] = FACILITIES.flatMap((f) => {
  const c = Math.cos(f.rotation);
  const s = Math.sin(f.rotation);
  // Three.js Y-rotation: x' = x*cos + z*sin ; z' = -x*sin + z*cos
  return f.colliders.map((col) => ({
    id: f.id,
    x: f.x + col.x * c + col.z * s,
    z: f.z - col.x * s + col.z * c,
    r: col.r,
    h: col.h,
  }));
});
