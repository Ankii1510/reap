import { cpSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measureRepo, type Measurement } from '../autopsy/measure';
import { checkPackageJson, type PackageInfo } from '../repo/packageCheck';
import { RepoGit } from '../ritual/git';
import type { SandboxRunner } from '../sandbox/types';
import { readFileSync, existsSync } from 'node:fs';

const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../fixtures/dead-lib');

export interface PreparedFixture {
  repoDir: string;
  info: PackageInfo;
  baseline: Measurement;
}

/** Copies the dead-lib fixture into `workspace/repo`, commits it and measures it (the "autopsy"). */
export async function prepareFixture(runner: SandboxRunner, workspace: string): Promise<PreparedFixture> {
  const repoDir = join(workspace, 'repo');
  cpSync(FIXTURE_DIR, repoDir, { recursive: true });
  await new RepoGit(runner, repoDir).init();

  const pkg = JSON.parse(readFileSync(join(repoDir, 'package.json'), 'utf8')) as unknown;
  const check = checkPackageJson(pkg, existsSync(join(repoDir, 'package-lock.json')));
  if (!check.ok) throw new Error(check.error);

  const baseline = await measureRepo(
    { runner, repoDir, hasLockfile: false, daysSinceLastCommit: 3000 },
    { dependencies: check.info.dependencyCount, devDependencies: check.info.devDependencyCount },
  );
  return { repoDir, info: check.info, baseline };
}
