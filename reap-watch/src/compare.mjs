/** Pure comparison of two parsed scan results. */

export const KINDS = ['unused-file', 'vulnerable-dependency', 'oversized-file', 'old-comment'];

/** Identity of a finding. */
export function findingId(f) {
  if (f && typeof f.id === 'string' && f.id !== '') return f.id;
  return `${f?.kind}:${f?.path ?? f?.title}:${f?.line ?? ''}`;
}

function countByKind(findings) {
  const c = {};
  for (const k of KINDS) c[k] = 0;
  for (const f of findings) c[f.kind] = (c[f.kind] ?? 0) + 1;
  return c;
}

/**
 * @param {object|null} previous parsed scan result, or null on first run
 * @param {object} current parsed scan result
 * @param {{ignoreFixedKinds?: string[]}} [opts] kinds never reported as fixed
 *   (used when the check for that kind was skipped in the current run)
 */
export function compare(previous, current, opts = {}) {
  const cur = (current?.findings ?? []).map((f) => ({ ...f, id: findingId(f) }));
  const firstRun = previous == null;
  const prev = firstRun ? [] : (previous.findings ?? []).map((f) => ({ ...f, id: findingId(f) }));
  const prevIds = new Set(prev.map((f) => f.id));
  const curIds = new Set(cur.map((f) => f.id));
  const ignore = new Set(opts.ignoreFixedKinds ?? []);

  const added = cur.filter((f) => !prevIds.has(f.id));
  const fixed = prev.filter((f) => !curIds.has(f.id) && !ignore.has(f.kind));
  const unchanged = cur.filter((f) => prevIds.has(f.id));

  const now = countByKind(cur);
  const before = countByKind(prev);
  const countChange = {};
  for (const k of new Set([...Object.keys(now), ...Object.keys(before)])) {
    countChange[k] = { before: before[k] ?? 0, now: now[k] ?? 0, delta: (now[k] ?? 0) - (before[k] ?? 0) };
  }
  return { firstRun, new: added, fixed, unchanged, countChange, counts: now, total: cur.length };
}
