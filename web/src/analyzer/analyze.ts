import { ageInDays, countLines, findMarkersIn, isOld, MAX_LINES, OLD_DAYS } from './clutter';
import { commentCommand, oversizedFileCommand, removeFileCommand, vulnerableDependencyCommand, type Command } from './commands';
import { readDependencies, type Dependency } from './deps';
import { buildImportGraph, findEntryPointsMulti, findUnreachable, isSourcePath, nearestDir } from './graph';
import { isCodePath, languageOf } from './languages';
import { readManifests } from './manifests';
import { findVulnerable, type FetchLike } from './osv';
import { isTestFile } from './revive';
import { basename, parseTsconfig, type ResolveContext } from './resolve';
import { KIND_ORDER, type Finding, type Progress, type ScanResult } from './types';

/** Everything the analyzer needs to know about a repository. It does not care whether it came from GitHub or from a sample. */
export interface RepoSnapshot {
  name: string;
  /** Every file path in the repository. */
  paths: readonly string[];
  /** Text of the source files that were read, in JavaScript, TypeScript and the other languages that Reap knows. */
  sources: ReadonlyMap<string, string>;
  /** Manifest and lock files of ecosystems other than npm (requirements.txt, Cargo.lock, go.mod and so on), by path. */
  manifests?: ReadonlyMap<string, string>;
  /** The root package.json. */
  packageJson?: string;
  lockfile?: string;
  /** The root tsconfig.json. */
  tsconfig?: string;
  /** package.json files of packages inside the repository (monorepo), by their folder. */
  packageJsons?: ReadonlyMap<string, string>;
  /** tsconfig.json files by folder, for resolving path aliases per package. */
  tsconfigs?: ReadonlyMap<string, string>;
  /** Number of source files that were left unread because of size or count limits. */
  skippedFiles: number;
  /** When a file last changed, or null when unknown. May be called for only some files. */
  lastChanged(path: string): Promise<Date | null>;
}

export interface AnalyzeOptions {
  fetch: FetchLike;
  now?: Date;
  signal?: AbortSignal;
  onProgress?: (p: Progress) => void;
  /** How many files may be looked up for their age. Each lookup is one GitHub request. */
  maxDateLookups?: number;
}

function toFinding(base: Omit<Finding, 'command' | 'commandNote' | 'altCommand' | 'altCommandNote'>, c: Command): Finding {
  return { ...base, command: c.command, commandNote: c.note, ...(c.altCommand ? { altCommand: c.altCommand, altCommandNote: c.altNote ?? '' } : {}) };
}

export function sortFindings(findings: readonly Finding[]): Finding[] {
  return [...findings].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || (a.path ?? a.title).localeCompare(b.path ?? b.title) || (a.line ?? 0) - (b.line ?? 0));
}

export async function analyze(snap: RepoSnapshot, opts: AnalyzeOptions): Promise<ScanResult> {
  const now = opts.now ?? new Date();
  const notes: string[] = [];
  const findings: Finding[] = [];
  const progress = opts.onProgress ?? (() => undefined);
  // Every source file in a language that Reap knows is read for long files and old comments. Only JavaScript and TypeScript have an import graph.
  const allSources = new Map([...snap.sources].filter(([p]) => isSourcePath(p) || isCodePath(p)));
  const sources = new Map([...allSources].filter(([p]) => isSourcePath(p)));
  const languages: Record<string, number> = {};
  for (const p of allSources.keys()) {
    const name = languageOf(p)?.name;
    if (name) languages[name] = (languages[name] ?? 0) + 1;
  }
  const manifestDeps = readManifests(snap.manifests ?? new Map());
  if (allSources.size === 0 && snap.skippedFiles === 0 && manifestDeps.length === 0 && snap.packageJson === undefined) {
    notes.push(`No source files in a language that Reap reads were found among the ${snap.paths.length} files of this repository, so there was nothing to read. Reap reads JavaScript, TypeScript, Python, Ruby, Go, Rust, Java, Kotlin, C, C++, C#, PHP, Swift and a few more, and the dependencies in package.json, requirements.txt, Cargo.lock, go.mod, Gemfile.lock, composer.lock and pom.xml. An empty result here does not mean that the repository is clean.`);
  } else if (allSources.size > sources.size) {
    notes.push(`Unused files are found only in JavaScript and TypeScript, which have imports that can be followed. The ${allSources.size - sources.size} files in other languages were checked for long files and old comments only.`);
  }

  // Unused files: nothing that starts a program, a test or a build can reach them through imports.
  progress({ step: 'Following imports' });
  const allPaths = new Set(snap.paths);
  const tsconfigTexts = new Map(snap.tsconfigs ?? []);
  if (snap.tsconfig !== undefined && !tsconfigTexts.has('')) tsconfigTexts.set('', snap.tsconfig);
  const contexts = new Map<string, ResolveContext>();
  for (const [dir, text] of tsconfigTexts) {
    const { aliases, baseUrl } = parseTsconfig(text, dir);
    contexts.set(dir, { files: allPaths, aliases, baseUrl });
  }
  const bare: ResolveContext = { files: allPaths, aliases: [], baseUrl: null };
  const graph = buildImportGraph(sources, (path) => contexts.get(nearestDir(path, [...contexts.keys()])) ?? bare);
  const packageJsons = new Map(snap.packageJsons ?? []);
  if (snap.packageJson !== undefined && !packageJsons.has('')) packageJsons.set('', snap.packageJson);
  const entries = findEntryPointsMulti([...sources.keys()], packageJsons, [...packageJsons.keys()]);
  for (const path of findUnreachable(graph, entries)) {
    findings.push(
      toFinding(
        { id: `unused-file:${path}`, kind: 'unused-file', title: basename(path), path, reason: 'No entry point, test or config file reaches this file through imports. It may be dead, or it may be loaded by a name the scanner cannot see.' },
        removeFileCommand(path),
      ),
    );
  }

  // Oversized files.
  // Test files are left out. Long test files are common and not a sign of neglect.
  for (const [path, text] of allSources) {
    if (isTestFile(path)) continue;
    const lines = countLines(text);
    if (lines > MAX_LINES) {
      findings.push(
        toFinding({ id: `oversized-file:${path}`, kind: 'oversized-file', title: basename(path), path, reason: `${lines} lines, over the limit of ${MAX_LINES}. Large files are hard to read and review.` }, oversizedFileCommand(path)),
      );
    }
  }

  // Vulnerable dependencies.
  const deps: Dependency[] = [...readDependencies(snap.packageJson, snap.lockfile), ...manifestDeps];
  if (deps.length > 0) {
    progress({ step: 'Checking dependencies against OSV.dev', total: deps.length });
    try {
      const vulnerable = await findVulnerable(deps, opts.fetch, opts.signal);
      for (const v of vulnerable) {
        const { dependency: d } = v;
        const shown = v.details.map((x) => `${x.id}${x.severity ? ` (${x.severity.toLowerCase()})` : ''}${x.summary ? `: ${x.summary}` : ''}`).join('; ');
        const more = v.ids.length > v.details.length ? ` and ${v.ids.length - v.details.length} more` : '';
        const guess = d.locked || d.ecosystem !== 'npm' ? '' : ' The version was taken from the range in package.json because no lockfile was found, so check it.';
        findings.push(
          toFinding(
            {
              id: `vulnerable-dependency:${d.ecosystem}:${d.name}`,
              kind: 'vulnerable-dependency',
              title: `${d.name}@${d.version}`,
              path: null,
              reason: `${v.ids.length} known ${v.ids.length === 1 ? 'advisory' : 'advisories'} for this version: ${shown || v.ids.join(', ')}${more}.${guess}`,
            },
            vulnerableDependencyCommand(d.name, d.ecosystem),
          ),
        );
      }
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      notes.push('The vulnerability check could not reach OSV.dev, so no vulnerable dependencies are listed.');
    }
  }

  // Old TODO, FIXME and HACK comments. A file's age is the date of its last change, because GitHub's API has no line-level history.
  progress({ step: 'Reading comments' });
  const withMarkers = [...allSources]
    .map(([path, text]) => ({ path, markers: findMarkersIn(path, text) }))
    .filter((f) => f.markers.length > 0)
    .sort((a, b) => b.markers.length - a.markers.length || a.path.localeCompare(b.path));
  const lookups = opts.maxDateLookups ?? 20;
  let undated = 0;
  let looked = 0;
  for (const file of withMarkers) {
    if (opts.signal?.aborted) throw new DOMException('Scan cancelled', 'AbortError');
    let when: Date | null = null;
    if (looked < lookups) {
      looked++;
      progress({ step: 'Looking up file dates', done: looked, total: Math.min(lookups, withMarkers.length) });
      when = await snap.lastChanged(file.path).catch(() => null);
    }
    if (!when) {
      undated += file.markers.length;
      continue;
    }
    if (!isOld(when, now)) continue;
    const days = ageInDays(when, now);
    for (const m of file.markers) {
      findings.push(
        toFinding(
          {
            id: `old-comment:${file.path}:${m.line}`,
            kind: 'old-comment',
            title: `${m.tag} in ${basename(file.path)}`,
            path: file.path,
            line: m.line,
            reason: `${m.tag} on line ${m.line}: "${m.text}". The file has not changed for ${Math.floor(days / 365 * 10) / 10} years (limit ${OLD_DAYS} days), so the comment is at least that old.`,
          },
          commentCommand(file.path, m.line),
        ),
      );
    }
  }
  if (undated > 0) notes.push(`${undated} TODO, FIXME or HACK ${undated === 1 ? 'comment is' : 'comments are'} not listed because the age of ${undated === 1 ? 'its file' : 'their files'} was not looked up. Age is the date of the file's last change, and the number of lookups is limited.`);
  if (snap.skippedFiles > 0) notes.push(`${snap.skippedFiles} source ${snap.skippedFiles === 1 ? 'file was' : 'files were'} too large or too many to read. Files that are only imported by them may be listed as unused.`);

  return {
    repo: snap.name,
    findings: sortFindings(findings),
    stats: { treeFiles: snap.paths.length, sourceFiles: allSources.size, skippedFiles: snap.skippedFiles, dependencies: deps.length, undatedComments: undated, languages },
    notes,
  };
}
