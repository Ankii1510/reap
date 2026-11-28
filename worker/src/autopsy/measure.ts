import { computeVitality } from '../vitality';
import { NODE_IMAGE } from '../repo/clone';
import { isSafeNpmName } from '../repo/packageCheck';
import type { SandboxRunner, RunResult } from '../sandbox/types';
import type { VitalityScore } from '@necromancer/shared';
import { parseAudit, parseLatestRelease, parseOutdated, parseTestOutput, stripAnsi, type AuditCounts, type TestCounts } from './parsers';

const FIVE_MIN = 5 * 60_000;
const NPM_QUIET = ['--no-audit', '--no-fund', '--ignore-scripts'];

export interface Measurement {
  installOk: boolean;
  installCommand: string;
  tests: TestCounts & { exitCode: number | null; timedOut: boolean; outputTail: string };
  audit: AuditCounts | null;
  outdated: number | null;
  totalDeps: number;
  nodeCompatible: boolean;
  score: VitalityScore;
}

export interface MeasureOptions {
  runner: SandboxRunner;
  repoDir: string;
  hasLockfile: boolean;
  daysSinceLastCommit: number;
  log?: (message: string) => void;
}

const tail = (s: string, max = 4000): string => {
  const t = stripAnsi(s);
  return t.length > max ? t.slice(t.length - max) : t;
};

/**
 * Installs dependencies with network access but without install scripts, so repo code does not run.
 * Tries the lockfile first, then a looser install.
 */
export async function installDependencies(
  runner: SandboxRunner,
  dir: string,
  hasLockfile: boolean,
  log?: (message: string) => void,
  extraFlags: string[] = [],
): Promise<{ ok: boolean; command: string; result: RunResult }> {
  const attempts: string[][] = [
    hasLockfile ? ['npm', 'ci', ...NPM_QUIET, ...extraFlags] : ['npm', 'install', ...NPM_QUIET, ...extraFlags],
    ['npm', 'install', '--legacy-peer-deps', ...NPM_QUIET, ...extraFlags],
  ];
  let last!: RunResult;
  let lastCmd = '';
  for (const cmd of attempts) {
    lastCmd = cmd.join(' ');
    log?.(`Running ${lastCmd}`);
    last = await runner.run({ image: NODE_IMAGE, cmd, workdir: dir, network: 'bridge', timeoutMs: FIVE_MIN });
    if (last.exitCode === 0) return { ok: true, command: lastCmd, result: last };
    log?.(`${lastCmd} failed (exit ${last.exitCode}${last.timedOut ? ', timed out' : ''})`);
  }
  return { ok: false, command: lastCmd, result: last };
}

const installDeps = (o: MeasureOptions) => installDependencies(o.runner, o.repoDir, o.hasLockfile, o.log);

/** Runs the test script with no network. Repo code executes only here. */
export async function runTests(runner: SandboxRunner, repoDir: string): Promise<Measurement['tests']> {
  const r = await runner.run({
    image: NODE_IMAGE,
    cmd: ['npm', 'test'],
    workdir: repoDir,
    network: 'none',
    env: { CI: 'true', FORCE_COLOR: '0' },
    timeoutMs: FIVE_MIN,
  });
  const combined = `${r.stdout}\n${r.stderr}`;
  const counts = r.timedOut
    ? { passed: 0, failed: 1, total: 1, parsed: false, framework: 'timeout' }
    : parseTestOutput(combined, r.exitCode);
  return { ...counts, exitCode: r.exitCode, timedOut: r.timedOut, outputTail: tail(combined) };
}

/** Gets the date of the newest npm release, or null. Best effort. */
export async function latestNpmRelease(runner: SandboxRunner, name: string, workdir: string): Promise<string | null> {
  if (!isSafeNpmName(name)) return null;
  const r = await runner.run({
    image: NODE_IMAGE,
    cmd: ['npm', 'view', name, 'time', '--json'],
    workdir,
    network: 'bridge',
    timeoutMs: 60_000,
  });
  return r.exitCode === 0 ? parseLatestRelease(r.stdout) : null;
}

/** Measures one state of a repo: install, tests, audit, outdated, score. */
export async function measureRepo(
  o: MeasureOptions,
  pkgDeps: { dependencies: number; devDependencies: number },
  /** When set, audit and outdated counts are reused instead of measured again. */
  reuse?: { audit: AuditCounts | null; outdated: number | null },
): Promise<Measurement> {
  const install = await installDeps(o);
  const totalDeps = pkgDeps.dependencies + pkgDeps.devDependencies;

  let tests: Measurement['tests'];
  if (install.ok) {
    o.log?.('Running tests with the network disabled');
    tests = await runTests(o.runner, o.repoDir);
  } else {
    tests = {
      passed: 0, failed: 0, total: 0, parsed: false, framework: 'none',
      exitCode: null, timedOut: false, outputTail: tail(`${install.result.stdout}\n${install.result.stderr}`),
    };
  }

  let audit: AuditCounts | null = null;
  let outdated: number | null = null;
  if (install.ok && reuse) {
    audit = reuse.audit;
    outdated = reuse.outdated;
  } else if (install.ok) {
    o.log?.('Checking vulnerabilities and outdated packages');
    const [a, d] = await Promise.all([
      o.runner.run({ image: NODE_IMAGE, cmd: ['npm', 'audit', '--json'], workdir: o.repoDir, network: 'bridge', timeoutMs: 120_000 }),
      o.runner.run({ image: NODE_IMAGE, cmd: ['npm', 'outdated', '--json'], workdir: o.repoDir, network: 'bridge', timeoutMs: 120_000 }),
    ]);
    audit = parseAudit(a.stdout);
    outdated = parseOutdated(d.stdout);
  }

  // Compatible when install worked and the test runner actually ran: either it printed results
  // we could read (even failing ones) or it exited cleanly. A crash with no output is not.
  const nodeCompatible = install.ok && (tests.parsed || tests.exitCode === 0);

  const score = computeVitality({
    testsPassed: tests.passed,
    testsTotal: tests.total,
    nodeCompatible,
    vulnerabilities: audit ?? { critical: 0, high: 0, moderate: 0, low: 0 },
    outdatedDeps: outdated ?? 0,
    totalDeps,
    daysSinceLastCommit: o.daysSinceLastCommit,
  });

  return { installOk: install.ok, installCommand: install.command, tests, audit, outdated, totalDeps, nodeCompatible, score };
}
