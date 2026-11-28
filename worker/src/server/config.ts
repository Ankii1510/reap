export interface Config {
  port: number;
  host: string;
  /** Shared secret that the web app sends in `x-worker-secret`. */
  secret: string;
  kiroApiKey: string | null;
  /** Dev only: run Kiro CLI on the host with your own login instead of in a container. */
  allowHostEngine: boolean;
  githubToken?: string;
  maxConcurrent: number;
  ratePerHour: number;
}

const int = (raw: string | undefined, name: string, def: number, min: number, max: number): number => {
  if (raw === undefined || raw === '') return def;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be an integer from ${min} to ${max}`);
  return n;
};

/** Reads and checks environment variables. Throws with a clear message instead of starting half-configured. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const secret = env.WORKER_SECRET ?? '';
  if (secret.length < 24) throw new Error('WORKER_SECRET is required and must be at least 24 characters');

  const kiroApiKey = env.KIRO_API_KEY ? env.KIRO_API_KEY : null;
  const allowHostEngine = env.ALLOW_HOST_ENGINE === '1';
  if (!kiroApiKey && !allowHostEngine) {
    throw new Error('KIRO_API_KEY is required. For local development only, set ALLOW_HOST_ENGINE=1 to use your own kiro-cli login.');
  }
  if (kiroApiKey && allowHostEngine) {
    throw new Error('Set either KIRO_API_KEY or ALLOW_HOST_ENGINE=1, not both');
  }

  return {
    port: int(env.PORT, 'PORT', 8787, 1, 65535),
    host: env.HOST || '127.0.0.1',
    secret,
    kiroApiKey,
    allowHostEngine,
    githubToken: env.GITHUB_TOKEN || undefined,
    maxConcurrent: int(env.MAX_CONCURRENT, 'MAX_CONCURRENT', 2, 1, 10),
    ratePerHour: int(env.RATE_LIMIT_PER_HOUR, 'RATE_LIMIT_PER_HOUR', 3, 1, 100),
  };
}
