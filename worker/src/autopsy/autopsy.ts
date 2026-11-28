import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RitualEvent } from '@necromancer/shared';
import { cloneRepo, precheckSize, RepoRejected, type CloneResult } from '../repo/clone';
import { parseGithubUrl } from '../repo/githubUrl';
import type { SandboxRunner } from '../sandbox/types';
import { latestNpmRelease, measureRepo, type Measurement } from './measure';

export interface AutopsyResult {
  workspace: string;
  clone: CloneResult;
  daysSinceLastCommit: number;
  latestNpmRelease: string | null;
  measurement: Measurement;
}

export class AutopsyRejected extends Error {}

export function createWorkspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'necromancer-'));
  chmodSync(dir, 0o777);
  return dir;
}

export function destroyWorkspace(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

const daysBetween = (iso: string | null, now: number): number =>
  iso ? Math.max(0, Math.floor((now - Date.parse(iso)) / 86_400_000)) : 3650;

/**
 * Autopsy: validate, clone and measure the original repo. The caller owns the workspace and
 * must call destroyWorkspace. Throws AutopsyRejected with a message safe to show the user.
 */
export async function runAutopsy(
  runner: SandboxRunner,
  url: string,
  workspace: string,
  emit: (e: RitualEvent) => void,
  opts: { githubToken?: string; now?: number } = {},
): Promise<AutopsyResult> {
  const log = (message: string, level: 'info' | 'warn' | 'error' = 'info'): void =>
    emit({ type: 'log', level, message });

  emit({ type: 'phase', phase: 'autopsy' });

  const parsed = parseGithubUrl(url);
  if (!parsed.ok) throw new AutopsyRejected(parsed.error);

  log(`Examining ${parsed.ref.webUrl}`);
  const sizeError = await precheckSize(parsed.ref, opts.githubToken);
  if (sizeError) throw new AutopsyRejected(sizeError);

  let clone: CloneResult;
  try {
    log('Digging up the repository');
    clone = await cloneRepo(runner, parsed.ref, workspace);
  } catch (err) {
    if (err instanceof RepoRejected) throw new AutopsyRejected(err.message);
    throw err;
  }

  const now = opts.now ?? Date.now();
  const days = daysBetween(clone.lastCommitDate, now);
  log(`Last commit ${clone.lastCommitDate ?? 'unknown'} (${days} days ago)`);

  const release = await latestNpmRelease(runner, clone.info.name, clone.repoDir);
  log(`Latest npm release: ${release ?? 'not found'}`);

  const measurement = await measureRepo(
    {
      runner,
      repoDir: clone.repoDir,
      hasLockfile: clone.info.hasLockfile,
      daysSinceLastCommit: days,
      log: (m) => log(m),
    },
    { dependencies: clone.info.dependencyCount, devDependencies: clone.info.devDependencyCount },
  );

  const t = measurement.tests;
  log(`Tests: ${t.passed} passed, ${t.failed} failed of ${t.total} (${t.framework})`, t.failed > 0 ? 'warn' : 'info');
  if (measurement.audit) {
    const a = measurement.audit;
    log(`Vulnerabilities: ${a.critical} critical, ${a.high} high, ${a.moderate} moderate, ${a.low} low`);
  } else {
    log('Vulnerability audit unavailable', 'warn');
  }
  log(`Outdated dependencies: ${measurement.outdated ?? 'unknown'} of ${measurement.totalDeps}`);
  emit({ type: 'score', when: 'before', value: measurement.score });

  return { workspace, clone, daysSinceLastCommit: days, latestNpmRelease: release, measurement };
}
