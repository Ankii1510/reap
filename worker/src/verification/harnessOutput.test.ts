import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LocalRunner } from '../sandbox/local';
import { prepareProbeDir, runFunctions, writeInputs } from './probe';

const root = mkdtempSync(join(tmpdir(), 'reap-harness-out-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('harness output over a pipe', () => {
  const pkg = join(root, 'pkg');
  mkdirSync(pkg);
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'big-results', main: 'index.js' }));
  writeFileSync(
    join(pkg, 'index.js'),
    `exports.make = function (n) { return 'x'.repeat(250) + n; };
exports.huge = function (n) { return 'y'.repeat(200000) + n; };
exports.object = function (n) { var o = {}; for (var i = 0; i < 60; i++) o['key' + i] = 'v'.repeat(30) + n; return o; };
`,
  );
  const probe = join(root, 'probe');
  prepareProbeDir(probe);
  const runner = new LocalRunner();
  const many = (n: number) => Array.from({ length: n }, (_, i) => [i]);

  it('returns every result when the output is far larger than one pipe buffer (64 KB)', async () => {
    writeInputs(probe, { make: many(600), object: many(300) }, 20_000);
    const r = await runFunctions(runner, 'necromancer-node:latest', pkg, probe);
    expect(r.make?.calls).toHaveLength(600);
    expect(r.object?.calls).toHaveLength(300);
    // 600 results of about 260 bytes and 300 of about 400 are well over 64 KB together.
    const bytes = JSON.stringify(r).length;
    expect(bytes).toBeGreaterThan(200_000);
    expect(r.make?.calls?.[599]?.e).toBe(`"${'x'.repeat(250)}599"`);
  }, 120_000);

  it('keeps a very long result short, without losing the difference between two of them', async () => {
    writeInputs(probe, { huge: [[1], [2], [1]] }, 20_000);
    const r = await runFunctions(runner, 'necromancer-node:latest', pkg, probe);
    const calls = r.huge?.calls ?? [];
    expect(calls).toHaveLength(3);
    for (const c of calls) expect(c.e.length).toBeLessThan(700);
    expect(calls[0]?.e).toBe(calls[2]?.e); // the same input gives the same text
    expect(calls[0]?.e).not.toBe(calls[1]?.e); // a different result still differs
  }, 120_000);
});
