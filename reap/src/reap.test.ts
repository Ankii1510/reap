import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';
import { main } from './cli';
import { isInsidePath, readLocalSnapshot } from './local';
import { applyRevive, revive, scan } from './run';

const root = mkdtempSync(join(tmpdir(), 'reap-local-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function project(files: Record<string, string>, opts: { git?: boolean; date?: string } = {}): string {
  const dir = mkdtempSync(join(root, 'p-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  if (opts.git) {
    const env = { ...process.env, GIT_AUTHOR_DATE: opts.date, GIT_COMMITTER_DATE: opts.date };
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, env, stdio: 'pipe' });
    git('init', '-q');
    git('add', '-A');
    git('commit', '-q', '-m', 'init');
  }
  return dir;
}

async function run(args: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await main(args, (s) => (out += s), (s) => (err += s));
  return { code, out, err };
}

const OLD = { 'lib/a.js': "const util = require('util');\nmodule.exports = (x) => util.isString(x);\n", 'lib/clean.js': 'module.exports = 1;\n' };

describe('local snapshot', () => {
  it('uses git for the file list, skips ignored files, and reads file dates from commits', async () => {
    const dir = project({ '.gitignore': 'secret.js\n', 'a.js': '// TODO: old\n', 'secret.js': '// TODO: hidden\n', 'node_modules/x/index.js': 'x' }, { git: true, date: '2020-01-02T03:04:05Z' });
    const snap = await readLocalSnapshot(dir);
    expect([...snap.sources.keys()]).toEqual(['a.js']);
    expect((await snap.lastChanged('a.js'))?.getUTCFullYear()).toBe(2020);
  });

  it('walks the folder when there is no git, and then knows no dates', async () => {
    const dir = project({ 'src/a.js': 'x', 'node_modules/p/i.js': 'y', 'dist/b.js': 'z' });
    const snap = await readLocalSnapshot(dir);
    expect([...snap.sources.keys()]).toEqual(['src/a.js']);
    expect(await snap.lastChanged('src/a.js')).toBeNull();
  });

  it('skips symbolic links and files that are too large, and counts them', async () => {
    const dir = project({ 'big.js': 'x'.repeat(400_000), 'ok.js': 'y' });
    symlinkSync('/etc/hosts', join(dir, 'link.js'));
    const snap = await readLocalSnapshot(dir);
    expect([...snap.sources.keys()]).toEqual(['ok.js']);
    expect(snap.skippedFiles).toBe(1);
  });

  it('names the folder when it is missing or is a file', async () => {
    await expect(readLocalSnapshot(join(root, 'nope'))).rejects.toThrow(/does not exist/);
    const dir = project({ 'f.txt': 'x' });
    await expect(readLocalSnapshot(join(dir, 'f.txt'))).rejects.toThrow(/not a folder/);
  });

  it('accepts only paths that stay inside the folder', () => {
    expect(isInsidePath('a/b.js')).toBe(true);
    for (const bad of ['', '/etc/passwd', '../x', 'a/../../x', 'C:/x', 'a\0b']) expect(isInsidePath(bad), bad).toBe(false);
    fc.assert(fc.property(fc.array(fc.stringMatching(/^[a-z0-9._-]{1,8}$/), { minLength: 1, maxLength: 5 }), (parts) => isInsidePath(parts.join('/')) === !parts.includes('..')));
  });
});

describe('scan', () => {
  it('finds dead files and dates comments from git, offline', async () => {
    const dir = project(
      { 'package.json': '{"main":"src/index.js"}', 'src/index.js': "require('./used');\n", 'src/used.js': '// TODO: very old\n', 'src/dead.js': 'x\n' },
      { git: true, date: '2019-05-06T00:00:00Z' },
    );
    const r = await scan(dir, { offline: true, now: new Date('2026-12-01') });
    expect(r.findings.filter((f) => f.kind === 'unused-file').map((f) => f.path)).toEqual(['src/dead.js']);
    expect(r.findings.filter((f) => f.kind === 'old-comment').map((f) => `${f.path}:${f.line}`)).toEqual(['src/used.js:1']);
    expect(r.notes.join(' ')).toMatch(/--offline/);
  });
});

describe('revive', () => {
  it('returns a patch and writes nothing by default', async () => {
    const dir = project(OLD);
    const r = await revive(dir);
    expect(r.files.map((f) => f.path)).toEqual(['lib/a.js']);
    expect(readFileSync(join(dir, 'lib/a.js'), 'utf8')).toBe(OLD['lib/a.js']);
  });

  it('applies only when asked, and the result is clean on a second run', async () => {
    const dir = project(OLD);
    const { written, refused } = await applyRevive(dir, await revive(dir));
    expect(written).toEqual(['lib/a.js']);
    expect(refused).toEqual([]);
    expect(readFileSync(join(dir, 'lib/a.js'), 'utf8')).toContain("typeof x === 'string'");
    expect((await revive(dir)).files).toEqual([]);
  });

  it('refuses a file that changed since the scan', async () => {
    const dir = project(OLD);
    const r = await revive(dir);
    writeFileSync(join(dir, 'lib/a.js'), '// edited meanwhile\n');
    const out = await applyRevive(dir, r);
    expect(out.written).toEqual([]);
    expect(out.refused[0]?.reason).toMatch(/changed/);
    expect(readFileSync(join(dir, 'lib/a.js'), 'utf8')).toBe('// edited meanwhile\n');
  });

  it('never writes outside the folder, whatever the result says', async () => {
    const dir = project(OLD);
    const outside = join(root, 'outside.js');
    writeFileSync(outside, 'original');
    const r = await revive(dir);
    const hostile = ['../outside.js', '/tmp/x.js', 'lib/../../outside.js'];
    const out = await applyRevive(dir, { ...r, files: hostile.map((path) => ({ path, changes: {}, before: 'original', after: 'HACKED' })) });
    expect(out.written).toEqual([]);
    expect(out.refused).toHaveLength(3);
    expect(readFileSync(outside, 'utf8')).toBe('original');
  });

  it('does not follow a symbolic link out of the folder', async () => {
    const dir = project(OLD);
    const target = join(root, 'target.js');
    writeFileSync(target, 'original');
    symlinkSync(target, join(dir, 'lib/link.js'));
    const r = await revive(dir);
    const out = await applyRevive(dir, { ...r, files: [{ path: 'lib/link.js', changes: {}, before: 'original', after: 'HACKED' }] });
    expect(out.written).toEqual([]);
    expect(readFileSync(target, 'utf8')).toBe('original');
  });
});

describe('cli', () => {
  it('--check exits 1 when something needs fixing and 0 when not, and writes nothing', async () => {
    const dirty = project(OLD);
    const clean = project({ 'a.js': 'module.exports = 1;\n' });
    const a = await run(['revive', dirty, '--check']);
    expect(a.code).toBe(1);
    expect(a.out).toBe('util.isString x1 in 1 file.\n');
    expect(readFileSync(join(dirty, 'lib/a.js'), 'utf8')).toBe(OLD['lib/a.js']);
    const b = await run(['revive', clean, '--check']);
    expect(b.code).toBe(0);
  });

  it('prints a patch that git apply accepts, and --apply writes the same result', async () => {
    const dir = project(OLD);
    const patch = (await run(['revive', dir])).out;
    expect(patch.startsWith('--- a/lib/a.js\n+++ b/lib/a.js\n')).toBe(true);
    const copy = project(OLD);
    writeFileSync(join(copy, 'p.patch'), patch);
    execFileSync('git', ['apply', 'p.patch'], { cwd: copy });
    const applied = await run(['revive', dir, '--apply']);
    expect(applied.code).toBe(0);
    expect(readFileSync(join(dir, 'lib/a.js'), 'utf8')).toBe(readFileSync(join(copy, 'lib/a.js'), 'utf8'));
  });

  it('prints JSON for scan and a checklist, and rejects bad input with code 2', async () => {
    const dir = project({ 'package.json': '{"main":"a.js"}', 'a.js': 'x\n', 'dead.js': 'y\n' });
    const j = await run(['scan', dir, '--json', '--offline']);
    expect(JSON.parse(j.out).findings.map((f: { path: string }) => f.path)).toEqual(['dead.js']);
    expect((await run(['checklist', dir, '--offline'])).out).toContain('git rm -- dead.js');
    expect((await run([])).code).toBe(2);
    expect((await run(['nope', dir])).code).toBe(2);
    expect((await run(['scan'])).code).toBe(2);
    expect((await run(['scan', dir, '--wat'])).code).toBe(2);
    const missing = await run(['scan', join(root, 'missing')]);
    expect(missing.code).toBe(2);
    expect(missing.err).toContain('does not exist');
    expect(existsSync(join(root, 'missing'))).toBe(false);
  });
});
