import { transformSource } from '@necromancer/shared/codemod';
import { unifiedDiff } from './diff';

/** Plain JavaScript files only. The parser cannot read TypeScript or JSX. */
const REWRITABLE = /\.(js|cjs|mjs)$/;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
const TEST_DIR = /(^|\/)(__tests__|__mocks__|tests?|spec|e2e|fixtures?)\//;
/** The words the codemod looks for. Files without any of them are not parsed. */
const HINT = /\b(isBoolean|isNull|isNullOrUndefined|isNumber|isString|isSymbol|isUndefined|isFunction|isObject|isPrimitive|isRegExp|isDate|isError|isBuffer|F_OK|R_OK|W_OK|X_OK)\b/;

export interface RevivedFile {
  path: string;
  changes: Record<string, number>;
  before: string;
  after: string;
}

export interface ReviveResult {
  files: RevivedFile[];
  /** Total replacements per rule. */
  totals: Record<string, number>;
  /** JavaScript files that were read. */
  scanned: number;
  /** Files that were left alone, with the reason. */
  skipped: { path: string; reason: string }[];
  /** TypeScript files that the rules cannot rewrite. */
  typescriptFiles: number;
  /** One unified diff for all files, ready for `git apply`. Empty when nothing changed. */
  patch: string;
}

export function isTestFile(path: string): boolean {
  return TEST_FILE.test(path) || TEST_DIR.test(path);
}

/**
 * Rewrites Node.js APIs that newer Node versions removed or deprecated, using the same parser-based rules as the
 * Reap worker. It only reads and rewrites text. Nothing is run, and test files are never touched.
 */
export function revive(sources: ReadonlyMap<string, string>): ReviveResult {
  const result: ReviveResult = { files: [], totals: {}, scanned: 0, skipped: [], typescriptFiles: 0, patch: '' };
  const paths = [...sources.keys()].sort();
  const diffs: string[] = [];
  for (const path of paths) {
    if (/\.[cm]?tsx?$|\.jsx$/.test(path)) {
      if (!isTestFile(path)) result.typescriptFiles++;
      continue;
    }
    if (!REWRITABLE.test(path) || isTestFile(path)) continue;
    result.scanned++;
    const before = sources.get(path) as string;
    if (!HINT.test(before)) continue;
    const out = transformSource(before);
    if (out.skipped) {
      result.skipped.push({ path, reason: out.skipped });
      continue;
    }
    if (out.code === before) continue;
    result.files.push({ path, changes: out.changes, before, after: out.code });
    for (const [rule, n] of Object.entries(out.changes)) result.totals[rule] = (result.totals[rule] ?? 0) + n;
    diffs.push(unifiedDiff(path, before, out.code));
  }
  result.patch = diffs.join('');
  return result;
}

/**
 * One line such as `util.isString x3, fs.F_OK x1 in 2 files.` or, when nothing was found, how many JavaScript files were
 * read. TypeScript files are never read by the rules, so the line says how many were left out.
 */
export function summarizeRevive(r: ReviveResult): string {
  const left = r.typescriptFiles > 0 ? ` ${r.typescriptFiles} TypeScript ${r.typescriptFiles === 1 ? 'file was' : 'files were'} not checked.` : '';
  if (r.files.length === 0) return `No removed Node.js APIs were found in ${r.scanned} JavaScript ${r.scanned === 1 ? 'file' : 'files'}.${left}`;
  const rules = Object.entries(r.totals)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, n]) => `${k} x${n}`);
  return `${rules.join(', ')} in ${r.files.length} ${r.files.length === 1 ? 'file' : 'files'}.${left}`;
}
