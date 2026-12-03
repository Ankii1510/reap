import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderHtml, renderDigest, escapeHtml } from '../src/render.mjs';
import { compare } from '../src/compare.mjs';

const evil = {
  id: 'x', kind: 'vulnerable-dependency', title: '<script>alert(1)</script>', path: '"><img src=x onerror=alert(2)>',
  reason: '<b>r</b> & more', command: "x'; <i>", altCommand: null,
};
const scan = { stats: {}, notes: ['<script>note</script>'], findings: [evil] };
const ok = { repo: '<script>alert(3)</script>/x', ok: true, scannedAt: 'now', scan, cmp: compare(null, scan), offline: false };
const bad = { repo: 'a/b', ok: false, error: '<script>alert(4)</script>' };

test('escapeHtml escapes the usual characters', () => {
  assert.equal(escapeHtml(`<>&"'`), '&lt;&gt;&amp;&quot;&#39;');
});

test('HTML never contains raw script tags or attribute breakouts from findings', () => {
  const html = renderHtml([ok, bad], '2026-01-01T00:00:00Z');
  assert.ok(!html.includes('<script'), 'no <script tag at all');
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<b>r</b>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!/https?:\/\//.test(html.replace(/<!DOCTYPE[^>]*>/, '')), 'no external requests');
});

test('markdown digest neutralises markup in titles', () => {
  const md = renderDigest([ok, bad], '2026-01-01T00:00:00Z');
  assert.ok(!md.includes('<script>'));
  assert.match(md, /does not prove/);
});

test('digest lists at most 20 new findings', () => {
  const many = { stats: {}, notes: [], findings: Array.from({ length: 30 }, (_, i) => ({ id: `o${i}`, kind: 'oversized-file', title: `f${i}` })) };
  const md = renderDigest([{ repo: 'a/b', ok: true, scannedAt: 'n', scan: many, cmp: compare(null, many) }], '2026-01-01');
  assert.equal(md.split('\n').filter((l) => l.startsWith('- **oversized-file**')).length, 20);
  assert.match(md, /and 10 more/);
});
