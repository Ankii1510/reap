import { spawn } from 'node:child_process';
import type { SandboxRunner } from '../sandbox/types';
import type { FixInput, FixOutput, ModelEngine } from './types';

/** File tools only. `run_command`, web tools and deletes are not trusted, so headless mode denies them. */
export const TRUSTED_TOOLS = 'read_file,grep_search,glob,fs_write,str_replace';

const AGENT_IMAGE = 'necromancer-agent:latest';
const MAX_SUMMARY = 1500;

const lastChars = (s: string): string => (s.length > MAX_SUMMARY ? s.slice(s.length - MAX_SUMMARY) : s);

function cleanSummary(stdout: string): string {
  // Drop log lines that the CLI prints around the answer.
  return lastChars(
    stdout
      .split('\n')
      .filter((l) => !l.startsWith('[INFO]') && !l.startsWith('[tool]') && !l.startsWith('[denied]'))
      .join('\n')
      .trim(),
  );
}

/**
 * Runs Kiro CLI inside the agent container. The container has network access and the API key,
 * and it never executes repo code. Use this in production.
 */
export class KiroCliContainerEngine implements ModelEngine {
  readonly name = 'kiro-cli (container)';
  constructor(
    private readonly runner: SandboxRunner,
    private readonly apiKey: string,
  ) {
    if (!apiKey) throw new Error('KIRO_API_KEY is required for the container engine');
  }

  async fix(input: FixInput): Promise<FixOutput> {
    const r = await this.runner.run({
      image: AGENT_IMAGE,
      cmd: ['kiro-cli', 'chat', '--v3', '--no-interactive', `--trust-tools=${TRUSTED_TOOLS}`],
      stdin: input.prompt,
      workdir: input.workdir,
      network: 'bridge',
      env: { KIRO_API_KEY: this.apiKey },
      timeoutMs: input.budgetSecs * 1000,
    });
    return { summary: cleanSummary(r.stdout), timedOut: r.timedOut, exitCode: r.exitCode };
  }
}

/**
 * Runs Kiro CLI on the host with your own `kiro-cli login`. For local development only:
 * the file tools can reach outside the repo directory, so do not expose this to other users.
 */
export class KiroCliHostEngine implements ModelEngine {
  readonly name = 'kiro-cli (host, dev only)';
  constructor(private readonly bin = 'kiro-cli') {}

  fix(input: FixInput): Promise<FixOutput> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.bin, ['chat', '--v3', '--no-interactive', `--trust-tools=${TRUSTED_TOOLS}`], {
        cwd: input.workdir,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
      });
      let stdout = '';
      let timedOut = false;
      child.stdout.on('data', (c: Buffer) => {
        stdout += c.toString('utf8');
      });
      child.stderr.on('data', () => {});
      child.stdin.on('error', () => {});
      child.stdin.end(input.prompt);
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, input.budgetSecs * 1000);
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ summary: cleanSummary(stdout), timedOut, exitCode: code });
      });
    });
  }
}
