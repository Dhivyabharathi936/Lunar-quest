/**
 * LUNAR QUEST - automated browser smoke test.
 * Drives the real game in headless Chrome/Edge through the full player flow:
 *   welcome → mission select → Mission 1 (movement, collisions, simulation panels,
 *   base tour) → results → Mission 2 Oxygen Emergency (fail → retry → succeed).
 *
 * Usage:   npm run dev            (in one terminal)
 *          npm run test:e2e       (in another)
 * Options: CHROME_PATH=<path to chrome.exe or msedge.exe>  URL=<dev server url>
 * Screenshots are written to tests/screenshots/.
 */
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';

const OUT = process.argv[2] ?? 'tests/screenshots';
mkdirSync(OUT, { recursive: true });
const URL = process.env.URL ?? 'http://localhost:5173/';
const BROWSER_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const executablePath = BROWSER_CANDIDATES.find((p) => existsSync(p));
if (!executablePath) {
  console.error('No Chrome/Edge found. Set CHROME_PATH.');
  process.exit(2);
}

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Poll a condition instead of fixed sleeps, so slow machines don't cause false failures. */
async function waitFor(fn, timeoutMs = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await fn()) return true;
    await sleep(150);
  }
  return false;
}

const browser = await puppeteer.launch({
  executablePath,
  headless: 'new',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,800'],
  defaultViewport: { width: 1280, height: 800 },
});
const errors = [];
/**
 * NASA DONKI requests never reach the real API during tests (deterministic, and
 * we don't use up NASA's rate limit). `donki` decides the fake answer:
 *  'rate-limit' -> HTTP 429 for every endpoint (game must fall back to the archive)
 *  'live'       -> small SYNTHETIC DONKI-shaped answers (tests the live path)
 */
let donkiRequests = 0;
async function openPage(donki) {
  const p = await browser.newPage();
  // a browser 'Failed to load resource: 429' console line is expected when testing the fallback
  p.on('console', (m) => {
    if (m.type() === 'error' && !(donki === 'rate-limit' && /status of 429/.test(m.text()))) errors.push(m.text());
  });
  p.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
  await p.setRequestInterception(true);
  p.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith('https://api.nasa.gov/DONKI/')) return req.continue();
    donkiRequests++;
    const cors = { 'Access-Control-Allow-Origin': '*' };
    if (donki === 'rate-limit') return req.respond({ status: 429, headers: cors, contentType: 'application/json', body: '{"error":{"code":"OVER_RATE_LIMIT"}}' });
    const type = /DONKI\/(\w+)\?/.exec(url)[1];
    const fake = {
      FLR: [{ flrID: 'E2E-FLR-1', peakTime: '2030-01-09T10:00Z', classType: 'X1.0', link: 'https://example.test/e2e' }],
      CME: [{ activityID: 'E2E-CME-1', startTime: '2030-01-08T10:00Z', cmeAnalyses: [{ isMostAccurate: true, speed: 800 }] }],
      GST: [],
      SEP: [],
    }[type];
    return req.respond({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(fake) });
  });
  await p.goto(URL, { waitUntil: 'networkidle0', timeout: 60000 });
  return p;
}
let page = await openPage('rate-limit');
await sleep(3000);
await page.screenshot({ path: `${OUT}/01-welcome.png` });

// ---------- helpers ----------
const st = () =>
  page.evaluate(() => {
    const d = window.__LQ_DEBUG;
    const s = d.store.getState();
    return { ...d.playerState, phase: s.phase, nearby: s.nearbyFacility, open: s.openPanel, visited: s.visited };
  });
const simGet = () =>
  page.evaluate(() => {
    const s = window.__LQ_DEBUG.sim.getState();
    const m = window.__LQ_DEBUG.mission.getState();
    return { t: s.sim.timeHours, levels: s.sim.levels, res: s.sim.resources, env: s.sim.environment, speed: s.speed, validation: s.validation?.text ?? null, run: m.run, progress: m.progress };
  });
const setRange = (testId, value) =>
  page.evaluate(
    (testId, value) => {
      const input = document.querySelector(`[data-testid="${testId}"] input[type=range]`);
      if (!input) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, String(value));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    },
    testId,
    value,
  );
const text = (sel) => page.evaluate((sel) => document.querySelector(sel)?.textContent ?? null, sel);
const exists = (sel) => page.evaluate((sel) => !!document.querySelector(sel), sel);
const clickSel = (sel) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (el) el.click();
    return !!el;
  }, sel);
const teleport = (x, z) => page.evaluate((x, z) => { const p = window.__LQ_DEBUG.playerState; p.x = x; p.z = z; }, x, z);
const FAC = { habitat: [0, -16], power: [21, -4], greenhouse: [-21, -4], shelter: [-13, 17], comms: [15, 17], rover: [1, 25] };
/** Open a building panel. expert=true also opens the detailed "Expert controls" view (sliders, forecasts, NASA feed). */
async function openFacility(id, expert = false) {
  const ok = await openFacilityMain(id);
  if (!ok || !expert) return ok;
  await clickSel('[data-testid="show-expert"]');
  return waitFor(() => exists('[data-testid="expert-view"]'), 2000);
}
async function openFacilityMain(id) {
  const [fx, fz] = FAC[id];
  const d = Math.hypot(fx, fz);
  await teleport(fx - (fx / d) * 5.5, fz - (fz / d) * 5.5);
  await waitFor(async () => (await st()).nearby === id, 5000);
  await page.keyboard.press('KeyE');
  return waitFor(async () => (await st()).open === id, 3000);
}
async function closePanel() {
  await page.keyboard.press('Escape');
  await waitFor(async () => (await st()).open === null, 2000);
}
/** Fast-forward simulated time through the real mission store (deterministic). */
const fastForward = (simHours) =>
  page.evaluate((h) => {
    const sim = window.__LQ_DEBUG.sim.getState();
    const before = sim.speed;
    if (before === 0) sim.setSpeed(1); // works while the test has paused the clock
    const speed = Math.max(1, window.__LQ_DEBUG.sim.getState().speed);
    const run = window.__LQ_DEBUG.mission.getState().run;
    if (run && run.status === 'running') window.__LQ_DEBUG.mission.getState().advance(h / 0.5 / speed);
    else window.__LQ_DEBUG.sim.getState().tick(h / 0.5 / speed);
    if (before === 0) window.__LQ_DEBUG.sim.getState().setSpeed(0);
  }, simHours);
/** Poll a 3D-world value until it passes (headless WebGL can run at only ~7 FPS). */
const worldValue = async (fn, ok, timeoutMs = 12000) => {
  await waitFor(async () => ok(await page.evaluate(fn)), timeoutMs);
  return page.evaluate(fn);
};

// ===================== Welcome → Mission select → Mission 1 =====================
check('WebGL canvas present', await exists('canvas'));
check('Welcome screen shown', (await st()).phase === 'welcome');
const [btn] = await page.$$('xpath/.//button[contains(., "Start Exploring")]');
await btn.click();
await waitFor(async () => (await st()).phase === 'missionSelect');
check('Start opens Mission Select', (await st()).phase === 'missionSelect');
check('Mission 1 is playable', await page.evaluate(() => !document.querySelector('[data-testid="mission-card-m1"]').disabled));
check('Mission 2 is locked until Mission 1 is done', await page.evaluate(() => document.querySelector('[data-testid="mission-card-m2"]').disabled));
check('Mission 3 is the Sol 214 Dust Emergency (locked for now)', /Sol 214 Dust Emergency/.test((await text('[data-testid="mission-card-m3"]')) ?? '') && (await page.evaluate(() => document.querySelector('[data-testid="mission-card-m3"]').disabled)));
check('Missions 4 and 5 are built (locked for now)', /Space Greenhouse/.test((await text('[data-testid="mission-card-m4"]')) ?? '') && /Radiation Alert/.test((await text('[data-testid="mission-card-m5"]')) ?? '') && !/Coming soon/.test((await text('[data-testid="mission-card-m5"]')) ?? ''));
check('Mission 6 is built (locked for now)', /Lost Communication/.test((await text('[data-testid="mission-card-m6"]')) ?? '') && !/Coming soon/.test((await text('[data-testid="mission-card-m6"]')) ?? ''));
check('Mission 7 is built (locked for now) — no "coming soon" left', /Save the Lunar Outpost/.test((await text('[data-testid="mission-card-m7"]')) ?? '') && !/Coming soon/.test((await text('[data-testid="mission-select"]')) ?? ''));
await page.screenshot({ path: `${OUT}/02-mission-select.png` });
await clickSel('[data-testid="mission-card-m1"]');
await waitFor(async () => (await st()).phase === 'briefing');
check('Mission 1 briefing shown', /Welcome to the Moon/.test((await text('[data-testid="briefing"]')) ?? ''));
await clickSel('[data-testid="start-mission"]');
await waitFor(async () => (await st()).phase === 'playing');
let s = await st();
check('Start mission enters the game', s.phase === 'playing');
await sleep(1500);
await page.screenshot({ path: `${OUT}/03-m1-start.png` });
check('Spawn at base centre', Math.abs(s.x) < 0.5 && Math.abs(s.z) < 0.5, `x=${s.x.toFixed(2)} z=${s.z.toFixed(2)}`);

// ---------- movement ----------
await page.keyboard.down('KeyW');
await sleep(1200);
s = await st();
check('W moves astronaut forward (-z)', s.z < -2, `z=${s.z.toFixed(2)}`);
await sleep(3500);
await page.keyboard.up('KeyW');
await sleep(300);
s = await st();
check('Collision stops astronaut at Habitat airlock', s.z > -8 && s.z < -5, `z=${s.z.toFixed(2)}`);
check('Habitat detected as nearby', s.nearby === 'habitat', `nearby=${s.nearby}`);
await page.keyboard.press('KeyE');
await sleep(500);
s = await st();
check('E opens Habitat panel', s.open === 'habitat', `open=${s.open}`);
const zBefore = s.z;
await page.keyboard.down('KeyS');
await sleep(600);
await page.keyboard.up('KeyS');
s = await st();
check('Movement is paused while panel is open', Math.abs(s.z - zBefore) < 0.01);
await closePanel();
check('Esc closes panel', (await st()).open === null);
const x0 = (await st()).x;
await page.keyboard.down('KeyD');
await sleep(800);
await page.keyboard.up('KeyD');
s = await st();
check('D strafes right (+x)', s.x > x0 + 1, `dx=${(s.x - x0).toFixed(2)}`);
await page.keyboard.down('Space');
await sleep(100);
await page.keyboard.up('Space');
await sleep(500);
s = await st();
check('Space jumps (airborne)', s.grounded === false && s.y > 0.5, `y=${s.y.toFixed(2)}`);
await waitFor(async () => (await st()).grounded, 12000);
check('Lands again after a ~3 s Moon jump', (await st()).grounded === true);
const yaw0 = (await st()).cameraYaw;
await page.mouse.move(640, 500);
await page.mouse.down();
await page.mouse.move(840, 500, { steps: 10 });
await page.mouse.up();
await sleep(200);
check('Mouse drag rotates camera', Math.abs((await st()).cameraYaw - yaw0) > 0.3);
await teleport(0, 200);
await sleep(300);
s = await st();
check('World boundary keeps astronaut inside', Math.hypot(s.x, s.z) <= 105.01, `r=${Math.hypot(s.x, s.z).toFixed(1)}`);

// ---------- live simulation (Milestone 2) ----------
let m = await simGet();
const t0 = m.t;
await sleep(2500);
m = await simGet();
check('Simulated time advances while playing', m.t > t0 + 0.3, `+${(m.t - t0).toFixed(2)} h`);
const indText = await text('[data-testid="indicators"]');
check('HUD shows live Life Support / Power / Crew Safety', /Life Support\d+%/.test(indText) && /Power\d+%/.test(indText) && /Crew Safety\d+%/.test(indText));
await clickSel('[data-testid="indicators"] [data-testid="speed-0"]');
const tp = (await simGet()).t;
await sleep(1200);
check('Pause stops simulated time', Math.abs((await simGet()).t - tp) < 1e-9);
await clickSel('[data-testid="indicators"] [data-testid="speed-1"]');

check('Habitat panel opens with live controls', await openFacility('habitat', true));
await setRange('slider-oxygen', 30);
await sleep(300);
m = await simGet();
check('Oxygen slider changes the power level', m.levels.oxygen === 0.3, `oxygen=${m.levels.oxygen}`);
const card = await text('[data-testid="change-card"]');
check('Consequence card shows cost and oxygen drop', !!card && /-2\.0 kW/.test(card) && /Oxygen in 24 h/.test(card), card ?? 'missing');
await clickSel('[data-testid="resource-oxygenKg"] button');
const why = await text('[data-testid="resource-oxygenKg"]');
check('"Why is it changing?" lists generator and crew breathing', /Oxygen generator/.test(why) && /Crew breathing/.test(why));
await closePanel();

await page.evaluate(() => {
  const st = window.__LQ_DEBUG.sim;
  const s = st.getState().sim;
  st.setState({ sim: { ...s, environment: { ...s.environment, sunlight: 0 }, resources: { ...s.resources, batteryKwh: 8 } } });
});
check('Power station panel opens', await openFacility('power', true));
await setRange('slider-greenhouse', 100);
await sleep(300);
m = await simGet();
check('Validation: grow lights cannot exceed available power', m.levels.greenhouse < 1 && /Not enough power/.test(m.validation ?? ''), `"${m.validation}"`);
await closePanel();
await page.evaluate(() => {
  const st = window.__LQ_DEBUG.sim;
  const s = st.getState().sim;
  st.setState({ sim: { ...s, environment: { ...s.environment, sunlight: 1 }, resources: { ...s.resources, batteryKwh: 30 } } });
});
check('Greenhouse panel opens', await openFacility('greenhouse', true));
await setRange('slider-greenhouse', 0);
await fastForward(1);
await sleep(300);
check('Greenhouse explains the limiting factor (light)', /more light/.test((await text('[data-testid="limiting-factor"]')) ?? ''));
await closePanel();

// ---------- Phase 1: kid-friendly station panels ----------
const resultText = async () => (await text('[data-testid="station-result-text"]')) ?? '';
/** Story card: go to the decision cards (from the story step or a result). */
async function toChoices() {
  if (await exists('[data-testid="story-next"]')) await clickSel('[data-testid="story-next"]');
  if (await exists('[data-testid="try-another"]')) await clickSel('[data-testid="try-another"]');
  return waitFor(() => exists('[data-testid="station-choices"]'), 2000);
}
/** Story card: go back to the first (Discover) step. */
async function toStory() {
  for (let i = 0; i < 4 && !(await exists('[data-testid="story-step"]')); i++) {
    await clickSel('[data-testid="station-back"]');
    await sleep(120);
  }
  return exists('[data-testid="story-step"]');
}
async function choose(id) {
  await toChoices();
  await waitFor(() => exists(`[data-testid="choice-${id}"]`), 2000);
  const ok = await clickSel(`[data-testid="choice-${id}"]`);
  return ok && (await waitFor(() => exists('[data-testid="station-result"]'), 2000));
}
const sim2 = () => page.evaluate(() => window.__LQ_DEBUG.sim.getState());
const patchSim = (fn) => page.evaluate((src) => {
  const st = window.__LQ_DEBUG.sim;
  st.setState({ sim: new Function('s', src)(st.getState().sim) });
}, fn);


// ===== Mission Story Mode: Greenhouse (Discover → Understand → Decide → Experience → Learn) =====
await patchSim('return { ...s, levels: { ...s.levels, greenhouse: 0.7 }, greenhouse: { ...s.greenhouse, waterLevel: 0.2, nutrientLevel: 0.7, health: 0.9 } }');
await sleep(3500); // let the 3D plants react to the thirst
const vigorThirsty = await page.evaluate(() => window.__LQ_DEBUG.world.greenhouse.vigor);
check('3D greenhouse plants look thirsty when watering is low', vigorThirsty < 0.75, `vigor ${vigorThirsty.toFixed(2)}`);
check('Press E at the Greenhouse opens the story card', await openFacilityMain('greenhouse'));
check('Step 1 DISCOVER: an illustrated scene of the problem', (await exists('[data-testid="story-step"] [data-testid="scene-greenhouse"]')) && /growing slowly|stopped growing|wilting/.test((await text('[data-testid="story-badge"]')) ?? ''), await text('[data-testid="story-badge"]'));
const guideLine = (await text('[data-testid="guide-story"]')) ?? '';
check('Step 2 UNDERSTAND: ASTRA explains the problem in 1–2 sentences', /ASTRA/.test(guideLine) && /water/.test(guideLine) && (guideLine.replace(/^ASTRA · Mission Guide/, '').match(/[.!?](\s|$)/g) ?? []).length <= 2, guideLine);
check('No decision buttons before the child understands the problem', !(await exists('button[data-testid^="choice-"]')));
const storyCard = await page.evaluate(() => {
  const r = document.querySelector('[data-testid="facility-panel"]').getBoundingClientRect();
  return { w: r.width, h: r.height, top: r.top };
});
check('Story card is compact and leaves the 3D world visible above it', storyCard.w <= 660 && storyCard.top > 250, JSON.stringify(storyCard));
await sleep(1500); // camera glides to frame the greenhouse
await page.screenshot({ path: `${OUT}/12-greenhouse-story.png` });
check('Step 3 DECIDE: "Let\'s help!" shows the decision cards', await toChoices());
const dec = await page.evaluate(() => {
  const p = document.querySelector('[data-testid="facility-panel"]');
  return {
    choices: p.querySelectorAll('button[data-testid^="choice-"]').length,
    costs: p.querySelectorAll('[data-testid="choice-cost"]').length,
    meters: p.querySelectorAll('[data-testid^="meter-"]').length,
  };
});
check('2–3 big illustrated choices, each with a cost; at most 2 meters', dec.choices >= 2 && dec.choices <= 3 && dec.costs === dec.choices && dec.meters <= 2, JSON.stringify(dec));
await page.screenshot({ path: `${OUT}/12b-greenhouse-choices.png` });
let ghBefore = (await sim2()).sim;
check('Child picks "Balance light, water & food"', await choose('balance'));
let ghAfter = (await sim2()).sim;
check('Step 4: the game state really changes (watering now matches the light)', ghAfter.greenhouse.waterLevel === 0.7 && ghBefore.greenhouse.waterLevel === 0.2, `${ghBefore.greenhouse.waterLevel} -> ${ghAfter.greenhouse.waterLevel}`);
check('Result explained by ASTRA in simple words', /Balanced/.test(await resultText()) && (await resultText()).length < 140, await resultText());
check('Result scene is shown with the changed meters', (await exists('[data-testid="station-result"] [data-testid="scene-greenhouse"]')) && (await exists('[data-testid="meter-growth"].animate-meter-good')));
const vigorAfter = await worldValue(() => window.__LQ_DEBUG.world.greenhouse.vigor, (v) => v > vigorThirsty + 0.15);
check('3D greenhouse plants perk up after the good decision', vigorAfter > vigorThirsty + 0.15, `vigor ${vigorThirsty.toFixed(2)} -> ${vigorAfter.toFixed(2)}`);
await page.screenshot({ path: `${OUT}/12c-greenhouse-result.png` });
const lightBefore = await page.evaluate(() => window.__LQ_DEBUG.world.greenhouse.light);
check('Child can try again: "More plant light"', await choose('more-light'));
await sleep(800);
check('3D grow lights get brighter', (await page.evaluate(() => window.__LQ_DEBUG.world.greenhouse.light)) > lightBefore + 0.1);
check('Step 5 LEARN: "Discover the science" opens a visual explanation', (await clickSel('[data-testid="station-result"] [data-testid="open-science"]')) && (await waitFor(() => exists('[data-testid="science-discovery"] [data-testid="science-live"]'), 2000)));
check('Science uses the live base numbers (law of the minimum)', /smallest need/.test((await text('[data-testid="science-live"]')) ?? ''));
await page.screenshot({ path: `${OUT}/12d-greenhouse-science.png` });
check('Back from science returns to the choices', (await clickSel('[data-testid="station-back"]')) && (await waitFor(() => exists('[data-testid="station-choices"]'), 2000)));
check('Detailed controls still available behind "Details"', (await clickSel('[data-testid="show-expert"]')) && (await waitFor(() => exists('[data-testid="expert-view"] [data-testid="slider-greenhouse"]'), 2000)));
check('Close returns to exploring', (await clickSel('[data-testid="station-close"]')) && (await waitFor(async () => (await st()).open === null, 2000)));
const zGh = (await st()).z;
const xGh = (await st()).x;
await page.keyboard.down('KeyS');
await sleep(700);
await page.keyboard.up('KeyS');
check('Astronaut can walk again after closing', Math.hypot((await st()).z - zGh, (await st()).x - xGh) > 0.5);

check('Habitat station panel opens', await openFacilityMain('habitat'));
check('Habitat story shows ASTRA and a scene', (await exists('[data-testid="guide-story"]')) && (await exists('[data-testid="scene-habitat"]')));
let ss = await sim2();
const o2Level = ss.sim.levels.oxygen;
check('Habitat: "Make more oxygen" works', await choose('more-oxygen'));
ss = await sim2();
check('…raises the real oxygen generator level', Math.abs(ss.sim.levels.oxygen - Math.min(1, o2Level + 0.2)) < 1e-9, `${o2Level} -> ${ss.sim.levels.oxygen}`);
check('…explains the result in 1–2 sentences', /oxygen/i.test(await resultText()) && (await resultText()).length < 170, await resultText());
check('…meters animate after the choice', await exists('[data-testid="meter-oxygenKg"].animate-meter-good, [data-testid="meter-oxygenKg"].animate-meter-bad'));
check('…decision recorded for the debrief', ss.decisions.some((d) => d.target === 'habitat:more-oxygen'));
await page.screenshot({ path: `${OUT}/12-habitat-station.png` });
check('Back returns to the choices', (await clickSel('[data-testid="station-back"]')) && (await waitFor(() => exists('[data-testid="station-choices"]'), 2000)));
check('Habitat: "Save electricity" lowers the generator', (await choose('save-power')) && Math.abs((await sim2()).sim.levels.oxygen - o2Level) < 1e-9);
const waterBefore = (await sim2()).sim.levels.water;
check('Habitat: water choice toggles the recycler', (await choose('water')) && (await sim2()).sim.levels.water !== waterBefore, await resultText());
await choose('water'); // back on
await closePanel();

check('Power station panel opens', await openFacilityMain('power'));
await patchSim('return { ...s, levels: { ...s.levels, rover: 1 } }');
check('Power: "Switch off extras" turns off antenna and rover charger', (await choose('extras-off')) && (await sim2()).sim.levels.comms === 0 && (await sim2()).sim.levels.rover === 0, await resultText());
await sleep(1200);
await page.screenshot({ path: `${OUT}/17-power-extras-off.png` });
check('Power: "Full power to air & water"', (await choose('life-first')) && (await sim2()).sim.levels.oxygen === 1 && (await sim2()).sim.levels.water === 1, await resultText());
await patchSim('return { ...s, levels: { ...s.levels, greenhouse: 1 } }');
check('Power: "Charge the battery" turns extras down so the battery charges', (await choose('charge')) && (await sim2()).sim.levels.greenhouse < 1 && /battery/i.test(await resultText()), await resultText());
await patchSim('return { ...s, environment: { ...s.environment, sunlight: 0 } }');
await toChoices();
await sleep(200);
check('Power: charging is refused at night, with a reason', /No sunlight/.test((await text('[data-testid="blocked-charge"]')) ?? ''));
await patchSim('return { ...s, environment: { ...s.environment, sunlight: 1 } }');
await closePanel();

check('Greenhouse station panel opens', await openFacilityMain('greenhouse'));
let gh0 = (await sim2()).sim;
check('Greenhouse: "More plant light" raises the grow lights', (await choose('more-light')) && (await sim2()).sim.levels.greenhouse > gh0.levels.greenhouse, await resultText());
check('Greenhouse: "Balance" works', await choose('balance'), await resultText());
gh0 = (await sim2()).sim;
check('…water and plant food now match the light', Math.abs(gh0.greenhouse.waterLevel - gh0.levels.greenhouse) < 1e-9 && Math.abs(gh0.greenhouse.nutrientLevel - gh0.levels.greenhouse) < 1e-9);
check('Greenhouse: "Save water" lowers watering', (await choose('save-water')) && (await sim2()).sim.greenhouse.waterLevel < gh0.greenhouse.waterLevel, await resultText());
await closePanel();

check('Shelter station panel opens', await openFacilityMain('shelter'));
const sci0 = (await sim2()).sim.stations.science;
check('Shelter: "Continue outdoor work" starts outdoor work', (await choose('outdoor')) && (await sim2()).sim.stations.outdoorWork === true, await resultText());
await sleep(2500); // crew walks out
await page.screenshot({ path: `${OUT}/16-shelter-outdoor.png` });
await fastForward(2);
await sleep(300);
const sci1 = (await sim2()).sim.stations.science;
check('Outdoor work earns science points', sci1 >= sci0 + 7, `${sci0} -> ${sci1}`);
check('HUD shows the science points', Number(((await text('[data-testid="hud-science"]')) ?? '').match(/(\d+)/)?.[1]) === Math.floor(sci1));
check('Shelter: "Move crew inside" shelters the crew and stops work', (await choose('inside')) && (await sim2()).sim.radiation.crewSheltered && !(await sim2()).sim.stations.outdoorWork, await resultText());
await toChoices();
await waitFor(() => exists('[data-testid="choice-drill"]:not([disabled])'), 15000);
check('Shelter: storm drill choice offered in Mission 1', await exists('[data-testid="choice-drill"]'));
await choose('outdoor'); // crew back outside for the radiation test below
await closePanel();

// ---------- NASA DONKI space weather (Milestone 4): NASA rate-limited -> archive ----------
const crewSafetyPct = () => page.evaluate(() => Number(document.querySelector('[data-testid="indicator-crewSafety"]').textContent.match(/(\d+)%/)[1]));
const radiation = () => page.evaluate(() => window.__LQ_DEBUG.sim.getState().sim.radiation);
check('Shelter panel opens', await openFacility('shelter', true));
await waitFor(() => exists('[data-testid="feed-badge"][data-origin="archive"]'), 15000);
check('DONKI requests were made', donkiRequests >= 4, `${donkiRequests} requests`);
check('Rate-limited NASA -> labelled archive badge', /Archived/.test((await text('[data-testid="feed-badge"]')) ?? ''));
check('Fallback reason explained to the player', /busy/.test((await text('[data-testid="fallback-reason"]')) ?? ''));
check('Archived events listed with NASA links', await page.evaluate(() => {
  const rows = [...document.querySelectorAll('[data-testid="sw-archive-list"] [data-testid="sw-event"]')];
  return rows.length >= 4 && rows.every((r) => [...r.querySelectorAll('a')].some((a) => /nasa\.gov/.test(a.href)));
}));
const swText = (await text('[data-testid="space-weather"]')) ?? '';
check('Says DONKI does not measure radiation at the base', /does not measure radiation at our base/.test(swText) && /simulated/.test(swText));
check('NASA DONKI attribution shown', /Community Coordinated Modeling Center/.test(swText));
await clickSel('[data-testid="sw-archive-list"] [data-type="GST"] [data-testid="sw-explain"]');
check('Geomagnetic storm explained as NOT a radiation storm', /not the same as a radiation storm/.test((await text('[data-testid="sw-archive-list"] [data-type="GST"] [data-testid="sw-explanation"]')) ?? ''));
await clickSel('[data-testid="sw-archive-list"] [data-type="FLR"] [data-testid="sw-explain"]');
check('Drill button available in Mission 1', await clickSel('[data-testid="sw-archive-list"] [data-type="FLR"] [data-testid="sw-drill"]'));
// pause the real-time clock: slow headless machines could otherwise let the whole storm pass during screenshots
await page.evaluate(() => window.__LQ_DEBUG.sim.getState().setSpeed(0));
await sleep(300);
let rad = await radiation();
check('Drill starts a simulated WARNING', rad.phase === 'incoming' && rad.level === 'warning' && /X9\.0/.test(rad.sourceLabel ?? ''), JSON.stringify(rad));
check('Radiation banner appears in the HUD', /Radiation WARNING \(simulated\)/.test((await text('[data-testid="radiation-banner"]')) ?? ''));
await page.screenshot({ path: `${OUT}/04a-space-weather.png` });
await closePanel();
const safetyBefore = await crewSafetyPct();
await fastForward(2.5);
await sleep(300);
rad = await radiation();
const safetyStorm = await crewSafetyPct();
check('Storm begins after the warning time', rad.phase === 'storm');
// before = already includes the 10-point "alert incoming" risk; the storm risk replaces it with 45 points
check('Crew Safety drops while the crew is outside', safetyStorm <= safetyBefore - 30 && /outside the shelter during a radiation storm/.test((await text('[data-testid="indicator-crewSafety"]')) ?? ''), `${safetyBefore}% -> ${safetyStorm}%`);
await page.screenshot({ path: `${OUT}/04b-radiation-storm.png` });
check('Shelter panel reopens', await openFacility('shelter', true));
check('Move crew into shelter', await clickSel('[data-testid="enter-shelter"]'));
await sleep(300);
const safetySheltered = await crewSafetyPct();
check('Sheltering restores Crew Safety', safetySheltered >= safetyBefore, `${safetySheltered}%`);
check('Unsafe time shown as a game number (not a dose)', /not a radiation dose/.test((await text('[data-testid="exposed-hours"]')) ?? ''));
await closePanel();
await fastForward(6);
await sleep(300);
rad = await radiation();
check('Storm ends and the alert clears', rad.phase === 'clear' && !(await exists('[data-testid="radiation-banner"]')));
check('Outpost log explains the storm ended', /storm is over/.test(await page.evaluate(() => document.body.innerText)));
check('Shelter panel reopens', await openFacility('shelter', true));
check('Crew returns to work', await clickSel('[data-testid="leave-shelter"]'));
await closePanel();
await page.evaluate(() => window.__LQ_DEBUG.sim.getState().setSpeed(1));

// ---------- finish the base tour -> Mission 1 complete ----------
check('Interact with comms', await openFacilityMain('comms'));
check('Comms story: the antenna is asleep', /asleep/.test((await text('[data-testid="story-badge"]')) ?? ''));
await toChoices();
check('Comms: sending is blocked while the antenna is off', /antenna is off/i.test((await text('[data-testid="blocked-send"]')) ?? ''));
check('Comms: antenna can be turned on', (await choose('antenna')) && (await sim2()).sim.levels.comms === 1, await resultText());
await toStory();
check('Comms: shows the Earth–Moon delay', /1\.28 s each way/.test((await text('[data-testid="story-scene"]')) ?? ''));
const batBeforeMsg = (await sim2()).sim.resources.batteryKwh;
const tSend = Date.now();
check('Comms: "Send a message to Earth"', await choose('send'));
check('…costs battery energy', (await sim2()).sim.resources.batteryKwh < batBeforeMsg - 0.2);
check('…signal animates between Moon and Earth', await exists('[data-testid="signal-dot"]'));
check('Comms: "Keep working while you wait" earns science', await choose('local-work'));
check('…Mission Control "is reading" between the two radio legs', await waitFor(async () => /Mission Control is reading/.test((await text('[data-testid="facility-panel"]')) ?? ''), 4000));
await waitFor(async () => (await sim2()).sim.stations.comms.repliesReceived === 1, 12000);
const delay = (Date.now() - tSend) / 1000;
// 2 × 1.28 s of real light-speed travel + 5 s of (labelled) Mission Control answer time
check('Reply from Earth arrives after the light-speed round trip + answer time (~7.6 s)', (await sim2()).sim.stations.comms.repliesReceived === 1 && delay >= 7.3 && delay < 10, `${delay.toFixed(2)} s`);
await sleep(200);
check('…reply shown to the child', /Mission Control/.test(await resultText()), await resultText());
await toStory();
check('Comms objective done', (await page.evaluate(() => document.querySelector('[data-testid="station-objective"]').dataset.done)) === 'true');
await page.screenshot({ path: `${OUT}/13-comms-station.png` });
await choose('send');
await choose('antenna'); // sleep mode while the reply is travelling
await waitFor(async () => (await sim2()).sim.stations.comms.repliesMissed === 1, 12000);
check('Turning the antenna off loses the reply (learn from mistakes)', (await sim2()).sim.stations.comms.repliesMissed === 1);
await choose('antenna'); // on again
await closePanel();

check('Interact with rover', await openFacilityMain('rover'));
await patchSim('return { ...s, resources: { ...s.resources, roverBatteryKwh: 10 } }');
check('Rover: short trip starts', (await choose('trip-short')) && !!(await sim2()).sim.stations.rover.trip, await resultText());
await toChoices();
check('Rover: only "Return to base" offered while driving', (await exists('[data-testid="choice-return"]')) && !(await exists('[data-testid="choice-trip-long"]')));
check('Rover story: the rover is exploring', (await toStory()) && /exploring/.test((await text('[data-testid="story-badge"]')) ?? ''));
await sleep(1500);
check('3D rover drives away from its parking spot', await page.evaluate(() => window.__LQ_DEBUG.world.rover.away));
await page.screenshot({ path: `${OUT}/14-rover-trip.png` });
const sciRover = (await sim2()).sim.stations.science;
await fastForward(3.5);
await sleep(300);
ss = await sim2();
check('3D rover is back at base', !(await page.evaluate(() => window.__LQ_DEBUG.world.rover.away)));
check('Rover returns with a rock sample (+science, battery used)', ss.sim.stations.rover.samples === 1 && ss.sim.stations.science >= sciRover + 10 && ss.sim.resources.roverBatteryKwh < 4.5, `samples ${ss.sim.stations.rover.samples}, battery ${ss.sim.resources.roverBatteryKwh.toFixed(1)}`);
await patchSim('return { ...s, resources: { ...s.resources, roverBatteryKwh: 3 } }');
await sleep(200);
await toChoices();
check('Rover: long trip warns when the battery is low', /may run out/.test((await text('[data-testid="choice-trip-long"]')) ?? ''));
await choose('trip-long');
await fastForward(6);
await sleep(300);
check('Rover gets stuck when its battery runs out', (await sim2()).sim.stations.rover.stuck === true);
check('Rover: rescue brings it home (retry after a mistake)', (await choose('rescue')) && (await sim2()).sim.stations.rover.stuck === false, await resultText());
await sleep(500);
check('Mission waits while the last panel is open', (await st()).phase === 'playing');
await closePanel();
await sleep(800);
check('Visiting all 6 buildings alone does NOT end Mission 1', (await st()).phase === 'playing');
const hud1 = (await text('[data-testid="mission-hud"]')) ?? '';
check('M1 HUD lists the objectives (visit, decide, science, drill)', /Visit all 6/.test(hud1) && /Make a decision/.test(hud1) && /Discover the science/.test(hud1) && /radiation drill/.test(hud1), hud1.slice(0, 200));
// learn the science in two more buildings (one was already opened during the station tour)
for (const id of ['habitat', 'power', 'greenhouse']) {
  await openFacilityMain(id);
  await clickSel('[data-testid="open-science"]');
  await sleep(200);
  await closePanel();
}
check('"Discover the science" is tracked per building', (await page.evaluate(() => window.__LQ_DEBUG.store.getState().learned.length)) >= 3);
await page.screenshot({ path: `${OUT}/04a-m1-finish-button.png` });
// a player who did EVERY objective (incl. the drill) finishes automatically; otherwise they press Finish
const autoDone = (await st()).phase === 'result';
check('Finish tour button appears after visiting all 6 (or the tour ended itself with every objective done)', autoDone || (await clickSel('[data-testid="finish-mission"]')));
await waitFor(async () => (await st()).phase === 'result', 5000);
check('Pressing Finish completes Mission 1', (await st()).phase === 'result');
const r1 = (await simGet()).run.result;
const bandStars = (sc) => (sc >= 85 ? 3 : sc >= 60 ? 2 : 1);
check('Mission 1 result: complete, stars follow the 85 / 60 bands', /Mission Complete!/.test((await text('[data-testid="result-title"]')) ?? '') && r1.stars === bandStars(r1.score), `score ${r1.score} · ${r1.stars}★`);
const items1 = r1.items;
check('Score breakdown: 5 objectives adding up to 100, visiting = 30', items1.length === 5 && items1.reduce((t, i) => t + i.max, 0) === 100 && items1.find((i) => /Explored/.test(i.label)).points === 30, items1.map((i) => `${i.label} ${i.points}/${i.max}`).join(' | '));
check('Score shown equals the sum of the breakdown (max 100)', r1.score === Math.min(100, items1.reduce((t, i) => t + i.points, 0)) && r1.score <= 100 && (await text('[data-testid="result-score"]'))?.startsWith(String(r1.score)));
check('Breakdown is visible with star rules', (await page.evaluate(() => document.querySelectorAll('[data-testid="score-item"]').length)) === 5 && /85–100/.test((await text('[data-testid="star-rules"]')) ?? ''));
check('Every missed point shows a tip', await page.evaluate(() => [...document.querySelectorAll('[data-testid="score-item"][data-full="no"]')].every((li) => li.querySelector('[data-testid="score-tip"]'))));
check('Science Corner with NASA sources', /nasa\.gov/.test(await page.evaluate(() => [...document.querySelectorAll('[data-testid="science"] a')].map((a) => a.href).join(' '))));
await page.evaluate(() => document.querySelector('[data-testid="quiz"] button').click());
check('Knowledge check gives feedback', /Right!|Not quite/.test((await text('[data-testid="quiz"]')) ?? ''));
check('Progress saved in localStorage', await page.evaluate(() => JSON.parse(localStorage.getItem('lunarquest.progress.v1') || '{}').m1?.completed === true));
await page.screenshot({ path: `${OUT}/04-m1-result.png` });

// ===================== Mission 2: Oxygen Emergency =====================
check('"Next mission" button unlocked', await clickSel('[data-testid="next-mission"]'));
await waitFor(async () => (await st()).phase === 'briefing');
check('Mission 2 briefing shown', /Oxygen Emergency/.test((await text('[data-testid="briefing"]')) ?? ''));
await page.screenshot({ path: `${OUT}/05-m2-briefing.png` });
await clickSel('[data-testid="start-mission"]');
await waitFor(async () => (await st()).phase === 'playing');
m = await simGet();
check('M2 starting conditions: O2 3 kg, generator off, dusty panels', m.res.oxygenKg > 2.97 && m.res.oxygenKg <= 3 && m.levels.oxygen === 0 && m.env.panelCondition === 0.65, `O2=${m.res.oxygenKg.toFixed(3)} gen=${m.levels.oxygen} panels=${m.env.panelCondition}`);
check('Mission HUD shows time left', /3[56]h/.test((await text('[data-testid="time-left"]')) ?? ''));
await clickSel('[data-testid="ask-astra"]');
check('ASTRA hint points to the problem without solving it', /generator is OFF/.test((await text('[data-testid="astra-hint"]')) ?? ''));
await sleep(800);
await page.screenshot({ path: `${OUT}/06-m2-playing.png` });

// --- Attempt 1: do nothing → failure with explanation ---
await fastForward(40);
await waitFor(async () => (await st()).phase === 'result', 5000);
m = await simGet();
check('Doing nothing fails the mission', m.run.status === 'failed', m.run.result?.reason);
check('Failure screen explains what happened', /Mission Not Complete/.test((await text('[data-testid="result-title"]')) ?? '') && /never restarted/.test((await text('[data-testid="result-insights"]')) ?? ''));
check('Failure screen gives a hint', /oxygen generator/i.test((await text('[data-testid="result-hint"]')) ?? ''));
await page.screenshot({ path: `${OUT}/07-m2-failed.png` });

// --- Attempt 2: retry with a plan ---
await clickSel('[data-testid="retry"]');
await waitFor(async () => (await st()).phase === 'playing');
m = await simGet();
check('Retry restarts the mission from the beginning', m.res.oxygenKg > 2.9 && m.run.status === 'running' && m.levels.oxygen === 0 && m.t - m.run.startHours < 1, `O2=${m.res.oxygenKg.toFixed(3)} t+${(m.t - m.run.startHours).toFixed(2)}h`);
check('Habitat opens', await openFacility('habitat', true));
await setRange('slider-oxygen', 100);
await sleep(200);
check('Generator restarted at 100%', (await simGet()).levels.oxygen === 1);
await closePanel();
check('Power station opens', await openFacility('power'));
await toChoices();
check('Spacewalk decision shows cost and benefit', /Cost:.*0\.6 kg of oxygen/.test((await text('[data-testid="action-clean-panels"]')) ?? ''));
// the clock keeps running (the restarted generator adds a little oxygen), so measure the drop across the click
const o2BeforeWalk = (await simGet()).res.oxygenKg;
await clickSel('[data-testid="do-clean-panels"]');
await sleep(300);
m = await simGet();
const walkDrop = o2BeforeWalk - m.res.oxygenKg;
check('Spacewalk costs 0.6 kg of oxygen immediately', walkDrop > 0.55 && walkDrop <= 0.6 + 1e-6, `O2 ${o2BeforeWalk.toFixed(2)} -> ${m.res.oxygenKg.toFixed(2)}`);
await clickSel('[data-testid="show-expert"]');
await waitFor(() => exists('[data-testid="expert-view"]'), 2000);
await setRange('slider-rover', 0);
await sleep(200);
await page.screenshot({ path: `${OUT}/08-m2-spacewalk.png` });
await closePanel();
await fastForward(4);
m = await simGet();
check('After 3 hours the panels are clean (more solar power)', m.env.panelCondition === 0.95);
await fastForward(40);
await waitFor(async () => (await st()).phase === 'result', 5000);
m = await simGet();
check('Mission 2 succeeds with a good plan', m.run.status === 'success', m.run.result?.reason);
check('Score and stars awarded (2+ stars; exact bonuses depend on how fast the player acts)', m.run.result.score >= 70 && m.run.result.stars >= 2, `score ${m.run.result.score}, stars ${m.run.result.stars}; missed: ${m.run.result.items.filter((i) => !i.achieved).map((i) => i.label + ' (' + i.detail + ')').join(', ')}; minSafety ${m.run.stats.minCrewSafety}; genStart +${(m.run.stats.generatorStartedAt - m.run.startHours).toFixed(2)}h`);
check('Debrief mentions the spacewalk trade-off', /clean the panels/.test((await text('[data-testid="result-insights"]')) ?? ''));
await page.screenshot({ path: `${OUT}/09-m2-success.png` });
await clickSel('[data-testid="to-missions"]');
await waitFor(async () => (await st()).phase === 'missionSelect');
check('Mission select shows Mission 2 completed', /Completed/.test((await text('[data-testid="mission-card-m2"]')) ?? ''));
await page.screenshot({ path: `${OUT}/10-mission-select-after.png` });

// ===================== Mission 3: Sol 214 Dust Emergency =====================
check('Mission 3 unlocked after Mission 2', await page.evaluate(() => !document.querySelector('[data-testid="mission-card-m3"]').disabled));
await clickSel('[data-testid="mission-card-m3"]');
await waitFor(() => exists('[data-testid="start-mission"]'), 5000);
const brief3 = (await text('[data-testid="briefing"]')) ?? '';
check('M3 briefing: Sol 214, rocket dust, labelled simulated (no DONKI claim)', /Sol 214/.test(brief3) && /rocket exhaust/.test(brief3) && /simulated/.test(brief3) && !/DONKI/.test(brief3));
await clickSel('[data-testid="start-mission"]');
await waitFor(async () => (await st()).phase === 'playing');
await page.evaluate(() => window.__LQ_DEBUG.sim.getState().setSpeed(0)); // pause: the test sets exact mission times
/** Jump to an exact time (hours since the mission started) through the real mission store. */
const ffTo = (h) =>
  page.evaluate((target) => {
    const d = window.__LQ_DEBUG;
    const run = d.mission.getState().run;
    const now = d.sim.getState().sim.timeHours - run.startHours;
    if (target <= now) return;
    d.sim.getState().setSpeed(1);
    d.mission.getState().advance((target - now) / 0.5);
    d.sim.getState().setSpeed(0);
  }, h);
let d3 = (await sim2()).sim;
check('M3 starts with clean open panels and two dust clouds scheduled', d3.environment.panelCondition === 0.95 && !d3.environment.panelsStowed && d3.stations.dust.events.length === 2);
// rover out exploring → its parking spot has no invisible wall
check('Rover panel opens (M3)', await openFacilityMain('rover'));
check('Rover sets off on a short trip', await choose('trip-short'));
await closePanel();
await ffTo(0.9);
await waitFor(() => page.evaluate(() => window.__LQ_DEBUG.world.rover.away), 6000);
await teleport(FAC.rover[0], FAC.rover[1]);
await sleep(1000);
const onSpot = await st();
check('No invisible wall: astronaut can stand on the empty rover parking spot', Math.hypot(onSpot.x - FAC.rover[0], onSpot.z - FAC.rover[1]) < 0.3, `${onSpot.x.toFixed(2)}, ${onSpot.z.toFixed(2)}`);
check('Power station opens (M3)', await openFacilityMain('power'));
check('Power story: countdown to the dust cloud', /Dust cloud in/.test((await text('[data-testid="story-badge"]')) ?? ''), await text('[data-testid="story-badge"]'));
check('Story says the scenario is simulated', /Simulated scenario/.test((await text('[data-testid="facility-panel"]')) ?? ''));
await toChoices();
check('Decision: "Fold the panels away" with its power cost', (await exists('[data-testid="choice-protect"]')) && /→/.test((await text('[data-testid="choice-protect"] [data-testid="choice-cost"]')) ?? ''));
check('Folding early warns about wasted sunshine', /wastes sunshine/.test((await text('[data-testid="choice-protect"]')) ?? ''));
await closePanel();
await ffTo(2.6);
check('Power station opens before the dust arrives', await openFacilityMain('power'));
const solarOpen = (await sim2()).sim.last?.power.solarKw ?? 0;
check('Child folds the panels', await choose('protect'));
await ffTo(2.85);
d3 = (await sim2()).sim;
check('Folded panels make much less power (the trade-off)', d3.environment.panelsStowed && d3.last.power.solarKw < solarOpen * 0.25, `${solarOpen.toFixed(1)} -> ${d3.last.power.solarKw.toFixed(1)} kW`);
check('3D solar panels fold face-down', (await worldValue(() => window.__LQ_DEBUG.world.solar.fold, (v) => v > 0.8)) > 0.8);
await closePanel();
await ffTo(3.8);
await sleep(1200);
check('3D dust cloud blows across the base', await page.evaluate(() => window.__LQ_DEBUG.world.solar.dust));
d3 = (await sim2()).sim;
check('Folded panels are not damaged by the dust', d3.environment.panelCondition === 0.95);
check('Power story: panels are protected', (await openFacilityMain('power')) && /protected/.test((await text('[data-testid="story-badge"]')) ?? ''));
await sleep(1200);
await page.screenshot({ path: `${OUT}/18-m3-dust-folded.png` });
await closePanel();
await ffTo(5.3);
check('Power story: dust settled, panels still folded', (await openFacilityMain('power')) && /still folded/.test((await text('[data-testid="story-badge"]')) ?? ''));
check('Child unfolds the panels', (await choose('unfold')) && !(await sim2()).sim.environment.panelsStowed);
await sleep(1500);
check('3D panels open toward the Sun again', await page.evaluate(() => window.__LQ_DEBUG.world.solar.fold < 0.2));
await closePanel();
// lift-off cloud: leave the panels open this time and see the damage
await ffTo(15.6);
d3 = (await sim2()).sim;
check('Open panels get coated by the lift-off dust', d3.environment.panelCondition < 0.95 && d3.stations.dust.exposedHours > 0, `panels ${d3.environment.panelCondition.toFixed(2)}`);
check('Power story warns: dust is hitting the panels', (await openFacilityMain('power')) && /hitting/.test((await text('[data-testid="story-badge"]')) ?? ''));
check('Child folds them mid-cloud', await choose('protect'));
await closePanel();
await ffTo(17.5);
check('…and unfolds after', (await openFacilityMain('power')) && (await choose('unfold')));
await closePanel();
await ffTo(24.2);
await waitFor(async () => (await st()).phase === 'result', 5000);
m = await simGet();
check('Mission 3 succeeds (panels still 75%+ clean)', m.run.status === 'success', m.run.result?.reason);
check('M3 debrief explains exposed vs protected dust hours', /folded safely/.test((await text('[data-testid="result-insights"]')) ?? '') && /Dust hit the open panels/.test((await text('[data-testid="result-insights"]')) ?? ''));
await page.screenshot({ path: `${OUT}/19-m3-success.png` });
await page.evaluate(() => window.__LQ_DEBUG.sim.getState().setSpeed(1));
await clickSel('[data-testid="to-missions"]');
await waitFor(async () => (await st()).phase === 'missionSelect');

// ===================== Mission 4: Space Greenhouse =====================
check('Mission 4 unlocked after Mission 3', await page.evaluate(() => !document.querySelector('[data-testid="mission-card-m4"]').disabled));
await clickSel('[data-testid="mission-card-m4"]');
await waitFor(() => exists('[data-testid="start-mission"]'), 5000);
const brief4 = (await text('[data-testid="briefing"]')) ?? '';
check('M4 briefing: food running low, wilting plants, shared water', /food store/.test(brief4) && /wilting/.test(brief4) && /recycler/.test(brief4));
await clickSel('[data-testid="start-mission"]');
await waitFor(async () => (await st()).phase === 'playing');
await page.evaluate(() => window.__LQ_DEBUG.sim.getState().setSpeed(0));
let d4 = (await sim2()).sim;
check('M4 starts: 16 meals, dim lights, thirsty plants', d4.resources.foodMeals > 15.5 && d4.levels.greenhouse === 0.3 && d4.greenhouse.waterLevel === 0.2);
check('Greenhouse opens (M4)', await openFacilityMain('greenhouse'));
check('M4 story: the plants are wilting', /wilting/.test((await text('[data-testid="story-badge"]')) ?? ''), await text('[data-testid="story-badge"]'));
// the 3D plants fade smoothly from the last mission's look
const vigor4 = await worldValue(() => window.__LQ_DEBUG.world.greenhouse.vigor, (v) => v < 0.38);
check('3D plants look wilted', vigor4 < 0.5, vigor4.toFixed(2));
await page.screenshot({ path: `${OUT}/20-m4-wilting.png` });
check('Child turns the plant lights up (twice)', (await choose('more-light')) && (await clickSel('[data-testid="try-another"]')) && (await choose('more-light')));
await clickSel('[data-testid="try-another"]');
check('Child balances light, water & food', await choose('balance'));
d4 = (await sim2()).sim;
check('Greenhouse settings really changed', d4.levels.greenhouse >= 0.69 && d4.greenhouse.waterLevel === d4.levels.greenhouse && d4.greenhouse.nutrientLevel === d4.levels.greenhouse, `light ${d4.levels.greenhouse}`);
await closePanel();
check('Habitat opens (M4)', await openFacilityMain('habitat'));
check('Child turns the water recycler up (costs power)', (await choose('water')) && (await sim2()).sim.levels.water === 1);
await closePanel();
check('Power station opens (M4)', await openFacilityMain('power'));
check('Child switches off extras to save power for the lights', (await choose('extras-off')) && (await sim2()).sim.levels.rover === 0);
await closePanel();
await ffTo(8);
const vigor4b = await worldValue(() => window.__LQ_DEBUG.world.greenhouse.vigor, (v) => v > vigor4 + 0.15);
check('3D plants perk up', vigor4b > vigor4 + 0.15, `${vigor4.toFixed(2)} -> ${vigor4b.toFixed(2)}`);
await ffTo(29.9);
await waitFor(async () => (await st()).phase === 'result', 5000);
m = await simGet();
check('Mission 4 succeeds with a harvest', m.run.status === 'success' && /Harvest!/.test(m.run.result?.reason ?? ''), m.run.result?.reason);
check('M4 debrief explains the plants and water', /ready after/.test((await text('[data-testid="result-insights"]')) ?? '') && /water/.test((await text('[data-testid="result-insights"]')) ?? ''));
await page.screenshot({ path: `${OUT}/21-m4-harvest.png` });
await clickSel('[data-testid="to-missions"]');
await waitFor(async () => (await st()).phase === 'missionSelect');

// ===================== Mission 5: Radiation Alert (archive NASA event on this page) =====================
check('Mission 5 unlocked after Mission 4', await page.evaluate(() => !document.querySelector('[data-testid="mission-card-m5"]').disabled));
await clickSel('[data-testid="mission-card-m5"]');
await waitFor(() => exists('[data-testid="start-mission"]'), 5000);
const src5 = (await text('[data-testid="briefing-source"]')) ?? '';
check('M5 briefing names a real NASA event and its source (archive here)', /solar flare/.test(src5) && /Archived NASA/.test(src5) && /simulated practice/.test(src5), src5.slice(0, 120));
await clickSel('[data-testid="start-mission"]');
await waitFor(async () => (await st()).phase === 'playing');
await page.evaluate(() => window.__LQ_DEBUG.sim.getState().setSpeed(0));
check('3D crew is outside working at the start', (await worldValue(() => window.__LQ_DEBUG.world.shelter.crewOutside, (n) => n === 2)) === 2);
await ffTo(1.0);
check('No alert yet — crew earning science', (await radiation()).phase === 'clear' && (await sim2()).sim.stations.science >= 3);
await ffTo(1.8);
const r5 = await radiation();
check('Alert raised partway through, from the real event', r5.phase === 'incoming' && /solar flare/.test(r5.sourceLabel ?? ''), r5.sourceLabel);
check('Shelter opens (M5)', await openFacilityMain('shelter'));
check('M5 story: storm countdown', /Storm in/.test((await text('[data-testid="story-badge"]')) ?? ''), await text('[data-testid="story-badge"]'));
check('M5 story says the alert is simulated and inspired by a real NASA record', /simulated\), inspired by a real event recorded by NASA/.test((await text('[data-testid="facility-panel"]')) ?? ''));
await page.screenshot({ path: `${OUT}/22-m5-alert.png` });
check('Child moves the crew inside', (await choose('inside')) && (await radiation()).crewSheltered);
await closePanel();
// headless software WebGL can drop to ~5 FPS, which slows the walk a lot — allow plenty of time
const crewLeft = await worldValue(() => window.__LQ_DEBUG.world.shelter.crewOutside, (n) => n === 0, 45000);
check('3D crew walks into the shelter', crewLeft === 0, `${crewLeft} still outside`);
const run5 = (await simGet()).run;
await ffTo(r5.endsAt - run5.startHours + 0.3);
check('Storm passed with the crew safe', (await radiation()).phase === 'clear' && (await sim2()).sim.failures.radiationExposedHours === 0);
check('Shelter opens after the storm', await openFacilityMain('shelter'));
check('Child sends the crew back to work', (await choose('outdoor')) && (await sim2()).sim.stations.outdoorWork);
await closePanel();
await ffTo(14.2);
await waitFor(async () => (await st()).phase === 'result', 5000);
m = await simGet();
check('Mission 5 succeeds: crew safe + science', m.run.status === 'success' && m.run.result.stars === 3, `${m.run.result?.reason} · ${m.run.result?.score}`);
const ins5 = (await text('[data-testid="result-insights"]')) ?? '';
check('M5 debrief names the real event and that DONKI does not measure base radiation', /inspired by a real event/.test(ins5) && /does not measure radiation/.test(ins5));
await page.screenshot({ path: `${OUT}/23-m5-success.png` });
await page.evaluate(() => window.__LQ_DEBUG.sim.getState().setSpeed(1));
await clickSel('[data-testid="to-missions"]');
await waitFor(async () => (await st()).phase === 'missionSelect');

// ===================== Mission 6: Lost Communication =====================
check('Mission 6 unlocked after Mission 5', await page.evaluate(() => !document.querySelector('[data-testid="mission-card-m6"]').disabled));
await clickSel('[data-testid="mission-card-m6"]');
await waitFor(() => exists('[data-testid="start-mission"]'), 5000);
const brief6 = (await text('[data-testid="briefing"]')) ?? '';
check('M6 briefing: dish knocked off target, rover low on battery, labelled practice', /space rock/.test(brief6) && /rover/.test(brief6) && /practice scenario/.test(brief6));
await clickSel('[data-testid="start-mission"]');
await waitFor(async () => (await st()).phase === 'playing');
await page.evaluate(() => window.__LQ_DEBUG.sim.getState().setSpeed(0));
let d6 = (await sim2()).sim;
check('M6 starts: dish broken, rover on a long trip', d6.stations.comms.antenna === 'broken' && !!d6.stations.rover.trip);
check('3D dish droops off target', (await worldValue(() => window.__LQ_DEBUG.world.comms.tilt, (v) => v > 0.8)) > 0.8);
check('Comms opens (M6)', await openFacilityMain('comms'));
check('M6 story: signal lost, labelled simulated', /Signal lost/.test((await text('[data-testid="story-badge"]')) ?? '') && /Simulated scenario/.test((await text('[data-testid="facility-panel"]')) ?? ''));
check('2D scene shows the broken link', await exists('[data-testid="scene-comms-broken"]'));
await page.screenshot({ path: `${OUT}/24-m6-signal-lost.png` });
await toChoices();
check('Choices: spacewalk repair (oxygen cost) and backup antenna (battery cost)', /oxygen/.test((await text('[data-testid="choice-repair"] [data-testid="choice-cost"]')) ?? '') && /kWh per message/.test((await text('[data-testid="choice-backup"] [data-testid="choice-cost"]')) ?? ''));
await closePanel();
check('Rover opens (M6)', await openFacilityMain('rover'));
check('Child decides alone: turn the rover back', (await choose('return')) && (await sim2()).sim.stations.rover.trip?.turnedBack === true);
await closePanel();
check('Comms opens again', await openFacilityMain('comms'));
check('Child switches on the backup antenna', (await choose('backup')) && (await sim2()).sim.stations.comms.antenna === 'backup');
check('3D backup antenna lights up', await worldValue(() => window.__LQ_DEBUG.world.comms.backup, (v) => v === true));
await clickSel('[data-testid="try-another"]');
const bat6 = (await sim2()).sim.resources.batteryKwh;
check('Child sends a message to Earth', await choose('send'));
check('Message animation flies between Moon and Earth', await waitFor(() => exists('[data-testid="station-result"] [data-testid="signal-dot"]'), 1500));
await page.screenshot({ path: `${OUT}/25-m6-message.png` });
check('Backup message costs 1.5 kWh of battery', Math.abs(bat6 - (await sim2()).sim.resources.batteryKwh - 1.5) < 0.05);
await clickSel('[data-testid="try-another"]');
check('Child keeps working while waiting for Earth', (await choose('local-work')) && (await sim2()).sim.stations.comms.waitWork === 1);
check('Reply arrives after the real light delay', await waitFor(async () => /Mission Control says/.test(await resultText()), 12000), await resultText());
check('Mission Control reacts to the child’s own decision', /right call/.test(await resultText()));
await clickSel('[data-testid="try-another"]');
check('Child also sends a spacewalk to fix the dish', (await choose('repair')) && (await sim2()).sim.stations.comms.repairEndsAt !== null);
await closePanel();
// jump to just after the repair really ends (it takes 2 game-hours from whenever it started)
const repairAt = await page.evaluate(() => { const d = window.__LQ_DEBUG; return d.sim.getState().sim.stations.comms.repairEndsAt - d.mission.getState().run.startHours; });
await ffTo(Math.max(2.5, repairAt + 0.1));
const ant6 = (await sim2()).sim.stations.comms;
check('Dish repaired after the spacewalk', ant6.antenna === 'ok', `antenna ${ant6.antenna}, repair was due at +${repairAt.toFixed(2)} h`);
check('3D dish swings back toward Earth', (await worldValue(() => window.__LQ_DEBUG.world.comms.tilt, (v) => v < 0.2)) < 0.2);
await ffTo(12.2);
await waitFor(async () => (await st()).phase === 'result', 5000);
m = await simGet();
check('Mission 6 succeeds', m.run.status === 'success', `${m.run.result?.reason} · ${m.run.result?.score}`);
const ins6 = (await text('[data-testid="result-insights"]')) ?? '';
check('M6 debrief explains the trade-offs and real light delay', /backup antenna/.test(ins6) && /turned the rover back/.test(ins6) && /real physics/.test(ins6));
await page.screenshot({ path: `${OUT}/26-m6-success.png` });
await page.evaluate(() => window.__LQ_DEBUG.sim.getState().setSpeed(1));
await clickSel('[data-testid="to-missions"]');
await waitFor(async () => (await st()).phase === 'missionSelect');

// ===================== Mission 7: Save the Lunar Outpost (final) =====================
check('Mission 7 unlocked after Mission 6', await page.evaluate(() => !document.querySelector('[data-testid="mission-card-m7"]').disabled));
await clickSel('[data-testid="mission-card-m7"]');
await waitFor(() => exists('[data-testid="start-mission"]'), 5000);
const brief7 = (await text('[data-testid="briefing"]')) ?? '';
check('M7 briefing: every system, simulated events labelled, real NASA event shown', /final test/.test(brief7) && /simulated practice/.test(brief7) && /solar flare/.test((await text('[data-testid="briefing-source"]')) ?? ''));
await clickSel('[data-testid="start-mission"]');
await waitFor(async () => (await st()).phase === 'playing');
await page.evaluate(() => window.__LQ_DEBUG.sim.getState().setSpeed(0));
const goals7 = () => text('[data-testid="mission-hud"]');
check('M7 HUD lists the connected challenges', /Oxygen/.test((await goals7()) ?? '') && /Dust in/.test((await goals7()) ?? '') && /Solar alert/.test((await goals7()) ?? ''), (await goals7())?.slice(0, 160));
await page.screenshot({ path: `${OUT}/27-m7-start.png` });
// Challenge 1: oxygen
check('Habitat opens (M7)', await openFacilityMain('habitat'));
const o2lvl = (await sim2()).sim.levels.oxygen;
check('Challenge 1: child turns the oxygen generator up', (await choose('more-oxygen')) && (await sim2()).sim.levels.oxygen > o2lvl);
await closePanel();
check('Rover opens (M7)', await openFacilityMain('rover'));
check('Child sends the rover for science', (await choose('trip-short')) && !!(await sim2()).sim.stations.rover.trip);
await closePanel();
// Challenge 2: dust
await ffTo(3.6);
check('Power station opens before the dust (M7)', await openFacilityMain('power'));
check('Challenge 2: child folds the panels', (await choose('protect')) && (await sim2()).sim.environment.panelsStowed);
await clickSel('[data-testid="try-another"]');
check('…and switches off extras (connected trade-off)', await choose('extras-off'));
await closePanel();
await ffTo(4.5);
check('3D dust cloud + folded panels (M7)', (await worldValue(() => window.__LQ_DEBUG.world.solar.dust && window.__LQ_DEBUG.world.solar.fold > 0.8, (v) => v)) === true);
await page.screenshot({ path: `${OUT}/28-m7-dust.png` });
await ffTo(6.4);
check('Child unfolds the panels after the dust', (await openFacilityMain('power')) && (await choose('unfold')) && !(await sim2()).sim.environment.panelsStowed);
await closePanel();
// Challenge 3: dish
await ffTo(10.4);
check('Challenge 3: the dish is knocked off target (simulated)', (await sim2()).sim.stations.comms.antenna === 'broken');
check('Comms opens (M7)', await openFacilityMain('comms'));
check('Child uses the backup antenna', await choose('backup'));
await clickSel('[data-testid="try-another"]');
// "Switch off extras" during the dust also put the antenna to sleep — a connected consequence
check('Antenna was switched off with the extras; child turns it back on', (await sim2()).sim.levels.comms === 0 && (await choose('antenna')) && (await sim2()).sim.levels.comms === 1);
await clickSel('[data-testid="try-another"]');
check('Child sends Earth a message', await choose('send'));
check('Earth replies after the real light delay (M7)', await waitFor(async () => /Mission Control says/.test(await resultText()), 12000), await resultText());
await closePanel();
// Challenge 4: storm from a real NASA event
await ffTo(16.4);
const r7 = await radiation();
check('Challenge 4: solar alert from the real NASA event', r7.phase === 'incoming' && /solar flare/.test(r7.sourceLabel ?? ''), r7.sourceLabel);
check('Radiation banner shows (simulated)', /simulated/.test((await text('[data-testid="radiation-banner"]')) ?? ''));
check('Shelter opens (M7)', (await openFacilityMain('shelter')) && /Storm in/.test((await text('[data-testid="story-badge"]')) ?? ''));
check('Child shelters the crew', (await choose('inside')) && (await radiation()).crewSheltered);
await page.screenshot({ path: `${OUT}/29-m7-storm.png` });
await closePanel();
const run7 = (await simGet()).run;
await ffTo(r7.endsAt - run7.startHours + 0.3);
check('Child sends the crew back to work after the storm', (await openFacilityMain('shelter')) && (await choose('outdoor')));
await closePanel();
await ffTo(30.2);
await waitFor(async () => (await st()).phase === 'result', 5000);
m = await simGet();
check('Mission 7 succeeds — the outpost is saved', m.run.status === 'success' && m.run.result.stars >= 2, `${m.run.result?.reason} · score ${m.run.result?.score} · ${m.run.result?.stars}★`);
const ins7 = (await text('[data-testid="result-insights"]')) ?? '';
check('M7 debrief covers every system and labels real vs simulated', /Oxygen never fell/.test(ins7) && /folded/.test(ins7) && /back in touch with Earth/.test(ins7) && /real event/.test(ins7) && /simulated practice scenarios/.test(ins7));
await page.screenshot({ path: `${OUT}/30-m7-success.png` });
// Replay
check('M7 can be replayed', await clickSel('[data-testid="retry"]'));
await waitFor(async () => (await st()).phase === 'playing', 5000);
m = await simGet();
check('Replay restarts M7 from the beginning', m.run.missionId === 'm7' && m.run.status === 'running' && m.levels.oxygen === 0.3 && m.run.result === null);
await page.evaluate(() => window.__LQ_DEBUG.mission.getState().abandon());
await waitFor(async () => (await st()).phase === 'missionSelect');
check('Mission select shows all 7 missions completed', await page.evaluate(() => ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'].every((id) => /Completed/.test(document.querySelector(`[data-testid="mission-card-${id}"]`)?.textContent ?? ''))));
await page.screenshot({ path: `${OUT}/31-all-missions.png` });
await page.evaluate(() => window.__LQ_DEBUG.sim.getState().setSpeed(1));

// ===================== Live NASA DONKI path (synthetic answers) =====================
await page.close();
page = await openPage('live');
await page.evaluate(() => window.__LQ_DEBUG.spaceWeather.getState().load(true));
await waitFor(() => page.evaluate(() => window.__LQ_DEBUG.spaceWeather.getState().status === 'ready'), 15000);
const feed = await page.evaluate(() => window.__LQ_DEBUG.spaceWeather.getState().feed);
check('Live DONKI answer -> origin "live"', feed.origin === 'live' && feed.events.length === 2, `${feed.origin}, ${feed.events.length} events`);
check('Live data cached in this browser', await page.evaluate(() => !!localStorage.getItem('lunarquest.donki.v1')));
const [startBtn] = await page.$$('xpath/.//button[contains(., "Start Exploring")]');
await startBtn.click();
await waitFor(async () => (await st()).phase === 'missionSelect', 5000);
await clickSel('[data-testid="mission-card-m1"]');
await waitFor(() => exists('[data-testid="start-mission"]'), 5000);
await clickSel('[data-testid="start-mission"]');
await waitFor(async () => (await st()).phase === 'playing', 5000);
await sleep(1500);
check('Shelter panel opens (live)', await openFacility('shelter', true));
check('Live badge shown', /NASA DONKI data/.test((await text('[data-testid="feed-badge"]')) ?? '') && (await exists('[data-testid="feed-badge"][data-origin="live"]')));
check('Live events listed', ((await text('[data-testid="sw-live-list"]')) ?? '').includes('class X1.0'));
await page.screenshot({ path: `${OUT}/11-space-weather-live.png` });
await closePanel();
// Mission 5 picks the LIVE DONKI event when live data loaded
await page.evaluate(() => {
  const m = window.__LQ_DEBUG.mission;
  const done = { completed: true, bestScore: 80, bestStars: 3, attempts: 1 };
  m.getState().abandon();
  m.setState({ progress: { m1: done, m2: done, m3: done, m4: done } });
  m.getState().select('m5');
});
await waitFor(() => exists('[data-testid="briefing-source"]'), 5000);
const src5live = (await text('[data-testid="briefing-source"]')) ?? '';
check('M5 uses the live DONKI event when it is available', /X1\.0 solar flare/.test(src5live) && /NASA DONKI \(live data\)/.test(src5live), src5live.slice(0, 120));
await clickSel('[data-testid="start-mission"]');
await waitFor(async () => (await st()).phase === 'playing', 5000);
check('M5 run records the live source', /DONKI \(live/.test((await simGet()).run.source?.origin ?? ''));

// ---------- Small screens ----------
await page.setViewport({ width: 390, height: 844 });
await sleep(500);
check('Panel opens on a phone-sized screen', await openFacilityMain('greenhouse'));
const mob = await page.evaluate(() => {
  const r = document.querySelector('[data-testid="facility-panel"]').getBoundingClientRect();
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, docW: document.documentElement.scrollWidth };
});
check('Phone layout fits the screen (no sideways scrolling, world visible above)', mob.left >= 0 && mob.right <= 390 && mob.bottom <= 844 && mob.top > 100 && mob.docW <= 390, JSON.stringify(mob));
await sleep(1500); // let the open animation finish (headless WebGL is slow)
const onTop = await page.evaluate(() => {
  const r = document.querySelector('[data-testid="facility-panel"]').getBoundingClientRect();
  const el = document.elementFromPoint(r.left + 40, r.top + 60);
  return !!el?.closest('[data-testid="facility-panel"]');
});
check('Panel is drawn above the HUD on phones', onTop);
const hudHidden = await page.evaluate(() => {
  const r = document.querySelector('[data-testid="hud-right"]');
  return !!r && getComputedStyle(r).display === 'none';
});
check('Phones: busy HUD hides while a card is open (more 3D world visible)', hudHidden);
await page.screenshot({ path: `${OUT}/15-phone-station.png` });
await closePanel();
check('Phones: HUD comes back after closing the card', await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="hud-right"]')).display !== 'none'));
await page.setViewport({ width: 1280, height: 800 });

const fps = await page.evaluate(
  () =>
    new Promise((res) => {
      let n = 0;
      const t0 = performance.now();
      const f = () => {
        n++;
        if (performance.now() - t0 < 2000) requestAnimationFrame(f);
        else res(n / ((performance.now() - t0) / 1000));
      };
      requestAnimationFrame(f);
    }),
);
console.log(`FPS (headless software WebGL): ${fps.toFixed(1)}`);
check('No console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
