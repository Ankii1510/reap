import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, makeRepo, tmp } from './helpers.mjs';

test('add twice does not duplicate and is not an error', async () => {
  const home = tmp();
  const repo = makeRepo({ 'a.txt': 'x' });
  const a = await cli(home, ['add', repo]);
  assert.equal(a.code, 0);
  assert.match(a.stdout, /Added/);
  const b = await cli(home, ['add', repo]);
  assert.equal(b.code, 0);
  assert.match(b.stdout, /already watched/);
  const j = JSON.parse(readFileSync(join(home, 'repos.json'), 'utf8'));
  assert.equal(j.repos.length, 1);
  const l = await cli(home, ['list']);
  assert.match(l.stdout, /never/);
});

test('add rejects invalid repo with exit 2', async () => {
  const r = await cli(tmp(), ['add', '../x']);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /Invalid repository/);
});

test('remove unknown repo exits 2 with a message', async () => {
  const r = await cli(tmp(), ['remove', 'octo/unknown']);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /not being watched/);
});

test('remove a watched repo', async () => {
  const home = tmp();
  await cli(home, ['add', 'octo/cat']);
  const r = await cli(home, ['remove', 'octo/cat']);
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'repos.json'), 'utf8')).repos, []);
});

test('unknown command exits 2, help exits 0', async () => {
  assert.equal((await cli(tmp(), ['nope'])).code, 2);
  assert.equal((await cli(tmp(), ['help'])).code, 0);
});

test('run with an invalid repos.json exits 2', async () => {
  const home = tmp();
  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(home, 'repos.json'), '{not json');
  assert.equal((await cli(home, ['run'])).code, 2);
});
