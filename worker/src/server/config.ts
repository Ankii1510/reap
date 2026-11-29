export interface Config {
  port: number;
  host: string;
  /** Shared secret that the web app sends in `x-worker-secret`. */
  secret: string;
  kiroApiKey: string | null;
  /** Dev only: run Kiro CLI on the host with your own login instead of in a container. */
  allowHostEngine: boolean;
  /** No model at all: only the rule-based steps run. Needs no key. */
  noModel: boolean;
  /** Any OpenAI-compatible endpoint, for example a local FreeLLMAPI router. */
  llm: { baseUrl: string; apiKey: string; model: string } | null;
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

const isLocalHost = (h: string): boolean => h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';

function loadLlm(env: Record<string, string | undefined>): Config['llm'] {
  const baseUrl = env.LLM_BASE_URL ?? '';
  const apiKey = env.LLM_API_KEY ?? '';
  if (!baseUrl && !apiKey) return null;
  if (!baseUrl || !apiKey) throw new Error('LLM_BASE_URL and LLM_API_KEY must be set together');
  let u: URL;
  try {
    u = new URL(baseUrl);
  } catch {
    throw new Error('LLM_BASE_URL is not a valid URL');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('LLM_BASE_URL must start with http:// or https://');
  if (u.protocol === 'http:' && !isLocalHost(u.hostname)) {
    throw new Error('LLM_BASE_URL must use https unless it points at this machine, because the key would travel in plain text');
  }
  return { baseUrl, apiKey, model: env.LLM_MODEL || 'auto' };
}

/** Reads and checks environment variables. Throws with a clear message instead of starting half-configured. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const secret = env.WORKER_SECRET ?? '';
  if (secret.length < 24) throw new Error('WORKER_SECRET is required and must be at least 24 characters');

  const kiroApiKey = env.KIRO_API_KEY ? env.KIRO_API_KEY : null;
  const allowHostEngine = env.ALLOW_HOST_ENGINE === '1';
  const noModel = env.NO_MODEL === '1';
  const llm = loadLlm(env);
  const chosen = [kiroApiKey !== null, allowHostEngine, llm !== null, noModel].filter(Boolean).length;
  if (chosen === 0) {
    throw new Error(
      'No model engine is configured. Set NO_MODEL=1 (rule-based only, needs no key), or KIRO_API_KEY, or LLM_BASE_URL and LLM_API_KEY, or (local development only) ALLOW_HOST_ENGINE=1.',
    );
  }
  if (chosen > 1) throw new Error('Configure only one model engine: NO_MODEL=1, KIRO_API_KEY, LLM_BASE_URL with LLM_API_KEY, or ALLOW_HOST_ENGINE=1');

  return {
    port: int(env.PORT, 'PORT', 8787, 1, 65535),
    host: env.HOST || '127.0.0.1',
    secret,
    kiroApiKey,
    allowHostEngine,
    noModel,
    llm,
    githubToken: env.GITHUB_TOKEN || undefined,
    maxConcurrent: int(env.MAX_CONCURRENT, 'MAX_CONCURRENT', 2, 1, 10),
    ratePerHour: int(env.RATE_LIMIT_PER_HOUR, 'RATE_LIMIT_PER_HOUR', 3, 1, 100),
  };
}
