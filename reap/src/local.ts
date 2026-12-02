import { execFile } from 'node:child_process';
import { lstat, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { RepoSnapshot } from '../../web/src/analyzer/analyze';
import { isSourcePath } from '../../web/src/analyzer/graph';
import { isCodePath } from '../../web/src/analyzer/languages';
import { isManifestPath } from '../../web/src/analyzer/manifests';

const exec = promisify(execFile);

export const LOCAL_LIMITS = { maxSourceFiles: 1500, maxFileBytes: 300_000, maxLockfileBytes: 3_000_000, maxNestedConfigs: 50 } as const;

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage', '.turbo', '.cache']);

export class LocalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LocalError';
  }
}

/** A path from git or from a walk that stays inside the folder: relative, no `..`, no NUL. */
export function isInsidePath(path: string): boolean {
  if (path === '' || path.includes('\0') || path.startsWith('/') || /^[A-Za-z]:/.test(path)) return false;
  return !path.split('/').includes('..');
}

async function gitFiles(dir: string): Promise<string[] | null> {
  try {
    const { stdout } = await exec('git', ['-C', dir, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { maxBuffer: 64 * 1024 * 1024 });
    return stdout.split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

async function walk(dir: string, prefix = '', out: string[] = []): Promise<string[]> {
  for (const entry of await readdir(join(dir, prefix), { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) await walk(dir, rel, out);
    } else if (entry.isFile()) out.push(rel);
  }
  return out;
}

async function readIfSmall(dir: string, rel: string, max: number): Promise<string | undefined> {
  try {
    const full = join(dir, rel);
    const st = await lstat(full);
    if (!st.isFile() || st.size > max) return undefined;
    return await readFile(full, 'utf8');
  } catch {
    return undefined;
  }
}

/** Builds the analyzer's input from a folder. It only lists and reads files. It never runs code from the folder. */
export async function readLocalSnapshot(dir: string): Promise<RepoSnapshot> {
  let info;
  try {
    info = await stat(dir);
  } catch {
    throw new LocalError(`The folder ${JSON.stringify(dir)} does not exist.`);
  }
  if (!info.isDirectory()) throw new LocalError(`${JSON.stringify(dir)} is not a folder.`);

  const fromGit = await gitFiles(dir);
  const paths = (fromGit ?? (await walk(dir))).filter(isInsidePath);

  const candidates = paths.filter((p) => isSourcePath(p) || isCodePath(p));
  candidates.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  const chosen = candidates.slice(0, LOCAL_LIMITS.maxSourceFiles);
  let skipped = candidates.length - chosen.length;

  const sources = new Map<string, string>();
  for (const rel of chosen) {
    const text = await readIfSmall(dir, rel, LOCAL_LIMITS.maxFileBytes);
    if (text === undefined) skipped++;
    else sources.set(rel, text);
  }

  // Packages inside the folder (a monorepo) have their own package.json and tsconfig.json.
  const readNested = async (name: string): Promise<Map<string, string>> => {
    const out = new Map<string, string>();
    const found = paths
      .filter((p) => p.endsWith(`/${name}`) && !/(^|\/)(node_modules|dist|build|\.next)\//.test(p))
      .sort((a, b) => a.split('/').length - b.split('/').length)
      .slice(0, LOCAL_LIMITS.maxNestedConfigs);
    for (const p of found) {
      const text = await readIfSmall(dir, p, LOCAL_LIMITS.maxFileBytes);
      if (text !== undefined) out.set(p.slice(0, -(name.length + 1)), text);
    }
    return out;
  };

  const readManifests = async (): Promise<Map<string, string>> => {
    const out = new Map<string, string>();
    const found = paths.filter(isManifestPath).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b)).slice(0, LOCAL_LIMITS.maxNestedConfigs);
    for (const p of found) {
      const text = await readIfSmall(dir, p, LOCAL_LIMITS.maxLockfileBytes);
      if (text !== undefined) out.set(p, text);
    }
    return out;
  };

  const useGit = fromGit !== null;
  return {
    name: dir.split('/').filter(Boolean).pop() ?? dir,
    paths,
    sources,
    packageJson: await readIfSmall(dir, 'package.json', LOCAL_LIMITS.maxFileBytes),
    lockfile: await readIfSmall(dir, 'package-lock.json', LOCAL_LIMITS.maxLockfileBytes),
    tsconfig: await readIfSmall(dir, 'tsconfig.json', LOCAL_LIMITS.maxFileBytes),
    manifests: await readManifests(),
    packageJsons: await readNested('package.json'),
    tsconfigs: await readNested('tsconfig.json'),
    skippedFiles: skipped,
    async lastChanged(path: string): Promise<Date | null> {
      if (!useGit) return null;
      try {
        const { stdout } = await exec('git', ['-C', dir, 'log', '-1', '--format=%cI', '--', path]);
        const text = stdout.trim();
        return text ? new Date(text) : null;
      } catch {
        return null;
      }
    },
  };
}
