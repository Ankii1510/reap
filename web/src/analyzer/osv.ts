import type { Dependency } from './deps';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface Vulnerability {
  id: string;
  summary: string;
  severity: string | null;
}

export interface VulnerableDependency {
  dependency: Dependency;
  /** All advisory ids that OSV lists for this exact version. */
  ids: string[];
  /** Details for up to `DETAIL_PER_PACKAGE` of them. */
  details: Vulnerability[];
}

const BATCH_URL = 'https://api.osv.dev/v1/querybatch';
const VULN_URL = 'https://api.osv.dev/v1/vulns/';
const CHUNK = 500;
const DETAIL_PER_PACKAGE = 3;
const DETAIL_TOTAL = 40;

async function json(res: Response): Promise<unknown> {
  if (!res.ok) throw new Error(`OSV answered ${res.status}`);
  return res.json();
}

/** Asks OSV.dev which of the exact package versions have known advisories. Throws when OSV cannot be reached. */
export async function findVulnerable(deps: readonly Dependency[], fetchFn: FetchLike, signal?: AbortSignal): Promise<VulnerableDependency[]> {
  const hits: { dependency: Dependency; ids: string[] }[] = [];
  for (let i = 0; i < deps.length; i += CHUNK) {
    const chunk = deps.slice(i, i + CHUNK);
    const body = { queries: chunk.map((d) => ({ package: { name: d.name, ecosystem: d.ecosystem }, version: d.version })) };
    const res = await fetchFn(BATCH_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
    const data = (await json(res)) as { results?: { vulns?: { id?: string }[] }[] };
    chunk.forEach((dependency, k) => {
      const ids = (data.results?.[k]?.vulns ?? []).map((v) => v.id).filter((id): id is string => typeof id === 'string');
      if (ids.length > 0) hits.push({ dependency, ids });
    });
  }

  let budget = DETAIL_TOTAL;
  const out: VulnerableDependency[] = [];
  for (const hit of hits) {
    const details: Vulnerability[] = [];
    for (const id of hit.ids.slice(0, DETAIL_PER_PACKAGE)) {
      if (budget <= 0) break;
      budget--;
      try {
        const d = (await json(await fetchFn(VULN_URL + encodeURIComponent(id), { signal }))) as { summary?: unknown; details?: unknown; database_specific?: { severity?: unknown } };
        const summary = typeof d.summary === 'string' ? d.summary : typeof d.details === 'string' ? d.details.split('\n')[0] ?? '' : '';
        const severity = typeof d.database_specific?.severity === 'string' ? d.database_specific.severity : null;
        details.push({ id, summary: summary.slice(0, 200), severity });
      } catch (e) {
        if (signal?.aborted) throw e;
        details.push({ id, summary: '', severity: null });
      }
    }
    out.push({ ...hit, details });
  }
  return out;
}
