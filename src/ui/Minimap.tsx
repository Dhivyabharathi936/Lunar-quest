import { useEffect, useRef } from 'react';
import { FACILITIES } from '../data/facilities';
import { playerState } from '../game/playerState';
import { useGameStore } from '../store/gameStore';

const SIZE = 168;
const WORLD_RADIUS_SHOWN = 42; // world units from map centre to edge

/** Top-down map (north = toward the Habitat). Reads player position every animation frame. */
export function Minimap() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    let raf = 0;

    const scale = SIZE / 2 / WORLD_RADIUS_SHOWN;
    const toMap = (x: number, z: number) => [SIZE / 2 + x * scale, SIZE / 2 + z * scale] as const;

    const draw = () => {
      const { visited, nearbyFacility } = useGameStore.getState();
      ctx.clearRect(0, 0, SIZE, SIZE);

      ctx.save();
      ctx.beginPath();
      ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 1, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = 'rgba(7,13,36,0.85)';
      ctx.fillRect(0, 0, SIZE, SIZE);

      // grid rings
      ctx.strokeStyle = 'rgba(56,225,255,0.12)';
      for (const r of [10, 20, 30, 40]) {
        ctx.beginPath();
        ctx.arc(SIZE / 2, SIZE / 2, r * scale, 0, Math.PI * 2);
        ctx.stroke();
      }

      // facilities
      for (const f of FACILITIES) {
        const [mx, my] = toMap(f.x, f.z);
        ctx.beginPath();
        ctx.arc(mx, my, f.id === nearbyFacility ? 9 : 7, 0, Math.PI * 2);
        ctx.fillStyle = f.color;
        ctx.globalAlpha = visited.includes(f.id) ? 1 : 0.55;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.font = '9px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(f.icon, mx, my + 0.5);
      }

      // player arrow, clamped to the map edge if far away
      let [px, py] = toMap(playerState.x, playerState.z);
      const dx = px - SIZE / 2;
      const dy = py - SIZE / 2;
      const d = Math.hypot(dx, dy);
      const maxD = SIZE / 2 - 8;
      if (d > maxD) {
        px = SIZE / 2 + (dx / d) * maxD;
        py = SIZE / 2 + (dy / d) * maxD;
      }
      ctx.save();
      ctx.translate(px, py);
      // heading 0 faces +z (down on the map)
      ctx.rotate(-playerState.heading + Math.PI);
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(5.5, 6);
      ctx.lineTo(0, 3);
      ctx.lineTo(-5.5, 6);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#38e1ff';
      ctx.shadowBlur = 8;
      ctx.fill();
      ctx.restore();
      ctx.restore();

      ctx.strokeStyle = 'rgba(56,225,255,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2 - 1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={canvasRef} style={{ width: SIZE, height: SIZE }} aria-label="Base map" />;
}
