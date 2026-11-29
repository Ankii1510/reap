'use client';

import Link from 'next/link';
import { repoLabel, repoShort, vesselMode, type RitualState } from '@/lib/ritualState';
import { PhaseTrack } from './PhaseTrack';
import { ReportSection } from './ReportSection';
import { RitualLog } from './RitualLog';
import { ScoreRing } from './ScoreRing';
import { VerificationPanel } from './VerificationPanel';
import { Vessel } from './Vessel';
import { useRitual } from './useRitual';

/** One sentence that says what the picture shows. */
export function vesselSentence(s: RitualState): string {
  if (s.status === 'failed') return s.error ?? 'The ritual failed.';
  if (s.status === 'connecting') return 'Connecting to the worker…';
  if (s.status === 'done') {
    const alive = vesselMode(s) === 'alive';
    if (!alive) return 'The ritual finished, but the tests still do not all pass.';
    if (s.verification?.status === 'unsafe') return 'The library lives again, but its behavior changed. See the verification below.';
    if (s.verification?.status === 'inconclusive') return 'The library lives again. The behavior check could not decide.';
    return 'The library lives again.';
  }
  if (s.phase === 'autopsy' || s.phase === 'queued') return 'Examining the remains…';
  return 'The ritual is under way.';
}

export function RitualView({ id }: { id: string }) {
  const { state, url } = useRitual(id);
  const name = url ? repoLabel(url) : 'Loading…';
  const failed = state.status === 'failed';

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8">
      <header>
        <p className="text-sm tracking-wide text-ember">RITUAL</p>
        <h1 className="mt-1 break-words font-display text-3xl text-text sm:text-4xl">{name}</h1>
      </header>

      <PhaseTrack state={state} />

      <div className="grid gap-6 lg:grid-cols-[21rem_1fr]">
        <section aria-label="Vitality" className="space-y-5 rounded-2xl border border-edge bg-surface p-5">
          <Vessel mode={vesselMode(state)} name={url ? repoShort(url) : 'unknown'} />
          <p aria-live="polite" className={`text-center text-sm ${failed ? 'text-danger' : 'text-text'}`}>
            {vesselSentence(state)}
          </p>
          <ScoreRing before={state.before?.total ?? null} after={state.after?.total ?? null} />
          {state.iteration && (
            <p className="text-center text-sm text-muted">
              Latest repair attempt {state.iteration.n}: {state.iteration.passed} tests pass, {state.iteration.failed} fail.
            </p>
          )}
        </section>
        <RitualLog logs={state.logs} trimmed={state.trimmedLogs} />
      </div>

      {failed && (
        <div role="alert" className="rounded-2xl border-2 border-danger bg-surface p-5">
          <h2 className="font-display text-lg text-danger">The ritual stopped</h2>
          <p className="mt-2 text-text">{state.error}</p>
          <Link href="/" className="mt-4 inline-block rounded-xl bg-ember px-5 py-2.5 font-semibold text-ink hover:brightness-110">
            Try another repository
          </Link>
        </div>
      )}

      {!failed && <VerificationPanel result={state.verification} phase={state.phase} finished={state.status === 'done'} />}

      {state.status === 'done' && state.reportMarkdown && <ReportSection id={id} markdown={state.reportMarkdown} />}

      {state.status === 'done' && (
        <p className="text-center">
          <Link href="/" className="text-violet underline underline-offset-4">
            Start another ritual
          </Link>
        </p>
      )}
    </div>
  );
}
