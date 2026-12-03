import { join } from 'node:path';
import { parseRepo } from './validate.mjs';
import { compare } from './compare.mjs';
import { syncClone, scan, TIMEOUT_MS } from './scan.mjs';
import {
  loadRepos, cacheDir, outDir, latestSnapshot, writeSnapshot, writeAtomic, acquireLock,
} from './store.mjs';
import { renderDigest, renderHtml, newVulnCount } from './render.mjs';

const VULN = 'vulnerable-dependency';

/** True when the scan says the OSV check did not run. */
function skippedVuln(scanResult, offline) {
  return offline || scanResult.notes.some((n) => /vulnerability check was skipped/i.test(String(n)));
}

async function scanOne(id, { offline }) {
  const repo = parseRepo(id);
  const prev = latestSnapshot(id);
  const lastSuccess = prev?.scannedAt;
  if (!repo.ok) return { repo: id, ok: false, error: repo.error, lastSuccess };
  const deadline = Date.now() + TIMEOUT_MS;
  try {
    await syncClone(repo, cacheDir(id), deadline);
    const result = await scan(cacheDir(id), { offline, deadline });
    const scannedAt = new Date().toISOString();
    const vulnSkipped = skippedVuln(result, offline);
    const cmp = compare(prev?.scan ?? null, result, { ignoreFixedKinds: vulnSkipped ? [VULN] : [] });
    writeSnapshot(id, { repo: id, scannedAt, offline: !!offline, vulnSkipped, scan: result });
    return { repo: id, ok: true, scannedAt, scan: result, cmp, offline: !!offline, vulnSkipped, lastSuccess };
  } catch (e) {
    const msg = e.killed ? 'timed out after 5 minutes' : String(e.message || e).split('\n')[0].slice(0, 300);
    return { repo: id, ok: false, error: msg, lastSuccess };
  }
}

/**
 * @returns {Promise<{code:number, message:string, results?:object[]}>}
 */
export async function runAll({ offline = false, only = null } = {}) {
  let repos = loadRepos();
  if (only) {
    const p = parseRepo(only);
    if (!p.ok) return { code: 2, message: p.error };
    if (!repos.includes(p.id)) return { code: 2, message: `${p.id} is not being watched` };
    repos = [p.id];
  }
  if (!repos.length) return { code: 2, message: 'No repositories are watched. Use: add <repo>' };
  const release = acquireLock();
  if (!release) return { code: 2, message: 'Another run is in progress (run.lock exists).' };
  try {
    const results = [];
    for (const id of repos) results.push(await scanOne(id, { offline }));
    const date = new Date().toISOString();
    writeAtomic(join(outDir(), 'digest.md'), renderDigest(results, date));
    writeAtomic(join(outDir(), 'index.html'), renderHtml(results, date));
    const failed = results.filter((r) => !r.ok).length;
    const newVulns = results.reduce((n, r) => n + newVulnCount(r), 0);
    let code = 0;
    if (failed === results.length) code = 3;
    else if (newVulns > 0) code = 1;
    const message = `${results.length} repositories, ${failed} failed, ${newVulns} new vulnerable dependencies. Digest: ${join(outDir(), 'digest.md')}`;
    return { code, message, results };
  } finally {
    release();
  }
}
