'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { analyze, fetchSnapshot, KIND_LABEL, KIND_ORDER, parseRepoUrl, ScanError, toChecklist, type Finding, type Progress, type ScanResult } from '@/src/analyzer';
import { SAMPLES } from '@/src/samples';
import { FindingPanel } from './FindingPanel';
import { GraveyardMap } from './GraveyardMap';
import { RevivePanel } from './RevivePanel';
import { ScanScene } from './ScanScene';
import { CountUp } from './CountUp';
import { KindIcon } from './icons';

type Scan = { result: ScanResult; sources: ReadonlyMap<string, string> };
type State = { phase: 'idle' } | { phase: 'scanning'; progress: Progress } | { phase: 'done'; scan: Scan } | { phase: 'error'; message: string };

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
          Public repositories in JavaScript, TypeScript, Python, Ruby, Go, Rust, Java and more. The scan runs in your browser and nothing is uploaded to this site.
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

      {state.phase === 'scanning' ? (
        <ScanScene
          progress={state.progress}
          onCancel={() => {
            abort.current?.abort();
            setState({ phase: 'idle' });
          }}
        />
      ) : null}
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
  // A repository with no JavaScript or TypeScript has nothing to scan. Say that, instead of showing an empty map as if it were clean.
  if (result.stats.sourceFiles === 0 && result.stats.skippedFiles === 0 && result.stats.dependencies === 0) {
    return (
      <section aria-labelledby="results-title" className="space-y-5">
        <h2 id="results-title" ref={headingRef} tabIndex={-1} className="font-display text-2xl text-text outline-none [overflow-wrap:anywhere]">
          {result.repo}
        </h2>
        <div role="status" className="necro-pop rounded-2xl border-2 border-warn bg-surface p-5 text-text">
          <p className="font-display text-xl">Nothing to read here.</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Reap found no source files in a language it reads among the {result.stats.treeFiles} files of this repository, and no dependency file. It reads JavaScript, TypeScript, Python, Ruby, Go, Rust, Java, Kotlin, C, C++, C#, PHP, Swift and a few more languages, and the
            dependencies in <code className="font-mono text-text">package.json</code>, <code className="font-mono text-text">requirements.txt</code>, <code className="font-mono text-text">Cargo.lock</code>, <code className="font-mono text-text">go.mod</code>,{' '}
            <code className="font-mono text-text">Gemfile.lock</code>, <code className="font-mono text-text">composer.lock</code> and <code className="font-mono text-text">pom.xml</code>. This is not a sign that the repository is clean. Try another repository, or one of the samples above.
          </p>
        </div>
      </section>
    );
  }
  return (
    <section aria-labelledby="results-title" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="results-title" ref={headingRef} tabIndex={-1} className="font-display text-2xl text-text outline-none [overflow-wrap:anywhere]">
            {result.repo}
          </h2>
          <ul className="mt-3 flex flex-wrap gap-3">
            {counts.map((c) => (
              <li key={c.kind} className="necro-pop flex items-center gap-2 rounded-xl border border-edge bg-surface px-3 py-1.5" style={{ '--i': KIND_ORDER.indexOf(c.kind) } as React.CSSProperties}>
                <KindIcon kind={c.kind} className="h-7 w-6" />
                <span className="font-display text-2xl text-text">
                  <CountUp to={c.n} />
                </span>
                <span className="text-sm text-muted">{(c.n === 1 ? KIND_LABEL[c.kind].creature : KIND_LABEL[c.kind].plural).toLowerCase()}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-muted">
            Read {result.stats.sourceFiles} source files of {result.stats.treeFiles}
            {Object.keys(result.stats.languages).length > 0 ? ` (${Object.entries(result.stats.languages).sort(([, a], [, b]) => b - a).slice(0, 4).map(([name, n]) => `${name} ${n}`).join(', ')})` : ''}, checked {result.stats.dependencies} dependencies.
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
          {selected ? <FindingPanel key={selected.id} finding={selected} onClose={() => onSelect(null)} /> : <p className="rounded-2xl border-2 border-dashed border-edge p-5 text-sm text-muted">Pick a creature on the map to see where it is, why it was flagged and a command to deal with it.</p>}
        </div>
      </div>
      <RevivePanel sources={sources} />
      <p className="text-sm text-muted">Unused-file results are estimates. Files loaded by a computed name, by a tool the scanner does not know, or by other repositories can look unused when they are not.</p>
    </section>
  );
}
