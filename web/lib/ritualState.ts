import type { Phase, RitualEvent, VerificationResult, VitalityScore } from '@necromancer/shared';

/** Score from which the vitality ring turns green. It is a reading of the score, not the test for "alive". */
export const HEALTHY_AT = 70;
export const MAX_LOG_LINES = 500;

export interface LogLine {
  id: number;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface RitualState {
  /** Index of the newest event applied. Replays after a reconnect are ignored up to this point. */
  lastIndex: number;
  status: 'connecting' | 'running' | 'done' | 'failed';
  phase: Phase;
  before: VitalityScore | null;
  after: VitalityScore | null;
  logs: LogLine[];
  /** Log lines removed from the front of the list because it grew past the cap. */
  trimmedLogs: number;
  iteration: { n: number; passed: number; failed: number } | null;
  verification: VerificationResult | null;
  reportMarkdown: string | null;
  safe: boolean | null;
  /** Measured by the worker: dependencies install and every test passes. */
  revived: boolean | null;
  error: string | null;
}

export type RitualAction =
  | { type: 'event'; index: number; event: RitualEvent }
  | { type: 'connection-lost' }
  /** The worker no longer knows this ritual. Finished rituals are kept for one hour. */
  | { type: 'gone' };

export const initialState: RitualState = {
  lastIndex: -1,
  status: 'connecting',
  phase: 'queued',
  before: null,
  after: null,
  logs: [],
  trimmedLogs: 0,
  iteration: null,
  verification: null,
  reportMarkdown: null,
  safe: null,
  revived: null,
  error: null,
};

const FINISHED = (s: RitualState): boolean => s.status === 'done' || s.status === 'failed';

export function ritualReducer(state: RitualState, action: RitualAction): RitualState {
  if (action.type === 'gone') {
    if (FINISHED(state)) return state;
    return { ...state, status: 'failed', phase: 'failed', error: 'This ritual no longer exists. Rituals are kept for one hour after they finish.' };
  }
  if (action.type === 'connection-lost') {
    if (FINISHED(state)) return state;
    return { ...state, status: 'failed', error: 'The connection to the worker was lost. Reload the page to pick up where the ritual is.' };
  }
  if (action.index <= state.lastIndex || FINISHED(state)) return state;

  const e = action.event;
  const next: RitualState = { ...state, lastIndex: action.index, status: 'running' };
  switch (e.type) {
    case 'phase':
      return { ...next, phase: e.phase };
    case 'log': {
      const logs = [...state.logs, { id: action.index, level: e.level, message: e.message }];
      const over = Math.max(0, logs.length - MAX_LOG_LINES);
      return { ...next, logs: over > 0 ? logs.slice(over) : logs, trimmedLogs: state.trimmedLogs + over };
    }
    case 'score':
      return e.when === 'before' ? { ...next, before: e.value } : { ...next, after: e.value };
    case 'iteration':
      return { ...next, iteration: { n: e.n, passed: e.testsPassed, failed: e.testsFailed } };
    case 'verification':
      return { ...next, verification: e.result };
    case 'done':
      return { ...next, status: 'done', phase: 'done', reportMarkdown: e.reportMarkdown, safe: e.safe, revived: e.revived };
    case 'error':
      return { ...next, status: 'failed', phase: 'failed', error: e.message };
  }
}

export type VesselMode = 'dead' | 'reviving' | 'alive' | 'failed';

/** What the tombstone shows. It rises only when a finished ritual leaves every test passing. */
export function vesselMode(s: RitualState): VesselMode {
  if (s.status === 'failed') return 'failed';
  if (s.status === 'done') return s.revived === true ? 'alive' : 'dead';
  return s.phase === 'ritual' || s.phase === 'verification' || s.phase === 'report' ? 'reviving' : 'dead';
}

export const PHASES = [
  { id: 'autopsy', label: 'Autopsy' },
  { id: 'ritual', label: 'Ritual' },
  { id: 'verification', label: 'Verification' },
  { id: 'report', label: 'Report' },
] as const;

export type StepState = 'todo' | 'active' | 'done' | 'failed';

/** State of each of the four steps, for the progress track. */
export function phaseSteps(s: RitualState): { id: string; label: string; state: StepState }[] {
  const order: string[] = PHASES.map((p) => p.id);
  const at = s.status === 'done' ? order.length : order.indexOf(s.phase);
  return PHASES.map((p, i) => {
    let state: StepState = 'todo';
    if (s.status === 'done' || i < at) state = 'done';
    else if (i === at) state = s.status === 'failed' ? 'failed' : 'active';
    if (s.status === 'failed' && at === -1 && i === 0) state = 'failed';
    return { ...p, state };
  });
}

/** Name for the gravestone: just `repo`, or the sample's name. */
export function repoShort(url: string): string {
  if (url.startsWith('sample:')) return url.slice('sample:'.length);
  const m = /^https:\/\/github\.com\/[^/]+\/([^/]+)$/.exec(url);
  return m ? (m[1] as string) : url;
}

/** Short name for the header: `owner/repo` for GitHub, a friendly label for the bundled sample. */
export function repoLabel(url: string): string {
  if (url.startsWith('sample:')) return `${url.slice('sample:'.length)} (bundled sample)`;
  const m = /^https:\/\/github\.com\/([^/]+\/[^/]+)$/.exec(url);
  return m ? (m[1] as string) : url;
}
