# 🌙 LUNAR QUEST
### Explore. Decide. Survive. Learn.

**An Interactive 3D Lunar Mission Simulator for Young Space Explorers**

LUNAR QUEST is a browser-based 3D educational simulation that places children aged 7–12 in the role of junior astronauts managing a research outpost on the Moon.

Instead of learning space science through passive reading, players explore a lunar environment, interact with outpost facilities, manage essential resources, make operational decisions and discover the scientific principles behind their choices.

The experience combines interactive 3D exploration, deterministic resource simulation, mission-based learning and NASA DONKI space-weather information to introduce the challenges of living and working beyond Earth.

🌐 **Live Demo:** [Play LUNAR QUEST](https://lunar-quest-eight.vercel.app/)

> **Scientific integrity:** All in-game resource levels, operational scenarios, radiation alerts and mission consequences are simulated educational values. They are not NASA engineering measurements or actual lunar mission telemetry.

---

## 🚀 Project Vision

Living on the Moon requires more than reaching its surface. Astronauts must continuously manage oxygen, water, energy, food, communication and crew safety in an environment that is very different from Earth.

LUNAR QUEST turns these interconnected challenges into an interactive learning experience.

Players become outpost commanders and discover how one operational decision can affect several systems. Every mission encourages exploration, resource awareness, scientific curiosity and responsible decision-making.

### Core Learning Objectives

- Understand the challenges of sustaining human life beyond Earth.
- Explore the relationship between energy, oxygen, water and food.
- Learn about lunar environmental hazards and space weather.
- Understand communication delays in space exploration.
- Develop resource-management and critical-thinking skills.
- Connect real scientific information with interactive simulations.

## 🎮 Gameplay Experience

The game follows a simple learning cycle:

**Discover → Decide → Experience → Learn**

1. **Discover:** Explore the lunar outpost and understand the current challenge.
2. **Decide:** Choose an operational action while considering its resource costs.
3. **Experience:** Observe changes in the simulation and their consequences.
4. **Learn:** Understand the scientific principles behind the outcome.

An in-game mission assistant, ASTRA, guides players through the experience with simple explanations and contextual hints.

### Interactive Lunar Outpost

The environment contains six facilities, each representing an important part of a sustainable lunar research base.

| Facility | Purpose | Learning Concept |
|---|---|---|
| 🏠 Habitat | Supports the crew | Life-support systems |
| ⚡ Solar Power Station | Generates and allocates electricity | Energy management |
| 🌱 Greenhouse | Produces food | Controlled agriculture |
| 🛡️ Radiation Shelter | Provides simulated crew protection | Space-weather awareness |
| 📡 Communication Station | Represents communication systems | Space communication |
| 🚀 Rover Station | Supports surface exploration | Mission planning |

### Resource Management

Players monitor three headline indicators:

- **Life Support:** Represents the availability of essential life-support resources.
- **Power:** Represents solar generation and battery availability.
- **Crew Safety:** Represents the simulated safety condition of the crew.

The underlying simulation also tracks oxygen, water, food, battery capacity, system demand, plant health and other operational variables.

Choices have trade-offs. Increasing oxygen production, for example, requires electricity that could otherwise support other systems.

---

## 🛰️ NASA DONKI Space-Weather Integration

A key technical feature of LUNAR QUEST is its integration with NASA's **DONKI (Space Weather Database Of Notifications, Knowledge, Information)**.

Official resources:

- [NASA DONKI](https://kauai.ccmc.gsfc.nasa.gov/DONKI/)
- [NASA Open APIs](https://api.nasa.gov/)

The integration retrieves information about different space-weather event categories:

| Event Type | Description |
|---|---|
| FLR | Solar flare events |
| CME | Coronal Mass Ejections |
| GST | Geomagnetic Storms |
| SEP | Solar Energetic Particle events |

### Data Integration Pipeline

NASA DONKI API → Data Retrieval → Validation → Browser Cache / Archived Snapshot → Space-Weather Engine → Simulated Mission Alert

**1. Data retrieval**

The application requests available DONKI event records and processes the returned responses.

**2. Data validation**

Event records are checked and handled by type. Unavailable event categories are reported rather than silently treated as successful responses.

**3. Caching**

Previously downloaded records can be reused from browser storage to reduce repeated API requests and avoid unnecessary API consumption.

**4. Archived fallback**

The project includes a labelled archive containing real historical NASA event records. When live data is unavailable, the application can continue operating using the archive.

**5. Simulation integration**

The `RadiationEventEngine` interprets selected event information and translates it into simplified educational alerts and simulated shelter scenarios.

### Data Availability Indicators

The application distinguishes between:

- **Live:** Data retrieved from NASA during the current session.
- **Downloaded:** Previously retrieved data reused from browser cache, with its download time.
- **Archived:** Historical NASA records used as fallback data.

### Important Scientific Distinction

DONKI provides space-weather event information. It does not provide direct radiation-dose measurements for the fictional lunar outpost in this project.

LUNAR QUEST uses selected event characteristics as educational context for simulated mission scenarios. It does not claim to calculate actual astronaut radiation exposure or predict real lunar radiation conditions.

Geomagnetic storms are also treated distinctly from solar particle events and solar flares because their physical effects are not interchangeable.

### API Key Security

The optional snapshot-generation script uses a Node.js environment variable named `NASA_API_KEY`.

- The key is stored in `.env.local`.
- `.env.local` is excluded from Git using `.gitignore`.
- The key does not use a `VITE_` prefix.
- The snapshot script does not print the key.
- The browser-facing application uses NASA's shared `DEMO_KEY` for its live requests, which is subject to rate limits.

To generate a new archived snapshot:

1. Obtain a key from [NASA API](https://api.nasa.gov/).
2. Copy `.env.example` to `.env.local`.
3. Set your key:

```env
NASA_API_KEY=your_nasa_api_key
```

4. Run:

```bash
npm run donki:snapshot
```

The script requires SEP records to complete a successful snapshot update. If required data cannot be retrieved, the existing snapshot is preserved.

---

## 🧠 Simulation Architecture

The simulation is designed around deterministic, independently testable resource engines.

Rather than embedding operational calculations inside UI components, the project separates simulation logic, application state and visual presentation.

### Simulation Engines

| Module | Responsibility |
|---|---|
| `PowerAllocationEngine` | Solar generation, battery management and power allocation |
| `LifeSupportEngine` | Oxygen generation, water recycling and food consumption |
| `GreenhouseEngine` | Plant growth, crop health and harvest calculations |
| `ResourceEngine` | Resource limits, storage capacity and shortfall tracking |
| `RadiationEventEngine` | Converts selected NASA event information into simulated alerts |
| `MissionEngine` | Mission progression, timed actions and mission statistics |
| `ScoringEngine` | Mission scoring and star evaluation |

### Simulation Time

The simulation advances by one in-game hour every two real seconds at normal speed.

Available speeds:

- 1× Normal
- 2× Accelerated
- 4× Fast
- Pause

### Resource and Power Modelling

The simulation includes:

- Solar generation affected by sunlight and panel condition.
- Battery storage with charging and discharge limits.
- Priority-based power allocation.
- Oxygen generation and crew consumption.
- Water recycling and storage constraints.
- Greenhouse growth based on limiting environmental resources.
- Explicit resource shortfalls and failure tracking.

The greenhouse uses the **Law of the Minimum**: plant growth is limited by the least available essential growth resource, such as light, water or nutrients.

All numerical values are simplified educational model parameters rather than operational specifications for a real lunar base.

---

## 🧑‍🚀 Mission Progression

LUNAR QUEST is structured as a sequence of progressively challenging lunar missions.

| Mission | Title | Status |
|---|---|---|
| 01 | Welcome to the Moon | Playable |
| 02 | Oxygen Emergency | Playable |
| 03 | Space Greenhouse | Planned |
| 04 | Radiation Alert | Planned |
| 05 | Solar Panel Emergency | Planned |
| 06 | Lost Communication | Planned |
| 07 | Save the Lunar Outpost | Planned |

Mission completion, best scores and stars are saved locally using browser `localStorage`. No account is required.

### Mission 2: Oxygen Emergency

The playable Oxygen Emergency mission challenges players to increase oxygen availability from 25% to 35% within 36 simulated hours.

Players must consider several possible strategies, including restarting the oxygen generator, reducing non-essential electricity usage and cleaning dusty solar panels.

Different strategies involve different resource costs and consequences. Failed attempts provide explanations and guidance for retrying.

---

## 🛠️ Technology Stack

| Technology | Usage |
|---|---|
| React | Component-based user interface |
| TypeScript | Type-safe application and simulation logic |
| Three.js | 3D graphics and rendering |
| React Three Fiber | React-based 3D scene management |
| Zustand | Application and simulation state management |
| Vite | Development server and production bundling |
| Tailwind CSS | Interface styling |
| Vitest | Unit testing |
| Browser automation | End-to-end smoke testing |
| NASA DONKI API | Space-weather event information |
| Vercel | Application deployment |

The lunar environment, terrain, astronaut and facilities are procedurally generated using code rather than relying on external paid 3D assets.

---

## 📁 Project Structure

```text
LUNAR-QUEST/
│
├── src/
│   ├── game/                 # 3D lunar environment and player controls
│   │   ├── buildings/        # Interactive outpost facilities
│   │   ├── Terrain.tsx
│   │   ├── Sky.tsx
│   │   ├── Astronaut.tsx
│   │   └── PlayerController.tsx
│   │
│   ├── sim/                  # Independent simulation engines
│   │   ├── PowerAllocationEngine.ts
│   │   ├── LifeSupportEngine.ts
│   │   ├── GreenhouseEngine.ts
│   │   ├── ResourceEngine.ts
│   │   ├── RadiationEventEngine.ts
│   │   ├── simulation.ts
│   │   └── missions/
│   │
│   ├── nasa/                 # NASA DONKI integration and archived data
│   ├── store/                # Zustand state management
│   ├── ui/                   # Interface and mission components
│   ├── data/                 # Facility configuration
│   ├── App.tsx
│   └── main.tsx
│
├── scripts/
│   └── fetch-donki-snapshot.mjs
│
├── tests/
│   └── smoke.e2e.mjs
│
├── .env.example
├── .gitignore
├── package.json
└── README.md
```


## 💻 Getting Started

### Prerequisites

- Node.js 18 or later
- npm
- A modern browser such as Chrome or Microsoft Edge

### Installation

Clone the repository:

```bash
git clone YOUR_GITHUB_REPOSITORY_URL
cd LUNAR-QUEST
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Open:

```text
http://localhost:5173
```

### Available Commands

| Command | Description |
|---|---|
| `npm run dev` | Start the development server |
| `npm run typecheck` | Run TypeScript checks |
| `npm run build` | Generate the production build |
| `npm run preview` | Preview the production build |
| `npm test` | Run simulation unit tests |
| `npm run test:e2e` | Run browser-based smoke tests |
| `npm run donki:snapshot` | Retrieve and save NASA DONKI snapshot data |

For end-to-end tests, the development server must be running and Chrome or Edge must be available. Configure `CHROME_PATH` if browser detection requires it.

---

## 🎮 Player Controls

| Control | Action |
|---|---|
| W / A / S / D | Move the astronaut |
| Shift | Run |
| Space | Jump |
| Mouse Drag | Rotate the camera |
| Arrow Keys | Rotate the camera |
| Mouse Wheel | Zoom |
| E | Interact with nearby facilities |
| Esc | Close an open panel |

---

## 🧪 Testing and Quality

The project includes automated tests for simulation behaviour and browser-level gameplay flows.

The documented test suite includes:

- Unit tests for resource and simulation engines.
- Mission progression and scoring tests.
- NASA DONKI data and fallback tests.
- Browser smoke tests for facility exploration and mission interactions.
- Mission retry and failure-path validation.

## 🌍 Deployment

The production application is deployed through Vercel.

**Live application:** [https://lunar-quest-eight.vercel.app/](https://lunar-quest-eight.vercel.app/)

To create a production build:

```bash
npm run build
```

The generated application is available in the `dist/` directory.


## 🔮 Future Enhancements

Planned directions for future development include:

- Complete the remaining mission scenarios.
- Expand the educational learning and assessment experience.
- Introduce richer mission rewards and player achievements.
- Improve ASTRA's contextual guidance.
- Expand the space-weather data visualisation experience.
- Develop communication-delay simulation scenarios.
- Improve accessibility and mobile gameplay.
- Expand mission debriefs and learning analytics.

## 🌟 Why LUNAR QUEST?

LUNAR QUEST aims to make space science more than something children read about.

By combining interactive exploration, resource-management decisions, scientific explanations and authentic space-weather information, the project creates an opportunity for young learners to understand the complexity of sustaining life beyond Earth.

**The Moon becomes their classroom. The outpost becomes their responsibility. Every decision becomes a learning opportunity.**


**Explore. Decide. Survive. Learn.**
