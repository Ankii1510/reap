import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const pexec = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const CLI = join(ROOT, 'bin', 'reap-watch.mjs');
export const FAKE = join(dirname(fileURLToPath(import.meta.url)), 'fake-scanner.mjs');

export const tmp = (p = 'rw-') => mkdtempSync(join(tmpdir(), p));

export function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' });
}

/** Create a local git repository with the given files and one commit. */
export function makeRepo(files) {
  const dir = tmp('rw-repo-');
  git(dir, 'init', '-q');
  updateRepo(dir, files, 'init');
  return dir;
}

export function updateRepo(dir, files, msg = 'update') {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', msg);
}

export const vuln = (name) => ({
  id: `vulnerable-dependency:PyPI:${name}`, kind: 'vulnerable-dependency', title: `${name}@1.0`,
  path: null, reason: 'known advisories', command: `pip uninstall ${name}`, altCommand: `pip install --upgrade ${name}`,
});
export const oversized = (p) => ({ id: `oversized-file:${p}`, kind: 'oversized-file', title: p, path: p, reason: 'long' });

/** Canned scan result, stored in the watched repo as canned.json. */
export const canned = (findings) => ({
  'canned.json': JSON.stringify({ repo: 'x', stats: { treeFiles: 1, sourceFiles: 1, skippedFiles: 0, dependencies: 1, undatedComments: 0, languages: {} }, notes: ['canned note'], findings }),
});

/** Run the CLI. Resolves to { code, stdout, stderr } and never rejects on a non-zero exit. */
export async function cli(home, args, env = {}) {
  try {
    const r = await pexec(process.execPath, [CLI, ...args], { env: { ...process.env, REAP_WATCH_HOME: home, REAP_WATCH_SCANNER: FAKE, ...env } });
    return { code: 0, stdout: r.stdout, stderr: r.stderr };
  } catch (e) {
    return { code: e.code, stdout: e.stdout, stderr: e.stderr };
  }
}
