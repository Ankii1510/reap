import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { build } from 'esbuild';
import { afterAll, describe, expect, it } from 'vitest';
// @ts-expect-error The build script is plain JavaScript.
import { mcpBundleOptions, SKILLS } from '../../scripts/build-plugin.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const plugin = join(root, 'plugins/reap');
const json = (p: string) => JSON.parse(readFileSync(join(root, p), 'utf8')) as Record<string, unknown>;

function files(dir: string, base = dir): Map<string, string> {
  const out = new Map<string, string>();
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) for (const [k, v] of files(full, base)) out.set(k, v);
    else out.set(relative(base, full), readFileSync(full, 'utf8'));
  }
  return out;
}

const scratch = mkdtempSync(join(tmpdir(), 'reap-plugin-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe('plugin manifests', () => {
  it('Kiro manifest has the fields Kiro needs, and activation keywords', () => {
    const m = json('plugins/reap/plugin.json') as { name: string; version: string; description: string; author: { name: string }; keywords: string[]; $schema: string };
    expect(m.$schema).toBe('https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
    expect(m.name).toMatch(/^[a-z][a-z0-9-]*$/);
    expect(m.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(m.description.length).toBeGreaterThan(40);
    expect(m.author.name).toBeTruthy();
    expect(m.keywords.length).toBeGreaterThanOrEqual(5);
    expect(m.keywords).toContain('dead code');
  });

  it('Kiro and Claude Code manifests agree on name and version', () => {
    const kiro = json('plugins/reap/plugin.json');
    const claude = json('plugins/reap/.claude-plugin/plugin.json');
    expect(claude.name).toBe(kiro.name);
    expect(claude.version).toBe(kiro.version);
  });

  it('both MCP configs start the bundled server, each with its own host variable', () => {
    const kiro = json('plugins/reap/mcp.json') as { mcpServers: { reap: { command: string; args: string[] } } };
    const claude = json('plugins/reap/.mcp.json') as { mcpServers: { reap: { command: string; args: string[] } } };
    expect(kiro.mcpServers.reap.args).toEqual(['${PLUGIN_ROOT}/bin/reap-mcp.mjs']);
    expect(claude.mcpServers.reap.args).toEqual(['${CLAUDE_PLUGIN_ROOT}/bin/reap-mcp.mjs']);
    expect(existsSync(join(plugin, 'bin/reap-mcp.mjs'))).toBe(true);
  });

  it('the marketplace lists a plugin that exists', () => {
    const mk = json('.claude-plugin/marketplace.json') as { name: string; owner: { name: string }; plugins: { name: string; source: string }[] };
    expect(mk.name).toBeTruthy();
    expect(mk.owner.name).toBeTruthy();
    for (const p of mk.plugins) expect(existsSync(join(root, p.source, '.claude-plugin/plugin.json'))).toBe(true);
  });

  it('ships Kiro notes and steering', () => {
    expect(readFileSync(join(plugin, 'dev.kiro/INSTRUCTIONS.md'), 'utf8')).toContain('Reap');
    expect(readdirSync(join(plugin, 'dev.kiro/steering')).length).toBeGreaterThan(0);
  });
});

describe('plugin contents match their sources', () => {
  it('has exactly the three skills, equal to .kiro/skills (run "npm run skill:build" when this fails)', () => {
    expect(readdirSync(join(plugin, 'skills')).sort()).toEqual([...SKILLS].sort());
    for (const name of SKILLS as string[]) {
      const copy = files(join(plugin, 'skills', name));
      const source = files(join(root, '.kiro/skills', name));
      expect([...copy.keys()].sort()).toEqual([...source.keys()].sort());
      for (const [k, v] of source) expect(copy.get(k) === v, `${name}/${k}`).toBe(true);
    }
  });

  it('every skill has a SKILL.md whose name equals its folder', () => {
    for (const name of SKILLS as string[]) {
      const md = readFileSync(join(plugin, 'skills', name, 'SKILL.md'), 'utf8');
      expect(md.match(/^name: (.+)$/m)?.[1]).toBe(name);
    }
  });

  it('the MCP bundle is what the source builds to', async () => {
    const out = await build(mcpBundleOptions(false));
    expect(out.outputFiles[0]?.text === readFileSync(join(plugin, 'bin/reap-mcp.mjs'), 'utf8')).toBe(true);
  });
});

describe('the plugin on its own', () => {
  it('starts from a copy outside the repository and answers over stdio', async () => {
    const copy = join(scratch, 'plugin-copy');
    cpSync(plugin, copy, { recursive: true });
    const client = new Client({ name: 'plugin-test', version: '0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(copy, 'bin/reap-mcp.mjs')], cwd: scratch }));
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).sort()).toEqual(['reap_checklist', 'reap_revive', 'reap_scan']);
      const missing = (await client.callTool({ name: 'reap_scan', arguments: { path: join(scratch, 'nope') } })) as { isError?: boolean };
      expect(missing.isError).toBe(true);
    } finally {
      await client.close();
    }
  }, 30_000);

  it('exits cleanly when its input closes', async () => {
    const child = spawn(process.execPath, [join(plugin, 'bin/reap-mcp.mjs')], { stdio: ['pipe', 'ignore', 'pipe'] });
    child.stdin.end();
    const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));
    expect(code === 0 || code === null).toBe(true);
  }, 15_000);
});
