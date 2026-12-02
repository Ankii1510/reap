'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { revive, summarizeRevive } from '@/src/analyzer/revive';
import { Pumpkin } from '../art';

const APPLY = 'git apply reap-revive.patch';

/** Fixes Node.js APIs that newer Node versions removed, with the same rules as the Reap worker, and offers the result as a patch. */
export function RevivePanel({ sources }: { sources: ReadonlyMap<string, string> }) {
  const result = useMemo(() => revive(sources), [sources]);
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('copied');
    } catch {
      setCopied('failed');
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied('idle'), 2500);
  }

  function download(): void {
    const url = URL.createObjectURL(new Blob([result.patch], { type: 'text/x-diff;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'reap-revive.patch';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const found = result.files.length > 0;
  if (result.scanned === 0 && result.skipped.length === 0) {
    return (
      <section aria-labelledby="revive-title" className="necro-pop rounded-3xl border-2 border-edge bg-surface p-5 sm:p-6">
        <h2 id="revive-title" className="font-display text-xl text-text">
          Revive
        </h2>
        <p className="mt-2 text-sm text-muted">Revive fixes Node.js APIs that newer versions removed, so it reads JavaScript and TypeScript. This repository has none.</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="revive-title" className="necro-pop rounded-3xl border-2 border-edge bg-surface p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <span className="relative shrink-0" aria-hidden>
          <Pumpkin className="necro-glow h-8 w-8" />
          {[0, 1, 2].map((i) => (
            <span key={i} className="necro-wisp pointer-events-none absolute left-1/2 top-0 h-2 w-2 rounded-full bg-warn" style={{ marginLeft: `${(i - 1) * 9}px`, animationDelay: `${i * 1.1}s` }} />
          ))}
        </span>
        <div>
          <h2 id="revive-title" className="font-display text-xl text-text">
            Revive
          </h2>
          <p className="text-sm text-muted">Fixes Node.js APIs that newer versions removed or deprecated.</p>
        </div>
      </div>

      <p className="mt-4 text-text">{summarizeRevive(result)}</p>
      {result.skipped.length > 0 ? (
        <p className="mt-1 text-sm text-muted">
          Left alone: {result.skipped.map((s) => `${s.path} (${s.reason})`).join(', ')}.
        </p>
      ) : null}

      {found ? (
        <>
          <ul className="mt-4 space-y-1 text-sm">
            {result.files.map((f) => (
              <li key={f.path} className="[overflow-wrap:anywhere]">
                <code className="font-mono text-text">{f.path}</code>
                <span className="text-muted"> {Object.entries(f.changes).map(([k, n]) => `${k} x${n}`).join(', ')}</span>
              </li>
            ))}
          </ul>

          <pre tabIndex={0} aria-label="Patch" className="mt-4 max-h-96 overflow-auto rounded-lg border border-edge bg-bg p-3 font-mono text-xs leading-relaxed text-text">
            {result.patch.split('\n').map((line, i) => (
              <span key={i} className={line.startsWith('+') && !line.startsWith('+++') ? 'text-alive' : line.startsWith('-') && !line.startsWith('---') ? 'text-danger' : line.startsWith('@@') ? 'text-violet' : undefined}>
                {line}
                {'\n'}
              </span>
            ))}
          </pre>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button type="button" onClick={() => void copy(result.patch)} className="rounded-xl bg-ember px-5 py-2.5 font-semibold text-ink hover:brightness-110">
              {copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Copy failed' : 'Copy patch'}
            </button>
            <button type="button" onClick={download} className="rounded-xl border-2 border-edge-strong px-5 py-2.5 font-semibold text-text hover:border-violet hover:text-violet">
              Download .patch
            </button>
            <code className="rounded-lg border border-edge bg-bg px-3 py-2 font-mono text-sm text-alive">{APPLY}</code>
          </div>
          <p role="status" className="sr-only">
            {copied === 'copied' ? 'Patch copied to the clipboard.' : copied === 'failed' ? 'The browser did not allow copying. Use the download button instead.' : ''}
          </p>
        </>
      ) : null}

      <p className="mt-4 rounded-lg border border-edge bg-surface2 p-3 text-sm leading-relaxed text-text">
        <strong>Rule-based patch, not executed.</strong> The rules rewrite code by parsing it, and test files are never touched. This page does not run the repository, so it cannot show that behavior is unchanged. To check that, run
        the reap-verify skill on your own machine: it runs the tests and compares the old and new code on the same inputs.
      </p>
    </section>
  );
}
