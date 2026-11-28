export interface Mount {
  /** Absolute host path. */
  host: string;
  /** Container path, below /probe or /mnt. */
  container: string;
  readOnly?: boolean;
}

export interface RunSpec {
  /** Docker image, for example `necromancer-node:latest`. */
  image: string;
  /** Command and arguments. Never a shell string built from untrusted input. */
  cmd: string[];
  /** Host directory mounted read-write at /work. */
  workdir: string;
  /** Mount `workdir` read-only. Use when running untrusted code that must not change the repo. */
  readOnlyWorkdir?: boolean;
  /** Extra mounts, for example the verification harness. */
  mounts?: Mount[];
  /** `none` blocks all network access. */
  network: 'none' | 'bridge';
  /** Environment variables. Values are passed through the process env, not the command line. */
  env?: Record<string, string>;
  /** `uid:gid` the command runs as. Defaults to the host user so files stay deletable. */
  user?: string;
  /** Text written to the command's standard input. */
  stdin?: string;
  timeoutMs: number;
  memoryMb?: number;
  cpus?: number;
}

export interface RunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** True when stdout or stderr hit the capture limit and was cut. */
  truncated: boolean;
  durationMs: number;
}

/** Runs one command in isolation. Docker today; a hosted sandbox can replace it later. */
export interface SandboxRunner {
  run(spec: RunSpec): Promise<RunResult>;
}
