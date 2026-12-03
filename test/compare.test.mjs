import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare, findingId } from '../src/compare.mjs';

const f = (id, kind = 'oversized-file') => ({ id, kind, title: id });

test('new, fixed and unchanged are separated by id', () => {
  const prev = { findings: [f('a'), f('b')] };
  const cur = { findings: [f('b'), f('c')] };
  const r = compare(prev, cur);
  assert.deepEqual(r.new.map((x) => x.id), ['c']);
  assert.deepEqual(r.fixed.map((x) => x.id), ['a']);
  assert.deepEqual(r.unchanged.map((x) => x.id), ['b']);
  assert.equal(r.firstRun, false);
});

test('first run: everything is new', () => {
  const r = compare(null, { findings: [f('a'), f('b', 'vulnerable-dependency')] });
  assert.equal(r.firstRun, true);
  assert.equal(r.new.length, 2);
  assert.equal(r.fixed.length, 0);
});

test('count change per kind', () => {
  const r = compare({ findings: [f('a')] }, { findings: [f('a'), f('b'), f('v', 'vulnerable-dependency')] });
  assert.deepEqual(r.countChange['oversized-file'], { before: 1, now: 2, delta: 1 });
  assert.deepEqual(r.countChange['vulnerable-dependency'], { before: 0, now: 1, delta: 1 });
  assert.equal(r.countChange['unused-file'].delta, 0);
});

test('findings without id use kind:path-or-title:line', () => {
  assert.equal(findingId({ kind: 'old-comment', path: 'a.js', line: 3, title: 't' }), 'old-comment:a.js:3');
  assert.equal(findingId({ kind: 'vulnerable-dependency', path: null, title: 'x@1' }), 'vulnerable-dependency:x@1:');
  const prev = { findings: [{ kind: 'old-comment', path: 'a.js', line: 3, title: 't' }] };
  const cur = { findings: [{ kind: 'old-comment', path: 'a.js', line: 3, title: 't' }, { kind: 'old-comment', path: 'a.js', line: 9, title: 't' }] };
  const r = compare(prev, cur);
  assert.equal(r.unchanged.length, 1);
  assert.equal(r.new.length, 1);
});

test('ignoreFixedKinds hides fixed items of a skipped check', () => {
  const prev = { findings: [f('v', 'vulnerable-dependency'), f('o')] };
  const r = compare(prev, { findings: [] }, { ignoreFixedKinds: ['vulnerable-dependency'] });
  assert.deepEqual(r.fixed.map((x) => x.id), ['o']);
});

test('compare does not change its inputs', () => {
  const prev = { findings: [{ kind: 'old-comment', title: 't' }] };
  const copy = structuredClone(prev);
  compare(prev, { findings: [] });
  assert.deepEqual(prev, copy);
});
