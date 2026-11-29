import { randomBytes } from 'node:crypto';
import type { RitualEvent, VerificationResult } from '@necromancer/shared';
import { installDependencies, measureRepo, type Measurement } from '../autopsy/measure';
import { buildCorrectionPrompt } from '../engine/prompt';
import type { ModelEngine } from '../engine/types';
import { checkPatch } from '../patchGuard';
import type { PackageInfo } from '../repo/packageCheck';
import { RepoGit } from '../ritual/git';
import { readDepCounts } from '../ritual/ritual';
import type { SandboxRunner } from '../sandbox/types';
import { runVerification } from './verify';

export interface CorrectionOptions {
  runner: SandboxRunner;
  engine: ModelEngine;
  workspace: string;
  repoDir: string;
  info: PackageInfo;
  originCommit: string;
  /** Measurement of the repo as the ritual left it. */
  measurement: Measurement;
  daysSinceLastCommit: number;
  emit: (e: RitualEvent) => void;
  /** How many times the engine may try to fix what verification found. Default 2. */
  maxRounds?: number;
  engineCallSecs?: number;
  seed?: number;
  /** Files left out of the final patch and file list, for example a lockfile that the tooling created. */
  excludeFromPatch?: string[];
}

export interface CorrectionRound {
  n: number;
  kept: boolean;
  note: string;
  problemsBefore: number;
  problemsAfter: number | null;
}

export interface CorrectionResult {
  verification: VerificationResult;
  measurement: Measurement;
  rounds: CorrectionRound[];
  /** `git diff` of the whole revival against the original commit, after corrections. */
  patch: string;
  changedFiles: string[];
}

/** Number of separate problems verification found. */
export function problemCount(v: VerificationResult): number {
  return v.mismatchCount + v.removedExports.length + v.changedKind.length;
}

/** A correction counts only if it reaches "verified" or removes problems without adding others. */
export function isImprovement(before: VerificationResult, after: VerificationResult): boolean {
  if (after.status === 'verified') return before.status !== 'verified';
  return before.status === 'unsafe' && after.status === 'unsafe' && problemCount(after) < problemCount(before);
}

/**
 * Verifies the revived repo. When verification finds behavior changes, sends the evidence back to
 * the engine, checks that the tests still pass, and verifies again with the same seed. A correction
 * that does not help is rolled back, so the repo never ends up worse than the ritual left it.
 */
export async function verifyAndCorrect(o: CorrectionOptions): Promise<CorrectionResult> {
  const { runner, emit } = o;
  const maxRounds = o.maxRounds ?? 2;
  const log = (message: string, level: 'info' | 'warn' | 'error' = 'info'): void =>
    emit({ type: 'log', level, message });
  const git = new RepoGit(runner, o.repoDir);
  const rounds: CorrectionRound[] = [];
  let measurement = o.measurement;

  let verification = await runVerification({
    runner, workspace: o.workspace, repoDir: o.repoDir, originCommit: o.originCommit, emit, seed: o.seed,
  });

  const reinstall = async (): Promise<void> => {
    const r = await installDependencies(runner, o.repoDir, true, (m) => log(m));
    if (!r.ok) log('Could not restore dependencies after rolling back', 'error');
  };

  if (o.engine.disabled && verification.status === 'unsafe') {
    log('Verification found differences, but no model is configured to correct them', 'warn');
  }
  for (let n = 1; n <= maxRounds && verification.status === 'unsafe' && !o.engine.disabled; n++) {
    const problemsBefore = problemCount(verification);
    if (problemsBefore === 0) {
      log('Verification says unsafe but gives nothing concrete to correct', 'warn');
      break;
    }
    const record = (kept: boolean, note: string, problemsAfter: number | null): void => {
      rounds.push({ n, kept, note, problemsBefore, problemsAfter });
    };

    log(`Correction ${n} of ${maxRounds}: sending ${problemsBefore} differences to ${o.engine.name}`);
    const previous = await git.head();
    const out = await o.engine.fix({
      workdir: o.repoDir,
      budgetSecs: o.engineCallSecs ?? 240,
      prompt: buildCorrectionPrompt({
        packageName: o.info.name,
        baseline: verification.baseline,
        mismatches: verification.mismatches,
        removedExports: verification.removedExports,
        changedKind: verification.changedKind,
        nonce: randomBytes(8).toString('hex'),
      }),
    });
    if (out.summary) log(`Kiro: ${out.summary.split('\n').slice(-3).join(' ').slice(0, 400)}`);

    const changed = await git.changedFiles();
    if (changed.length === 0) {
      log('The engine changed nothing', 'warn');
      record(false, 'the engine changed nothing', null);
      continue;
    }
    const guard = checkPatch(changed);
    if (!guard.ok) {
      await git.revertToHead();
      const why = guard.rejected.map((r) => `${r.path} (${r.reason})`).join(', ');
      log(`Correction rejected: ${why}`, 'warn');
      record(false, `rejected: ${why}`, null);
      continue;
    }

    const touchesDeps = changed.some((f) => f === 'package.json' || f === 'package-lock.json');
    const next = await measureRepo(
      { runner, repoDir: o.repoDir, hasLockfile: true, daysSinceLastCommit: o.daysSinceLastCommit, log: (m) => log(m) },
      readDepCounts(o.repoDir),
      touchesDeps ? undefined : { audit: measurement.audit, outdated: measurement.outdated },
    );
    if (!next.installOk || next.tests.failed > measurement.tests.failed || next.score.total < measurement.score.total) {
      await git.revertToHead();
      if (touchesDeps) await reinstall();
      const note = `the correction broke tests or lowered the score (tests failed ${next.tests.failed}, score ${next.score.total})`;
      log(`Correction discarded: ${note}`, 'warn');
      record(false, note, null);
      continue;
    }

    await git.commitAll(`necromancer: correction ${n}`);
    const again = await runVerification({
      runner, workspace: o.workspace, repoDir: o.repoDir, originCommit: o.originCommit, emit,
      seed: verification.seed, reuseOriginal: true,
    });
    if (isImprovement(verification, again)) {
      log(`Correction kept: ${problemsBefore} differences became ${problemCount(again)} (${again.status})`);
      record(true, `${problemsBefore} differences became ${problemCount(again)}`, problemCount(again));
      if (next.score.total !== measurement.score.total) emit({ type: 'score', when: 'after', value: next.score });
      verification = again;
      measurement = next;
    } else {
      await git.resetHard(previous);
      if (touchesDeps) await reinstall();
      log(`Correction rolled back: it did not reduce the differences (${problemCount(again)} remain)`, 'warn');
      record(false, `it did not reduce the differences (${problemCount(again)} remain)`, problemCount(again));
    }
  }

  // After a rolled-back attempt, the last event must describe the state that is kept.
  if (rounds.length > 0) emit({ type: 'verification', result: verification });
  return {
    verification,
    measurement,
    rounds,
    patch: await git.diffSince(o.originCommit, o.excludeFromPatch),
    changedFiles: await git.changedSince(o.originCommit, o.excludeFromPatch),
  };
}
