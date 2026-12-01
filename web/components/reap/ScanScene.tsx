import type { Progress } from '@/src/analyzer';

/** What the visitor sees while a scan runs: a lantern ghost sweeps a graveyard where tombstones pop up, above a progress bar. */
export function ScanScene({ progress, onCancel }: { progress: Progress; onCancel: () => void }) {
  const known = progress.total ? Math.min(100, Math.round(((progress.done ?? 0) / progress.total) * 100)) : null;
  const label = progress.total ? `${progress.step} (${progress.done ?? 0} of ${progress.total})` : progress.step;
  return (
    <div className="mx-auto w-full max-w-2xl overflow-hidden rounded-3xl border-2 border-edge bg-linear-to-b from-surface2 to-bg p-5 text-center">
      <p role="status" className="sr-only">
        {progress.step}
      </p>
      <div className="relative h-32 overflow-hidden" aria-hidden>
        <svg viewBox="0 0 640 128" className="h-full w-full" preserveAspectRatio="xMidYMax meet" focusable="false">
          <circle cx="590" cy="30" r="16" fill="#f6eefc" fillOpacity="0.85" className="necro-pulse" />
          {[90, 190, 290, 390, 490].map((x, i) => (
            <g key={x} className="necro-tomb" style={{ animationDelay: `${i * -0.7}s` }}>
              <path d={`M${x - 14} 112V84c0-9 6-15 14-15s14 6 14 15v28z`} fill="#2a1a3d" stroke="#cfb0ff" strokeWidth="2" />
              <path d={`M${x} 80v14M${x - 6} 86h12`} stroke="#cfb0ff" strokeWidth="2" strokeLinecap="round" />
            </g>
          ))}
          <path d="M0 112h640" stroke="#4b2f6b" strokeWidth="3" />
        </svg>
        <div className="necro-sweep absolute top-3">
          <div className="necro-ghost inline-block">
            <svg viewBox="0 0 48 60" className="h-14 w-11" focusable="false">
              <path d="M8 52V24C8 13 15 5 24 5s16 8 16 19v28l-5.3-5-5.4 5-5.3-5-5.3 5-5.4-5z" fill="#f6eefc" fillOpacity="0.92" />
              <circle cx="18" cy="24" r="3" fill="#0d0714" />
              <circle cx="30" cy="24" r="3" fill="#0d0714" />
              <circle cx="40" cy="44" r="6" fill="#ffd447" className="necro-glow" />
            </svg>
          </div>
        </div>
      </div>

      <div
        role="progressbar"
        aria-label="Scan progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={known ?? undefined}
        aria-valuetext={label}
        className="relative mt-3 h-2.5 overflow-hidden rounded-full bg-bg"
      >
        <div className="h-full rounded-full bg-ember transition-[width] duration-500" style={{ width: `${known ?? 100}%`, opacity: known === null ? 0.5 : 1 }} />
        <div className="necro-shimmer absolute inset-0" />
      </div>
      <p className="mt-3 text-sm text-text">
        {label}…{' '}
        <button type="button" onClick={onCancel} className="font-semibold text-violet underline">
          Cancel
        </button>
      </p>
    </div>
  );
}
