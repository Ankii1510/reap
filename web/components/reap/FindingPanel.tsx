'use client';

import { useEffect, useRef, useState } from 'react';
import { KIND_LABEL, type Finding } from '@/src/analyzer';
import { KindIcon } from './icons';

function CopyableCommand({ command, note, label }: { command: string; note: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(command);
      setState('copied');
    } catch {
      setState('failed');
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 2500);
  }

  return (
    <div className="mt-4">
      <p className="text-sm font-semibold text-text">{label}</p>
      <div className="mt-2 flex items-stretch gap-2">
        <pre className="min-w-0 flex-1 whitespace-pre-wrap break-all rounded-lg border border-edge bg-bg p-3 font-mono text-sm text-alive">
          <code>{command}</code>
        </pre>
        <button type="button" onClick={() => void copy()} className="shrink-0 rounded-lg bg-ember px-4 py-2 text-sm font-semibold text-ink hover:brightness-110">
          {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy'}
        </button>
      </div>
      <p className="mt-2 text-sm text-muted">{note}</p>
      <p role="status" className="sr-only">
        {state === 'copied' ? 'Command copied to the clipboard.' : state === 'failed' ? 'The browser did not allow copying. Select the command and copy it by hand.' : ''}
      </p>
    </div>
  );
}

/** Details of the selected creature: where it is, why it was flagged, and a command to deal with it. */
export function FindingPanel({ finding, onClose }: { finding: Finding; onClose: () => void }) {
  const label = KIND_LABEL[finding.kind];
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [finding.id]);

  return (
    <aside aria-label="Details" className="necro-slide rounded-2xl border-2 border-edge-strong bg-surface p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <KindIcon kind={finding.kind} className="h-14 w-12 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm text-muted">{label.creature}</p>
            <h2 ref={heading} tabIndex={-1} className="font-display text-xl text-text [overflow-wrap:anywhere]">
              {finding.title}
            </h2>
          </div>
        </div>
        <button type="button" onClick={onClose} className="shrink-0 rounded-lg border-2 border-edge-strong px-3 py-1 text-sm font-semibold text-text hover:border-violet hover:text-violet">
          Close
        </button>
      </div>

      {finding.path ? (
        <p className="mt-4 text-sm">
          <span className="text-muted">Path: </span>
          <code className="font-mono text-text [overflow-wrap:anywhere]">
            {finding.path}
            {finding.line ? `:${finding.line}` : ''}
          </code>
        </p>
      ) : null}
      <p className="mt-3 text-sm leading-relaxed text-text">{finding.reason}</p>

      <CopyableCommand command={finding.command} note={finding.commandNote} label="Command" />
      {finding.altCommand ? <CopyableCommand command={finding.altCommand} note={finding.altCommandNote ?? ''} label="Another option" /> : null}
    </aside>
  );
}
