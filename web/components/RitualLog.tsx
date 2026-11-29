'use client';

import { useEffect, useRef } from 'react';
import type { LogLine } from '@/lib/ritualState';

const TONE = { info: 'text-text', warn: 'text-warn', error: 'text-danger' } as const;
const WORD = { info: '', warn: 'Warning: ', error: 'Error: ' } as const;

/** Live log. It follows the newest line unless the visitor has scrolled up to read. */
export function RitualLog({ logs, trimmed }: { logs: LogLine[]; trimmed: number }) {
  const box = useRef<HTMLOListElement>(null);
  const following = useRef(true);

  useEffect(() => {
    const el = box.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  }, [logs.length]);

  return (
    <section aria-labelledby="log-title" className="flex flex-col rounded-2xl border border-edge bg-surface p-4">
      <h2 id="log-title" className="mb-3 font-display text-lg text-text">
        Ritual log
      </h2>
      {trimmed > 0 && <p className="mb-2 text-xs text-muted">The first {trimmed} lines were removed to keep the page light.</p>}
      <ol
        ref={box}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        tabIndex={0}
        aria-label="Steps of the ritual, newest last"
        onScroll={(e) => {
          const el = e.currentTarget;
          following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
        className="max-h-[34rem] min-h-40 flex-1 space-y-1 overflow-y-auto rounded-lg bg-bg p-3 font-mono text-[0.8rem] leading-relaxed"
      >
        {logs.length === 0 && <li className="text-muted">Waiting for the first word from the worker…</li>}
        {logs.map((l) => (
          <li key={l.id} className={`break-words ${TONE[l.level]}`}>
            <span className="sr-only">{WORD[l.level]}</span>
            {l.level !== 'info' && <span aria-hidden>{l.level === 'warn' ? '! ' : '✕ '}</span>}
            {l.message}
          </li>
        ))}
      </ol>
    </section>
  );
}
