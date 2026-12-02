import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { VerificationResult } from '@necromancer/shared';
import { installDependencies, measureRepo, type Measurement } from '../autopsy/measure';
import { applyCodemod, summarizeCodemod } from '../codemod/apply';
import { formatEvidence } from '../engine/prompt';
import { NODE_IMAGE } from '../repo/clone';
import { checkPackageJson, type PackageInfo } from '../repo/packageCheck';
import { buildReport } from '../report/report';
import { LocalRunner } from '../sandbox/local';
import { runVerification, type BaselineCandidate } from '../verification/verify';

const USAGE = `Reap Verify: revive an abandoned npm library and prove it still behaves the same. Every number comes from a command that ran.

Usage: node reap-verify.mjs <command> <directory> [options]

  autopsy <dir>     Install, run the tests, check vulnerabilities and outdated packages, compute a 0-100 vitality score.
                    --save <file>   keep the result for the report
  modernize <dir>   Rewrite removed Node.js APIs (util.isString and so on) into equivalent code. No model needed.
                    --dry-run       show what would change without writing
  verify <dir>      Run the original and the revived package side by side on the same generated inputs and compare.
                    --base <ref>    git commit or branch of the ORIGINAL code, from before your changes (required)
                    --seed <n>      reuse the inputs of an earlier run
                    --save <file>   keep the result for the report
  report <dir>      Build the Resurrection Report from saved results.
                    --before <file> --after <file> --verify <file> are required
                    --url <repo>  --attempts <n>  --agent <name>  --out <file>

Exit codes: 0 ok (verify: verified), 1 verify found a difference, 2 bad usage or a repo that cannot be handled,
3 verify could not decide.

WARNING: this runs the repository's own tests and code on THIS machine, with no sandbox. Use it only on code
you would run yourself, preferably on a git branch or a copy.`;

export class Usage extends Error {}

const runner = new LocalRunner();
const log = (m: string): void => console.error(`  ${m}`);

interface Flags {
  values: Record<string, string>;
  bools: Set<string>;
  positional: string[];
}

const VALUE_FLAGS = new Set(['save', 'base', 'seed', 'before', 'after', 'verify', 'url', 'attempts', 'agent', 'out']);
const BOOL_FLAGS = new Set(['dry-run', 'json', 'help']);

export function parseArgs(argv: string[]): Flags {
  const f: Flags = { values: {}, bools: new Set(), positional: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (!a.startsWith('--')) {
      f.positional.push(a);
      continue;
    }
    const name = a.slice(2);
    if (BOOL_FLAGS.has(name)) f.bools.add(name);
    else if (VALUE_FLAGS.has(name)) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Usage(`--${name} needs a value`);
      f.values[name] = v;
      i++;
    } else throw new Usage(`unknown option --${name}`);
  }
  return f;
}

function folder(path: string | undefined): string {
  if (!path) throw new Usage('give the repository folder');
  const dir = resolve(path);
  try {
    if (!statSync(dir).isDirectory()) throw new Error();
  } catch {
    throw new Usage(`not a folder: ${dir}`);
  }
  return dir;
}

async function git(dir: string, args: string[]): Promise<{ ok: boolean; out: string }> {
  const r = await runner.run({ image: NODE_IMAGE, cmd: ['git', '-c', 'safe.directory=*', ...args], workdir: dir, network: 'none', timeoutMs: 60_000 });
  return { ok: r.exitCode === 0, out: r.stdout };
}

function readPackage(dir: string): { info: PackageInfo; deps: { dependencies: number; devDependencies: number } } {
  let pkg: unknown;
  try {
    pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  } catch {
    throw new Usage('there is no readable package.json in this folder');
  }
  const check = checkPackageJson(pkg, existsSync(join(dir, 'package-lock.json')));
  if (!check.ok) throw new Usage(check.error);
  return { info: check.info, deps: { dependencies: check.info.dependencyCount, devDependencies: check.info.devDependencyCount } };
}

const readJson = <T>(path: string, what: string): T => {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    throw new Usage(`cannot read ${what}: ${path}`);
  }
};

// ---------- autopsy ----------

export interface AutopsyFile {
  version: 1;
  packageName: string;
  lastCommitDate: string | null;
  daysSinceLastCommit: number;
  measurement: Measurement;
}

async function autopsy(f: Flags): Promise<number> {
  const dir = folder(f.positional[1]);
  const { info, deps } = readPackage(dir);
  const last = await git(dir, ['log', '-1', '--format=%cI']);
  const lastCommitDate = last.ok && !Number.isNaN(Date.parse(last.out.trim())) ? last.out.trim() : null;
  const days = lastCommitDate ? Math.max(0, Math.floor((Date.now() - Date.parse(lastCommitDate)) / 86_400_000)) : 3650;

  const m = await measureRepo({ runner, repoDir: dir, hasLockfile: info.hasLockfile, daysSinceLastCommit: days, log }, deps);
  const file: AutopsyFile = { version: 1, packageName: info.name, lastCommitDate, daysSinceLastCommit: days, measurement: m };
  if (f.values.save) writeFileSync(resolve(f.values.save), JSON.stringify(file, null, 2));

  if (f.bools.has('json')) {
    console.log(JSON.stringify(file, null, 2));
    return 0;
  }
  const t = m.tests;
  const a = m.audit;
  console.log(`Autopsy of ${info.name || dir}`);
  console.log(`  Last commit: ${lastCommitDate ?? 'unknown'} (${days} days ago)`);
  console.log(`  Install: ${m.installOk ? 'ok' : 'FAILED'} (${m.installCommand})`);
  console.log(`  Tests: ${t.passed} passed, ${t.failed} failed of ${t.total} (${t.framework}${t.timedOut ? ', timed out' : ''})`);
  console.log(`  Vulnerabilities: ${a ? `${a.critical} critical, ${a.high} high, ${a.moderate} moderate, ${a.low} low` : 'unavailable'}`);
  console.log(`  Outdated dependencies: ${m.outdated ?? 'unknown'} of ${m.totalDeps}`);
  const s = m.score;
  console.log(`  Vitality: ${s.total}/100 (tests ${s.tests}/40, vulnerabilities ${s.vulnerabilities}/20, outdated ${s.outdated}/15, Node 24 ${s.nodeCompat}/15, freshness ${s.freshness}/10)`);
  if (!m.installOk || t.failed > 0 || t.timedOut) {
    console.log('\nWhat failed (end of the output):');
    console.log(m.tests.outputTail.trim() ? m.tests.outputTail.slice(-3000) : '(no output)');
  }
  return 0;
}

// ---------- modernize ----------

function modernize(f: Flags): number {
  const dir = folder(f.positional[1]);
  const dryRun = f.bools.has('dry-run');
  const r = applyCodemod(dir, { dryRun });
  if (f.bools.has('json')) {
    console.log(JSON.stringify({ dryRun, ...r, summary: summarizeCodemod(r) }, null, 2));
    return 0;
  }
  console.log(`${dryRun ? 'Would rewrite' : 'Rewrote'}: ${summarizeCodemod(r)}`);
  for (const file of r.files) console.log(`  ${file.path}: ${Object.entries(file.changes).map(([k, n]) => `${k} x${n}`).join(', ')}`);
  for (const s of r.skipped) console.log(`  left alone: ${s.path} (${s.reason})`);
  console.log(`Scanned ${r.scanned} source files. Test files, node_modules and .git are never touched.`);
  return 0;
}

// ---------- verify ----------

export interface VerifyFile {
  version: 1;
  base: string;
  result: VerificationResult;
}

const SAFE_REF = /^[A-Za-z0-9][A-Za-z0-9._/~^@{}-]*$/;

/** Newest first. The revived code runs on the first entry, which is the Node that is running this script. */
export function localLadder(currentMajor = Number(process.versions.node.split('.')[0])): BaselineCandidate[] {
  const older = [22, 16].filter((v) => v !== currentMajor).map((v) => ({ image: `necromancer-node:${v}`, label: `Node ${v}` }));
  return [{ image: 'necromancer-node:latest', label: `Node ${currentMajor}` }, ...older];
}

async function verify(f: Flags): Promise<number> {
  const dir = folder(f.positional[1]);
  const { info } = readPackage(dir);
  const ref = f.values.base;
  if (!ref) throw new Usage('--base <git ref> is required: the commit of the original code, from before your changes');
  if (!SAFE_REF.test(ref)) throw new Usage('--base is not a valid git reference');
  const seed = f.values.seed === undefined ? undefined : Number(f.values.seed);
  if (seed !== undefined && (!Number.isInteger(seed) || seed < 1 || seed > 2 ** 31 - 1)) throw new Usage('--seed must be a whole number from 1 to 2147483647');

  const sha = await git(dir, ['rev-parse', '--verify', `${ref}^{commit}`]);
  const commit = sha.out.trim();
  if (!sha.ok || !/^[0-9a-f]{40,64}$/.test(commit)) throw new Usage(`"${ref}" is not a commit in this repository. Commit the original code before you change anything, then pass that commit.`);

  if (!existsSync(join(dir, 'node_modules'))) {
    log('node_modules is missing, installing dependencies first');
    const i = await installDependencies(runner, dir, info.hasLockfile, log);
    if (!i.ok) throw new Usage('dependencies could not be installed, so the revived package cannot be loaded');
  }

  const workspace = mkdtempSync(join(tmpdir(), 'necromancer-verify-'));
  try {
    symlinkSync(realpathSync(dir), join(workspace, 'repo'));
    const result = await runVerification({
      runner, workspace, repoDir: dir, originCommit: commit, seed, ladder: localLadder(),
      emit: (e) => { if (e.type === 'log') log(e.message); },
    });
    if (f.values.save) writeFileSync(resolve(f.values.save), JSON.stringify({ version: 1, base: commit, result } satisfies VerifyFile, null, 2));

    if (f.bools.has('json')) console.log(JSON.stringify({ version: 1, base: commit, result }, null, 2));
    else printVerification(result);
    return result.status === 'verified' ? 0 : result.status === 'unsafe' ? 1 : 3;
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

function printVerification(r: VerificationResult): void {
  console.log(`Verification: ${r.status.toUpperCase()}`);
  for (const reason of r.reasons) console.log(`  ${reason}`);
  console.log(`  Original ran on ${r.baseline}, revived code on ${r.revivedRuntime}. Seed ${r.seed}.`);
  console.log(`  Calls checked ${r.propertiesChecked}, same result ${r.propertiesMatched}, differences ${r.mismatchCount}. Functions compared ${r.functionsCompared}.`);
  const evidence = formatEvidence({ mismatches: r.mismatches, removedExports: r.removedExports, changedKind: r.changedKind });
  if (evidence) {
    console.log('\nDifferences (original vs revived):');
    console.log(evidence);
    console.log(`\nRestore the original behavior for each case, keep the tests passing, then run verify again with --seed ${r.seed} so the inputs are the same.`);
  }
}

// ---------- report ----------

async function report(f: Flags): Promise<number> {
  const dir = folder(f.positional[1]);
  for (const k of ['before', 'after', 'verify']) if (!f.values[k]) throw new Usage(`--${k} <file> is required`);
  const before = readJson<AutopsyFile>(resolve(f.values.before as string), 'the "before" autopsy');
  const after = readJson<AutopsyFile>(resolve(f.values.after as string), 'the "after" autopsy');
  const ver = readJson<VerifyFile>(resolve(f.values.verify as string), 'the verification result');
  if (before.version !== 1 || after.version !== 1 || ver.version !== 1) throw new Usage('these files were made by a different version of this script');

  const tracked = await git(dir, ['diff', '--name-only', '-z', ver.base]);
  const fresh = await git(dir, ['ls-files', '--others', '--exclude-standard', '-z']);
  const lockAtBase = await git(dir, ['cat-file', '-e', `${ver.base}:package-lock.json`]);
  const changedFiles = [...tracked.out.split('\0'), ...fresh.out.split('\0')]
    .filter((p) => p && !p.startsWith('node_modules/') && (lockAtBase.ok || p !== 'package-lock.json'));

  const attempts = f.values.attempts === undefined ? 0 : Number(f.values.attempts);
  if (!Number.isInteger(attempts) || attempts < 0 || attempts > 1000) throw new Usage('--attempts must be a whole number');
  const md = buildReport({
    repoUrl: f.values.url ?? `local folder ${dir}`,
    packageName: after.packageName,
    daysSinceLastCommit: before.daysSinceLastCommit,
    lastCommitDate: before.lastCommitDate,
    latestNpmRelease: null,
    before: before.measurement,
    after: after.measurement,
    steps: [],
    iterations: attempts,
    stoppedBecause: 'the agent finished',
    corrections: [],
    verification: ver.result,
    changedFiles,
    engineName: f.values.agent ?? 'an AI agent using the reap-verify skill',
    generatedAt: new Date().toISOString(),
  });
  if (f.values.out) {
    writeFileSync(resolve(f.values.out), md);
    console.log(`Report written to ${resolve(f.values.out)}`);
  } else console.log(md);
  return 0;
}

// ---------- main ----------

export async function main(argv: string[]): Promise<number> {
  const f = parseArgs(argv);
  const command = f.positional[0];
  if (f.bools.has('help') || !command || command === 'help') {
    console.log(USAGE);
    return command || f.bools.has('help') ? 0 : 2;
  }
  switch (command) {
    case 'autopsy': return autopsy(f);
    case 'modernize': return modernize(f);
    case 'verify': return verify(f);
    case 'report': return report(f);
    default: throw new Usage(`unknown command "${command.slice(0, 30)}"`);
  }
}
