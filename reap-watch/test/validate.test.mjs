import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRepo } from '../src/validate.mjs';
import { makeRepo, tmp } from './helpers.mjs';

test('accepts owner/name', () => {
  const r = parseRepo('octo-cat/hello_world.js');
  assert.equal(r.ok, true);
  assert.equal(r.url, 'https://github.com/octo-cat/hello_world.js');
});

test('rejects bad names', () => {
  for (const bad of ['../x', 'a/b/c', '/b', 'a/', '', '   ', 'a/..', 'a b/c', 'a;rm/c', 'a/b$(x)', 'a/b`x`', 'a/b|c', 'a/b\nc', 'x']) {
    assert.equal(parseRepo(bad).ok, false, JSON.stringify(bad));
  }
  assert.equal(parseRepo(undefined).ok, false);
});

test('local path must be an existing git repository', () => {
  const repo = makeRepo({ 'a.txt': 'x' });
  const ok = parseRepo(repo);
  assert.equal(ok.ok, true);
  assert.equal(ok.kind, 'local');
  assert.equal(parseRepo(tmp()).ok, false, 'folder without .git');
  assert.equal(parseRepo(repo + '/nope').ok, false);
});
