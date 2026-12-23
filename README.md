# 🌙 LUNAR QUEST

**Explore. Decide. Survive. Learn.**
A browser-based 3D junior astronaut mission trainer for children aged 7–12 — NASA Space Apps Challenge 2026.

> All in-game resource values are **simulated educational values**, not NASA engineering measurements.

## Quick start

Requirements: [Node.js](https://nodejs.org/) 18+ (developed on Node 24).

```bash
npm install
npm run dev          # open http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server with hot reload |
| `npm run typecheck` | TypeScript check only |
| `npm run build` | Type-check + production build into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Unit tests for the simulation engines (Vitest) |
| `npm run donki:snapshot` | Save real NASA DONKI records as the archived fallback (needs a working API key; see below) |
| `npm run test:e2e` | Automated browser smoke test (needs `npm run dev` running and Chrome or Edge installed; set `CHROME_PATH` if not found) |

## Controls

| Key | Action |
|---|---|
| W A S D | Walk (relative to camera) |
| Shift | Run |
| Space | Moon jump (real lunar gravity: 1.62 m/s²) |
| Mouse drag / ← → ↑ ↓ | Rotate camera |
| Mouse wheel | Zoom |
| E | Use the nearby building / close panel |
| Esc | Close panel |

## Project structure

```
src/
  main.tsx, App.tsx, index.css   App shell, global key handling, Tailwind
  data/facilities.ts             The 6 outpost facilities: position, colliders, interaction range, kid-friendly text
  store/gameStore.ts             Zustand store: game phase, nearby/open facility, visited list, toasts
  game/                          Everything inside the 3D canvas (React Three Fiber)
    terrainMath.ts               Deterministic height function + craters (shared by mesh and physics)
    Terrain.tsx                  Regolith ground mesh + instanced rocks
    Sky.tsx                      Stars, procedural Earth, Sun
    World.tsx                    Scene assembly, lighting, facility labels & interaction rings
    PlayerController.tsx         Movement, lunar-gravity jump, collisions, third-person camera
    Astronaut.tsx                Procedural astronaut model + walk animation
    playerState.ts               Per-frame mutable player data + keyboard tracking
    buildings/                   Habitat, SolarStation, Greenhouse, RadiationShelter, CommsAntenna, Rover
  sim/                           Pure, deterministic simulation (no React) — unit-tested
    types.ts, constants.ts       Data model and every simulation rule/number (all simulated values)
    PowerAllocationEngine.ts     Solar, battery, priority load-shedding, plan validation
    LifeSupportEngine.ts         Oxygen, water recycling, food consumption
    GreenhouseEngine.ts          Plant growth ("law of the minimum"), health, harvests
    ResourceEngine.ts            Applies changes with storage limits + explicit shortfall reporting
    simulation.ts                stepSimulation(state, dt): the time-step orchestrator + events
    indicators.ts, forecast.ts   The 3 headline indicators; 24-hour "what if" forecast
    __tests__/                   Engine unit tests
    missions/                    MissionEngine (start/advance/timed actions/stats), ScoringEngine (stars),
                                 mission definitions (m1Welcome, m2Oxygen; M3–M7 listed as "coming soon")
  store/simStore.ts              Simulation clock, speed, player decisions, consequence records
  store/missionStore.ts          Mission select/launch/advance/retry + saved progress (localStorage)
  ui/sim/                        Building control panels, sliders, resource rows, forecast & consequence cards
  ui/mission/                    MissionSelect, Briefing, MissionHUD (+ mission actions), ResultScreen (score, insights, Science Corner, quiz)
  ui/                            DOM overlay: WelcomeScreen, HUD, Minimap, FacilityPanel, SimClock
  sim/RadiationEventEngine.ts    Real NASA event → SIMULATED base alert, shelter, Crew Safety risk
  nasa/                          NASA DONKI client, cache + fallback service, labelled archive
  store/spaceWeatherStore.ts     Loads space weather once at start-up
  ui/space/SpaceWeatherPanel.tsx Shelter panel: data-source badge, event list, drills, HUD banner
scripts/fetch-donki-snapshot.mjs Saves real DONKI records into src/nasa/donki-snapshot.json
tests/smoke.e2e.mjs              Headless-browser gameplay test (85 checks: M1 tour, DONKI fallback + live path,
                                 radiation drill, M2 fail → retry → success)
```

Totals: 83 unit tests (Vitest), 85 browser checks.

Planned for later milestones: CommunicationEngine (`src/sim/`).

## NASA space weather (DONKI)

At start-up the game asks [NASA DONKI](https://kauai.ccmc.gsfc.nasa.gov/DONKI/) (via [api.nasa.gov](https://api.nasa.gov/))
for solar flares (FLR), coronal mass ejections (CME), geomagnetic storms (GST) and solar energetic particle events (SEP)
from the last 30 days. Open the **Radiation Shelter** to see them.

1. A copy younger than 6 hours saved in the browser is used first (saves the API limit).
2. Otherwise live data is downloaded (10 s timeout per request). Missing types are reported, not hidden.
3. If nothing can be loaded (offline, rate limit, error), the game shows a clearly labelled **archive** and keeps working.
   The badge always says which one you see: *Live*, *downloaded at …*, or *Archived*.

**Archive.** `src/nasa/donki-snapshot.json` (real DONKI records saved by `npm run donki:snapshot`) is used when it
contains data. Until then the game uses six real 2024 events summarised from NASA pages (X9.0, X8.7 and X5.8 flares,
the May 2024 CMEs, the G5 geomagnetic storm, energetic particles at Mars). Each one links to its NASA source.
If NASA could not supply an event type when the snapshot was made (listed in its `failedTypes`, e.g. FLR while NASA's
flare endpoint answered 404), that type is filled from those labelled hand-curated events.

**Snapshot API key (Node only).** Get a free key at [api.nasa.gov](https://api.nasa.gov/), copy `.env.example` to
`.env.local` (git-ignored) and set `NASA_API_KEY`. Only `npm run donki:snapshot` reads it; it has no `VITE_` prefix, so it
never reaches the browser bundle, and the script never prints it. SEP records are required — if they fail, the existing
snapshot is kept unchanged. The in-browser live view uses NASA's shared `DEMO_KEY` (often rate-limited) and falls back to
the archive.

**What the game does — and does not — claim.** DONKI describes events on the Sun and near Earth. It does **not** measure
radiation at our pretend Moon base, and there are no astronaut dose readings in the game. The RadiationEventEngine turns an
event into a **simulated** alert with simple rules: X-class flare or SEP → warning, M-class flare or CME 500–999 km/s → watch,
CME ≥ 1000 km/s → warning, geomagnetic storm → no shelter needed (it disturbs Earth's magnetic field; it is not a radiation
storm). Warning time and storm length are game values. The only "exposure" number is *hours spent outside the shelter
during a simulated storm*.

In Mission 1 (free exploration) players can start a **practice drill** from any event: an alert appears, the shelter light
blinks, Crew Safety drops while the crew is outside, and moving the crew into the shelter keeps them safe.

## Missions

| # | Mission | Status |
|---|---|---|
| 1 | Welcome to the Moon — visit all 6 facilities | Playable |
| 2 | Oxygen Emergency — raise oxygen from 25 % to 35 % in 36 simulated hours | Playable |
| 3–7 | Space Greenhouse, Radiation Alert, Solar Panel Emergency, Lost Communication, Save the Lunar Outpost | Coming in Milestone 5 |

Completing a mission unlocks the next. Best score and stars are saved in this browser (`localStorage`, no login).

**Mission 2 strategies (all tested):** restart the generator and cut the rover charger; restart it and send a
spacewalk to clean the dusty panels (costs 0.6 kg oxygen, 3 h — needed for 3 stars); or restart it and switch off
several non-essential systems. Doing nothing, or running the generator at half power, fails — and the result screen
explains why, with a hint for the next try.

## How the simulation works

One simulated hour passes every 2 real seconds at 1× (pause / 2× / 4× available). Each step:

1. **Power**: solar = 12 kW × sunlight × panel condition. Systems ask for power (max × slider).
   The battery (40 kWh, max 6 kW) covers gaps. If there is still not enough, systems are powered in priority
   order: Heat & Computers → Oxygen → Water → Comms → Grow Lights → Rover charger.
2. **Greenhouse**: growth speed = the *smallest* of light, water and nutrients (law of the minimum).
   A crop takes 48 h at full speed and gives 20 meals × plant health.
3. **Life support**: the oxygen generator makes up to 0.2 kg/h; 4 crew breathe ~0.137 kg/h
   (inspired by NASA's ~0.82 kg per person per day planning value). The recycler recovers up to 90 % of used water.
4. **Resources** are clamped to [0, capacity]; running out is tracked as an explicit failure and logged.

Players can never plan more power than solar + battery can deliver; the slider stops and explains why.

## Milestone status

- [x] **M1 — Playable 3D Moon environment** (terrain, sky, astronaut, 6 interactive facilities, HUD, minimap)
- [x] **M2 — Functional resource engine** (power, life support, greenhouse, time-step, live panels, forecasts, 37 unit tests)
- [x] **M3 — First complete mission** (mission select, briefing, Oxygen Emergency with 3 strategies, scoring/stars, result + Science Corner + quiz, retry, saved progress)
- [x] **M4 — NASA DONKI integration** (live + cache + labelled archive, RadiationEventEngine, shelter drills, 32 new unit tests)
- [ ] M5 — Remaining missions
- [ ] M6 — Rewards, ASTRA, saved progress, deployment

No external 3D models, images or paid assets are used — all geometry and textures are generated in code.
