import { phaseSteps, type RitualState, type StepState } from '@/lib/ritualState';

const MARK: Record<StepState, string> = { todo: '', active: '', done: '✓', failed: '✕' };
const WORD: Record<StepState, string> = { todo: 'not started', active: 'in progress', done: 'done', failed: 'failed' };
const RING: Record<StepState, string> = {
  todo: 'border-edge-strong text-muted',
  active: 'border-ember text-ember',
  done: 'border-alive bg-alive text-ink',
  failed: 'border-danger bg-danger text-ink',
};

/** The four steps of a ritual. The state is written out in words for screen readers. */
export function PhaseTrack({ state }: { state: RitualState }) {
  const steps = phaseSteps(state);
  return (
    <ol aria-label="Ritual progress" className="grid grid-cols-4 gap-2">
      {steps.map((s, i) => (
        <li key={s.id} aria-current={s.state === 'active' ? 'step' : undefined} className="flex flex-col items-center gap-2 text-center">
          <span
            aria-hidden
            className={`flex h-9 w-9 items-center justify-center rounded-full border-2 text-sm font-bold ${RING[s.state]} ${s.state === 'active' ? 'necro-pulse' : ''}`}
          >
            {MARK[s.state] || i + 1}
          </span>
          <span className="text-sm text-text">
            {s.label}
            <span className="sr-only">: {WORD[s.state]}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
