import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { analyze } from '../../web/src/analyzer/analyze';
import { toChecklist } from '../../web/src/analyzer/checklist';
import { revive as reviveSources, type ReviveResult } from '../../web/src/analyzer/revive';
import { KIND_LABEL, KIND_ORDER, type ScanResult } from '../../web/src/analyzer/types';
import { isInsidePath, LocalError, readLocalSnapshot } from './local';

export { LocalError };

const offlineFetch = (): Promise<Response> => Promise.reject(new Error('offline'));

export async function scan(dir: string, opts: { offline?: boolean; now?: Date } = {}): Promise<ScanResult> {
  const snapshot = await readLocalSnapshot(dir);
  const result = await analyze(snapshot, {
    fetch: opts.offline ? offlineFetch : (i, init) => fetch(i, init),
    now: opts.now,
    maxDateLookups: 200,
  });
  if (opts.offline) {
    result.notes = result.notes.filter((n) => !n.includes('OSV.dev'));
    result.notes.push('The vulnerability check was skipped because --offline was given.');
  }
  return result;
}

export async function revive(dir: string): Promise<ReviveResult> {
  const snapshot = await readLocalSnapshot(dir);
  return reviveSources(snapshot.sources);
}

/**
 * Writes the revived files. Only files named in the result are written, each must stay inside `dir`,
 * must not be a symbolic link, and must still hold the text that the patch was made from.
 */
export async function applyRevive(dir: string, result: ReviveResult): Promise<{ written: string[]; refused: { path: string; reason: string }[] }> {
  const root = await realpath(resolve(dir));
  const written: string[] = [];
  const refused: { path: string; reason: string }[] = [];
  for (const f of result.files) {
    if (!isInsidePath(f.path)) {
      refused.push({ path: f.path, reason: 'path is outside the folder' });
      continue;
    }
    const full = resolve(root, f.path);
    if (!full.startsWith(root + sep)) {
      refused.push({ path: f.path, reason: 'path is outside the folder' });
      continue;
    }
    try {
      const st = await lstat(full);
      if (!st.isFile()) {
        refused.push({ path: f.path, reason: 'not a regular file' });
        continue;
      }
      if ((await readFile(full, 'utf8')) !== f.before) {
        refused.push({ path: f.path, reason: 'the file changed since it was scanned' });
        continue;
      }
      await writeFile(full, f.after);
      written.push(f.path);
    } catch {
      refused.push({ path: f.path, reason: 'could not be written' });
    }
  }
  return { written, refused };
}

export async function checklist(dir: string, opts: { offline?: boolean } = {}): Promise<string> {
  return toChecklist(await scan(dir, opts));
}

/** One line such as `2 tombstones, 4 zombies, 1 haunted house, 3 ghosts`. */
export function summarizeScan(r: ScanResult): string {
  return KIND_ORDER.map((k) => {
    const n = r.findings.filter((f) => f.kind === k).length;
    return `${n} ${(n === 1 ? KIND_LABEL[k].creature : KIND_LABEL[k].plural).toLowerCase()}`;
  }).join(', ');
}
