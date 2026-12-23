import type { FacilityId } from '../../data/facilities';
import { SIM } from '../../sim/constants';
import { CAPACITY } from '../../sim/ResourceEngine';
import { EARTH_MOON, STATION, dustPhase, panelsStowed } from '../../sim/StationEngine';
import type { SimState } from '../../sim/types';
import type { ChoiceContext, MeterKey, Snapshot } from './stations';

/**
 * Story layer for the station cards: DISCOVER → UNDERSTAND → DECIDE → EXPERIENCE → LEARN.
 * Everything here is worded for 7–12 year olds and is chosen from the LIVE game
 * state, so the problem the child sees is the problem the simulation really has.
 */

export interface StoryBeat {
  /** 'problem' = something needs help; 'calm' = all fine, but there is a trade-off to explore */
  mood: 'problem' | 'calm';
  /** short badge, e.g. "🥀 Plants are wilting" */
  badge: string;
  /** what the Mission Guide says (1–2 sentences) */
  guide: string;
  /** small print under the scene, e.g. which real NASA event inspired an alert */
  note?: string;
}

export interface ScienceStep {
  icon: string;
  text: string;
}

export interface ScienceCard {
  title: string;
  steps: ScienceStep[];
  fact: string;
  source?: { label: string; url: string };
}

export interface StationStory {
  /** the one or two meters that matter here */
  focus: MeterKey[];
  beat: (s: SimState, snap: Snapshot, ctx: ChoiceContext) => StoryBeat;
  /** the guide's question above the choice cards */
  ask: string;
  science: ScienceCard;
}

const pct = (s: SimState, k: keyof SimState['resources']) => s.resources[k] / CAPACITY[k];
const hm = (h: number) => {
  const m = Math.max(0, Math.round(h * 60));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim() : `${m} min`;
};
const NEED_WORD = { light: 'more light', water: 'more water', nutrients: 'more plant food', none: '' } as const;

export const STORIES: Record<FacilityId, StationStory> = {
  greenhouse: {
    focus: ['growth', 'waterL'],
    beat: (s, snap) => {
      if (s.greenhouse.health < 0.5)
        return { mood: 'problem', badge: '🥀 Plants are wilting', guide: 'Oh no, our plants are wilting! They need water and light to grow — can you help them?' };
      if (snap.growth < 0.25)
        return { mood: 'problem', badge: '🐌 Plants have almost stopped growing', guide: `Our plants have almost stopped growing — they need ${NEED_WORD[snap.limiting] || 'help'}! Can you help them?` };
      if (snap.growth < 0.9)
        return { mood: 'problem', badge: '🌱 Plants are growing slowly', guide: `Our plants are growing slowly — they need ${NEED_WORD[snap.limiting]}. Can you help them?` };
      return { mood: 'calm', badge: '🌿 Plants are happy', guide: 'Our plants are growing fast! But they drink lots of water and use lots of electricity.' };
    },
    ask: 'Plants need light, water AND plant food. What will you do?',
    science: {
      title: 'How do plants grow in space?',
      steps: [
        { icon: '💡', text: 'Light gives plants the energy to grow. On the Moon, special lamps do the Sun’s job.' },
        { icon: '💧', text: 'Plants drink water and take in carbon dioxide from the air.' },
        { icon: '🌱', text: 'They turn them into food — and breathe out oxygen for the crew!' },
      ],
      fact: 'A plant can only grow as fast as its smallest need allows. Lots of light does not help if water is missing!',
    },
  },

  habitat: {
    focus: ['oxygenKg', 'batteryKwh'],
    beat: (s, snap) => {
      if (pct(s, 'oxygenKg') < SIM.LOW_FRACTION)
        return { mood: 'problem', badge: '⚠️ Oxygen is low!', guide: 'Warning: the oxygen tank is getting low! The crew needs air to breathe — can you help?' };
      if (snap.net.oxygenKg < -0.001)
        return { mood: 'problem', badge: '📉 Oxygen is going down', guide: 'Uh-oh, the crew breathes more oxygen than our machine makes! The tank is slowly emptying.' };
      if (s.levels.water < 0.5)
        return { mood: 'problem', badge: '💧 Water is not being cleaned', guide: 'The water cleaner is switched off. The crew’s water will run out faster!' };
      return { mood: 'calm', badge: '😊 The crew is breathing easy', guide: 'The oxygen tank is filling up. But the oxygen machine uses lots of electricity!' };
    },
    ask: 'Air, water or electricity — what matters most right now?',
    science: {
      title: 'How do astronauts get oxygen?',
      steps: [
        { icon: '💧', text: 'Water is made of hydrogen and oxygen (H₂O).' },
        { icon: '⚡', text: 'A machine uses electricity to split water apart.' },
        { icon: '🫁', text: 'The oxygen goes into the air for the crew to breathe.' },
      ],
      fact: 'The International Space Station makes oxygen this way, and it cleans and reuses most of its water.',
      source: { label: 'NASA — Life Support Systems (ECLSS)', url: 'https://www.nasa.gov/reference/environmental-control-and-life-support-systems-eclss/' },
    },
  },

  power: {
    focus: ['batteryKwh', 'solar'],
    beat: (s, snap) => {
      const dust = dustPhase(s);
      const stowed = panelsStowed(s);
      const note = dust || stowed ? 'Simulated scenario: dust blown by a lander’s rocket exhaust — not a NASA space-weather alert.' : undefined;
      if (dust?.phase === 'blowing' && !stowed)
        return { mood: 'problem', badge: '🌪️ Dust is hitting the panels!', guide: 'Rocket dust is sandblasting our open panels! Every minute they get dirtier.', note };
      if (dust?.phase === 'blowing')
        return { mood: 'calm', badge: '🛡️ Panels are protected', guide: 'Dust is flying, but our folded panels are safe. The battery is running the base now.', note };
      if (dust && !stowed)
        return { mood: 'problem', badge: `🚀 Dust cloud in ${hm(dust.inHours)}`, guide: 'A lander’s rocket will blow Moon dust our way soon. How will you protect the panels?', note };
      if (dust && dust.inHours > 2)
        return { mood: 'problem', badge: `📐 Panels still folded · next dust in ${hm(dust.inHours)}`, guide: 'The dust has settled and the next cloud is hours away. Our folded panels are missing the sunshine!', note };
      if (dust)
        return { mood: 'calm', badge: `🛡️ Panels folded · dust in ${hm(dust.inHours)}`, guide: 'The panels are safe and folded. But they make very little power — watch the battery!', note };
      if (stowed)
        return { mood: 'problem', badge: '📐 Panels still folded', guide: 'The dust has settled, but our panels are still folded. We are missing the sunshine!', note };
      if (snap.solarKw < 0.1)
        return { mood: 'problem', badge: '🌑 No sunlight', guide: 'It is dark — no sunlight reaches our solar panels. The base must live on its battery!' };
      if (pct(s, 'batteryKwh') < SIM.LOW_FRACTION)
        return { mood: 'problem', badge: '🪫 Battery is low!', guide: 'Oh no, the battery is running low! If it empties, the base loses power.' };
      if (snap.net.batteryKwh < -0.01)
        return { mood: 'problem', badge: '📉 Battery is draining', guide: 'The base is using more power than the Sun gives us. The battery is draining!' };
      if (s.environment.panelCondition < 0.9)
        return { mood: 'problem', badge: '🌫️ Dusty solar panels', guide: 'Moon dust is covering our solar panels, so they make less electricity.' };
      return { mood: 'calm', badge: '☀️ The Sun is shining', guide: 'Spare sunshine is filling up the battery. Can you keep the base powered?' };
    },
    ask: 'There is only so much electricity. Where should it go?',
    science: {
      title: 'How do solar panels make electricity?',
      steps: [
        { icon: '☀️', text: 'Sunlight hits the solar panel.' },
        { icon: '⚡', text: 'The panel turns light straight into electricity.' },
        { icon: '🔋', text: 'Electricity we don’t use right away is saved in the battery.' },
      ],
      fact: 'A day on the Moon lasts about 29.5 Earth days. Most places get about two weeks of sunlight, then about two weeks of darkness!',
      source: { label: 'NASA Science — Weather on the Moon', url: 'https://science.nasa.gov/moon/weather-on-the-moon/' },
    },
  },

  shelter: {
    focus: ['crewSafety', 'science'],
    beat: (s) => {
      const r = s.radiation;
      const note = r.sourceLabel ? `Practice alert (simulated), inspired by a real event recorded by NASA: ${r.sourceLabel}` : undefined;
      if (r.phase === 'storm' && !r.crewSheltered)
        return { mood: 'problem', badge: '☢️ Solar storm — crew outside!', guide: 'Danger — a solar storm is here and the crew is outside! Get them to safety!', note };
      if (r.phase === 'storm')
        return { mood: 'calm', badge: '🛡️ Crew is safe', guide: 'The storm is here, but the crew is safe under thick Moon soil. Well done!', note };
      if (r.phase === 'incoming')
        return { mood: 'problem', badge: `⚠️ Storm in ${hm(r.startsAt - s.timeHours)}`, guide: 'The Sun just sent out a burst of energy, and a storm will reach us soon! What should the crew do?', note };
      if (r.crewSheltered)
        return { mood: 'calm', badge: '🌤️ The sky is calm', guide: 'There is no storm now, but the crew is still hiding. There is science to do outside!' };
      if (s.stations.outdoorWork)
        return { mood: 'calm', badge: '👷 Crew working outside', guide: 'The crew is outside doing science. Keep an eye on the Sun — storms can come quickly!' };
      return { mood: 'calm', badge: '🌤️ The Sun is calm', guide: 'The Sun is calm today. The crew could go outside to do science — but is it safe?' };
    },
    ask: 'Safety or science — what will the crew do?',
    science: {
      title: 'Why does the shelter protect astronauts?',
      steps: [
        { icon: '🌞', text: 'Sometimes the Sun throws out storms of tiny, super-fast particles.' },
        { icon: '🌍', text: 'On Earth, our air and magnetic field block them. The Moon has neither!' },
        { icon: '🪨', text: 'Thick layers of Moon soil stop the particles, like a very thick blanket.' },
      ],
      fact: 'NASA’s DONKI database records real solar flares and storms. The alerts at our base are simulated practice, inspired by those real events.',
      source: { label: 'NASA — How NASA tracked the most intense solar storm in decades', url: 'https://science.nasa.gov/science-research/heliophysics/how-nasa-tracked-the-most-intense-solar-storm-in-decades/' },
    },
  },

  comms: {
    focus: ['antenna', 'science'],
    beat: (s, snap, ctx) => {
      const ant = s.stations.comms.antenna;
      if (ant === 'broken' && s.stations.comms.repairEndsAt !== null)
        return { mood: 'calm', badge: '🔧 Fixing the dish', guide: 'Astronauts are outside fixing the dish. Until then, we must make our own decisions!' };
      if (ant === 'broken')
        return {
          mood: 'problem',
          badge: '📡❌ Signal lost!',
          guide: 'A tiny space rock knocked our dish off target! Earth can’t hear us, so we must decide on our own.',
          note: 'Simulated scenario: the dish fault is part of the game, not a real NASA event.',
        };
      if (ctx.commsBusy)
        return { mood: 'calm', badge: '📨 Message on its way', guide: 'Our message is flying to Earth at the speed of light. Let’s wait for the reply!' };
      if (snap.link < STATION.MIN_LINK)
        return { mood: 'problem', badge: '😴 The antenna is asleep', guide: 'The antenna is switched off, so Earth can’t hear us. Mission Control is waiting!' };
      if (s.stations.comms.repliesReceived === 0 && ant === 'backup')
        return { mood: 'problem', badge: '📻 Backup antenna ready', guide: 'The small backup antenna works! But every message uses lots of battery. Send Earth our news?' };
      if (s.stations.comms.repliesReceived === 0)
        return { mood: 'problem', badge: '📬 Earth is waiting for us', guide: 'Mission Control on Earth wants to hear from us! Can you send them a message?' };
      return { mood: 'calm', badge: '📡 Talking to Earth', guide: `We talked to Earth! Each message has to cross ${EARTH_MOON.DISTANCE_KM.toLocaleString('en-US')} km of space.` };
    },
    ask: 'How will you talk to Earth?',
    science: {
      title: 'Why do messages take time?',
      steps: [
        { icon: '📡', text: 'Radio waves travel at the speed of light: about 300,000 km every second.' },
        { icon: '📏', text: `The Moon is about ${EARTH_MOON.DISTANCE_KM.toLocaleString('en-US')} km from Earth.` },
        { icon: '⏱️', text: `So each message needs about ${EARTH_MOON.ONE_WAY_SECONDS.toFixed(2)} seconds to get there — and the same to come back.` },
      ],
      fact: 'Mars is much farther away: a message to Mars takes several minutes, so Mars rovers cannot be driven live with a joystick!',
    },
  },

  rover: {
    focus: ['roverBatteryKwh', 'science'],
    beat: (s) => {
      const r = s.stations.rover;
      if (r.stuck) return { mood: 'problem', badge: '🪫 The rover is stuck!', guide: 'Oh no, the rover ran out of battery far from base! We need to rescue it.' };
      if (r.trip)
        return {
          mood: 'calm',
          badge: r.trip.collected || r.trip.turnedBack ? '🏠 Rover driving home' : '🚙 Rover exploring',
          guide: r.trip.collected ? 'The rover found rocks and is driving home. Watch its battery!' : 'The rover is driving to the crater! Remember — it must have battery left to come home too.',
        };
      if (pct(s, 'roverBatteryKwh') < SIM.LOW_FRACTION)
        return { mood: 'problem', badge: '🔌 Rover battery is low', guide: 'A crater is waiting to be explored, but the rover battery is low. What will you do?' };
      return { mood: 'problem', badge: '🕳️ A crater is waiting!', guide: 'A crater near our base is waiting to be explored! Which route will you take?' };
    },
    ask: 'Short and safe, or long with more rocks?',
    science: {
      title: 'How do rovers explore?',
      steps: [
        { icon: '🔋', text: 'Batteries power the rover’s wheels and tools.' },
        { icon: '🛣️', text: 'Longer trips use more battery — and the rover must still drive back!' },
        { icon: '🪨', text: 'Moon rocks help scientists learn how the Moon was formed.' },
      ],
      fact: 'Apollo 15, 16 and 17 astronauts drove a Lunar Roving Vehicle. All the Apollo missions together brought back 382 kg of Moon rocks and soil.',
      source: { label: 'NASA Science — Earth’s Moon', url: 'https://science.nasa.gov/moon/' },
    },
  },
};
