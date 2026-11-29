import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RitualEvent } from '@necromancer/shared';
import { prepareFixture } from '../dev/fixture';
import { NoModelEngine, type FixInput, type FixOutput, type ModelEngine } from '../engine/types';
import { DockerRunner } from '../sandbox/docker';
import type { SandboxRunner } from '../sandbox/types';
import type { Measurement } from '../autopsy/measure';
import { isRevived, runPipeline } from './pipeline';

const neverRunner: SandboxRunner = {
  run: () => {
    throw new Error('the sandbox must not be used in this test');
  },
};
const idleEngine: ModelEngine = { name: 'idle', fix: async () => ({ summary: '', timedOut: false, exitCode: 0 }) };

/** Runs `fn` with TMPDIR pointing at a private directory, so only this test's workspaces show up in it. */
async function withPrivateTmp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'pipeline-test-'));
  const old = process.env.TMPDIR;
  process.env.TMPDIR = dir;
  try {
    return await fn(dir);
  } finally {
    if (old === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = old;
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('isRevived', () => {
  const m = (over: { installOk?: boolean; total?: number; failed?: number }): Measurement =>
    ({ installOk: over.installOk ?? true, tests: { total: over.total ?? 5, failed: over.failed ?? 0 } }) as Measurement;

  it('needs a working install and at least one test that ran, and no failures', () => {
    expect(isRevived(m({}))).toBe(true);
    expect(isRevived(m({ failed: 1 }))).toBe(false);
    expect(isRevived(m({ total: 0 }))).toBe(false);
    expect(isRevived(m({ installOk: false }))).toBe(false);
  });
});

describe('runPipeline without containers', () => {
  it('reports a rejected repository as an error event and cleans up', async () => {
    const events: RitualEvent[] = [];
    await withPrivateTmp(async (dir) => {
      const out = await runPipeline({ runner: neverRunner, engine: idleEngine, url: 'https://gitlab.com/a/b', emit: (e) => events.push(e) });
      expect(out).toBeNull();
      expect(readdirSync(dir)).toEqual([]); // the workspace was created and removed
    });
    expect(events.at(-1)).toEqual({ type: 'error', message: 'Only github.com repositories are supported.' });
    expect(events.some((e) => e.type === 'done')).toBe(false);
  });

  it('hides the details of an unexpected failure from the visitor', async () => {
    const events: RitualEvent[] = [];
    const quiet = console.error;
    console.error = () => {};
    try {
      const out = await runPipeline({
        runner: neverRunner, engine: idleEngine, url: 'https://github.com/a/b', emit: (e) => events.push(e),
        autopsy: async () => { throw new Error('internal path /tmp/x and ksk_secret123456'); },
      });
      expect(out).toBeNull();
    } finally {
      console.error = quiet;
    }
    const last = events.at(-1);
    expect(last?.type).toBe('error');
    expect(JSON.stringify(last)).not.toContain('/tmp/x');
  });
});

// Real containers. Run with: RUN_DOCKER_TESTS=1 npm test   (needs `npm run docker:build` once)
describe.runIf(process.env.RUN_DOCKER_TESTS === '1')('runPipeline on the dead-lib fixture (integration)', () => {
  it('revives, verifies and reports, then deletes the workspace', async () => {
    const runner = new DockerRunner();
    const engine: ModelEngine = {
      name: 'scripted',
      async fix(input: FixInput): Promise<FixOutput> {
        const file = join(input.workdir, 'index.js');
        writeFileSync(
          file,
          readFileSync(file, 'utf8')
            .replace(/util\.isArray\(/g, 'Array.isArray(')
            .replace(/util\.isString\(([^)]*)\)/g, "(typeof $1 === 'string')")
            .replace(/util\.isNumber\(([^)]*)\)/g, "(typeof $1 === 'number')"),
        );
        return { summary: 'ok', timedOut: false, exitCode: 0 };
      },
    };
    let workspace = '';
    const events: RitualEvent[] = [];
    const out = await runPipeline({
      runner, engine, url: 'https://github.com/example/dead-lib', emit: (e) => events.push(e), seed: 99,
      ritual: { ruleBasedSteps: false },
      autopsy: async (ws) => {
        workspace = ws;
        const fx = await prepareFixture(runner, ws);
        return { clone: { repoDir: fx.repoDir, info: fx.info, lastCommitDate: null }, daysSinceLastCommit: 3000, latestNpmRelease: null, measurement: fx.baseline };
      },
    });
    expect(out).not.toBeNull();
    expect(out?.status).toBe('verified');
    expect(out?.safe).toBe(true);
    expect(out?.revived).toBe(true);
    expect(out?.patch).toContain('Array.isArray');
    expect(out?.patch).not.toContain('package-lock.json'); // the fixture has no lockfile of its own
    expect(out?.reportMarkdown).not.toContain('package-lock.json');
    expect(out?.reportMarkdown).toContain('# Resurrection Report: dead-lib-fixture');
    expect(out?.reportMarkdown).toContain('Verified: no behavior change found');
    expect(out?.reportMarkdown).toContain('Seed: 99');
    const phases = events.flatMap((e) => (e.type === 'phase' ? [e.phase] : []));
    expect(phases).toEqual(['ritual', 'verification', 'report']);
    expect(events.some((e) => e.type === 'done')).toBe(false);
    expect(existsSync(workspace)).toBe(false);
  }, 900_000);

  it('revives and verifies the fixture with no model at all', async () => {
    const runner = new DockerRunner();
    const events: RitualEvent[] = [];
    const out = await runPipeline({
      runner, engine: new NoModelEngine(), url: 'https://github.com/example/dead-lib', emit: (e) => events.push(e), seed: 7,
      autopsy: async (ws) => {
        const fx = await prepareFixture(runner, ws);
        return { clone: { repoDir: fx.repoDir, info: fx.info, lastCommitDate: null }, daysSinceLastCommit: 3000, latestNpmRelease: null, measurement: fx.baseline };
      },
    });
    expect(out?.status).toBe('verified');
    expect(out?.safe).toBe(true);
    expect(out?.revived).toBe(true);
    expect(out?.reportMarkdown).toContain('rewrite removed Node APIs (rule-based, no model)');
    expect(out?.reportMarkdown).toContain('Repair attempts by the model: 0.');
    expect(out?.reportMarkdown).toContain('Verified: no behavior change found');
    expect(out?.patch).toContain("typeof s === 'string'");
  }, 900_000);
});
