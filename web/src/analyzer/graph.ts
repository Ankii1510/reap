import { extractSpecifiers } from './imports';
import { basename, joinPath, resolveImport, SOURCE_EXTENSIONS, type ResolveContext } from './resolve';

export type ImportGraph = Map<string, Set<string>>;

const IGNORED_DIRS = /(^|\/)(node_modules|dist|build|out|coverage|vendor|\.next|\.nuxt|\.git|\.cache|\.turbo)\//;

export function isSourcePath(path: string): boolean {
  if (IGNORED_DIRS.test(path)) return false;
  if (/\.min\.[cm]?js$/.test(path)) return false;
  return SOURCE_EXTENSIONS.some((e) => path.endsWith(e));
}

/** Directed edges from each source file to the repository files it imports. Only files in `sources` become nodes. */
export function buildImportGraph(sources: ReadonlyMap<string, string>, ctx: ResolveContext): ImportGraph {
  const graph: ImportGraph = new Map();
  for (const [path, text] of sources) {
    const edges = new Set<string>();
    for (const spec of extractSpecifiers(text)) {
      const target = resolveImport(path, spec, ctx);
      if (target !== null && target !== path) edges.add(target);
    }
    graph.set(path, edges);
  }
  return graph;
}

/** Every node reachable from `roots`, roots included. Roots that are not in the graph are still returned. */
export function reachableFrom(graph: ImportGraph, roots: Iterable<string>): Set<string> {
  const seen = new Set<string>();
  const stack: string[] = [];
  for (const r of roots) {
    if (!seen.has(r)) {
      seen.add(r);
      stack.push(r);
    }
  }
  while (stack.length > 0) {
    const cur = stack.pop() as string;
    for (const next of graph.get(cur) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return seen;
}

/** Source files that no entry point can reach through imports, in path order. */
export function findUnreachable(graph: ImportGraph, entries: ReadonlySet<string>): string[] {
  const reached = reachableFrom(graph, entries);
  return [...graph.keys()].filter((p) => !reached.has(p)).sort();
}

const TEST_DIR = /(^|\/)(__tests__|__mocks__|tests?|e2e|cypress|spec|fixtures?|benchmarks?|examples?|docs?|scripts?|bin|\.storybook|\.github)\//;
const TEST_FILE = /\.(test|spec|stories|story|e2e|bench)\.[cm]?[jt]sx?$/;
const CONFIG_FILE = /(^|\.)(config|conf)\.[cm]?[jt]sx?$|^\.?[a-z0-9-]+rc\.[cm]?[jt]s$|^(gulpfile|gruntfile|Gruntfile|Gulpfile|Makefile)\./;
const ROUTE_DIR = /^(src\/)?(pages|routes|api|functions)\//;
const APP_ROUTER_FILE = /^(src\/)?app\/(.*\/)?(page|layout|route|loading|error|not-found|template|default|global-error|icon|sitemap|robots|manifest)\.[cm]?[jt]sx?$/;
const ROOT_ENTRY = /^(src\/)?(index|main|server|cli|worker|entry|bootstrap|setupTests|middleware|instrumentation|proxy)\.[cm]?[jt]sx?$/;

/** Whether a file is used by tooling or by a convention, so that nothing needs to import it. */
export function isConventionalEntry(path: string): boolean {
  const name = basename(path);
  if (path.endsWith('.d.ts') || path.endsWith('.d.mts') || path.endsWith('.d.cts')) return true;
  if (TEST_FILE.test(name) || TEST_DIR.test(path)) return true;
  if (CONFIG_FILE.test(name)) return true;
  if (ROUTE_DIR.test(path) || APP_ROUTER_FILE.test(path)) return true;
  return ROOT_ENTRY.test(path);
}

/** Paths named by package.json fields and scripts. Values that point at build output are mapped back to `src/` when possible. */
export function packageJsonEntries(pkgText: string | undefined, files: ReadonlySet<string>): string[] {
  if (!pkgText) return [];
  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(pkgText) as Record<string, unknown>;
  } catch {
    return [];
  }
  const raw: string[] = [];
  const collect = (v: unknown): void => {
    if (typeof v === 'string') raw.push(v);
    else if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === 'object') Object.values(v).forEach(collect);
  };
  for (const key of ['main', 'module', 'browser', 'types', 'typings', 'bin', 'exports', 'source']) collect(pkg[key]);
  const scripts = pkg.scripts;
  if (scripts && typeof scripts === 'object') {
    for (const cmd of Object.values(scripts as Record<string, unknown>)) {
      if (typeof cmd !== 'string') continue;
      for (const m of cmd.matchAll(/(?:^|[\s"'=])((?:\.\/)?[\w@./-]+\.[cm]?[jt]sx?)(?=$|[\s"';&|])/g)) raw.push(m[1] as string);
    }
  }
  const out = new Set<string>();
  for (const value of raw) {
    const path = joinPath('', value);
    if (path === null) continue;
    const candidates = [path, path.replace(/^(dist|build|lib|out)\//, 'src/')];
    for (const c of candidates) {
      const stem = c.replace(/\.[cm]?[jt]sx?$/, '');
      for (const ext of SOURCE_EXTENSIONS) if (files.has(stem + ext)) out.add(stem + ext);
      if (files.has(c)) out.add(c);
    }
  }
  return [...out];
}

/** All starting points of a repository: conventional files plus those named in package.json. */
export function findEntryPoints(sourcePaths: readonly string[], pkgText: string | undefined): Set<string> {
  const all = new Set(sourcePaths);
  const entries = new Set<string>(sourcePaths.filter(isConventionalEntry));
  for (const p of packageJsonEntries(pkgText, all)) entries.add(p);
  return entries;
}
