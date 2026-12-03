import {
  mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, existsSync,
  openSync, closeSync, unlinkSync, statSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';

export function dataDir() {
  return resolve(process.env.REAP_WATCH_HOME || './data');
}

export function safeName(repoId) {
  const base = repoId.replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^\.+/, '').slice(-60) || 'repo';
  const h = createHash('sha1').update(repoId).digest('hex').slice(0, 8);
  return `${base}-${h}`;
}

export function writeAtomic(file, text) {
  mkdirSync(resolve(file, '..'), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

const reposFile = () => join(dataDir(), 'repos.json');

export class DataError extends Error {}

export function loadRepos() {
  const f = reposFile();
  if (!existsSync(f)) return [];
  let j;
  try {
    j = JSON.parse(readFileSync(f, 'utf8'));
  } catch (e) {
    throw new DataError(`${f} is not valid JSON: ${e.message}`);
  }
  if (!j || !Array.isArray(j.repos) || !j.repos.every((r) => typeof r === 'string')) {
    throw new DataError(`${f} must look like {"repos": ["owner/name"]}`);
  }
  return j.repos;
}

export function saveRepos(repos) {
  writeAtomic(reposFile(), JSON.stringify({ repos }, null, 2) + '\n');
}

export const historyDir = (repoId) => join(dataDir(), 'history', safeName(repoId));
export const cacheDir = (repoId) => join(dataDir(), 'cache', safeName(repoId));
export const outDir = () => join(dataDir(), 'out');

/** Snapshot file names sorted oldest to newest. */
export function listSnapshots(repoId) {
  const d = historyDir(repoId);
  if (!existsSync(d)) return [];
  return readdirSync(d).filter((n) => n.endsWith('.json')).sort();
}

export function readSnapshot(repoId, name) {
  try {
    const j = JSON.parse(readFileSync(join(historyDir(repoId), name), 'utf8'));
    if (j && typeof j === 'object' && j.scan && Array.isArray(j.scan.findings)) return j;
  } catch { /* unreadable snapshot is skipped */ }
  return null;
}

/** Latest readable snapshot, skipping the `skip` newest readable ones. */
export function latestSnapshot(repoId, skip = 0) {
  const out = [];
  for (const n of listSnapshots(repoId).reverse()) {
    const s = readSnapshot(repoId, n);
    if (s) out.push(s);
    if (out.length > skip) return out[skip];
  }
  return null;
}

export function writeSnapshot(repoId, snapshot) {
  const stamp = snapshot.scannedAt.replace(/:/g, '-');
  writeAtomic(join(historyDir(repoId), `${stamp}.json`), JSON.stringify(snapshot, null, 2) + '\n');
}

/** Exclusive lock so two scheduled runs cannot overlap. Stale after 2 hours. */
export function acquireLock() {
  const f = join(dataDir(), 'run.lock');
  mkdirSync(dataDir(), { recursive: true });
  try {
    if (existsSync(f) && Date.now() - statSync(f).mtimeMs > 2 * 3600 * 1000) unlinkSync(f);
    const fd = openSync(f, 'wx');
    writeFileSync(fd, String(process.pid));
    closeSync(fd);
  } catch (e) {
    if (e.code === 'EEXIST') return null;
    throw e;
  }
  return () => { try { unlinkSync(f); } catch { /* ignore */ } };
}
