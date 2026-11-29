import type { RitualEvent } from '@necromancer/shared';
import type { AutopsyResult } from '../autopsy/autopsy';
import { prepareFixture } from '../dev/fixture';
import type { SandboxRunner } from '../sandbox/types';

/** Libraries that ship with the worker, so a visitor can watch a real ritual without a GitHub URL. */
export const SAMPLES = {
  'dead-lib': 'A tiny library written in 2014. It calls util.isString and util.isNumber, which newer Node versions removed.',
} as const;
export type SampleId = keyof typeof SAMPLES;

export const isSampleId = (v: unknown): v is SampleId => typeof v === 'string' && Object.hasOwn(SAMPLES, v);

/** Label stored as the ritual's url, so a sample can be told apart from a GitHub repository. */
export const sampleLabel = (id: SampleId): string => `sample:${id}`;

/** Replaces the clone-and-measure step. The measurements are real: the sample is installed and tested in the sandbox. */
export function sampleAutopsy(
  runner: SandboxRunner,
  emit: (e: RitualEvent) => void,
): (workspace: string) => Promise<Pick<AutopsyResult, 'clone' | 'daysSinceLastCommit' | 'latestNpmRelease' | 'measurement'>> {
  return async (workspace) => {
    const log = (message: string, level: 'info' | 'warn' = 'info'): void => emit({ type: 'log', level, message });
    emit({ type: 'phase', phase: 'autopsy' });
    log('Examining the bundled sample library "dead-lib-fixture"');
    const fx = await prepareFixture(runner, workspace);
    const t = fx.baseline.tests;
    log(`Tests: ${t.passed} passed, ${t.failed} failed of ${t.total} (${t.framework})`, t.failed > 0 ? 'warn' : 'info');
    emit({ type: 'score', when: 'before', value: fx.baseline.score });
    return {
      clone: { repoDir: fx.repoDir, info: fx.info, lastCommitDate: null },
      daysSinceLastCommit: 3000,
      latestNpmRelease: null,
      measurement: fx.baseline,
    };
  };
}
