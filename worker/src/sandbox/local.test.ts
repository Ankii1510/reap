import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { LocalRunner, nodeMajorOf, translatePaths } from './local';

describe('translatePaths', () => {
  const mounts = [{ host: '/tmp/probe-dir', container: '/probe' }];

  it('replaces /work and mounts as whole path segments', () => {
    expect(translatePaths('node /probe/harness.cjs list /work', '/home/me/repo', mounts)).toBe('node /tmp/probe-dir/harness.cjs list /home/me/repo');
    expect(translatePaths('mkdir -p /work/original && git -C /work/repo archive x | tar -x -C /work/original', '/tmp/ws', [])).toBe(
      'mkdir -p /tmp/ws/original && git -C /tmp/ws/repo archive x | tar -x -C /tmp/ws/original',
    );
    expect(translatePaths('/workspace /work-extra /probes /work', '/w', mounts)).toBe('/workspace /work-extra /probes /w');
  });

  it('does not translate a real folder name a second time', () => {
    // The host folder contains "/work" and "/probe" as segments. They must come out exactly as given.
    expect(translatePaths('/work', '/Users/me/work/proj', mounts)).toBe('/Users/me/work/proj');
    expect(translatePaths('/probe/x', '/a', [{ host: '/Users/me/work/probe', container: '/probe' }])).toBe('/Users/me/work/probe/x');
  });

  it('leaves text without those paths alone (property)', () => {
    fc.assert(
      fc.property(fc.string().filter((s) => !s.includes('/work') && !s.includes('/probe')), (s) => {
        expect(translatePaths(s, '/x', mounts)).toBe(s);
      }),
    );
  });
});

describe('nodeMajorOf', () => {
  it('reads the version from an image tag', () => {
    expect(nodeMajorOf('necromancer-node:22')).toBe(22);
    expect(nodeMajorOf('necromancer-node:16')).toBe(16);
    expect(nodeMajorOf('necromancer-node:latest')).toBeNull();
    expect(nodeMajorOf('necromancer-agent:latest')).toBeNull();
  });
});

describe('LocalRunner', () => {
  const dir = mkdtempSync(join(tmpdir(), 'necro-local-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const runner = new LocalRunner();
  const base = { image: 'necromancer-node:latest', workdir: dir, network: 'none' as const, timeoutMs: 20_000 };

  it('runs a command in the folder and captures output and the exit code', async () => {
    writeFileSync(join(dir, 'a.txt'), 'hello');
    const r = await runner.run({ ...base, cmd: ['sh', '-c', 'cat a.txt; echo err >&2; exit 3'] });
    expect(r).toMatchObject({ exitCode: 3, stdout: 'hello', timedOut: false });
    expect(r.stderr.trim()).toBe('err');
  });

  it('translates /work and runs "node" with the Node that is running this test', async () => {
    const r = await runner.run({ ...base, cmd: ['node', '-p', 'process.version + " " + require("fs").existsSync("/work/a.txt")'] });
    // /work/a.txt is translated to the folder, which has a.txt from the test above
    expect(r.stdout.trim()).toBe(`${process.version} true`);
  });

  it('passes env values and stdin', async () => {
    const r = await runner.run({ ...base, cmd: ['sh', '-c', 'echo "$GREETING"; cat'], env: { GREETING: 'hi' }, stdin: 'from stdin' });
    expect(r.stdout).toBe('hi\nfrom stdin');
  });

  it('kills a command, and what it started, when time runs out', async () => {
    const marker = join(dir, 'still-running.txt');
    const r = await runner.run({
      ...base,
      timeoutMs: 800,
      cmd: ['sh', '-c', `(sleep 3; echo alive > ${marker}) & sleep 30`],
    });
    expect(r.timedOut).toBe(true);
    expect(r.durationMs).toBeLessThan(5000);
    await new Promise((ok) => setTimeout(ok, 3500));
    expect(() => readFileSync(marker)).toThrow(); // the child process did not survive
  }, 15_000);

  it('reports a program that does not exist without throwing', async () => {
    const r = await runner.run({ ...base, cmd: ['definitely-not-a-program-xyz'] });
    expect(r.exitCode).toBeNull();
    expect(r.stderr).toContain('ENOENT');
  });
});
