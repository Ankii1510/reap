import { HEALTHY_AT } from '@/lib/ritualState';

const R = 52;
const C = 2 * Math.PI * R;

export const scoreTone = (n: number): 'danger' | 'warn' | 'alive' => (n >= HEALTHY_AT ? 'alive' : n >= 40 ? 'warn' : 'danger');

const STROKE = { danger: 'var(--color-danger)', warn: 'var(--color-warn)', alive: 'var(--color-alive)' } as const;
const TEXT = { danger: 'text-danger', warn: 'text-warn', alive: 'text-alive' } as const;

/** Vitality as a ring from 0 to 100, with a notch at the alive score. Shows the change since the autopsy. */
export function ScoreRing({ before, after }: { before: number | null; after: number | null }) {
  const value = after ?? before;
  const shown = value === null ? 0 : Math.max(0, Math.min(100, value));
  const tone = scoreTone(shown);
  const label =
    value === null
      ? 'Vitality score not measured yet.'
      : after !== null && before !== null
        ? `Vitality score ${after} out of 100, was ${before} before the ritual.`
        : `Vitality score ${value} out of 100.`;

  return (
    <figure className="flex flex-col items-center gap-2">
      <svg viewBox="0 0 120 120" role="img" aria-label={label} className="h-40 w-40">
        <circle cx="60" cy="60" r={R} fill="none" stroke="var(--color-surface2)" strokeWidth="10" />
        {value !== null && (
          <circle
            cx="60"
            cy="60"
            r={R}
            fill="none"
            stroke={STROKE[tone]}
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={`${(shown / 100) * C} ${C}`}
            transform="rotate(-90 60 60)"
            style={{ transition: 'stroke-dasharray 0.8s ease' }}
          />
        )}
        <text x="60" y="64" textAnchor="middle" fontSize="30" fontFamily="var(--font-display)" fill="var(--color-text)">
          {value === null ? '–' : shown}
        </text>
        <text x="60" y="82" textAnchor="middle" fontSize="9" letterSpacing="1" fill="var(--color-muted)">
          VITALITY
        </text>
      </svg>
      <figcaption className="text-center text-sm text-muted">
        {before !== null && after !== null ? (
          <>
            <span>{before}</span> <span aria-hidden>→</span> <span className="sr-only">became</span>
            <span className={`font-semibold ${TEXT[tone]}`}>{after}</span>
          </>
        ) : before !== null ? (
          <>Before the ritual: {before}</>
        ) : (
          <>Waiting for the autopsy</>
        )}
        <br />
        <span className="text-xs">Tests, vulnerabilities, outdated packages, Node 24 and freshness.</span>
      </figcaption>
    </figure>
  );
}
