import { isSourcePath } from './graph';
import { isCodePath } from './languages';
import { isManifestPath } from './manifests';
import type { RepoSnapshot } from './analyze';
import type { FetchLike } from './osv';
import type { Progress } from './types';

export interface RepoRef {
  owner: string;
  repo: string;
}

export class ScanError extends Error {
  constructor(
    message: string,
    readonly kind: 'invalid-url' | 'not-found' | 'rate-limit' | 'network' | 'too-large',
  ) {
    super(message);
    this.name = 'ScanError';
  }
}

/** Limits that keep a scan inside GitHub's unauthenticated budget of 60 API requests an hour. */
export const LIMITS = {
  maxSourceFiles: 400,
  maxFileBytes: 300_000,
  maxLockfileBytes: 3_000_000,
  concurrency: 8,
  maxNestedConfigs: 25,
  maxManifests: 30,
} as const;

const SEGMENT = /^[A-Za-z0-9_.-]+$/;

/** Accepts `https://github.com/owner/repo`, with `.git`, a trailing path or a trailing slash, and plain `owner/repo`. */
export function parseRepoUrl(input: string): RepoRef | null {
  let text = input.trim();
  if (text === '') return null;
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/(.+)$/i.exec(text);
  if (m) text = m[1] as string;
  else if (/^[a-z][a-z0-9+.-]*:/i.test(text) || text.includes('@')) return null;
  const [owner, rawRepo] = text.split(/[/?#]/);
  const repo = rawRepo?.replace(/\.git$/i, '');
  if (!owner || !repo || owner === '.' || owner === '..' || repo === '.' || repo === '..') return null;
  if (!SEGMENT.test(owner) || !SEGMENT.test(repo)) return null;
  return { owner, repo };
}

interface TreeEntry {
  path: string;
  type: string;
  size?: number;
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

async function mapPool<T, R>(items: readonly T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}

export interface GitHubOptions {
  fetch: FetchLike;
  /** Optional token. It raises the request limit and is sent only to api.github.com. */
  token?: string;
  signal?: AbortSignal;
  onProgress?: (p: Progress) => void;
}

/** Reads a public repository through the GitHub REST API (file list) and raw.githubusercontent.com (file contents), straight from the browser. */
export async function fetchSnapshot(ref: RepoRef, opts: GitHubOptions): Promise<RepoSnapshot> {
  const progress = opts.onProgress ?? (() => undefined);
  const api = async (path: string): Promise<Response> => {
    let res: Response;
    try {
      res = await opts.fetch(`https://api.github.com${path}`, {
        signal: opts.signal,
        headers: { accept: 'application/vnd.github+json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
      });
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      throw new ScanError('GitHub could not be reached. Check your connection and try again.', 'network');
    }
    if (res.status === 404) throw new ScanError('That repository was not found. It may be private, renamed or misspelled.', 'not-found');
    if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
      const reset = Number(res.headers.get('x-ratelimit-reset'));
      const when = Number.isFinite(reset) && reset > 0 ? ` The limit resets at ${new Date(reset * 1000).toLocaleTimeString()}.` : '';
      throw new ScanError(`GitHub's request limit for this connection is used up.${when} Adding a token in the options raises it.`, 'rate-limit');
    }
    if (!res.ok) throw new ScanError(`GitHub answered with status ${res.status}.`, 'network');
    return res;
  };
  const raw = async (branch: string, path: string, maxBytes: number): Promise<string | null> => {
    try {
      const res = await opts.fetch(`https://raw.githubusercontent.com/${ref.owner}/${ref.repo}/${encodePath(branch)}/${encodePath(path)}`, { signal: opts.signal });
      if (!res.ok) return null;
      const text = await res.text();
      return text.length > maxBytes ? null : text;
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      return null;
    }
  };

  progress({ step: 'Finding the default branch' });
  const meta = (await (await api(`/repos/${ref.owner}/${ref.repo}`)).json()) as { default_branch?: string; full_name?: string };
  const branch = meta.default_branch ?? 'main';

  progress({ step: 'Listing files' });
  const tree = (await (await api(`/repos/${ref.owner}/${ref.repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`)).json()) as { tree?: TreeEntry[]; truncated?: boolean };
  const entries = (tree.tree ?? []).filter((e) => e.type === 'blob');
  const paths = entries.map((e) => e.path);

  const candidates = entries.filter((e) => isSourcePath(e.path) || isCodePath(e.path));
  const readable = candidates.filter((e) => (e.size ?? 0) <= LIMITS.maxFileBytes);
  // Prefer files near the top of the tree, which are usually the application's own code.
  readable.sort((a, b) => a.path.split('/').length - b.path.split('/').length || a.path.localeCompare(b.path));
  const chosen = readable.slice(0, LIMITS.maxSourceFiles);
  let skipped = candidates.length - chosen.length;
  if (tree.truncated) skipped += 1;

  const byPath = new Map(entries.map((e) => [e.path, e]));
  const rootFile = (name: string, max: number): Promise<string | null> => {
    const e = byPath.get(name);
    return e && (e.size ?? 0) <= max ? raw(branch, name, max) : Promise.resolve(null);
  };

  let done = 0;
  const contents = await mapPool(chosen, LIMITS.concurrency, async (e) => {
    const text = await raw(branch, e.path, LIMITS.maxFileBytes);
    progress({ step: 'Reading source files', done: ++done, total: chosen.length });
    return [e.path, text] as const;
  });
  const sources = new Map<string, string>();
  for (const [path, text] of contents) {
    if (text === null) skipped++;
    else sources.set(path, text);
  }

  const [packageJson, lockfile, tsconfig] = await Promise.all([
    rootFile('package.json', LIMITS.maxFileBytes),
    rootFile('package-lock.json', LIMITS.maxLockfileBytes),
    rootFile('tsconfig.json', LIMITS.maxFileBytes),
  ]);

  // Packages inside the repository (a monorepo) have their own package.json and tsconfig.json.
  const nested = (name: string): string[] =>
    paths
      .filter((p) => p.endsWith(`/${name}`) && !/(^|\/)(node_modules|dist|build|\.next)\//.test(p))
      .sort((a, b) => a.split('/').length - b.split('/').length)
      .slice(0, LIMITS.maxNestedConfigs);
  const readNested = async (name: string): Promise<Map<string, string>> => {
    const out = new Map<string, string>();
    const texts = await mapPool(nested(name), LIMITS.concurrency, async (p) => [p, await rootFile(p, LIMITS.maxFileBytes)] as const);
    for (const [p, text] of texts) if (text !== null) out.set(p.slice(0, -(name.length + 1)), text);
    return out;
  };
  const [packageJsons, tsconfigs] = await Promise.all([readNested('package.json'), readNested('tsconfig.json')]);

  // Dependency files of other ecosystems: requirements.txt, Cargo.lock, go.mod, Gemfile.lock, composer.lock, pom.xml and so on.
  const manifestPaths = paths.filter(isManifestPath).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b)).slice(0, LIMITS.maxManifests);
  const manifests = new Map<string, string>();
  for (const [p, text] of await mapPool(manifestPaths, LIMITS.concurrency, async (p) => [p, await rootFile(p, LIMITS.maxLockfileBytes)] as const)) if (text !== null) manifests.set(p, text);

  return {
    name: meta.full_name ?? `${ref.owner}/${ref.repo}`,
    paths,
    sources,
    packageJson: packageJson ?? undefined,
    lockfile: lockfile ?? undefined,
    tsconfig: tsconfig ?? undefined,
    packageJsons,
    tsconfigs,
    manifests,
    skippedFiles: skipped,
    async lastChanged(path: string): Promise<Date | null> {
      const res = await api(`/repos/${ref.owner}/${ref.repo}/commits?path=${encodeURIComponent(path)}&per_page=1&sha=${encodeURIComponent(branch)}`);
      const list = (await res.json()) as { commit?: { committer?: { date?: string }; author?: { date?: string } } }[];
      const date = list[0]?.commit?.committer?.date ?? list[0]?.commit?.author?.date;
      return date ? new Date(date) : null;
    },
  };
}
