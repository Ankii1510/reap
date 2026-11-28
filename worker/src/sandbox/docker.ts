import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { isAbsolute } from 'node:path';
import type { RunResult, RunSpec, SandboxRunner } from './types';

const IMAGE_RE = /^[a-z0-9][a-z0-9._/-]*(:[A-Za-z0-9._-]+)?$/;
const CONTAINER_PATH_RE = /^\/(mnt|probe)(\/[A-Za-z0-9_-]+)*$/;
const USER_RE = /^\d+:\d+$/;
const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_CAPTURE_BYTES = 5 * 1024 * 1024;

/**
 * Builds the `docker run` argument list. Pure, so it can be tested without Docker.
 * Secrets are named with `-e NAME` and supplied through the spawn environment.
 */
export function buildDockerArgs(spec: RunSpec, containerName: string): string[] {
  if (!IMAGE_RE.test(spec.image)) throw new Error(`invalid image name: ${spec.image}`);
  if (!isAbsolute(spec.workdir)) throw new Error('workdir must be an absolute path');
  if (spec.workdir.includes(':') || spec.workdir.includes(',')) {
    throw new Error('workdir must not contain ":" or ","');
  }
  if (spec.cmd.length === 0) throw new Error('cmd must not be empty');
  for (const m of spec.mounts ?? []) {
    if (!isAbsolute(m.host) || /[:,]/.test(m.host)) throw new Error('mount host path must be absolute without ":" or ","');
    if (!CONTAINER_PATH_RE.test(m.container)) throw new Error(`mount container path not allowed: ${m.container}`);
  }
  if (spec.user !== undefined && !USER_RE.test(spec.user)) throw new Error('user must be uid:gid');
  for (const name of Object.keys(spec.env ?? {})) {
    if (!ENV_NAME_RE.test(name)) throw new Error(`invalid env name: ${name}`);
  }

  const args = [
    'run',
    '--rm',
    '--name', containerName,
    '--network', spec.network,
    '--memory', `${spec.memoryMb ?? 2048}m`,
    '--memory-swap', `${spec.memoryMb ?? 2048}m`,
    '--cpus', String(spec.cpus ?? 1),
    '--pids-limit', '256',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges',
    ...(spec.user ? ['--user', spec.user] : []),
    '--read-only',
    '--tmpfs', '/tmp:rw,exec,nosuid,size=512m',
    '-v', `${spec.workdir}:/work${spec.readOnlyWorkdir ? ':ro' : ''}`,
    ...(spec.mounts ?? []).flatMap((m) => ['-v', `${m.host}:${m.container}${m.readOnly === false ? '' : ':ro'}`]),
    '-w', '/work',
    '-e', 'HOME=/tmp',
    '-e', 'npm_config_cache=/tmp/.npm',
  ];
  for (const name of Object.keys(spec.env ?? {})) args.push('-e', name);
  if (spec.stdin !== undefined) args.push('-i');
  args.push(spec.image, ...spec.cmd);
  return args;
}

export class DockerRunner implements SandboxRunner {
  constructor(private readonly dockerBin = 'docker') {}

  run(spec: RunSpec): Promise<RunResult> {
    const name = `necro-${randomBytes(6).toString('hex')}`;
    const user = spec.user ?? `${process.getuid?.() ?? 1001}:${process.getgid?.() ?? 1001}`;
    const args = buildDockerArgs({ ...spec, user }, name);
    const started = Date.now();

    return new Promise<RunResult>((resolve, reject) => {
      const child = spawn(this.dockerBin, args, {
        env: { ...process.env, ...spec.env },
        stdio: [spec.stdin !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      });
      if (spec.stdin !== undefined) {
        child.stdin?.on('error', () => {});
        child.stdin?.end(spec.stdin);
      }

      let stdout = '';
      let stderr = '';
      let size = 0;
      let truncated = false;
      let timedOut = false;

      const take = (chunk: Buffer, into: 'out' | 'err'): void => {
        if (size >= MAX_CAPTURE_BYTES) {
          truncated = true;
          return;
        }
        const text = chunk.toString('utf8');
        size += chunk.length;
        if (into === 'out') stdout += text;
        else stderr += text;
      };
      child.stdout?.on('data', (c: Buffer) => take(c, 'out'));
      child.stderr?.on('data', (c: Buffer) => take(c, 'err'));

      const timer = setTimeout(() => {
        timedOut = true;
        // Killing the docker CLI does not stop the container, so kill it by name.
        spawn(this.dockerBin, ['kill', name], { stdio: 'ignore' }).on('error', () => {});
      }, spec.timeoutMs);

      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({
          exitCode: code,
          stdout,
          stderr,
          timedOut,
          truncated,
          durationMs: Date.now() - started,
        });
      });
    });
  }
}
