import { Suspense, useEffect } from 'react';
import { Canvas } from '@react-three/fiber';
import { World } from './game/World';
import { installKeyboardTracking, keysDown } from './game/playerState';
import { useGameStore } from './store/gameStore';
import { WelcomeScreen } from './ui/WelcomeScreen';
import { HUD } from './ui/HUD';
import { FacilityPanel } from './ui/FacilityPanel';
import { useMissionStore } from './store/missionStore';
import { MissionSelect } from './ui/mission/MissionSelect';
import { Briefing } from './ui/mission/Briefing';
import { ResultScreen } from './ui/mission/ResultScreen';
import { useSpaceWeatherStore } from './store/spaceWeatherStore';

/** Drives the simulation in real time while the game is being played. */
function useSimulationClock() {
  useEffect(() => {
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      // cap catch-up after the tab was in the background
      const seconds = Math.min(1, (now - last) / 1000);
      last = now;
      if (useGameStore.getState().phase === 'playing') useMissionStore.getState().advance(seconds);
    }, 100);
    return () => window.clearInterval(id);
  }, []);
}

/** Global keys: E = interact, Esc = close panel. */
function useInteractionKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const s = useGameStore.getState();
      if (s.phase !== 'playing') return;
      if (e.code === 'KeyE') {
        if (s.openPanel) {
          s.closePanel();
        } else if (s.nearbyFacility) {
          keysDown.clear(); // stop walking while the panel is open
          s.openFacility(s.nearbyFacility);
        }
      } else if (e.code === 'Escape' && s.openPanel) {
        s.closePanel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export default function App() {
  const phase = useGameStore((s) => s.phase);
  useEffect(() => installKeyboardTracking(), []);
  // Ask NASA DONKI for recent space weather once (falls back to the archive if it fails)
  useEffect(() => {
    void useSpaceWeatherStore.getState().load();
  }, []);
  useInteractionKeys();
  useSimulationClock();

  return (
    <div className="relative h-full w-full">
      <Canvas
        shadows
        dpr={[1, 1.75]}
        camera={{ fov: 55, near: 0.1, far: 1200, position: [0, 6, 12] }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
      >
        <Suspense fallback={null}>
          <World />
        </Suspense>
      </Canvas>

      {phase === 'welcome' && <WelcomeScreen />}
      {phase === 'missionSelect' && <MissionSelect />}
      {phase === 'briefing' && <Briefing />}
      {phase === 'result' && <ResultScreen />}
      {phase === 'playing' && (
        <>
          <HUD />
          <FacilityPanel />
        </>
      )}
    </div>
  );
}
