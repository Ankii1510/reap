'use client';

import { useEffect, useRef, useState } from 'react';

/** A block of text or code with a Copy button. */
export function CopyBlock({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 2500);
  }

  return (
    <div className="mt-2 flex items-stretch gap-2">
      <pre tabIndex={0} aria-label={label} className="min-w-0 flex-1 overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-edge bg-bg p-3 font-mono text-sm text-alive">
        <code>{text}</code>
      </pre>
      <button type="button" onClick={() => void copy()} className="shrink-0 self-start rounded-lg bg-ember px-4 py-2 text-sm font-semibold text-ink hover:brightness-110">
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy'}
      </button>
      <span role="status" className="sr-only">
        {state === 'copied' ? `${label} copied.` : state === 'failed' ? 'The browser did not allow copying. Select the text and copy it by hand.' : ''}
      </span>
    </div>
  );
}
