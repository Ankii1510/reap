import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cli, makeRepo, tmp } from './helpers.mjs';

test('real vendor/reap.mjs with --offline works with the tool', async () => {
  const longFile = Array.from({ length: 3000 }, (_, i) => `x_${i} = ${i}`).join('\n') + '\n';
  const repo = makeRepo({ 'requirements.txt': 'requests==2.19.0\n', 'big.py': longFile });
  const home = tmp();
  const env = { REAP_WATCH_SCANNER: '' }; // empty value: use the real scanner
  assert.equal((await cli(home, ['add', repo], env)).code, 0);
  const r = await cli(home, ['run', '--offline'], env);
  assert.equal(r.code, 0, r.stderr);
  const dir = join(home, 'history', readdirSync(join(home, 'history'))[0]);
  const snap = JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]), 'utf8'));
  assert.ok(snap.scan.stats.dependencies >= 1, 'dependency was read');
  assert.ok(snap.scan.findings.some((f) => f.kind === 'oversized-file'), 'long file found');
  assert.ok(snap.scan.notes.some((n) => /skipped/i.test(n)), 'offline note kept');
  assert.match(readFileSync(join(home, 'out', 'digest.md'), 'utf8'), /oversized-file/);
});
