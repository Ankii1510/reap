import type { Phase, VerificationResult } from '@necromancer/shared';

const BADGE = {
  verified: { text: 'Verified', icon: '✓', cls: 'border-alive text-alive', note: 'No behavior change was found.' },
  unsafe: { text: 'Unsafe', icon: '✕', cls: 'border-danger text-danger', note: 'Behavior changed. Read the differences below.' },
  inconclusive: { text: 'Inconclusive', icon: '?', cls: 'border-warn text-warn', note: 'There was not enough to compare.' },
} as const;

const fmt = new Intl.NumberFormat('en-US');

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-bg p-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 font-display text-xl text-text">{value}</dd>
    </div>
  );
}

const Cell = ({ children }: { children: string }) => (
  <code className="block max-w-[22rem] overflow-hidden text-ellipsis whitespace-pre-wrap break-words font-mono text-xs">{children}</code>
);

/** Compares the revived package with the original, and shows the evidence behind the verdict. */
export function VerificationPanel({ result, phase, finished }: { result: VerificationResult | null; phase: Phase; finished: boolean }) {
  return (
    <section aria-labelledby="verify-title" className="rounded-2xl border border-edge bg-surface p-5">
      <h2 id="verify-title" className="font-display text-lg text-text">
        Verification
      </h2>
      <p className="mt-1 text-sm text-muted">The revived package is run next to the original with the same generated inputs, and the results are compared.</p>

      {result === null ? (
        <p className="mt-4 text-sm text-muted" aria-live="polite">
          {phase === 'verification'
            ? 'Comparing the revived package with the original…'
            : finished
              ? 'Verification did not run.'
              : 'Verification starts after the repair.'}
        </p>
      ) : (
        <div className="mt-4 space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <span className={`inline-flex items-center gap-2 rounded-full border-2 px-4 py-1.5 text-sm font-semibold ${BADGE[result.status].cls}`}>
              <span aria-hidden>{BADGE[result.status].icon}</span>
              {BADGE[result.status].text}
            </span>
            <span className="text-sm text-muted">{BADGE[result.status].note}</span>
          </div>

          <ul className="space-y-1 text-sm text-text">
            {result.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>

          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Calls checked" value={fmt.format(result.propertiesChecked)} />
            <Stat label="Same result" value={fmt.format(result.propertiesMatched)} />
            <Stat label="Differences" value={fmt.format(result.mismatchCount)} />
            <Stat label="Functions compared" value={fmt.format(result.functionsCompared)} />
          </dl>

          <p className="text-sm text-muted">
            Original ran on <strong className="text-text">{result.baseline}</strong>, revived code on{' '}
            <strong className="text-text">{result.revivedRuntime}</strong>. Seed <code className="font-mono text-text">{result.seed}</code> makes the inputs repeatable.
          </p>

          {(result.removedExports.length > 0 || result.changedKind.length > 0) && (
            <p className="text-sm text-danger">
              {result.removedExports.length > 0 && <>Removed exports: {result.removedExports.join(', ')}. </>}
              {result.changedKind.map((c) => `${c.name} changed from ${c.before} to ${c.after}. `)}
            </p>
          )}

          {result.mismatches.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <caption className="mb-2 text-left text-sm text-muted">
                  First {result.mismatches.length} of {result.mismatchCount} differences
                </caption>
                <thead>
                  <tr className="border-b border-edge text-muted">
                    <th scope="col" className="py-2 pr-3 font-medium">Function</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Input</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Original</th>
                    <th scope="col" className="py-2 font-medium">Revived</th>
                  </tr>
                </thead>
                <tbody>
                  {result.mismatches.map((m, i) => (
                    <tr key={i} className="border-b border-edge align-top">
                      <td className="py-2 pr-3"><Cell>{m.name}</Cell></td>
                      <td className="py-2 pr-3"><Cell>{m.input}</Cell></td>
                      <td className="py-2 pr-3"><Cell>{m.before}</Cell></td>
                      <td className="py-2"><Cell>{m.after}</Cell></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {result.functionsSkipped.length > 0 && (
            <details className="text-sm text-muted">
              <summary className="cursor-pointer text-text">Not checked ({result.functionsSkipped.length})</summary>
              <ul className="mt-2 space-y-1">
                {result.functionsSkipped.slice(0, 30).map((s) => (
                  <li key={s.name}><code className="font-mono text-text">{s.name}</code>: {s.reason}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
