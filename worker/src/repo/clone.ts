import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SandboxRunner } from '../sandbox/types';
import type { GithubRepoRef } from './githubUrl';
import { checkPackageJson, type PackageInfo } from './packageCheck';

export const MAX_REPO_KB = 200 * 1024;
export const NODE_IMAGE = 'necromancer-node:latest';

export interface CloneResult {
  /** Absolute path of the cloned repo on the host (mounted at /work for later steps). */
  repoDir: string;
  info: PackageInfo;
  /** ISO date of the newest commit, or null if it could not be read. */
  lastCommitDate: string | null;
}

export class RepoRejected extends Error {}

/**
 * Best-effort size check through the GitHub API. Returns an error message when the repo
 * is too large, archived status is ignored. Network or rate-limit failures are ignored
 * because the post-clone check still applies.
 */
export async function precheckSize(ref: GithubRepoRef, token?: string): Promise<string | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${ref.owner}/${ref.repo}`, {
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': 'necromancer',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 404) return 'Repository not found, or it is private.';
    if (!res.ok) return null;
    const data = (await res.json()) as { size?: number; private?: boolean };
    if (data.private) return 'Private repositories are not supported.';
    if (typeof data.size === 'number' && data.size > MAX_REPO_KB) {
      return `Repository is larger than ${MAX_REPO_KB / 1024} MB.`;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Clones into `<parentDir>/repo` inside a container, so nothing from the repo runs on the host.
 * The parent directory must be writable by the runner user.
 */
export async function cloneRepo(runner: SandboxRunner, ref: GithubRepoRef, parentDir: string): Promise<CloneResult> {
  const clone = await runner.run({
    image: NODE_IMAGE,
    cmd: [
      'git', '-c', 'core.hooksPath=/dev/null', '-c', 'protocol.file.allow=never',
      'clone', '--depth=1', '--no-tags', '--no-recurse-submodules', '--single-branch',
      '--', ref.cloneUrl, '/work/repo',
    ],
    workdir: parentDir,
    network: 'bridge',
    env: { GIT_TERMINAL_PROMPT: '0' },
    timeoutMs: 120_000,
  });
  if (clone.timedOut) throw new RepoRejected('Cloning took too long.');
  if (clone.exitCode !== 0) throw new RepoRejected('Could not clone the repository. Is it public?');

  const repoDir = join(parentDir, 'repo');

  const du = await runner.run({
    image: NODE_IMAGE,
    cmd: ['du', '-sk', '/work'],
    workdir: repoDir,
    network: 'none',
    timeoutMs: 30_000,
  });
  const kb = Number.parseInt(du.stdout.split(/\s+/)[0] ?? '', 10);
  if (Number.isFinite(kb) && kb > MAX_REPO_KB) {
    throw new RepoRejected(`Repository is larger than ${MAX_REPO_KB / 1024} MB.`);
  }

  const pkgPath = join(repoDir, 'package.json');
  if (!existsSync(pkgPath)) throw new RepoRejected('No package.json at the repository root. Only npm packages are supported.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(pkgPath, 'utf8'));
  } catch {
    throw new RepoRejected('package.json is not valid JSON.');
  }
  const check = checkPackageJson(parsed, existsSync(join(repoDir, 'package-lock.json')));
  if (!check.ok) throw new RepoRejected(check.error);

  const log = await runner.run({
    image: NODE_IMAGE,
    cmd: ['git', '-c', 'safe.directory=*', 'log', '-1', '--format=%cI'],
    workdir: repoDir,
    network: 'none',
    timeoutMs: 30_000,
  });
  const date = log.stdout.trim();
  const lastCommitDate = log.exitCode === 0 && !Number.isNaN(Date.parse(date)) ? date : null;

  return { repoDir, info: check.info, lastCommitDate };
}
