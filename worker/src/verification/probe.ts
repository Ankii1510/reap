import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SandboxRunner } from '../sandbox/types';
import type { FnProbe } from './compare';
import type { ExportInfo } from './exports';
import type { Tagged } from './inputs';

const HARNESS_SRC = join(dirname(fileURLToPath(import.meta.url)), 'harness.cjs');
const MARK = '@@NECRO@@';

/** The probe could not run at all (image missing, container error). Not a verdict about the package. */
export class ProbeInfraError extends Error {}

export interface ListResult {
  loaded: boolean;
  error?: string;
  exports: ExportInfo[];
}

export function prepareProbeDir(dir: string): void {
  mkdirSync(dir, { recursive: true });
  copyFileSync(HARNESS_SRC, join(dir, 'harness.cjs'));
  chmodSync(join(dir, 'harness.cjs'), 0o644);
  chmodSync(dir, 0o755);
}

export function writeInputs(dir: string, fns: Record<string, Tagged[][]>, timeoutMs = 5000): void {
  const file = join(dir, 'inputs.json');
  writeFileSync(file, JSON.stringify({ timeoutMs, fns }));
  chmodSync(file, 0o644);
}

function parseMarker(stdout: string): unknown {
  const line = stdout.split('\n').reverse().find((l) => l.startsWith(MARK));
  if (!line) return null;
  try {
    return JSON.parse(line.slice(MARK.length));
  } catch {
    return null;
  }
}

async function runHarness(runner: SandboxRunner, image: string, treeDir: string, probeDir: string, args: string[], timeoutMs: number): Promise<unknown> {
  const r = await runner.run({
    image,
    cmd: ['node', '/probe/harness.cjs', ...args],
    workdir: treeDir,
    readOnlyWorkdir: true,
    mounts: [{ host: probeDir, container: '/probe', readOnly: true }],
    network: 'none',
    timeoutMs,
  });
  if (r.timedOut) throw new ProbeInfraError(`probe timed out on ${image}`);
  // A cut-off result is not valid JSON, so say so first instead of calling it "no result".
  if (r.truncated) throw new ProbeInfraError(`probe output was too large on ${image}`);
  const data = parseMarker(r.stdout);
  if (data === null || typeof data !== 'object') {
    throw new ProbeInfraError(`probe produced no result on ${image} (exit code ${r.exitCode}): ${r.stderr.trim().slice(0, 200)}`);
  }
  return data;
}

/** Loads the package and lists its exports. */
export async function listExports(runner: SandboxRunner, image: string, treeDir: string, probeDir: string): Promise<ListResult> {
  const data = (await runHarness(runner, image, treeDir, probeDir, ['list', '/work'], 60_000)) as Partial<ListResult>;
  if (data.loaded && Array.isArray(data.exports)) return { loaded: true, exports: data.exports };
  return { loaded: false, error: typeof data.error === 'string' ? data.error : 'unknown error', exports: [] };
}

/** Runs every function listed in `inputs.json` and returns what each one did. */
export async function runFunctions(runner: SandboxRunner, image: string, treeDir: string, probeDir: string, totalTimeoutMs = 300_000): Promise<Record<string, FnProbe>> {
  const data = (await runHarness(runner, image, treeDir, probeDir, ['run', '/work', '/probe/inputs.json'], totalTimeoutMs)) as {
    results?: Record<string, FnProbe>;
  };
  if (!data.results || typeof data.results !== 'object') throw new ProbeInfraError(`probe returned no results on ${image}`);
  return data.results;
}
