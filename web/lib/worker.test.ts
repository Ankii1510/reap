import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clientId, describeFailure, RITUAL_ID_RE, workerEnv, workerFetch, WorkerUnavailable, workerConfigured } from './worker';

const SECRET = 'a-very-long-worker-secret-0123456789';

describe('workerEnv', () => {
  it('needs a strong secret and a valid address', () => {
    expect(() => workerEnv({})).toThrow(WorkerUnavailable);
    expect(() => workerEnv({ WORKER_SECRET: 'short' })).toThrow(WorkerUnavailable);
    expect(() => workerEnv({ WORKER_SECRET: SECRET, WORKER_URL: 'ftp://x' })).toThrow(WorkerUnavailable);
    expect(() => workerEnv({ WORKER_SECRET: SECRET, WORKER_URL: 'nope' })).toThrow(WorkerUnavailable);
    expect(workerEnv({ WORKER_SECRET: SECRET })).toEqual({ url: 'http://127.0.0.1:8787', secret: SECRET });
    expect(workerEnv({ WORKER_SECRET: SECRET, WORKER_URL: 'https://w.example.com//' }).url).toBe('https://w.example.com');
  });
});

describe('clientId', () => {
  it('hashes the first forwarded address and never shows it', () => {
    const a = clientId(new Headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }));
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toContain('203');
    expect(clientId(new Headers({ 'x-forwarded-for': '203.0.113.9' }))).toBe(a);
    expect(clientId(new Headers({ 'x-forwarded-for': '203.0.113.10' }))).not.toBe(a);
    expect(clientId(new Headers())).toBe(clientId(new Headers({ 'x-real-ip': '' })));
  });
});

describe('RITUAL_ID_RE', () => {
  it('accepts only 24 lowercase hex characters', () => {
    expect(RITUAL_ID_RE.test('0123456789abcdef01234567')).toBe(true);
    for (const bad of ['', '../etc/passwd', '0123456789ABCDEF01234567', '0123456789abcdef0123456', '0123456789abcdef012345678', '0123456789abcdef0123456/']) {
      expect(RITUAL_ID_RE.test(bad), bad).toBe(false);
    }
  });
});

describe('describeFailure', () => {
  const res = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

  it('keeps useful messages and hides anything unexpected', async () => {
    expect(await describeFailure(res(400, { error: 'Only github.com repositories are supported.' }))).toMatchObject({ status: 400, error: 'Only github.com repositories are supported.' });
    expect(await describeFailure(res(429, { error: 'Rate limit reached.', retryAfterSec: 42 }))).toMatchObject({ status: 429, retryAfterSec: 42 });
    expect(await describeFailure(res(503, {}))).toMatchObject({ status: 503, retryAfterSec: 30 });
    expect(await describeFailure(res(404, {}))).toMatchObject({ status: 404 });
    const hidden = await describeFailure(res(500, { error: 'stack trace /srv/worker/secret.ts' }));
    expect(hidden).toEqual({ status: 502, error: 'The ritual worker had a problem. Please try again.' });
    expect(await describeFailure(res(400, 'not json'))).toMatchObject({ status: 400 });
  });
});

describe('workerFetch', () => {
  let server: Server | null = null;
  const seen: { path: string; secret: string | undefined }[] = [];
  beforeEach(() => {
    seen.length = 0;
  });
  afterEach(async () => {
    delete process.env.WORKER_URL;
    delete process.env.WORKER_SECRET;
    server?.closeAllConnections();
    await new Promise<void>((ok) => (server ? server.close(() => ok()) : ok()));
    server = null;
  });

  it('sends the secret in a header and never in the address', async () => {
    server = createServer((req, res) => {
      seen.push({ path: req.url ?? '', secret: req.headers['x-worker-secret'] as string | undefined });
      res.end('ok');
    });
    await new Promise<void>((ok) => server?.listen(0, '127.0.0.1', ok));
    process.env.WORKER_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.WORKER_SECRET = SECRET;
    const r = await workerFetch('/rituals/abc');
    expect(await r.text()).toBe('ok');
    expect(seen).toEqual([{ path: '/rituals/abc', secret: SECRET }]);
  });

  it('reports an unreachable worker as WorkerUnavailable without leaking the address', async () => {
    process.env.WORKER_URL = 'http://127.0.0.1:1';
    process.env.WORKER_SECRET = SECRET;
    const err = await workerFetch('/x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WorkerUnavailable);
    expect((err as Error).message).not.toContain('127.0.0.1');
  });
});

describe('workerConfigured', () => {
  const secret = 'x'.repeat(32);
  it('needs a secret', () => {
    expect(workerConfigured({ WORKER_URL: 'https://w.example', NODE_ENV: 'production' })).toBe(false);
    expect(workerConfigured({ WORKER_SECRET: 'short', WORKER_URL: 'https://w.example' })).toBe(false);
  });
  it('needs the address to be set on purpose in production', () => {
    expect(workerConfigured({ WORKER_SECRET: secret, NODE_ENV: 'production' })).toBe(false);
    expect(workerConfigured({ WORKER_SECRET: secret, NODE_ENV: 'production', WORKER_URL: 'https://w.example' })).toBe(true);
  });
  it('uses the local default in development', () => {
    expect(workerConfigured({ WORKER_SECRET: secret, NODE_ENV: 'development' })).toBe(true);
  });
});
