import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RitualEvent } from '@necromancer/shared';
import { measureRepo, type Measurement } from '../autopsy/measure';
import { applyCodemod, summarizeCodemod } from '../codemod/apply';
import { buildFixPrompt } from '../engine/prompt';
import type { ModelEngine } from '../engine/types';
import { NODE_IMAGE } from '../repo/clone';
import type { PackageInfo } from '../repo/packageCheck';
import { checkPatch } from '../patchGuard';
import type { SandboxRunner } from '../sandbox/types';
import { RepoGit } from './git';

export interface RitualOptions {
  runner: SandboxRunner;
  engine: ModelEngine;
  repoDir: string;
  info: PackageInfo;
  /** Measurement of the untouched repo from the autopsy. */
  baseline: Measurement;
  daysSinceLastCommit: number;
  emit: (e: RitualEvent) => void;
  maxIterations?: number;
  budgetMs?: number;
  /** Longest single engine call in seconds. */
  engineCallSecs?: number;
  /** Run the rule-based rewrite of removed Node APIs before asking the model. Default true. */
  ruleBasedSteps?: boolean;
}

export interface RitualStep {
  name: string;
  kept: boolean;
  note: string;
}

export interface RitualResult {
  before: Measurement;
  after: Measurement;
  steps: RitualStep[];
  iterations: number;
  /** `git diff` of the whole revival against the original commit. */
  patch: string;
  changedFiles: string[];
  originCommit: string;
  stoppedBecause: 'tests-pass' | 'iterations' | 'time' | 'no-progress' | 'rules-only';
}

const NPM_FLAGS = ['--ignore-scripts', '--no-audit', '--no-fund'];

/** A state is better if its score is higher, or equal with more passing tests. */
export function isBetter(next: Measurement, best: Measurement): boolean {
  if (next.score.total !== best.score.total) return next.score.total > best.score.total;
  return next.tests.passed > best.tests.passed;
}

const testsAllPass = (m: Measurement): boolean => m.installOk && m.tests.total > 0 && m.tests.failed === 0;

export function readDepCounts(repoDir: string): { dependencies: number; devDependencies: number } {
  try {
    const p = JSON.parse(readFileSync(join(repoDir, 'package.json'), 'utf8')) as Record<string, unknown>;
    const n = (v: unknown): number => (v && typeof v === 'object' ? Object.keys(v).length : 0);
    return { dependencies: n(p.dependencies), devDependencies: n(p.devDependencies) };
  } catch {
    return { dependencies: 0, devDependencies: 0 };
  }
}

function failureText(m: Measurement): string {
  if (!m.installOk) return `Dependency install failed (${m.installCommand}):\n${m.tests.outputTail}`;
  if (m.tests.timedOut) return `The test command timed out.\n${m.tests.outputTail}`;
  return m.tests.outputTail;
}

export async function runRitual(o: RitualOptions): Promise<RitualResult> {
  const { runner, engine, emit } = o;
  const maxIterations = o.maxIterations ?? 8;
  const budgetMs = o.budgetMs ?? 10 * 60_000;
  const started = Date.now();
  const log = (message: string, level: 'info' | 'warn' | 'error' = 'info'): void =>
    emit({ type: 'log', level, message });

  emit({ type: 'phase', phase: 'ritual' });

  const git = new RepoGit(runner, o.repoDir);
  const originCommit = await git.head();
  // Package-lock files that npm created during the autopsy become part of the baseline.
  await git.commitAll('necromancer: baseline after autopsy');

  const steps: RitualStep[] = [];
  let best = o.baseline;

  const measure = (reuse?: { audit: Measurement['audit']; outdated: number | null }): Promise<Measurement> =>
    measureRepo(
      {
        runner,
        repoDir: o.repoDir,
        hasLockfile: true,
        daysSinceLastCommit: o.daysSinceLastCommit,
        log: (m) => log(m),
      },
      readDepCounts(o.repoDir),
      reuse,
    );

  /**
   * Keeps the working tree if it beats `best`, otherwise throws it away. With `keepEqual`, a result that is
   * not worse also counts. Rule-based rewrites use that, because code paths that no test covers still crash
   * on a newer Node, and the verification step checks behavior afterwards.
   */
  const judge = async (name: string, next: Measurement, keepEqual = false): Promise<boolean> => {
    const notWorse = next.installOk && next.score.total >= best.score.total && next.tests.passed >= best.tests.passed;
    if (isBetter(next, best) || (keepEqual && notWorse)) {
      await git.commitAll(`necromancer: ${name}`);
      log(`${name}: kept (score ${best.score.total} -> ${next.score.total}, tests ${next.tests.passed}/${next.tests.total})`);
      steps.push({ name, kept: true, note: `score ${best.score.total} -> ${next.score.total}` });
      best = next;
      return true;
    }
    await git.revertToHead();
    log(`${name}: discarded (score ${next.score.total}, no improvement)`, 'warn');
    steps.push({ name, kept: false, note: `score ${next.score.total}, no improvement` });
    return false;
  };

  // 1. Deterministic dependency work, in the order of requirement R3.1.
  const deterministic: { name: string; cmd: string[] }[] = [
    { name: 'update dependencies within their ranges', cmd: ['npm', 'update', ...NPM_FLAGS] },
    { name: 'apply non-breaking security fixes', cmd: ['npm', 'audit', 'fix', ...NPM_FLAGS] },
  ];
  for (const step of deterministic) {
    if (Date.now() - started > budgetMs) break;
    log(`Ritual: ${step.name}`);
    const r = await runner.run({ image: NODE_IMAGE, cmd: step.cmd, workdir: o.repoDir, network: 'bridge', timeoutMs: 180_000 });
    if (r.exitCode !== 0 && r.exitCode !== 1) log(`${step.cmd.slice(0, 2).join(' ')} exited ${r.exitCode}`, 'warn');
    const changed = await git.changedFiles();
    if (changed.length === 0) {
      log('No changes from this step');
      steps.push({ name: step.name, kept: false, note: 'no changes' });
      continue;
    }
    const guard = checkPatch(changed);
    if (!guard.ok) {
      await git.revertToHead();
      steps.push({ name: step.name, kept: false, note: 'rejected by patch guard' });
      continue;
    }
    await judge(step.name, await measure());
  }

  // 1b. Rule-based rewrite of Node APIs that newer versions removed. No model involved.
  if (o.ruleBasedSteps !== false && Date.now() - started <= budgetMs) {
    const stepName = 'rewrite removed Node APIs (rule-based, no model)';
    log(`Ritual: ${stepName}`);
    const cm = applyCodemod(o.repoDir);
    const changed = await git.changedFiles();
    if (changed.length === 0) {
      log('No removed Node APIs found in the source files');
      steps.push({ name: stepName, kept: false, note: 'no removed APIs found' });
    } else {
      const guard = checkPatch(changed);
      if (!guard.ok) {
        await git.revertToHead();
        steps.push({ name: stepName, kept: false, note: 'rejected by patch guard' });
      } else {
        log(`Rewrote ${summarizeCodemod(cm)}`);
        const next = await measure({ audit: best.audit, outdated: best.outdated });
        const kept = await judge(stepName, next, true);
        if (kept) steps[steps.length - 1] = { name: stepName, kept: true, note: summarizeCodemod(cm) };
      }
    }
    for (const sk of cm.skipped.slice(0, 5)) log(`Left alone: ${sk.path} (${sk.reason})`, 'warn');
  }

  // 2. Model-assisted source fixes.
  let iterations = 0;
  let stopped: RitualResult['stoppedBecause'] = 'iterations';
  let idleRounds = 0;

  if (engine.disabled) {
    stopped = testsAllPass(best) ? 'tests-pass' : 'rules-only';
    if (stopped === 'rules-only') log('No model is configured, so only rule-based steps were used');
  }

  while (!engine.disabled) {
    if (testsAllPass(best)) { stopped = 'tests-pass'; break; }
    if (iterations >= maxIterations) { stopped = 'iterations'; break; }
    const remaining = budgetMs - (Date.now() - started);
    if (remaining < 30_000) { stopped = 'time'; break; }
    if (idleRounds >= 2) { stopped = 'no-progress'; break; }

    iterations++;
    log(`Ritual: asking ${engine.name} to repair (attempt ${iterations} of ${maxIterations})`);
    const prompt = buildFixPrompt({
      packageName: o.info.name,
      testScript: o.info.testScript,
      failureOutput: failureText(best),
      nonce: randomBytes(8).toString('hex'),
    });
    const out = await engine.fix({
      workdir: o.repoDir,
      prompt,
      budgetSecs: Math.max(30, Math.min(o.engineCallSecs ?? 240, Math.floor(remaining / 1000) - 20)),
    });
    if (out.summary) log(`Kiro: ${out.summary.split('\n').slice(-3).join(' ').slice(0, 400)}`);
    if (out.timedOut) log('The engine ran out of time', 'warn');

    const changed = await git.changedFiles();
    if (changed.length === 0) {
      idleRounds++;
      log('The engine changed nothing', 'warn');
      emit({ type: 'iteration', n: iterations, testsPassed: best.tests.passed, testsFailed: best.tests.failed });
      steps.push({ name: `repair attempt ${iterations}`, kept: false, note: 'no changes' });
      continue;
    }
    const guard = checkPatch(changed);
    if (!guard.ok) {
      idleRounds++;
      await git.revertToHead();
      const why = guard.rejected.map((r) => `${r.path} (${r.reason})`).join(', ');
      log(`Patch rejected: ${why}`, 'warn');
      steps.push({ name: `repair attempt ${iterations}`, kept: false, note: `rejected: ${why}` });
      emit({ type: 'iteration', n: iterations, testsPassed: best.tests.passed, testsFailed: best.tests.failed });
      continue;
    }

    const touchesDeps = changed.some((f) => f === 'package.json' || f === 'package-lock.json');
    const next = await measure(touchesDeps ? undefined : { audit: best.audit, outdated: best.outdated });
    emit({ type: 'iteration', n: iterations, testsPassed: next.tests.passed, testsFailed: next.tests.failed });
    const kept = await judge(`repair attempt ${iterations}`, next);
    idleRounds = kept ? 0 : idleRounds + 1;
  }

  // 3. Final full measurement of the kept state.
  log('Measuring the revived repository');
  const after = await measure();
  emit({ type: 'score', when: 'after', value: after.score });

  return {
    before: o.baseline,
    after,
    steps,
    iterations,
    patch: await git.diffSince(originCommit),
    changedFiles: await git.changedSince(originCommit),
    originCommit,
    stoppedBecause: stopped,
  };
}
