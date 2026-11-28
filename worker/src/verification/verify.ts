import { randomInt } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RitualEvent, VerificationItem, VerificationResult } from '@necromancer/shared';
import { installDependencies } from '../autopsy/measure';
import { NODE_IMAGE } from '../repo/clone';
import type { SandboxRunner } from '../sandbox/types';
import { compareFunction, type FnProbe } from './compare';
import { diffExports, type ExportInfo } from './exports';
import { generateInputs, type Tagged } from './inputs';
import { listExports, prepareProbeDir, ProbeInfraError, runFunctions, writeInputs, type ListResult } from './probe';
import { decideVerdict } from './verdict';

export interface BaselineCandidate {
  image: string;
  label: string;
}

/**
 * Runtimes used to run the ORIGINAL code, newest first. The revived code always runs on the first one.
 * Old libraries often depend on APIs that newer Node removed, so we look for the newest runtime
 * where the original still works and use it as the baseline.
 */
export const DEFAULT_LADDER: BaselineCandidate[] = [
  { image: NODE_IMAGE, label: 'Node 24' },
  { image: 'necromancer-node:22', label: 'Node 22' },
  { image: 'necromancer-node:16', label: 'Node 16' },
];

export interface VerifyOptions {
  runner: SandboxRunner;
  workspace: string;
  /** Directory of the revived repo, already installed. */
  repoDir: string;
  originCommit: string;
  emit: (e: RitualEvent) => void;
  seed?: number;
  runsPerFunction?: number;
  maxFunctions?: number;
  ladder?: BaselineCandidate[];
  fnTimeoutMs?: number;
  /** Skip extracting and installing the original when an earlier run in this workspace already did. */
  reuseOriginal?: boolean;
}

const MAX_ARITY = 3;
const MAX_LISTED_MISMATCHES = 20;

const nameOrder = (a: ExportInfo, b: ExportInfo): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

export function planFunctions(
  baseline: ExportInfo[],
  revived: ExportInfo[],
  seed: number,
  runs: number,
  max: number,
): { inputs: Record<string, Tagged[][]>; skipped: { name: string; reason: string }[] } {
  const now = new Map(revived.map((e) => [e.name, e]));
  const inputs: Record<string, Tagged[][]> = {};
  const skipped: { name: string; reason: string }[] = [];
  for (const e of [...baseline].sort(nameOrder)) {
    if (e.kind === 'class') {
      skipped.push({ name: e.name, reason: 'class' });
      continue;
    }
    if (e.kind !== 'function') continue;
    const r = now.get(e.name);
    if (!r || r.kind !== 'function') continue; // reported as removed or changed type instead
    if (e.arity > MAX_ARITY) {
      skipped.push({ name: e.name, reason: `takes more than ${MAX_ARITY} arguments` });
      continue;
    }
    if (Object.keys(inputs).length >= max) {
      skipped.push({ name: e.name, reason: 'function limit reached' });
      continue;
    }
    inputs[e.name] = generateInputs(e.arity, seed, runs);
  }
  return { inputs, skipped };
}

async function extractOriginal(runner: SandboxRunner, workspace: string, commit: string): Promise<string> {
  if (!/^[0-9a-f]{40,64}$/.test(commit)) throw new Error('invalid commit id');
  const r = await runner.run({
    image: NODE_IMAGE,
    cmd: ['sh', '-c', `mkdir -p /work/original && git -c safe.directory='*' -C /work/repo archive ${commit} | tar -x -C /work/original`],
    workdir: workspace,
    network: 'none',
    timeoutMs: 120_000,
  });
  if (r.exitCode !== 0) throw new Error(`could not extract the original code: ${r.stderr.trim().slice(0, 200)}`);
  return join(workspace, 'original');
}

/** Calls where the original dies on a removed runtime API while the revived code works. */
const countBroken = (
  inputs: Record<string, Tagged[][]>,
  original: Record<string, FnProbe>,
  revived: Record<string, FnProbe>,
): number =>
  Object.keys(inputs).reduce((n, name) => n + compareFunction(name, inputs[name] as Tagged[][], original[name], revived[name]).brokenCount, 0);

/**
 * Checks that the revived package still behaves like the original: same exports, and the same
 * results for the same generated inputs. Package code only runs in containers with no network,
 * and each function runs in its own worker thread with a timeout.
 */
export async function runVerification(o: VerifyOptions): Promise<VerificationResult> {
  const { runner, emit } = o;
  const log = (message: string, level: 'info' | 'warn' | 'error' = 'info'): void =>
    emit({ type: 'log', level, message });
  const seed = o.seed ?? randomInt(1, 2 ** 31 - 1);
  const ladder = o.ladder ?? DEFAULT_LADDER;
  const primary = ladder[0] as BaselineCandidate;

  const base: VerificationResult = {
    status: 'inconclusive',
    safe: false,
    reasons: [],
    baseline: 'none',
    revivedRuntime: primary.label,
    removedExports: [],
    addedExports: [],
    changedArity: [],
    changedKind: [],
    functionsCompared: 0,
    functionsSkipped: [],
    propertiesChecked: 0,
    propertiesMatched: 0,
    mismatchCount: 0,
    mismatches: [],
    brokenInBaseline: 0,
    brokenExamples: [],
    seed,
  };
  const finish = (result: VerificationResult): VerificationResult => {
    emit({ type: 'verification', result });
    return result;
  };

  emit({ type: 'phase', phase: 'verification' });
  const ready = join(o.workspace, '.original-ready');
  const originalDir = join(o.workspace, 'original');
  if (!(o.reuseOriginal && existsSync(ready))) {
    log('Verification: preparing the original code');
    await extractOriginal(runner, o.workspace, o.originCommit);
    const install = await installDependencies(
      runner,
      originalDir,
      existsSync(join(originalDir, 'package-lock.json')),
      (m) => log(m),
      ['--omit=dev'],
    );
    if (!install.ok) {
      return finish({ ...base, reasons: ['The original dependencies could not be installed, so the original could not be run.'] });
    }
    writeFileSync(ready, '');
  }

  const probeDir = join(o.workspace, 'probe');
  prepareProbeDir(probeDir);

  log(`Verification: loading the revived package on ${primary.label}`);
  const revived = await listExports(runner, primary.image, o.repoDir, probeDir);
  if (!revived.loaded) log(`The revived package did not load: ${revived.error}`, 'warn');

  interface Chosen {
    candidate: BaselineCandidate;
    list: ListResult;
    results: Record<string, FnProbe>;
    broken: number;
  }
  let chosen: Chosen | null = null;
  let inputs: Record<string, Tagged[][]> = {};
  let skipped: { name: string; reason: string }[] = [];
  let planned = false;
  let revivedRun: Promise<Record<string, FnProbe>> | null = null;
  let revivedOnPrimary: Record<string, FnProbe> | null = null;

  for (const [index, candidate] of ladder.entries()) {
    let list: ListResult;
    try {
      list = await listExports(runner, candidate.image, originalDir, probeDir);
    } catch (err) {
      if (index === 0 || !(err instanceof ProbeInfraError)) throw err;
      log(`${candidate.label} is not available, skipping it`, 'warn');
      continue;
    }
    if (!list.loaded) {
      log(`The original does not load on ${candidate.label}: ${list.error}`, 'warn');
      continue;
    }
    if (!revived.loaded) {
      chosen = { candidate, list, results: {}, broken: 0 };
      break;
    }
    if (!planned) {
      ({ inputs, skipped } = planFunctions(list.exports, revived.exports, seed, o.runsPerFunction ?? 100, o.maxFunctions ?? 40));
      planned = true;
      if (Object.keys(inputs).length > 0) {
        writeInputs(probeDir, inputs, o.fnTimeoutMs ?? 5000);
        log(`Verification: running ${Object.keys(inputs).length} functions with generated inputs (seed ${seed})`);
        revivedRun = runFunctions(runner, primary.image, o.repoDir, probeDir);
        revivedRun.catch(() => {});
      }
    }
    let results: Record<string, FnProbe> = {};
    if (revivedRun) {
      try {
        results = await runFunctions(runner, candidate.image, originalDir, probeDir);
      } catch (err) {
        if (index === 0 || !(err instanceof ProbeInfraError)) throw err;
        log(`${candidate.label} probe failed, skipping it`, 'warn');
        continue;
      }
    }
    if (revivedRun && !revivedOnPrimary) revivedOnPrimary = await revivedRun;
    const broken = revivedOnPrimary ? countBroken(inputs, results, revivedOnPrimary) : 0;
    if (!chosen || broken < chosen.broken) chosen = { candidate, list, results, broken };
    if (broken === 0) break;
    log(`The original is partly broken on ${candidate.label} (${broken} calls fail with removed APIs). Trying an older Node.`, 'warn');
  }

  if (!chosen) {
    const v = decideVerdict({
      baselineLoaded: false, revivedLoaded: revived.loaded, removed: [], changedKind: [],
      mismatchCount: 0, propertiesChecked: 0, propertiesMatched: 0, brokenCount: 0, baselineLabel: 'none', revivedLabel: primary.label,
    });
    return finish({ ...base, status: v.status, reasons: v.reasons });
  }

  const label = chosen.candidate.label;
  log(`Verification: baseline is the original running on ${label}`);

  if (!revived.loaded) {
    const v = decideVerdict({
      baselineLoaded: true, revivedLoaded: false, removed: [], changedKind: [],
      mismatchCount: 0, propertiesChecked: 0, propertiesMatched: 0, brokenCount: 0, baselineLabel: label, revivedLabel: primary.label,
    });
    return finish({ ...base, baseline: label, status: v.status, reasons: v.reasons });
  }

  const diff = diffExports(chosen.list.exports, revived.exports);
  let revivedResults = revivedOnPrimary ?? (revivedRun ? await revivedRun : {});
  let revivedRuntime = primary.label;

  // Compare on one runtime. Built-in error messages differ between Node versions, so running the
  // original on Node 22 and the revived code on Node 24 would blame the code for the runtime.
  if (revivedRun && chosen.candidate.image !== primary.image) {
    try {
      const again = await listExports(runner, chosen.candidate.image, o.repoDir, probeDir);
      if (again.loaded) {
        revivedResults = await runFunctions(runner, chosen.candidate.image, o.repoDir, probeDir);
        revivedRuntime = label;
      } else {
        log(`The revived package does not load on ${label}, so it is compared on ${primary.label} instead`, 'warn');
      }
    } catch (err) {
      if (!(err instanceof ProbeInfraError)) throw err;
      log(`Could not run the revived package on ${label}: ${err.message}`, 'warn');
    }
  }

  let matched = 0;
  let mismatchCount = 0;
  let broken = 0;
  let compared = 0;
  const mismatches: VerificationItem[] = [];
  const brokenExamples: VerificationItem[] = [];
  const functionsSkipped = [...skipped];
  for (const name of Object.keys(inputs)) {
    const c = compareFunction(name, inputs[name] as Tagged[][], chosen.results[name], revivedResults[name]);
    if (c.skipped) {
      functionsSkipped.push({ name, reason: c.skipped });
      continue;
    }
    compared++;
    matched += c.matched;
    mismatchCount += c.mismatchCount;
    broken += c.brokenCount;
    for (const m of c.mismatches) if (mismatches.length < MAX_LISTED_MISMATCHES) mismatches.push(m);
    for (const b of c.broken) if (brokenExamples.length < 10) brokenExamples.push(b);
  }

  const verdict = decideVerdict({
    baselineLoaded: true,
    revivedLoaded: true,
    removed: diff.removed,
    changedKind: diff.changedKind,
    mismatchCount,
    propertiesChecked: matched + mismatchCount,
    propertiesMatched: matched,
    brokenCount: broken,
    baselineLabel: label,
    revivedLabel: revivedRuntime,
  });

  log(`Verification: ${verdict.status}. ${verdict.reasons[0] ?? ''}`, verdict.status === 'unsafe' ? 'warn' : 'info');
  return finish({
    ...base,
    status: verdict.status,
    safe: verdict.status === 'verified',
    reasons: verdict.reasons,
    baseline: label,
    revivedRuntime,
    removedExports: diff.removed,
    addedExports: diff.added,
    changedArity: diff.changedArity,
    changedKind: diff.changedKind,
    functionsCompared: compared,
    functionsSkipped,
    propertiesChecked: matched + mismatchCount,
    propertiesMatched: matched,
    mismatchCount,
    mismatches,
    brokenInBaseline: broken,
    brokenExamples,
  });
}
