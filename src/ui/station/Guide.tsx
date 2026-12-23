import type { ReactNode } from 'react';

type Mood = 'happy' | 'worried' | 'thinking';

/** ASTRA, the friendly robot Mission Guide (drawn with SVG, so no image files are needed). */
export function AstraAvatar({ mood = 'happy', size = 64 }: { mood?: Mood; size?: number }) {
  const mouth = mood === 'happy' ? 'M22 40 Q32 47 42 40' : mood === 'worried' ? 'M23 44 Q32 38 41 44' : 'M24 42 H40';
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className="animate-bob shrink-0" aria-hidden>
      <line x1={32} y1={4} x2={32} y2={12} stroke="#9fdcff" strokeWidth={2.5} />
      <circle cx={32} cy={4} r={3.5} fill={mood === 'worried' ? '#fbbf24' : '#38e1ff'} className="lq-blink-slow" />
      <rect x={8} y={12} width={48} height={42} rx={14} fill="#e6f4ff" stroke="#38e1ff" strokeWidth={2.5} />
      <rect x={14} y={18} width={36} height={30} rx={10} fill="#0b1440" />
      <g className="lq-eyes">
        <ellipse cx={24} cy={31} rx={4} ry={mood === 'thinking' ? 2.5 : 4.5} fill="#38e1ff" />
        <ellipse cx={40} cy={31} rx={4} ry={mood === 'thinking' ? 2.5 : 4.5} fill="#38e1ff" />
      </g>
      <path d={mouth} stroke="#38e1ff" strokeWidth={2.5} fill="none" strokeLinecap="round" />
      <circle cx={6} cy={34} r={4} fill="#9fdcff" />
      <circle cx={58} cy={34} r={4} fill="#9fdcff" />
    </svg>
  );
}

/** ASTRA with a speech bubble. */
export function GuideSays({ mood, children, testId = 'guide-says' }: { mood?: Mood; children: ReactNode; testId?: string }) {
  return (
    <div className="flex items-start gap-2">
      <AstraAvatar mood={mood} size={56} />
      <div className="animate-pop relative min-w-0 flex-1 rounded-2xl rounded-tl-sm border-2 border-cyan-300/50 bg-white px-3 py-2 text-[15px] font-bold leading-snug text-space-950 shadow-glow" data-testid={testId}>
        <div className="mb-0.5 text-[10px] font-extrabold uppercase tracking-wider text-sky-600">ASTRA · Mission Guide</div>
        {children}
      </div>
    </div>
  );
}
