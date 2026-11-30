import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { localLadder, main, parseArgs, Usage } from './cli';

const ROOT = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
const SKILL = join(ROOT, '.kiro/skills/necromancer');
const SCRIPT = join(SKILL, 'scripts/necromancer.mjs');
const base = mkdtempSync(join(tmpdir(), 'necro-skill-test-'));
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('parseArgs', () => {
  it('reads positional arguments, value options and flags', () => {
    const f = parseArgs(['verify', '.', '--base', 'HEAD', '--seed', '42', '--json']);
    expect(f.positional).toEqual(['verify', '.']);
    expect(f.values).toEqual({ base: 'HEAD', seed: '42' });
    expect(f.bools.has('json')).toBe(true);
  });

  it('rejects unknown options and a missing value', () => {
    expect(() => parseArgs(['autopsy', '--nope'])).toThrow(Usage);
    expect(() => parseArgs(['verify', '--base'])).toThrow('needs a value');
    expect(() => parseArgs(['verify', '--base', '--json'])).toThrow('needs a value');
  });
});

describe('localLadder', () => {
  it('starts with this machine and adds the older runtimes, once each', () => {
    expect(localLadder(25).map((c) => c.label)).toEqual(['Node 25', 'Node 22', 'Node 16']);
    expect(localLadder(22).map((c) => c.label)).toEqual(['Node 22', 'Node 16']);
    expect(localLadder(16).map((c) => c.label)).toEqual(['Node 16', 'Node 22']);
    expect(localLadder(24)[0]?.image).toBe('necromancer-node:latest');
  });
});

describe('main: usage errors', () => {
  const empty = join(base, 'empty');
  mkdirSync(empty);

  it('prints help and returns 0, or 2 when no command is given', async () => {
    const log = console.log;
    console.log = () => {};
    try {
      expect(await main(['--help'])).toBe(0);
      expect(await main(['help'])).toBe(0);
      expect(await main([])).toBe(2);
    } finally {
      console.log = log;
    }
  });

  it('refuses things it cannot handle, with a reason', async () => {
    await expect(main(['frobnicate', empty])).rejects.toThrow('unknown command');
    await expect(main(['autopsy'])).rejects.toThrow('give the repository folder');
    await expect(main(['autopsy', join(base, 'missing')])).rejects.toThrow('not a folder');
    await expect(main(['autopsy', empty])).rejects.toThrow('package.json');
    await expect(main(['modernize', join(base, 'missing')])).rejects.toThrow('not a folder');
    await expect(main(['report', empty])).rejects.toThrow('--before');
  });

  it('checks verify options before running anything', async () => {
    const pkg = join(base, 'pkg');
    mkdirSync(pkg);
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'x', scripts: { test: 'node t.js' } }));
    await expect(main(['verify', pkg])).rejects.toThrow('--base');
    await expect(main(['verify', pkg, '--base', '--upload-pack=evil'])).rejects.toThrow();
    await expect(main(['verify', pkg, '--base', '-x'])).rejects.toThrow();
    await expect(main(['verify', pkg, '--base', 'HEAD; rm -rf /'])).rejects.toThrow('valid git reference');
    await expect(main(['verify', pkg, '--base', 'HEAD', '--seed', 'abc'])).rejects.toThrow('--seed');
    await expect(main(['verify', pkg, '--base', 'HEAD', '--seed', '0'])).rejects.toThrow('--seed');
  });
});

describe('the committed skill files are current', () => {
  const esbuild = join(ROOT, 'node_modules/.bin/esbuild');
  // Keep these arguments in step with the "skill:build" script in package.json.
  const rebuilt = (entry: string): string => {
    const out = join(base, `rebuilt-${entry.replace(/\W/g, '_')}.mjs`);
    execFileSync(
      esbuild,
      [join(ROOT, entry), '--bundle', '--platform=node', '--format=esm', '--target=node18', '--banner:js=#!/usr/bin/env node', `--outfile=${out}`, '--log-level=warning'],
      { cwd: ROOT, stdio: 'pipe' },
    );
    return readFileSync(out, 'utf8');
  };

  it('necromancer.mjs is what the source builds to (run `npm run skill:build`)', () => {
    expect(readFileSync(SCRIPT, 'utf8') === rebuilt('worker/src/skill/main.ts')).toBe(true);
  }, 60_000);

  it('modernize.mjs is what the source builds to (run `npm run skill:build`)', () => {
    const committed = readFileSync(join(ROOT, '.kiro/skills/modernize-node-apis/scripts/modernize.mjs'), 'utf8');
    expect(committed === rebuilt('worker/src/codemod/cli.ts')).toBe(true);
  }, 60_000);

  it('ships the same harness as the worker', () => {
    expect(readFileSync(join(SKILL, 'scripts/harness.cjs'), 'utf8')).toBe(readFileSync(join(ROOT, 'worker/src/verification/harness.cjs'), 'utf8'));
  });
});

describe('SKILL.md', () => {
  const md = readFileSync(join(SKILL, 'SKILL.md'), 'utf8');
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(md)?.[1] ?? '';

  it('has frontmatter that follows the Agent Skills format', () => {
    const name = /^name: (.+)$/m.exec(fm)?.[1] ?? '';
    const description = /^description: (.+)$/m.exec(fm)?.[1] ?? '';
    expect(name).toBe('necromancer'); // must equal the folder name
    expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(description.length).toBeGreaterThan(80);
    expect(description.length).toBeLessThanOrEqual(1024);
    expect(fm).toContain('compatibility:');
  });

  it('names every command the script has, and the files it points to exist', () => {
    for (const c of ['autopsy', 'modernize', 'verify', 'report']) expect(md, c).toContain(`N ${c}`);
    expect(md).toContain('references/repair-rules.md');
    expect(existsSync(join(SKILL, 'references/repair-rules.md'))).toBe(true);
    expect(md).toContain('scripts/necromancer.mjs');
  });

  it('keeps the honesty rules in the instructions', () => {
    expect(md).toContain('VERIFIED');
    expect(md).toContain('Do not change a test');
    expect(md).toContain('no sandbox');
  });
});

// ---------- the whole workflow, as a real process ----------
// Needs network (npm install and `npx node@22`). Run with: RUN_LOCAL_E2E=1 npm test --workspace worker
describe.runIf(process.env.RUN_LOCAL_E2E === '1')('the skill from start to finish (integration)', () => {
  const work = join(base, 'e2e');
  const lib = join(work, 'lib');
  const run = (...args: string[]) => spawnSync('node', [SCRIPT, ...args], { cwd: lib, encoding: 'utf8', timeout: 280_000 });
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.invalid', ...args], { cwd: lib, encoding: 'utf8' });

  it('revives the fixture, catches a quiet behavior change, and reports', () => {
    mkdirSync(work);
    cpSync(join(ROOT, 'worker/fixtures/dead-lib'), lib, { recursive: true });
    git('init', '-q');
    git('add', '-A');
    git('commit', '-q', '-m', 'original');

    const before = run('autopsy', '.', '--save', join(work, 'before.json'));
    expect(before.status).toBe(0);
    expect(before.stdout).toContain('Tests: 3 passed, 2 failed of 5');
    expect(before.stdout).toContain('util.isString is not a function');

    const dry = run('modernize', '.', '--dry-run');
    expect(dry.stdout).toContain('Would rewrite: util.isNumber x1, util.isString x1');
    expect(readFileSync(join(lib, 'index.js'), 'utf8')).toContain('util.isString(s)');

    expect(run('modernize', '.').stdout).toContain('Rewrote: util.isNumber x1, util.isString x1');
    const after = run('autopsy', '.', '--save', join(work, 'after.json'));
    expect(after.stdout).toContain('Tests: 5 passed, 0 failed of 5');

    const good = run('verify', '.', '--base', 'HEAD', '--seed', '4242', '--save', join(work, 'verify.json'));
    expect(good.status).toBe(0);
    expect(good.stdout).toContain('Verification: VERIFIED');
    expect(good.stdout).toContain('Seed 4242');

    // A change that keeps every test green but drops negative numbers.
    const file = join(lib, 'index.js');
    const fixed = readFileSync(file, 'utf8');
    writeFileSync(file, fixed.replace("typeof b === 'number' ? b : 0", "typeof b === 'number' && b >= 0 ? b : 0"));
    expect(run('autopsy', '.').stdout).toContain('Tests: 5 passed, 0 failed of 5');
    const bad = run('verify', '.', '--base', 'HEAD', '--seed', '4242');
    expect(bad.status).toBe(1);
    expect(bad.stdout).toContain('Verification: UNSAFE');
    expect(bad.stdout).toContain('sum([-5, 5]): original gave 0');
    expect(bad.stdout).toContain('--seed 4242');

    writeFileSync(file, fixed);
    expect(run('verify', '.', '--base', 'HEAD', '--seed', '4242').status).toBe(0);

    const out = join(work, 'RESURRECTION.md');
    const rep = run('report', '.', '--before', join(work, 'before.json'), '--after', join(work, 'after.json'), '--verify', join(work, 'verify.json'), '--agent', 'a test agent', '--out', out);
    expect(rep.status).toBe(0);
    const md = readFileSync(out, 'utf8');
    expect(md).toContain('# Resurrection Report: dead-lib-fixture');
    expect(md).toContain('| Tests | 3 of 5 pass | 5 of 5 pass |');
    expect(md).toContain('Verified: no behavior change found');
    expect(md).toContain('a test agent');
    expect(md).toContain('- `index.js`');
    expect(md).not.toContain('package-lock.json'); // the lockfile was created by the script, not by the repair

    // A commit that does not exist is a clear error, not a crash.
    const missing = run('verify', '.', '--base', 'no-such-branch');
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain('is not a commit');
  }, 600_000);
});
