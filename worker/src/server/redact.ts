const TOKEN_PATTERNS = [
  /ksk_[A-Za-z0-9_-]{8,}/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /sk-[A-Za-z0-9]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
];

const MIN_SECRET_LENGTH = 8;

/**
 * Returns a function that replaces configured secrets and anything that looks like an API token
 * with `[redacted]`. Used on every event before it leaves the worker (requirement R7.3).
 */
export function makeRedactor(secrets: string[]): (text: string) => string {
  const exact = secrets.filter((s) => s.length >= MIN_SECRET_LENGTH);
  return (text: string): string => {
    let out = text;
    for (const s of exact) out = out.split(s).join('[redacted]');
    for (const re of TOKEN_PATTERNS) out = out.replace(re, '[redacted]');
    return out;
  };
}

/** Applies `fn` to every string inside a JSON-like value, including object keys' values and array items. */
export function redactDeep<T>(value: T, fn: (s: string) => string): T {
  if (typeof value === 'string') return fn(value) as T;
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, fn)) as T;
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactDeep(v, fn);
    return out as T;
  }
  return value;
}
