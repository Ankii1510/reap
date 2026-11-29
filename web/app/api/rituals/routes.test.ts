import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST } from './route';
import { GET as getStatus } from './[id]/route';
import { GET as getEvents } from './[id]/events/route';
import { GET as getPatch } from './[id]/patch/route';
import { GET as getReport } from './[id]/report/route';

const SECRET = 'a-very-long-worker-secret-0123456789';
const ID = '0123456789abcdef01234567';

interface Seen {
  method: string;
  path: string;
  secret?: string;
  clientId?: string;
  lastEventId?: string;
  body: string;
}

describe('API routes in front of the worker', () => {
  let server: Server | null = null;
  const seen: Seen[] = [];
  let respond: (req: IncomingMessage, body: string, res: import('node:http').ServerResponse) => void = (_r, _b, res) => res.end();

  async function boot(): Promise<void> {
    seen.length = 0;
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        seen.push({
          method: req.method ?? '', path: req.url ?? '', secret: req.headers['x-worker-secret'] as string | undefined,
          clientId: req.headers['x-client-id'] as string | undefined, lastEventId: req.headers['last-event-id'] as string | undefined, body,
        });
        respond(req, body, res);
      });
    });
    await new Promise<void>((ok) => server?.listen(0, '127.0.0.1', ok));
    process.env.WORKER_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.WORKER_SECRET = SECRET;
  }
  beforeEach(boot);
  afterEach(async () => {
    delete process.env.WORKER_URL;
    delete process.env.WORKER_SECRET;
    server?.closeAllConnections();
    await new Promise<void>((ok) => (server ? server.close(() => ok()) : ok()));
    server = null;
  });

  const post = (body: unknown, headers: Record<string, string> = {}) =>
    POST(new Request('http://web.test/api/rituals', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }));
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
  const json = (res: import('node:http').ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify(body));
  };

  describe('POST /api/rituals', () => {
    it('starts a ritual, sends the secret and an anonymous client id, and returns only the id', async () => {
      respond = (_r, _b, res) => json(res, 202, { id: ID, secretLeak: SECRET });
      const res = await post({ url: 'https://github.com/a/b', extra: 'ignored' }, { 'x-forwarded-for': '203.0.113.9' });
      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({ id: ID });
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ method: 'POST', path: '/rituals', secret: SECRET });
      expect(seen[0]?.clientId).toMatch(/^[0-9a-f]{32}$/);
      expect(JSON.stringify(seen[0])).not.toContain('203.0.113.9');
      expect(JSON.parse(seen[0]?.body ?? '{}')).toEqual({ url: 'https://github.com/a/b' });
    });

    it('starts the bundled sample', async () => {
      respond = (_r, _b, res) => json(res, 202, { id: ID });
      expect((await post({ sample: 'dead-lib' })).status).toBe(202);
      expect(JSON.parse(seen[0]?.body ?? '{}')).toEqual({ sample: 'dead-lib' });
    });

    it('rejects bad input without calling the worker', async () => {
      expect((await post('not json')).status).toBe(400);
      expect((await post('null')).status).toBe(400);
      expect((await post({})).status).toBe(400);
      expect((await post({ url: 5 })).status).toBe(400);
      expect((await post({ url: 'x'.repeat(1200) })).status).toBe(413);
      expect(seen).toEqual([]);
    });

    it('passes on the worker problems that a visitor can act on, and hides the rest', async () => {
      respond = (_r, _b, res) => json(res, 429, { error: 'Rate limit reached. Try again later.', retryAfterSec: 120 });
      const limited = await post({ url: 'https://github.com/a/b' });
      expect(limited.status).toBe(429);
      expect(limited.headers.get('retry-after')).toBe('120');
      expect(await limited.json()).toMatchObject({ error: 'Rate limit reached. Try again later.', retryAfterSec: 120 });

      respond = (_r, _b, res) => json(res, 400, { error: 'Only github.com repositories are supported.' });
      expect(await (await post({ url: 'https://gitlab.com/a/b' })).json()).toMatchObject({ error: 'Only github.com repositories are supported.' });

      respond = (_r, _b, res) => json(res, 500, { error: `crash in /srv/worker with ${SECRET}` });
      const broken = await post({ url: 'https://github.com/a/b' });
      expect(broken.status).toBe(502);
      expect(JSON.stringify(await broken.json())).not.toContain(SECRET);

      respond = (_r, _b, res) => json(res, 202, { nope: true });
      expect((await post({ url: 'https://github.com/a/b' })).status).toBe(502);
    });

    it('says so when the worker cannot be reached, and when it is not configured', async () => {
      process.env.WORKER_URL = 'http://127.0.0.1:1';
      expect((await post({ url: 'https://github.com/a/b' })).status).toBe(502);
      delete process.env.WORKER_SECRET;
      expect((await post({ url: 'https://github.com/a/b' })).status).toBe(502);
    });
  });

  describe('GET /api/rituals/[id]', () => {
    it('returns the status and nothing else', async () => {
      respond = (_r, _b, res) => json(res, 200, { id: ID, url: 'sample:dead-lib', status: 'running', phase: 'ritual', eventCount: 9, safe: null, internal: 'x' });
      const res = await getStatus(new Request('http://web.test/x'), ctx(ID));
      expect(await res.json()).toEqual({ id: ID, url: 'sample:dead-lib', status: 'running', phase: 'ritual', safe: null });
      expect(seen[0]).toMatchObject({ path: `/rituals/${ID}`, secret: SECRET });
    });

    it('answers 404 for ids that are not ritual ids, without calling the worker', async () => {
      for (const id of ['../etc/passwd', 'ABC', ID.toUpperCase(), `${ID}/patch`, '']) {
        expect((await getStatus(new Request('http://web.test/x'), ctx(id))).status, id).toBe(404);
      }
      expect(seen).toEqual([]);
    });

    it('turns an unknown ritual into a clear 404', async () => {
      respond = (_r, _b, res) => json(res, 404, { error: 'unknown ritual' });
      const res = await getStatus(new Request('http://web.test/x'), ctx(ID));
      expect(res.status).toBe(404);
      expect((await res.json() as { error: string }).error).toContain('no longer exists');
    });
  });

  describe('GET /api/rituals/[id]/events', () => {
    it('streams the worker events as they are, and passes Last-Event-ID on', async () => {
      respond = (_r, _b, res) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('id: 3\ndata: {"type":"log","level":"info","message":"hi"}\n\n');
        res.end('id: 4\ndata: {"type":"error","message":"x"}\n\n');
      };
      const res = await getEvents(new Request('http://web.test/x', { headers: { 'last-event-id': '2' } }), ctx(ID));
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/event-stream');
      expect(res.headers.get('cache-control')).toContain('no-cache');
      const text = await res.text();
      expect(text).toContain('id: 3');
      expect(text).toContain('id: 4');
      expect(seen[0]).toMatchObject({ path: `/rituals/${ID}/events`, lastEventId: '2', secret: SECRET });
    });

    it('does not pass on a Last-Event-ID that is not a number', async () => {
      respond = (_r, _b, res) => res.end('');
      await getEvents(new Request('http://web.test/x', { headers: { 'last-event-id': '1; drop table' } }), ctx(ID));
      expect(seen[0]?.lastEventId).toBeUndefined();
    });

    it('maps a missing ritual to 404 and rejects bad ids', async () => {
      respond = (_r, _b, res) => json(res, 404, { error: 'unknown ritual' });
      expect((await getEvents(new Request('http://web.test/x'), ctx(ID))).status).toBe(404);
      expect((await getEvents(new Request('http://web.test/x'), ctx('nope'))).status).toBe(404);
    });
  });

  describe('GET patch and report', () => {
    it('serves the patch as a download and the report as markdown', async () => {
      respond = (req, _b, res) => {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end(req.url?.endsWith('/patch') ? 'diff --git a/x b/x\n' : '# Resurrection Report\n');
      };
      const patch = await getPatch(new Request('http://web.test/x'), ctx(ID));
      expect(patch.headers.get('content-type')).toContain('text/x-diff');
      expect(patch.headers.get('content-disposition')).toContain('resurrection.patch');
      expect(await patch.text()).toBe('diff --git a/x b/x\n');
      const report = await getReport(new Request('http://web.test/x'), ctx(ID));
      expect(report.headers.get('content-type')).toContain('text/markdown');
      expect(await report.text()).toBe('# Resurrection Report\n');
    });

    it('says when they are not ready, and rejects bad ids', async () => {
      respond = (_r, _b, res) => json(res, 409, { error: 'not ready' });
      expect((await getPatch(new Request('http://web.test/x'), ctx(ID))).status).toBe(409);
      expect((await getReport(new Request('http://web.test/x'), ctx(ID))).status).toBe(409);
      expect((await getPatch(new Request('http://web.test/x'), ctx('..'))).status).toBe(404);
      expect((await getReport(new Request('http://web.test/x'), ctx('..'))).status).toBe(404);
    });
  });
});
