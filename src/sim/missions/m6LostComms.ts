import { ramp, scoreItem } from './ScoringEngine';
import { createInitialState, formatSimTime } from '../initialState';
import { EARTH_MOON, initialStations, STATION } from '../StationEngine';
import type { SimState } from '../types';
import type { Insight, MissionDef, MissionRun, ScoreItem } from './types';

/**
 * Mission 6 — Lost Communication (SIMULATED scenario)
 *
 * A tiny space rock knocks the comms dish off target, so Earth cannot hear us.
 * At the same moment the rover is setting off to a far crater with too little
 * battery to get home. Normally Mission Control would warn the crew — now the
 * child has to decide alone:
 *   - Rover: turn back now (safe, no samples) or press on (samples, but it gets stuck).
 *   - Comms: spacewalk repair (oxygen + 2 h) or the backup antenna (instant, but every
 *     message drains the battery).
 *   - While a message is travelling (real Earth–Moon light delay, ~1.28 s each way),
 *     keep working instead of just waiting.
 *
 * The dish fault is a game scenario. The light delay is real physics.
 */

export const M6 = {
  DURATION_HOURS: 12,
  START_HOUR: 10,
  /** the far-crater trip (custom for this mission) */
  TRIP_STARTED_AGO: 0.5,
  TRIP_HOURS: 8,
  TRIP_KWH_PER_HOUR: 1.5,
  TRIP_SAMPLES: 3,
  ROVER_KWH: 10,
  /** contact within this many hours earns the speed bonus */
  FAST_CONTACT_HOURS: 3,
  OXYGEN_GOAL_KG: 5,
};

const contact = (sim: SimState) => sim.stations.comms.repliesReceived > 0;
const roverHome = (sim: SimState) => !sim.stations.rover.trip && !sim.stations.rover.stuck;
const rescued = (sim: SimState) => sim.events.some((e) => e.text.startsWith('🆘'));
const hoursToContact = (sim: SimState, run: MissionRun) => (sim.stations.comms.firstReplyAt === null ? null : sim.stations.comms.firstReplyAt - run.startHours);

/** Is the rover on its way to the crater with too little battery to get home? */
export function roverInDanger(sim: SimState): boolean {
  const t = sim.stations.rover.trip;
  if (!t || t.turnedBack) return false;
  const needed = (t.endsAt - sim.timeHours) * t.kwhPerHour;
  return sim.resources.roverBatteryKwh < needed;
}

function createSim(): SimState {
  const t = M6.START_HOUR;
  const base = initialStations();
  const started = t - M6.TRIP_STARTED_AGO;
  return createInitialState({
    timeHours: t,
    resources: { oxygenKg: 8, waterL: 110, foodMeals: 80, nutrientsKg: 8, batteryKwh: 20, roverBatteryKwh: M6.ROVER_KWH },
    levels: { essentials: 1, oxygen: 0.8, water: 1, comms: 1, greenhouse: 0.6, rover: 0 },
    stations: {
      ...base,
      comms: { ...base.comms, antenna: 'broken' },
      rover: {
        ...base.rover,
        trip: {
          route: 'long',
          startedAt: started,
          endsAt: started + M6.TRIP_HOURS,
          kwhPerHour: M6.TRIP_KWH_PER_HOUR,
          samplesAtCrater: M6.TRIP_SAMPLES,
          collected: false,
          turnedBack: false,
        },
      },
    },
  });
}

export const m6LostComms: MissionDef = {
  id: 'm6',
  number: 6,
  chapter: 2,
  chapterName: 'Lunar Commander',
  title: 'Lost Communication',
  icon: '📡',
  tagline: 'Earth can’t hear us — decide on your own',
  implemented: true,
  briefing: {
    from: 'ASTRA',
    lines: [
      '☄️ A tiny space rock just knocked our big dish off target. Earth can’t hear us!',
      '🚙 Our rover just set off to a far crater. Its battery looks low for such a long drive…',
      'Mission Control usually helps with decisions like this. Today, you are in charge until we can talk to Earth again.',
      'ASTRA says: fix the dish or use the backup antenna, send Earth a message, and decide what to do with the rover. (The dish fault is a practice scenario.)',
    ],
  },
  objective: 'Get back in contact with Earth and bring the rover home safely.',
  conditions: [
    { icon: '📡', text: 'Main dish: knocked off target (no signal)' },
    { icon: '📻', text: `Backup antenna: works, but ${STATION.BACKUP_MESSAGE_KWH} kWh per message` },
    { icon: '🧑‍🚀', text: `Dish repair spacewalk: ${STATION.REPAIR_HOURS} h, ${STATION.REPAIR_OXYGEN_KG} kg oxygen` },
    { icon: '🚙', text: `Rover: driving to a far crater, battery ${M6.ROVER_KWH} kWh` },
    { icon: '⏱️', text: `Earth–Moon radio: ${EARTH_MOON.ONE_WAY_SECONDS.toFixed(2)} s each way (real)` },
  ],
  goals: [
    { text: 'Get a reply from Mission Control', points: 30 },
    { text: 'Rover home without a rescue', points: 25 },
    { text: `Fast contact (within ${M6.FAST_CONTACT_HOURS} hours)`, points: 15 },
    { text: 'Keep working while you wait for Earth', points: 10 },
    { text: 'The battery never runs empty', points: 10 },
    { text: `Keep at least ${M6.OXYGEN_GOAL_KG} kg of oxygen`, points: 10 },
  ],
  durationHours: M6.DURATION_HOURS,
  createInitialSim: createSim,
  openingEvents: [
    { kind: 'danger', text: '☄️ A tiny space rock knocked the dish off target — no signal from Earth! (simulated)' },
    { kind: 'warning', text: '🚙 The rover is driving to a far crater. Is its battery enough to come home?' },
  ],

  liveGoals: (sim) => {
    const c = sim.stations.comms;
    const r = sim.stations.rover;
    const link = c.antenna === 'ok' ? 'Dish fixed ✓' : c.repairEndsAt !== null ? `Dish repair — ready ${formatSimTime(c.repairEndsAt)}` : c.antenna === 'backup' ? 'Backup antenna on ✓' : 'Fix the dish or use the backup (Comms 📡)';
    return [
      { text: link, done: c.antenna !== 'broken' },
      { text: contact(sim) ? 'Mission Control replied ✓' : 'Send Earth a message and hear the reply', done: contact(sim), primary: true, progress: contact(sim) ? 1 : c.messagesSent > 0 ? 0.5 : 0 },
      {
        text: r.stuck ? '🪫 Rover stuck — rescue it! (Rover 🚙)' : roverHome(sim) ? 'Rover home ✓' : roverInDanger(sim) ? '⚠️ Rover battery too low for this trip' : r.trip?.turnedBack || r.trip?.collected ? 'Rover driving home' : 'Rover exploring',
        done: roverHome(sim),
      },
    ];
  },

  evaluate: (sim, run) => {
    if (sim.resources.oxygenKg <= 0) return { status: 'failed', reason: 'The oxygen ran out! The crew had to put on emergency spacesuits.' };
    if (sim.timeHours - run.startHours >= M6.DURATION_HOURS - 1e-9) {
      if (!contact(sim)) return { status: 'failed', reason: 'The day ended and Earth never heard from us. Mission Control had to send a rescue ship to check on the base!' };
      if (!roverHome(sim)) return { status: 'failed', reason: sim.stations.rover.stuck ? 'The rover is still stuck out on the Moon with an empty battery.' : 'The rover is still out on the Moon.' };
      return { status: 'success', reason: rescued(sim) ? 'Contact with Earth is back and the rover is home — after a rescue.' : 'Contact with Earth is back and the rover is home safe. Great decisions, Commander!' };
    }
    return { status: 'running' };
  },

  score: (sim, run): ScoreItem[] => {
    const h = hoursToContact(sim, run);
    const c = sim.stations.comms;
    // progress towards contact: a working antenna, then a message sent, then the reply
    const contactF = contact(sim) ? 1 : c.messagesSent > 0 ? 0.5 : c.antenna !== 'broken' ? 0.25 : 0;
    const roverF = roverHome(sim) && !rescued(sim) ? 1 : roverHome(sim) ? 0.4 : 0;
    const minKg = (run.stats.minOxygenPct * 12) / 100;
    return [
      scoreItem('Mission Control replied', 30, contactF, { detail: h !== null ? `after ${h.toFixed(1)} h` : c.messagesSent > 0 ? 'message sent, no reply yet' : 'no reply', tip: 'Fix the dish or switch on the backup antenna, then send a message.' }),
      scoreItem('Rover home without a rescue', 25, roverF, { detail: `${sim.stations.rover.samples} rock sample(s)${rescued(sim) ? ' · needed a rescue' : ''}`, tip: 'Tell the rover to turn back before its battery gets too low.' }),
      scoreItem(`Contact within ${M6.FAST_CONTACT_HOURS} hours`, 15, h === null ? 0 : ramp(h, M6.DURATION_HOURS, M6.FAST_CONTACT_HOURS), { detail: h === null ? 'no contact' : `${h.toFixed(1)} h`, tip: 'The backup antenna is the fastest way to reach Earth.' }),
      scoreItem('Kept working while waiting', 10, c.waitWork > 0 ? 1 : 0, { tip: 'While a message flies to Earth, do a local job.' }),
      scoreItem('Battery never ran empty', 10, ramp(run.stats.batteryEmptyHours, 2, 0), { detail: `empty for ${run.stats.batteryEmptyHours.toFixed(1)} h`, tip: 'Backup messages cost battery — send only what you need.' }),
      scoreItem(`Oxygen stayed above ${M6.OXYGEN_GOAL_KG} kg`, 10, ramp(minKg, 2, M6.OXYGEN_GOAL_KG), { detail: `lowest ${minKg.toFixed(1)} kg`, tip: 'Repairing the dish outside uses oxygen.' }),
    ];
  },

  insights: (sim, run) => {
    const out: Insight[] = [];
    const c = sim.stations.comms;
    const h = hoursToContact(sim, run);
    if (h !== null) out.push({ kind: 'good', text: `You got back in touch with Earth after ${h.toFixed(1)} hours.` });
    else out.push({ kind: 'bad', text: 'Earth never heard back from the base.' });
    if (c.antenna === 'backup' || sim.events.some((e) => e.text.startsWith('📻')))
      out.push({ kind: 'info', text: `The backup antenna gave a fast link, but each message cost ${STATION.BACKUP_MESSAGE_KWH} kWh instead of ${STATION.MESSAGE_KWH} kWh.` });
    if (sim.events.some((e) => e.text.startsWith('🧑‍🚀 Two astronauts went out to re-aim')))
      out.push({ kind: 'info', text: `The repair spacewalk fixed the dish, but used ${STATION.REPAIR_OXYGEN_KG} kg of oxygen and took ${STATION.REPAIR_HOURS} hours.` });
    if (rescued(sim)) out.push({ kind: 'bad', text: 'The rover ran out of battery and needed a rescue. Turning back early would have saved it.' });
    else if (sim.events.some((e) => e.text.startsWith('↩️'))) out.push({ kind: 'good', text: 'You turned the rover back in time — no samples, but no rescue needed.' });
    if (c.waitWork > 0) out.push({ kind: 'good', text: 'While the message flew to Earth and back, the crew kept working.' });
    if (c.repliesMissed > 0) out.push({ kind: 'bad', text: `${c.repliesMissed} reply from Earth was missed because the antenna was off.` });
    out.push({ kind: 'info', text: `Radio messages travel at the speed of light: ${EARTH_MOON.ONE_WAY_SECONDS.toFixed(2)} seconds from the Moon to Earth. That part is real physics; the broken dish was a practice scenario.` });
    return out;
  },

  hint: (sim) => {
    const c = sim.stations.comms;
    const r = sim.stations.rover;
    if (r.stuck) return 'The rover is stuck! Visit the Rover station 🚙 and send a rescue team.';
    if (roverInDanger(sim) && !r.trip?.collected) return 'The rover does not have enough battery for the far crater and back. Visit the Rover station 🚙 — should it turn around?';
    if (c.antenna === 'broken' && c.repairEndsAt === null) return 'Earth can’t hear us. At the Comms Antenna 📡, fix the dish or switch on the backup antenna.';
    if (c.antenna !== 'broken' && !contact(sim)) return 'The link works! Send Mission Control a message at the Comms Antenna 📡 — and keep busy while you wait.';
    if (!roverHome(sim)) return 'Keep an eye on the rover until it is home.';
    return 'Great work! The base is talking to Earth again.';
  },

  failureHint: (sim) =>
    !contact(sim)
      ? 'Switch on the backup antenna (or fix the dish), then send a message and keep the antenna on until the reply arrives.'
      : 'The rover needed more battery than it had. Turn it back early at the Rover station 🚙, or rescue it if it gets stuck.',

  earthReply: (sim) => {
    const r = sim.stations.rover;
    if (r.stuck) return 'Mission Control says: “We’re glad to hear you! The rover is stuck — send a rescue team with a spare battery.”';
    if (roverInDanger(sim)) return 'Mission Control says: “The rover’s battery is too low for the far crater. Turn it around now!”';
    if (r.trip?.turnedBack || sim.events.some((e) => e.text.startsWith('↩️'))) return 'Mission Control says: “We lost your signal, but you made the right call bringing the rover home!”';
    return 'Mission Control says: “Great to hear from you again! You handled the base well on your own.”';
  },

  science: {
    title: 'How do astronauts talk to Earth?',
    paragraphs: [
      'Radio messages travel at the speed of light — about 300,000 km every second. The Moon is about 384,400 km away, so a message needs about 1.3 seconds to reach Earth, and the answer needs 1.3 seconds to come back.',
      'Big dish antennas focus the radio signal into a narrow beam, like a flashlight instead of a candle. If the dish points the wrong way, Earth cannot hear us. Smaller antennas work too, but they need much more power for the same message.',
      'Even short delays matter: astronauts must often make decisions themselves, and then tell Mission Control. Farther away, the delay grows — a message to Mars takes several minutes each way!',
      'NASA’s Deep Space Network has giant dishes in California, Spain and Australia, so one of them can always face the sky where a spacecraft is.',
    ],
    sources: [
      { label: 'NASA — Deep Space Network', url: 'https://www.nasa.gov/communicating-with-missions/dsn/' },
      { label: 'NASA Science — Earth’s Moon', url: 'https://science.nasa.gov/moon/' },
    ],
  },
  quiz: [
    {
      q: 'About how long does a radio message take from the Moon to Earth?',
      options: ['About 1.3 seconds', 'About 1 hour', 'It arrives instantly'],
      correct: 0,
      explain: 'Right! Radio travels at the speed of light, so it needs about 1.3 seconds for the 384,400 km trip.',
    },
    {
      q: 'Why should the crew keep working while waiting for Earth?',
      options: ['Waiting time can be used for useful jobs', 'Mission Control can see them', 'Messages fly faster'],
      correct: 0,
      explain: 'Yes! Good astronauts use every minute — and they make safe decisions on their own when Earth can’t help right away.',
    },
  ],
};
