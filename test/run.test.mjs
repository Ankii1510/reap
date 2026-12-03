import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cli, makeRepo, updateRepo, canned, vuln, oversized, tmp } from './helpers.mjs';

const digest = (home) => readFileSync(join(home, 'out', 'digest.md'), 'utf8');

test('exit 0: first run with no vulnerable dependency', async () => {
  const home = tmp();
  const repo = makeRepo(canned([oversized('big.js')]));
  await cli(home, ['add', repo]);
  const r = await cli(home, ['run']);
  assert.equal(r.code, 0, r.stderr);
  assert.match(digest(home), /First seen \(1\)/);
  assert.ok(existsSync(join(home, 'out', 'index.html')));
});

test('exit 1: first run with a vulnerable dependency', async () => {
  const home = tmp();
  const repo = makeRepo(canned([vuln('requests')]));
  await cli(home, ['add', repo]);
  assert.equal((await cli(home, ['run'])).code, 1);
});

test('second identical run is unchanged and exits 0; a new vulnerable dependency exits 1; fixed is reported', async () => {
  const home = tmp();
  const repo = makeRepo(canned([vuln('requests'), oversized('big.js')]));
  await cli(home, ['add', repo]);
  assert.equal((await cli(home, ['run'])).code, 1);
  const second = await cli(home, ['run']);
  assert.equal(second.code, 0, 'old vulnerability is not new');
  assert.match(digest(home), /Unchanged: 2/);
  assert.match(digest(home), /New \(0\)/);

  updateRepo(repo, canned([vuln('requests'), vuln('flask')]));
  const third = await cli(home, ['run']);
  assert.equal(third.code, 1);
  const md = digest(home);
  assert.match(md, /flask/);
  assert.match(md, /Fixed \(1\)/);
  const d = await cli(home, ['diff', repo]);
  assert.equal(d.code, 0);
  assert.match(d.stdout, /\+ \[vulnerable-dependency\] flask/);
});

test('exit 3: every repository failed; exit 0 when only some fail', async () => {
  const home = tmp();
  const bad = makeRepo({ 'canned.json': 'FAIL' });
  await cli(home, ['add', bad]);
  const r = await cli(home, ['run']);
  assert.equal(r.code, 3);
  assert.match(digest(home), /Failed:/);

  const good = makeRepo(canned([]));
  await cli(home, ['add', good]);
  const r2 = await cli(home, ['run']);
  assert.equal(r2.code, 0, 'one failing repository does not stop the others');
  assert.match(digest(home), /FAILED/);
  assert.match(digest(home), /1 failed/);
  assert.equal(readdirSync(join(home, 'history')).length, 1, 'only the good repo has a snapshot');
});

test('exit 2: nothing watched, or --repo unknown', async () => {
  const home = tmp();
  assert.equal((await cli(home, ['run'])).code, 2);
  const repo = makeRepo(canned([]));
  await cli(home, ['add', repo]);
  assert.equal((await cli(home, ['run', '--repo', 'octo/other'])).code, 2);
  assert.equal((await cli(home, ['run', '--bogus'])).code, 2);
  assert.equal((await cli(home, ['run', '--repo', repo])).code, 0);
});

test('invalid scanner output counts as a failure', async () => {
  const home = tmp();
  const repo = makeRepo({ 'canned.json': 'not json' });
  await cli(home, ['add', repo]);
  assert.equal((await cli(home, ['run'])).code, 3);
});

test('skipped vulnerability check does not report old vulnerabilities as fixed', async () => {
  const home = tmp();
  const repo = makeRepo(canned([vuln('requests')]));
  await cli(home, ['add', repo]);
  await cli(home, ['run']);
  updateRepo(repo, canned([]));
  const r = await cli(home, ['run', '--offline']);
  assert.equal(r.code, 0);
  assert.match(digest(home), /Fixed \(0\)/);
  assert.match(digest(home), /vulnerability check was skipped/);
});
