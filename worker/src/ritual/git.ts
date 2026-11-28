import { NODE_IMAGE } from '../repo/clone';
import type { RunResult, SandboxRunner } from '../sandbox/types';

const GIT_CONFIG = [
  '-c', 'user.name=Necromancer',
  '-c', 'user.email=necromancer@users.noreply.invalid',
  '-c', 'safe.directory=*',
  '-c', 'core.fsmonitor=false',
  '-c', 'core.hooksPath=/dev/null',
  '-c', 'core.quotepath=off',
];

const NO_MODULES = ':(exclude)node_modules';
const SAFE_PATH_RE = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;

/** Pathspecs that leave out the given files. Plain paths only, so no git pathspec magic gets through. */
export function excludeSpecs(paths: string[]): string[] {
  return paths.map((p) => {
    if (!SAFE_PATH_RE.test(p) || p.split('/').some((seg) => seg === '.' || seg === '..')) {
      throw new Error(`unsafe path: ${p}`);
    }
    return `:(exclude)${p}`;
  });
}

/** Parses `git status --porcelain -z` output into file paths, ignoring node_modules. */
export function parseStatusZ(out: string): string[] {
  const files: string[] = [];
  const parts = out.split('\0').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i] as string;
    const status = entry.slice(0, 2);
    const path = entry.slice(3);
    // A rename or copy is followed by the original path as its own entry.
    if (status.includes('R') || status.includes('C')) {
      const from = parts[i + 1];
      i++;
      if (from) files.push(from);
    }
    files.push(path);
  }
  return files.filter((f) => f !== 'node_modules' && !f.startsWith('node_modules/'));
}

/** All git work happens in a container with no network, never on the host. */
export class RepoGit {
  constructor(
    private readonly runner: SandboxRunner,
    private readonly repoDir: string,
  ) {}

  private run(args: string[]): Promise<RunResult> {
    return this.runner.run({
      image: NODE_IMAGE,
      cmd: ['git', ...GIT_CONFIG, ...args],
      workdir: this.repoDir,
      network: 'none',
      timeoutMs: 60_000,
    });
  }

  private async must(args: string[]): Promise<string> {
    const r = await this.run(args);
    if (r.exitCode !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr.trim().slice(0, 300)}`);
    return r.stdout;
  }

  private excluded = false;

  /** Keeps node_modules out of every commit, even when the repo's own .gitignore forgets it. */
  private async ensureExclude(): Promise<void> {
    if (this.excluded) return;
    const r = await this.runner.run({
      image: NODE_IMAGE,
      cmd: [
        'sh', '-c',
        'mkdir -p .git/info && (grep -qx node_modules .git/info/exclude 2>/dev/null || echo node_modules >> .git/info/exclude)',
      ],
      workdir: this.repoDir,
      network: 'none',
      timeoutMs: 30_000,
    });
    if (r.exitCode !== 0) throw new Error('could not write .git/info/exclude');
    this.excluded = true;
  }

  /** Turns a plain directory into a repo with one commit. Used for fixtures. */
  async init(): Promise<void> {
    await this.must(['init', '-q']);
    await this.commitAll('initial commit');
  }

  async head(): Promise<string> {
    return (await this.must(['rev-parse', 'HEAD'])).trim();
  }

  async changedFiles(): Promise<string[]> {
    return parseStatusZ(await this.must(['status', '--porcelain', '-z', '--untracked-files=all']));
  }

  /** Commits everything except node_modules. Allows an empty commit so callers can always rely on a new HEAD. */
  async commitAll(message: string): Promise<void> {
    await this.ensureExclude();
    await this.must(['add', '-A']);
    await this.must(['commit', '-q', '--allow-empty', '--no-verify', '-m', message]);
  }

  /** Throws away uncommitted changes, including new files, but keeps node_modules. */
  async revertToHead(): Promise<void> {
    await this.must(['reset', '-q', '--hard', 'HEAD']);
    await this.must(['clean', '-fdq', '-e', 'node_modules']);
  }

  /** Moves back to an earlier commit and drops everything after it, keeping node_modules. */
  async resetHard(sha: string): Promise<void> {
    if (!/^[0-9a-f]{40,64}$/.test(sha)) throw new Error('invalid commit id');
    await this.must(['reset', '-q', '--hard', sha]);
    await this.must(['clean', '-fdq', '-e', 'node_modules']);
  }

  async diffSince(base: string, exclude: string[] = []): Promise<string> {
    return this.must(['diff', base, 'HEAD', '--', '.', NO_MODULES, ...excludeSpecs(exclude)]);
  }

  async changedSince(base: string, exclude: string[] = []): Promise<string[]> {
    const out = await this.must(['diff', '--name-only', '-z', base, 'HEAD', '--', '.', NO_MODULES, ...excludeSpecs(exclude)]);
    return out.split('\0').filter(Boolean);
  }
}
