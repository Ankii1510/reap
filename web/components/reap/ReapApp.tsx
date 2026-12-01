'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { analyze, fetchSnapshot, KIND_LABEL, KIND_ORDER, parseRepoUrl, ScanError, toChecklist, type Finding, type Progress, type ScanResult } from '@/src/analyzer';
import { SAMPLES } from '@/src/samples';
import { FindingPanel } from './FindingPanel';
import { GraveyardMap } from './GraveyardMap';
import { RevivePanel } from './RevivePanel';

type Scan = { result: ScanResult; sources: ReadonlyMap<string, string> };
type State = { phase: 'idle' } | { phase: 'scanning'; progress: Progress } | { phase: 'done'; scan: Scan } | { phase: 'error'; message: string };

function describe(p: Progress): string {
  return p.total ? `${p.step} (${p.done ?? 0} of ${p.total})` : p.step;
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ReapApp() {
  const inputId = useId();
  const hintId = useId();
  const tokenId = useId();
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [state, setState] = useState<State>({ phase: 'idle' });
  const [selected, setSelected] = useState<Finding | null>(null);
  const abort = useRef<AbortController | null>(null);
  const resultsRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (state.phase === 'done') resultsRef.current?.focus();
  }, [state.phase]);

  async function run(job: (signal: AbortSignal, onProgress: (p: Progress) => void) => Promise<Scan>): Promise<void> {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setSelected(null);
    setState({ phase: 'scanning', progress: { step: 'Starting' } });
    try {
      const scan = await job(controller.signal, (progress) => {
        if (!controller.signal.aborted) setState({ phase: 'scanning', progress });
      });
      if (!controller.signal.aborted) setState({ phase: 'done', scan });
    } catch (e) {
      if (controller.signal.aborted) return;
      setState({ phase: 'error', message: e instanceof ScanError ? e.message : 'The scan failed. Please try again.' });
    }
  }

  function scanUrl(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    const ref = parseRepoUrl(url);
    if (!ref) {
      setState({ phase: 'error', message: 'Paste the address of a public GitHub repository, such as https://github.com/owner/repo.' });
      return;
    }
    void run(async (signal, onProgress) => {
      const snapshot = await fetchSnapshot(ref, { fetch: (i, init) => fetch(i, init), token: token.trim() || undefined, signal, onProgress });
      const result = await analyze(snapshot, { fetch: (i, init) => fetch(i, init), signal, onProgress, maxDateLookups: token.trim() ? 60 : 15 });
      return { result, sources: snapshot.sources };
    });
  }

  function scanSample(id: string): void {
    const sample = SAMPLES.find((s) => s.id === id);
    if (!sample) return;
    void run(async (signal, onProgress) => {
      const snapshot = sample.snapshot();
      const result = await analyze(snapshot, { fetch: (i, init) => fetch(i, init), signal, onProgress });
      return { result, sources: snapshot.sources };
    });
  }

  const busy = state.phase === 'scanning';
  const ring = 'w-full rounded-xl border-2 border-edge-strong bg-bg px-4 py-3 text-base text-text placeholder:text-muted focus:border-violet';

  return (
    <div className="space-y-8">
      <form onSubmit={scanUrl} noValidate className="mx-auto w-full max-w-2xl space-y-3">
        <label htmlFor={inputId} className="block text-sm font-medium text-text">
          Public GitHub repository
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <input id={inputId} type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://github.com/owner/repo" value={url} onChange={(e) => setUrl(e.target.value)} aria-describedby={hintId} className={ring} />
          <button type="submit" disabled={busy} className="shrink-0 rounded-xl bg-ember px-6 py-3 font-semibold text-ink hover:brightness-110 disabled:cursor-wait disabled:opacity-70">
            {busy ? 'Digging…' : 'Reap the graveyard'}
          </button>
        </div>
        <p id={hintId} className="text-sm text-muted">
          JavaScript and TypeScript repositories. The scan runs in your browser and nothing is uploaded to this site.
        </p>
        <details className="text-sm text-muted">
          <summary className="cursor-pointer text-text">Options</summary>
          <label htmlFor={tokenId} className="mt-3 block font-medium text-text">
            GitHub token (optional)
          </label>
          <input id={tokenId} type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} className={`${ring} mt-1`} />
          <p className="mt-1">Without a token GitHub allows 60 requests an hour per connection. A token raises that and is sent only to api.github.com. It is kept in memory and never saved.</p>
        </details>
        <div className="flex flex-wrap items-center gap-3 pt-1 text-sm text-muted">
          <span>Or try a sample:</span>
          {SAMPLES.map((s) => (
            <button
              key={s.id}
              type="button"
              disabled={busy}
              onClick={() => scanSample(s.id)}
              title={s.blurb}
              className="rounded-xl border-2 border-edge-strong px-3 py-1.5 font-semibold text-text hover:border-violet hover:text-violet disabled:cursor-wait disabled:opacity-70"
            >
              {s.name.replace('sample/', '')}
            </button>
          ))}
        </div>
      </form>

      <div aria-live="polite" role="status" className="text-center text-sm text-muted">
        {state.phase === 'scanning' ? (
          <p>
            {describe(state.progress)}…{' '}
            <button type="button" onClick={() => {
                abort.current?.abort();
                setState({ phase: 'idle' });
              }} className="font-semibold text-violet underline">
              Cancel
            </button>
          </p>
        ) : null}
      </div>
      {state.phase === 'error' ? (
        <p role="alert" className="mx-auto max-w-2xl rounded-lg border border-danger bg-surface p-3 text-sm text-danger">
          {state.message}
        </p>
      ) : null}

      {state.phase === 'done' ? <Results result={state.scan.result} sources={state.scan.sources} selected={selected} onSelect={setSelected} headingRef={resultsRef} /> : null}
    </div>
  );
}

function Results({ result, sources, selected, onSelect, headingRef }: { result: ScanResult; sources: ReadonlyMap<string, string>; selected: Finding | null; onSelect: (f: Finding | null) => void; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  const counts = KIND_ORDER.map((k) => ({ kind: k, n: result.findings.filter((f) => f.kind === k).length }));
  return (
    <section aria-labelledby="results-title" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="results-title" ref={headingRef} tabIndex={-1} className="font-display text-2xl text-text [overflow-wrap:anywhere]">
            {result.repo}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {counts.map((c) => `${c.n} ${(c.n === 1 ? KIND_LABEL[c.kind].creature : KIND_LABEL[c.kind].plural).toLowerCase()}`).join(' · ')}. Read {result.stats.sourceFiles} source files of {result.stats.treeFiles}, checked {result.stats.dependencies} dependencies.
          </p>
        </div>
        <button type="button" onClick={() => download('reap-checklist.md', toChecklist(result))} className="rounded-xl bg-ember px-5 py-2.5 font-semibold text-ink hover:brightness-110">
          Export Markdown checklist
        </button>
      </div>

      {result.notes.length > 0 ? (
        <ul className="space-y-2 rounded-xl border border-edge bg-surface p-4 text-sm text-text">
          {result.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
      {result.findings.length === 0 ? <p className="rounded-xl border border-edge bg-surface p-4 text-text">The graveyard is empty. Nothing was found.</p> : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
        <GraveyardMap findings={result.findings} selectedId={selected?.id ?? null} onSelect={onSelect} />
        <div className="lg:sticky lg:top-4">
          {selected ? <FindingPanel finding={selected} onClose={() => onSelect(null)} /> : <p className="rounded-2xl border-2 border-dashed border-edge p-5 text-sm text-muted">Pick a creature on the map to see where it is, why it was flagged and a command to deal with it.</p>}
        </div>
      </div>
      <RevivePanel sources={sources} />
      <p className="text-sm text-muted">Unused-file results are estimates. Files loaded by a computed name, by a tool the scanner does not know, or by other repositories can look unused when they are not.</p>
    </section>
  );
}
