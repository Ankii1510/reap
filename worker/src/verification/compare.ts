import type { VerificationItem } from '@necromancer/shared';
import { describeArgs, type Tagged } from './inputs';

/** Errors that mean the code calls an API the runtime no longer has. */
export const REMOVED_API_RE = /\b(is not a function|is not a constructor|is not defined)\b/;

export interface Call {
  /** Canonical text of the result. Thrown errors are `THROW:<ErrorName>`. */
  e: string;
  /** Error message when the call threw. Only used for classification and evidence. */
  msg?: string;
}

export interface FnProbe {
  calls?: Call[];
  nondeterministic?: boolean;
  /** Set when the function could not be run: timeout, crashed, worker-exited, not-a-function, load-error. */
  failed?: string;
}

export interface FnComparison {
  skipped?: string;
  matched: number;
  mismatchCount: number;
  mismatches: VerificationItem[];
  /** Calls where the original threw a removed-API error and the revived code did not throw. */
  brokenCount: number;
  broken: VerificationItem[];
}

const EXAMPLES_PER_FUNCTION = 5;

const isThrow = (e: string): boolean => e.startsWith('THROW:') || e.startsWith('PTHROW:');

export const isRemovedApiCall = (c: Call): boolean =>
  isThrow(c.e) && c.msg !== undefined && REMOVED_API_RE.test(c.msg);

const show = (c: Call): string => (c.msg ? `${c.e} (${c.msg})` : c.e);

/**
 * Compares what the original and the revived function did for the same inputs.
 * Results match when the canonical result is equal and, for errors, the message is equal too.
 * Input validation usually shows up as an error message, so a changed message is a real difference.
 * A call where the original is broken by a removed runtime API and the revived code works
 * is reported as "broken in baseline", not as a mismatch and not as a match.
 */
export function compareFunction(
  name: string,
  inputs: Tagged[][],
  before: FnProbe | undefined,
  after: FnProbe | undefined,
): FnComparison {
  const out: FnComparison = { matched: 0, mismatchCount: 0, mismatches: [], brokenCount: 0, broken: [] };
  const addMismatch = (item: VerificationItem): void => {
    out.mismatchCount++;
    if (out.mismatches.length < EXAMPLES_PER_FUNCTION) out.mismatches.push(item);
  };
  const addBroken = (item: VerificationItem): void => {
    out.brokenCount++;
    if (out.broken.length < EXAMPLES_PER_FUNCTION) out.broken.push(item);
  };

  if (!before || !after) return { ...out, skipped: 'no result' };
  if (before.nondeterministic || after.nondeterministic) return { ...out, skipped: 'non-deterministic' };
  if (before.failed && after.failed) return { ...out, skipped: `could not run in either version (${before.failed} / ${after.failed})` };

  const whole = '(whole function)';
  if (before.failed) {
    addBroken({ name, input: whole, before: before.failed, after: 'ran normally' });
    return out;
  }
  if (after.failed) {
    addMismatch({ name, input: whole, before: 'ran normally', after: after.failed });
    return out;
  }

  const b = before.calls ?? [];
  const a = after.calls ?? [];
  if (b.length !== inputs.length || a.length !== inputs.length) return { ...out, skipped: 'incomplete results' };

  for (let i = 0; i < inputs.length; i++) {
    const x = b[i] as Call;
    const y = a[i] as Call;
    if (x.e === y.e && x.msg === y.msg) {
      out.matched++;
      continue;
    }
    const item = { name, input: describeArgs(inputs[i] as Tagged[]), before: show(x), after: show(y) };
    if (isRemovedApiCall(x) && !isThrow(y.e)) addBroken(item);
    else addMismatch(item);
  }
  return out;
}
