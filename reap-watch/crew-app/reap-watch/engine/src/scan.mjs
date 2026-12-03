import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const run = promisify(execFile);
export const TIMEOUT_MS = 5 * 60 * 1000;
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0' };

async function git(args, cwd, timeout) {
  return run('git', args, { cwd, timeout, env: GIT_ENV, maxBuffer: 16 * 1024 * 1024 });
}

/** Get or update a shallow clone in `dir`. `deadline` is epoch ms. */
export async function syncClone(repo, dir, deadline) {
  const left = () => Math.max(1000, deadline - Date.now());
  if (existsSync(resolve(dir, '.git'))) {
    await git(['fetch', '--depth', '50', 'origin', 'HEAD'], dir, left());
    await git(['reset', '--hard', 'FETCH_HEAD'], dir, left());
  } else {
    const url = repo.kind === 'local' ? `file://${repo.url}` : repo.url;
    await git(['clone', '--depth', '50', '--', url, dir], undefined, left());
  }
}

const REAP = fileURLToPath(new URL('../vendor/reap.mjs', import.meta.url));

/** Run the scanner on `dir`. Returns the parsed JSON or throws. */
export async function scan(dir, { offline, deadline }) {
  const fake = process.env.REAP_WATCH_SCANNER;
  const args = fake ? [fake, dir, '--json'] : [REAP, 'scan', dir, '--json'];
  if (offline) args.push('--offline');
  let stdout;
  try {
    ({ stdout } = await run(process.execPath, args, {
      timeout: Math.max(1000, deadline - Date.now()),
      maxBuffer: 64 * 1024 * 1024,
    }));
  } catch (e) {
    if (e.killed) throw new Error('scan timed out');
    throw new Error(`scanner failed (exit ${e.code}): ${String(e.stderr || e.message).trim().slice(0, 300)}`);
  }
  let j;
  try {
    j = JSON.parse(stdout);
  } catch {
    throw new Error('scanner did not print valid JSON');
  }
  if (!j || typeof j !== 'object' || !Array.isArray(j.findings)) {
    throw new Error('scanner JSON has no findings array');
  }
  return { repo: j.repo, stats: j.stats ?? {}, notes: Array.isArray(j.notes) ? j.notes : [], findings: j.findings };
}
