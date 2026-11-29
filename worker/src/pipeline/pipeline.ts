import type { RitualEvent } from '@necromancer/shared';
import { AutopsyRejected, createWorkspace, destroyWorkspace, runAutopsy, type AutopsyResult } from '../autopsy/autopsy';
import type { Measurement } from '../autopsy/measure';
import type { ModelEngine } from '../engine/types';
import { buildReport } from '../report/report';
import { runRitual, type RitualOptions } from '../ritual/ritual';
import type { SandboxRunner } from '../sandbox/types';
import { verifyAndCorrect } from '../verification/correct';

export interface PipelineOptions {
  runner: SandboxRunner;
  engine: ModelEngine;
  url: string;
  emit: (e: RitualEvent) => void;
  githubToken?: string;
  ritual?: Pick<RitualOptions, 'maxIterations' | 'budgetMs' | 'engineCallSecs' | 'ruleBasedSteps'>;
  maxCorrectionRounds?: number;
  seed?: number;
  now?: () => Date;
  /** Replaces cloning and the autopsy. Used by tests and demos. */
  autopsy?: (workspace: string) => Promise<Pick<AutopsyResult, 'clone' | 'daysSinceLastCommit' | 'latestNpmRelease' | 'measurement'>>;
}

export const isRevived = (m: Measurement): boolean => m.installOk && m.tests.total > 0 && m.tests.failed === 0;

export interface PipelineResult {
  reportMarkdown: string;
  patch: string;
  safe: boolean;
  /** Dependencies install and at least one test ran and every test passes. Measured, not claimed. */
  revived: boolean;
  status: 'verified' | 'unsafe' | 'inconclusive';
}

/**
 * The whole ritual: autopsy, repair, verification with corrections, report.
 * Returns null after emitting an `error` event when the repo is rejected or something fails.
 * It does not emit `done`; the caller stores the outputs first and then announces them.
 * The workspace is deleted on every path (requirement R7.4).
 */
export async function runPipeline(o: PipelineOptions): Promise<PipelineResult | null> {
  const { runner, emit } = o;
  const workspace = createWorkspace();
  try {
    const a = o.autopsy
      ? await o.autopsy(workspace)
      : await runAutopsy(runner, o.url, workspace, emit, { githubToken: o.githubToken });

    const ritual = await runRitual({
      runner,
      engine: o.engine,
      repoDir: a.clone.repoDir,
      info: a.clone.info,
      baseline: a.measurement,
      daysSinceLastCommit: a.daysSinceLastCommit,
      emit,
      ...o.ritual,
    });

    const corrected = await verifyAndCorrect({
      runner,
      engine: o.engine,
      workspace,
      repoDir: a.clone.repoDir,
      info: a.clone.info,
      originCommit: ritual.originCommit,
      measurement: ritual.after,
      daysSinceLastCommit: a.daysSinceLastCommit,
      emit,
      maxRounds: o.maxCorrectionRounds,
      engineCallSecs: o.ritual?.engineCallSecs,
      seed: o.seed,
      // No lockfile in the original means dependency versions come from package.json ranges,
      // so a lockfile created by our own npm install is not part of the revival.
      excludeFromPatch: a.clone.info.hasLockfile ? [] : ['package-lock.json'],
    });

    emit({ type: 'phase', phase: 'report' });
    const reportMarkdown = buildReport({
      repoUrl: o.url,
      packageName: a.clone.info.name,
      daysSinceLastCommit: a.daysSinceLastCommit,
      lastCommitDate: a.clone.lastCommitDate,
      latestNpmRelease: a.latestNpmRelease,
      before: ritual.before,
      after: corrected.measurement,
      steps: ritual.steps,
      iterations: ritual.iterations,
      stoppedBecause: ritual.stoppedBecause,
      corrections: corrected.rounds,
      verification: corrected.verification,
      changedFiles: corrected.changedFiles,
      engineName: o.engine.name,
      generatedAt: (o.now?.() ?? new Date()).toISOString(),
    });
    return {
      reportMarkdown,
      patch: corrected.patch,
      safe: corrected.verification.safe,
      revived: isRevived(corrected.measurement),
      status: corrected.verification.status,
    };
  } catch (err) {
    if (err instanceof AutopsyRejected) {
      emit({ type: 'error', message: err.message });
    } else {
      // Details stay in the server log. The visitor gets a generic message.
      console.error('pipeline failed:', err instanceof Error ? err.message : String(err));
      emit({ type: 'error', message: 'The ritual failed unexpectedly. Please try another repository.' });
    }
    return null;
  } finally {
    destroyWorkspace(workspace);
  }
}
