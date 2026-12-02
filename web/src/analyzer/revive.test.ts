import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { SAMPLES } from '../samples';
import { unifiedDiff } from './diff';
import { revive, summarizeRevive } from './revive';

const root = mkdtempSync(join(tmpdir(), 'reap-diff-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** Applies a patch with the real `git apply` in a scratch folder and returns the resulting file text. */
function applyWithGit(before: string, patch: string): string {
  const dir = mkdtempSync(join(root, 'case-'));
  writeFileSync(join(dir, 'f.txt'), before);
  writeFileSync(join(dir, 'p.patch'), patch);
  execFileSync('git', ['apply', 'p.patch'], { cwd: dir, stdio: 'pipe' });
  return readFileSync(join(dir, 'f.txt'), 'utf8');
}

describe('unified diff', () => {
  it('is empty for equal text', () => {
    expect(unifiedDiff('a.js', 'x\n', 'x\n')).toBe('');
  });

  it('applies with git for random edits, including a missing final line break and empty files', () => {
    const line = fc.constantFrom('a', 'b', 'c', 'd', '', '  indented', 'x = 1;');
    const text = fc.tuple(fc.array(line, { maxLength: 14 }), fc.boolean()).map(([lines, eol]) => (lines.length === 0 ? '' : lines.join('\n') + (eol ? '\n' : '')));
    fc.assert(
      fc.property(text, text, (before, after) => {
        const patch = unifiedDiff('f.txt', before, after);
        if (before === after) return patch === '';
        return applyWithGit(before, patch) === after;
      }),
      { numRuns: 200 },
    );
  });

  it('keeps unrelated hunks apart and in order', () => {
    const before = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n') + '\n';
    const after = before.replace('line 2\n', 'two\n').replace('line 35\n', 'thirty-five\n');
    const patch = unifiedDiff('f.txt', before, after);
    expect(patch.match(/^@@/gm)).toHaveLength(2);
    expect(applyWithGit(before, patch)).toBe(after);
  });
});

describe('revive', () => {
  const files = new Map([
    ['lib/a.js', "const util = require('util');\nmodule.exports = (x) => util.isString(x);\n"],
    ['lib/b.js', "const fs = require('fs');\nfs.access('p', fs.F_OK, () => {});\n"],
    ['lib/clean.js', 'module.exports = 1;\n'],
    ['lib/broken.js', "util.isString(((\n"],
    ['lib/types.ts', "import util from 'util';\nutil.isString(1);\n"],
    ['test/a.test.js', "const util = require('util');\nutil.isString(1);\n"],
  ]);

  it('rewrites removed APIs in plain JavaScript, and leaves tests and TypeScript alone', () => {
    const r = revive(files);
    expect(r.files.map((f) => f.path)).toEqual(['lib/a.js', 'lib/b.js']);
    expect(r.totals).toEqual({ 'util.isString': 1, 'fs.F_OK': 1 });
    expect(r.typescriptFiles).toBe(1);
    expect(r.skipped).toEqual([{ path: 'lib/broken.js', reason: 'could not be parsed' }]);
    expect(r.patch).not.toContain('test/a.test.js');
    expect(summarizeRevive(r)).toBe('fs.F_OK x1, util.isString x1 in 2 files. 1 TypeScript file was not checked.');
  });

  it('produces a patch that git applies to the original files', () => {
    const r = revive(files);
    for (const f of r.files) {
      const dir = mkdtempSync(join(root, 'repo-'));
      mkdirSync(join(dir, 'lib'));
      writeFileSync(join(dir, f.path), f.before);
      const own = unifiedDiff(f.path, f.before, f.after);
      writeFileSync(join(dir, 'p.patch'), own);
      execFileSync('git', ['apply', 'p.patch'], { cwd: dir, stdio: 'pipe' });
      expect(readFileSync(join(dir, f.path), 'utf8')).toBe(f.after);
    }
    expect(r.patch.startsWith('--- a/lib/a.js\n+++ b/lib/a.js\n')).toBe(true);
  });

  it('finds the removed APIs of the Express sample and rewrites them', () => {
    const sample = SAMPLES.find((s) => s.id === 'haunted-express')!.snapshot();
    const r = revive(sample.sources);
    expect(r.files.map((f) => f.path)).toEqual(['src/utils/format.js']);
    expect(r.files[0]?.after).toContain("typeof u.name === 'string'");
    expect(r.files[0]?.after).toContain('fs.constants.R_OK');
  });

  it('says how many files were read, and that TypeScript was not checked, when nothing is found', () => {
    const r = revive(new Map([['a.js', 'x = 1;\n'], ['b.ts', 'const y: number = 2;\n'], ['c.tsx', 'export {};\n']]));
    expect(summarizeRevive(r)).toBe('No removed Node.js APIs were found in 1 JavaScript file. 2 TypeScript files were not checked.');
    expect(summarizeRevive(revive(new Map([['a.js', 'x']])))).toBe('No removed Node.js APIs were found in 1 JavaScript file.');
  });

  it('is a no-op when it runs on its own output', () => {
    const once = revive(files);
    const again = revive(new Map(once.files.map((f) => [f.path, f.after])));
    expect(again.files).toEqual([]);
  });
});
