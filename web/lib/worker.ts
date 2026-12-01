import { createHash } from 'node:crypto';

/** Ritual ids are 24 hex characters. Anything else never reaches the worker. */
export const RITUAL_ID_RE = /^[0-9a-f]{24}$/;

export class WorkerUnavailable extends Error {}

export interface WorkerEnv {
  url: string;
  secret: string;
}

/** Reads the worker address and secret. Server only: these variables have no NEXT_PUBLIC_ prefix. */
export function workerEnv(env: Record<string, string | undefined> = process.env): WorkerEnv {
  const url = (env.WORKER_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '');
  const secret = env.WORKER_SECRET ?? '';
  if (secret.length < 24) throw new WorkerUnavailable('WORKER_SECRET is not set');
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('protocol');
  } catch {
    throw new WorkerUnavailable('WORKER_URL is not a valid http(s) URL');
  }
  return { url, secret };
}

/**
 * Whether this deployment has a worker to talk to. In production the address must be set on purpose,
 * because the default points at this machine, where no worker runs.
 */
export function workerConfigured(env: Record<string, string | undefined> = process.env): boolean {
  if ((env.WORKER_SECRET ?? '').length < 24) return false;
  return Boolean(env.WORKER_URL) || env.NODE_ENV !== 'production';
}

/** Calls the worker with the shared secret. Throws WorkerUnavailable when it cannot be reached. */
export async function workerFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const { url, secret } = workerEnv();
  const headers = new Headers(init.headers);
  headers.set('x-worker-secret', secret);
  try {
    return await fetch(`${url}${path}`, { ...init, headers, cache: 'no-store' });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    throw new WorkerUnavailable('The worker could not be reached');
  }
}

/**
 * A stable, anonymous id for rate limiting. It is the hash of the first address in `x-forwarded-for`,
 * so the worker never sees the address itself. Behind a proxy that sets this header it identifies the visitor;
 * without one every visitor shares the id `anonymous`.
 */
export function clientId(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const source = forwarded || headers.get('x-real-ip') || 'anonymous';
  return createHash('sha256').update(source).digest('hex').slice(0, 32);
}

export interface Problem {
  status: number;
  error: string;
  retryAfterSec?: number;
}

/** Turns a worker answer that is not a success into something safe to show a visitor. */
export async function describeFailure(res: Response): Promise<Problem> {
  let body: { error?: unknown; retryAfterSec?: unknown } = {};
  try {
    body = (await res.json()) as typeof body;
  } catch {
    // not JSON
  }
  const text = typeof body.error === 'string' ? body.error.slice(0, 200) : '';
  const retry = typeof body.retryAfterSec === 'number' ? body.retryAfterSec : undefined;
  switch (res.status) {
    case 400: return { status: 400, error: text || 'That request was not valid.' };
    case 404: return { status: 404, error: 'This ritual no longer exists. Rituals are kept for one hour.' };
    case 413: return { status: 413, error: 'That request was too large.' };
    case 429: return { status: 429, error: text || 'Rate limit reached. Try again later.', retryAfterSec: retry };
    case 503: return { status: 503, error: text || 'The worker is busy. Try again in a minute.', retryAfterSec: 30 };
    default: return { status: 502, error: 'The ritual worker had a problem. Please try again.' };
  }
}

export function problemResponse(p: Problem): Response {
  return Response.json({ error: p.error, retryAfterSec: p.retryAfterSec }, {
    status: p.status,
    headers: { 'cache-control': 'no-store', ...(p.retryAfterSec ? { 'retry-after': String(p.retryAfterSec) } : {}) },
  });
}

export const unavailableResponse = (): Response =>
  problemResponse({ status: 502, error: 'The ritual worker is not reachable right now. Please try again later.' });
