import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { isTestPath } from '../patchGuard';
import { transformSource } from './transform';

const SOURCE_EXTENSIONS = new Set(['.js', '.cjs', '.mjs']);
const SKIP_DIRS = new Set(['node_modules', '.git']);
const MAX_FILES = 5000;
const MAX_FILE_BYTES = 1024 * 1024;

export interface CodemodFile {
  path: string;
  changes: Record<string, number>;
}

export interface CodemodResult {
  files: CodemodFile[];
  /** Total replacements per rule across all files. */
  totals: Record<string, number>;
  scanned: number;
  /** Source files left alone, with the reason. Test files are not listed here. */
  skipped: { path: string; reason: string }[];
  /** True when the file limit stopped the scan early. */
  truncated: boolean;
}

/**
 * Rewrites removed Node.js APIs in the repo's own source files. Reads and parses only; it never runs repo code.
 * Symlinks, node_modules, .git, test files and very large files are not touched. Test files are left alone on
 * purpose, because the ritual must never edit tests.
 */
export function applyCodemod(repoDir: string, opts: { dryRun?: boolean } = {}): CodemodResult {
  const result: CodemodResult = { files: [], totals: {}, scanned: 0, skipped: [], truncated: false };

  const visit = (dir: string): void => {
    if (result.truncated) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (result.truncated) return;
      const full = join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) visit(full);
        continue;
      }
      if (!entry.isFile() || !SOURCE_EXTENSIONS.has(extname(entry.name))) continue;

      const rel = relative(repoDir, full).split(sep).join('/');
      if (isTestPath(rel)) continue;
      if (result.scanned >= MAX_FILES) {
        result.truncated = true;
        return;
      }
      result.scanned++;

      const st = lstatSync(full);
      if (st.size > MAX_FILE_BYTES) {
        result.skipped.push({ path: rel, reason: 'file is larger than 1 MB' });
        continue;
      }
      const source = readFileSync(full, 'utf8');
      if (!/\b(isBoolean|isNull|isNullOrUndefined|isNumber|isString|isSymbol|isUndefined|isFunction|isObject|isPrimitive|isRegExp|isDate|isError|isBuffer|F_OK|R_OK|W_OK|X_OK)\b/.test(source)) continue;

      const out = transformSource(source);
      if (out.skipped) {
        result.skipped.push({ path: rel, reason: out.skipped });
        continue;
      }
      if (out.code === source) continue;
      if (!opts.dryRun) writeFileSync(full, out.code);
      result.files.push({ path: rel, changes: out.changes });
      for (const [rule, n] of Object.entries(out.changes)) result.totals[rule] = (result.totals[rule] ?? 0) + n;
    }
  };

  visit(repoDir);
  return result;
}

/** One line for logs and reports, for example `util.isString x3, fs.F_OK x1 in 2 files`. */
export function summarizeCodemod(r: CodemodResult): string {
  if (r.files.length === 0) return 'no removed Node APIs found';
  const rules = Object.entries(r.totals).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, n]) => `${k} x${n}`);
  return `${rules.join(', ')} in ${r.files.length} ${r.files.length === 1 ? 'file' : 'files'}`;
}
