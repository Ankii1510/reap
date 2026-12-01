'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { Ghost } from './art';

interface Failure {
  error?: string;
  retryAfterSec?: number;
}

/** Starts a ritual for a GitHub address or for the bundled sample, then opens the ritual page. */
export function StartForm() {
  const router = useRouter();
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<'url' | 'sample' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function start(body: { url: string } | { sample: string }, kind: 'url' | 'sample'): Promise<void> {
    setBusy(kind);
    setError(null);
    try {
      const res = await fetch('/api/rituals', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as Failure & { id?: string };
      if (res.status === 202 && typeof data.id === 'string') {
        router.push(`/ritual/${data.id}`);
        return;
      }
      const wait = data.retryAfterSec ? ` Try again in about ${Math.ceil(data.retryAfterSec / 60) || 1} min.` : '';
      setError(`${data.error ?? 'Something went wrong. Please try again.'}${res.status === 429 && !data.error?.includes('Try again') ? wait : ''}`);
    } catch {
      setError('The server could not be reached. Check your connection and try again.');
    }
    setBusy(null);
  }

  function onSubmit(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    const value = url.trim();
    if (!value) {
      setError('Paste the address of a GitHub repository first.');
      return;
    }
    void start({ url: value }, 'url');
  }

  const ring = 'w-full rounded-xl border-2 border-edge-strong bg-bg px-4 py-3 text-base text-text placeholder:text-muted focus:border-violet';

  return (
    <div className="w-full max-w-2xl">
      <form onSubmit={onSubmit} noValidate className="space-y-3">
        <label htmlFor={inputId} className="block text-sm font-medium text-text">
          GitHub repository
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            id={inputId}
            name="url"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://github.com/owner/repo"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-describedby={error ? `${hintId} ${errorId}` : hintId}
            aria-invalid={error ? true : undefined}
            className={ring}
          />
          <button
            type="submit"
            disabled={busy !== null}
            className="shrink-0 rounded-xl bg-ember px-6 py-3 font-semibold text-ink hover:brightness-110 disabled:cursor-wait disabled:opacity-70"
          >
            {busy === 'url' ? 'Opening the grave…' : 'Begin the ritual'}
          </button>
        </div>
        <p id={hintId} className="text-sm text-muted">
          Public npm packages with a real test script. One ritual takes a few minutes.
        </p>
        <p id={errorId} role="alert" className={error ? 'rounded-lg border border-danger bg-surface p-3 text-sm text-danger' : 'sr-only'}>
          {error}
        </p>
      </form>

      <div className="mt-5 flex flex-wrap items-center gap-3 text-sm text-muted">
        <span>No repository at hand?</span>
        <button
          type="button"
          onClick={() => void start({ sample: 'dead-lib' }, 'sample')}
          disabled={busy !== null}
          className="inline-flex items-center gap-2 rounded-xl border-2 border-edge-strong px-4 py-2 font-semibold text-text hover:border-violet hover:text-violet disabled:cursor-wait disabled:opacity-70"
        >
          <Ghost className="h-5 w-4" />
          {busy === 'sample' ? 'Preparing…' : 'Try the sample'}
        </button>
        <span>A real 2014-style library, about 30 seconds.</span>
      </div>
    </div>
  );
}
