import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './mcp';

const root = mkdtempSync(join(tmpdir(), 'reap-mcp-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

let client: Client;
beforeAll(async () => {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer().connect(a);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(b);
});

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(root, 'p-'));
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), t);
  }
  return dir;
}

const call = async (name: string, args: Record<string, unknown>) => {
  const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  return { text: r.content[0]?.text ?? '', isError: r.isError === true };
};

describe('reap MCP server', () => {
  it('lists three tools with typed schemas', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['reap_checklist', 'reap_revive', 'reap_scan']);
    for (const t of tools) expect(t.inputSchema.required).toContain('path');
    expect(tools.find((t) => t.name === 'reap_scan')?.annotations?.readOnlyHint).toBe(true);
  });

  it('scans a folder', async () => {
    const dir = project({ 'package.json': '{"main":"a.js"}', 'a.js': 'x\n', 'dead.js': 'y\n' });
    const r = await call('reap_scan', { path: dir, offline: true });
    expect(r.isError).toBe(false);
    const out = JSON.parse(r.text);
    expect(out.summary).toMatch(/^1 tombstone,/);
    expect(out.findings.map((f: { path: string }) => f.path)).toEqual(['dead.js']);
  });

  it('revives as a dry run by default and writes only with apply', async () => {
    const src = "const util = require('util');\nutil.isString(1);\n";
    const dir = project({ 'a.js': src });
    const dry = await call('reap_revive', { path: dir });
    expect(dry.text).toContain('--- a/a.js');
    expect(readFileSync(join(dir, 'a.js'), 'utf8')).toBe(src);
    const real = await call('reap_revive', { path: dir, apply: true });
    expect(JSON.parse(real.text).written).toEqual(['a.js']);
    expect(readFileSync(join(dir, 'a.js'), 'utf8')).toContain("typeof 1 === 'string'");
  });

  it('returns a checklist', async () => {
    const dir = project({ 'package.json': '{"main":"a.js"}', 'a.js': 'x\n', 'dead.js': 'y\n' });
    expect((await call('reap_checklist', { path: dir, offline: true })).text).toContain('git rm -- dead.js');
  });

  it('answers a bad path with an error result, and keeps working', async () => {
    const bad = await call('reap_scan', { path: join(root, 'missing') });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('does not exist');
    const dir = project({ 'a.js': 'x\n' });
    expect((await call('reap_scan', { path: dir, offline: true })).isError).toBe(false);
  });

  it('rejects input that does not match the schema', async () => {
    const r = await client.callTool({ name: 'reap_scan', arguments: { path: 42 } }).then(
      (x) => ({ isError: (x as { isError?: boolean }).isError === true }),
      () => ({ isError: true }),
    );
    expect(r.isError).toBe(true);
  });
});
