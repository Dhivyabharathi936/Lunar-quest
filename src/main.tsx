import { worldFocus } from './game/focus';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { playerState } from './game/playerState';
import { useGameStore } from './store/gameStore';
import { useSimStore } from './store/simStore';
import { useMissionStore } from './store/missionStore';
import { useSpaceWeatherStore } from './store/spaceWeatherStore';

// Development-only hook for automated browser tests (removed from production builds).
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__LQ_DEBUG = { playerState, store: useGameStore, sim: useSimStore, mission: useMissionStore, spaceWeather: useSpaceWeatherStore, world: worldFocus };
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
