import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

const repo = fileURLToPath(new URL('../../', import.meta.url));

describe('reap skill', () => {
  it('ships a bundle that matches its source (run "npm run skill:build" when this fails)', async () => {
    const out = await build({
      absWorkingDir: repo,
      entryPoints: ['reap/src/cli.ts'],
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node18',
      banner: { js: '#!/usr/bin/env node' },
      write: false,
      logLevel: 'silent',
    });
    const fresh = out.outputFiles[0]?.text;
    const shipped = readFileSync(`${repo}.kiro/skills/reap/scripts/reap.mjs`, 'utf8');
    expect(shipped === fresh).toBe(true);
  });

  it('has the front matter that agents read', () => {
    const md = readFileSync(`${repo}.kiro/skills/reap/SKILL.md`, 'utf8');
    expect(md).toMatch(/^---\nname: reap\ndescription: .{40,}/);
    expect(md).toContain('never runs the project');
  });

  it('runs under plain node with no install step', () => {
    const out = execFileSync('node', [`${repo}.kiro/skills/reap/scripts/reap.mjs`, '--help'], { encoding: 'utf8' });
    expect(out).toContain('reap scan <dir>');
  });
});
describe('reap-watch skill', () => {
  it('ships a bundle that matches the Reap Watch source (run "npm run skill:build" when this fails)', async () => {
    const out = await build({
      absWorkingDir: repo,
      entryPoints: ['reap-watch/bin/reap-watch.mjs'],
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node18',
      write: false,
      logLevel: 'silent',
    });
    expect(readFileSync(`${repo}.kiro/skills/reap-watch/scripts/reap-watch.mjs`, 'utf8') === out.outputFiles[0]?.text).toBe(true);
  });
  it('carries the same scanner as the reap skill', () => {
    const watch = readFileSync(`${repo}.kiro/skills/reap-watch/vendor/reap.mjs`, 'utf8');
    expect(watch === readFileSync(`${repo}.kiro/skills/reap/scripts/reap.mjs`, 'utf8')).toBe(true);
  });
  it('has the front matter that agents read, and the rules that keep it honest', () => {
    const md = readFileSync(`${repo}.kiro/skills/reap-watch/SKILL.md`, 'utf8');
    expect(md).toMatch(/^---\nname: reap-watch\ndescription: .{40,}/);
    expect(md).toContain('Do not say a repository is clean');
    expect(md).toContain('never runs code from a repository');
  });
  it('runs under plain node with no install step', () => {
    const out = execFileSync('node', [`${repo}.kiro/skills/reap-watch/scripts/reap-watch.mjs`, 'help'], { encoding: 'utf8' });
    expect(out).toContain('Reap Watch');
    expect(out).toContain('run [--offline]');
  });
});
