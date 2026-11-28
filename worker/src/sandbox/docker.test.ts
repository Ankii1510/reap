import { mkdtempSync, chmodSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { buildDockerArgs, DockerRunner } from './docker';
import type { RunSpec } from './types';

const base: RunSpec = {
  image: 'necromancer-node:latest',
  cmd: ['node', '-v'],
  workdir: '/tmp/work',
  network: 'none',
  timeoutMs: 10_000,
};

describe('buildDockerArgs', () => {
  it('applies the hardening flags', () => {
    const a = buildDockerArgs(base, 'necro-test');
    expect(a).toContain('--cap-drop');
    expect(a).toContain('--read-only');
    expect(a.join(' ')).toContain('--security-opt no-new-privileges');
    expect(a.join(' ')).toContain('--network none');
  });

  it('never puts secret values on the command line', () => {
    const a = buildDockerArgs({ ...base, env: { KIRO_API_KEY: 'ksk_super_secret' } }, 'necro-test');
    expect(a.join(' ')).not.toContain('ksk_super_secret');
    expect(a).toContain('KIRO_API_KEY');
  });

  it('rejects bad images, relative or odd mount paths, bad env names, empty cmd', () => {
    expect(() => buildDockerArgs({ ...base, image: 'x; rm -rf /' }, 'n')).toThrow();
    expect(() => buildDockerArgs({ ...base, workdir: 'relative/path' }, 'n')).toThrow();
    expect(() => buildDockerArgs({ ...base, workdir: '/tmp/a:/etc' }, 'n')).toThrow();
    expect(() => buildDockerArgs({ ...base, env: { 'BAD NAME': 'x' } }, 'n')).toThrow();
    expect(() => buildDockerArgs({ ...base, cmd: [] }, 'n')).toThrow();
  });
});

// Real Docker checks. Run with: RUN_DOCKER_TESTS=1 npm test
describe.runIf(process.env.RUN_DOCKER_TESTS === '1')('DockerRunner (integration)', () => {
  const runner = new DockerRunner();
  const dir = mkdtempSync(join(tmpdir(), 'necro-it-'));
  chmodSync(dir, 0o777);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('runs a command and captures output', async () => {
    const r = await runner.run({ ...base, workdir: dir, cmd: ['node', '-e', 'console.log("hi")'] });
    expect(r.exitCode).toBe(0);
    expect(r.stdout.trim()).toBe('hi');
  });

  it('blocks network access when network is none', async () => {
    const r = await runner.run({
      ...base,
      workdir: dir,
      cmd: ['node', '-e', 'fetch("https://registry.npmjs.org").then(()=>process.exit(0),()=>process.exit(7))'],
    });
    expect(r.exitCode).toBe(7);
  });

  it('keeps the root filesystem read-only but /work writable', async () => {
    const ro = await runner.run({ ...base, workdir: dir, cmd: ['sh', '-c', 'touch /etc/x'] });
    expect(ro.exitCode).not.toBe(0);
    const rw = await runner.run({ ...base, workdir: dir, cmd: ['sh', '-c', 'echo ok > /work/out.txt'] });
    expect(rw.exitCode).toBe(0);
    expect(readFileSync(join(dir, 'out.txt'), 'utf8').trim()).toBe('ok');
  });

  it('passes env values into the container', async () => {
    const r = await runner.run({
      ...base,
      workdir: dir,
      cmd: ['sh', '-c', 'echo "$MY_SECRET"'],
      env: { MY_SECRET: 'abc123' },
    });
    expect(r.stdout.trim()).toBe('abc123');
  });

  it('kills a command that exceeds the timeout', async () => {
    const r = await runner.run({ ...base, workdir: dir, cmd: ['sleep', '60'], timeoutMs: 2000 });
    expect(r.timedOut).toBe(true);
    expect(r.durationMs).toBeLessThan(15_000);
  }, 30_000);
});
