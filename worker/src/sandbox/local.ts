import { spawn } from 'node:child_process';
import type { Mount, RunResult, RunSpec, SandboxRunner } from './types';

const MAX_CAPTURE_BYTES = 5 * 1024 * 1024;

/**
 * Replaces the container paths that the pipeline uses (`/work`, and mounts such as `/probe`) with real folders.
 * A path is replaced only as a whole segment, so `/workspace` stays as it is. It is done in one pass, so a real
 * folder that happens to contain `/work` in its name is not translated a second time.
 */
export function translatePaths(text: string, workdir: string, mounts: Mount[] = []): string {
  const table = new Map<string, string>([['/work', workdir]]);
  for (const m of mounts) table.set(m.container, m.host);
  const escaped = [...table.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})(?![A-Za-z0-9_-])`, 'g');
  return text.replace(re, (hit) => table.get(hit) as string);
}

/** Node major from an image such as `necromancer-node:22`. `latest` and anything else mean "this Node". */
export function nodeMajorOf(image: string): number | null {
  const m = /:(\d{1,2})$/.exec(image);
  return m ? Number(m[1]) : null;
}

/**
 * Runs the same steps as the Docker runner, directly on this machine. There is NO isolation: no network
 * block, no read-only folders, no resource limits. Use it only on code that you would run yourself.
 * Older Node versions come from `npx node@<major>`.
 */
export class LocalRunner implements SandboxRunner {
  run(spec: RunSpec): Promise<RunResult> {
    const started = Date.now();
    const cmd = spec.cmd.map((a) => translatePaths(a, spec.workdir, spec.mounts));
    let file = cmd[0] as string;
    let args = cmd.slice(1);
    if (file === 'node') {
      const major = nodeMajorOf(spec.image);
      if (major !== null && String(major) !== process.versions.node.split('.')[0]) {
        file = 'npx';
        args = ['--yes', `node@${major}`, ...args];
      } else {
        file = process.execPath;
      }
    }

    return new Promise<RunResult>((resolve) => {
      let stdout = '';
      let stderr = '';
      let size = 0;
      let truncated = false;
      let timedOut = false;
      let settled = false;
      const done = (exitCode: number | null): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ exitCode, stdout, stderr, timedOut, truncated, durationMs: Date.now() - started });
      };

      const child = spawn(file, args, {
        cwd: spec.workdir,
        env: { ...process.env, ...spec.env },
        stdio: [spec.stdin !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
        detached: true,
      });
      const take = (chunk: Buffer, into: 'out' | 'err'): void => {
        if (size >= MAX_CAPTURE_BYTES) {
          truncated = true;
          return;
        }
        size += chunk.length;
        if (into === 'out') stdout += chunk.toString('utf8');
        else stderr += chunk.toString('utf8');
      };
      child.stdout?.on('data', (c: Buffer) => take(c, 'out'));
      child.stderr?.on('data', (c: Buffer) => take(c, 'err'));
      if (spec.stdin !== undefined) {
        child.stdin?.on('error', () => {});
        child.stdin?.end(spec.stdin);
      }

      const timer = setTimeout(() => {
        timedOut = true;
        // The child leads its own process group, so this also stops anything it started.
        try {
          if (child.pid !== undefined) process.kill(-child.pid, 'SIGKILL');
        } catch {
          child.kill('SIGKILL');
        }
      }, spec.timeoutMs);

      child.on('error', (err) => {
        stderr += `\n${err.message}`;
        done(null);
      });
      child.on('close', (code) => done(code));
    });
  }
}
