import type { VesselMode } from '@/lib/ritualState';
import { Pumpkin } from './art';

const MAX_NAME = 16;

const SUMMARY: Record<VesselMode, string> = {
  dead: 'is dead',
  reviving: 'is being revived',
  alive: 'is alive again',
  failed: 'could not be revived',
};

export const shortName = (name: string): string => (name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1)}…` : name);

/**
 * The gravestone of the library. While the repair runs, cracks glow. When a finished ritual reaches the
 * alive score, the stone fades and a living card rises in its place. The words under it say the same
 * thing, so the picture is never the only signal.
 */
export function Vessel({ mode, name }: { mode: VesselMode; name: string }) {
  const alive = mode === 'alive';
  const reviving = mode === 'reviving';
  const failed = mode === 'failed';
  const crack = failed ? 'var(--color-danger)' : reviving ? 'var(--color-ember)' : 'var(--color-edge-strong)';

  return (
    <div role="img" aria-label={`Gravestone of ${name}. The library ${SUMMARY[mode]}.`} className="relative mx-auto aspect-[4/5] w-full max-w-[17rem]">
      {/* Fog behind the stone */}
      <div aria-hidden className="necro-fog absolute inset-x-0 bottom-2 h-16 rounded-full bg-violet/10 blur-2xl" />

      {/* Wisps of light that rise while the library is being revived */}
      {reviving && (
        <div aria-hidden className="absolute inset-x-0 bottom-16 top-0">
          {[22, 46, 70].map((left, i) => (
            <span
              key={left}
              className="necro-wisp absolute bottom-0 h-3 w-3 rounded-full bg-ember blur-[1px]"
              style={{ left: `${left}%`, animationDelay: `${i * 1.1}s` }}
            />
          ))}
        </div>
      )}

      {/* Gravestone */}
      <svg
        viewBox="0 0 240 300"
        aria-hidden
        className={`absolute inset-0 h-full w-full transition-all duration-700 ${alive ? 'translate-y-4 scale-95 opacity-0' : 'opacity-100'}`}
      >
        {reviving && <circle cx="120" cy="170" r="78" fill="var(--color-ember)" opacity="0.14" className="necro-pulse" />}
        <path d="M30 284 V118 a90 90 0 0 1 180 0 V284 Z" fill="var(--color-surface2)" stroke="var(--color-edge-strong)" strokeWidth="3" />
        <rect x="14" y="284" width="212" height="12" rx="3" fill="var(--color-surface)" stroke="var(--color-edge)" strokeWidth="2" />
        {/* Cross */}
        <path d="M120 52 V104 M98 70 H142" stroke="var(--color-muted)" strokeWidth="6" strokeLinecap="round" fill="none" />
        {/* Cracks, kept to the edges so the words stay readable */}
        <path
          d="M176 130 L164 158 L180 182 L166 212 L174 262"
          stroke={crack}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
          className={reviving ? 'necro-crack' : ''}
        />
        <path d="M60 190 L76 208 L68 238" stroke={crack} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={reviving || failed ? 1 : 0.6} />
        {/* Plates under the words */}
        <rect x="62" y="136" width="116" height="22" rx="4" fill="var(--color-surface2)" />
        <text x="120" y="152" textAnchor="middle" fill="var(--color-muted)" fontSize="11" letterSpacing="3" fontFamily="var(--font-display)">
          HERE LIES
        </text>
        <rect x="52" y="226" width="136" height="30" rx="4" fill="var(--color-surface2)" />
        <text x="120" y="246" textAnchor="middle" fill="var(--color-text)" fontSize="15" fontFamily="var(--font-display)">
          {shortName(name)}
        </text>
      </svg>

      {/* Living card */}
      <div
        aria-hidden
        className={`absolute inset-x-2 top-10 bottom-6 flex flex-col items-center justify-center gap-3 rounded-3xl border-2 border-alive bg-surface p-4 text-center shadow-[0_0_60px_-10px_var(--color-alive)] ${
          alive ? 'necro-rise' : 'pointer-events-none opacity-0'
        }`}
      >
        <Pumpkin lit className="necro-glow h-20 w-20" />
        <p className="font-display text-xl text-text">{shortName(name)}</p>
        <p className="text-sm tracking-wide text-alive">ALIVE AGAIN</p>
      </div>
    </div>
  );
}
