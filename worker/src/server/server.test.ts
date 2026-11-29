import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { RitualEvent } from '@necromancer/shared';
import { createApp, type AppDeps, type StartResult } from './app';
import { loadConfig } from './config';
import { RateLimiter } from './rateLimit';
import { makeRedactor, redactDeep } from './redact';
import { RitualStore } from './store';

const SECRET = 'super-secret-worker-key-123456';
const URL_OK = 'https://github.com/octocat/hello-world';

// ---------- redact ----------

describe('makeRedactor', () => {
  it('removes configured secrets and token-shaped strings', () => {
    const r = makeRedactor([SECRET, 'short']);
    expect(r(`key=${SECRET} and ksk_abcdefgh12345678 and ghp_${'a'.repeat(30)}`)).toBe('key=[redacted] and [redacted] and [redacted]');
    expect(r('a short word')).toBe('a short word'); // secrets under 8 characters are ignored
  });

  it('never leaves a configured secret in the output (property)', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z0-9]{8,24}$/), fc.string(), fc.string(), (secret, a, b) => {
        const out = makeRedactor([secret])(`${a}${secret}${b}`);
        expect(out).not.toContain(secret);
      }),
    );
  });

  it('redacts strings nested in events', () => {
    const e = redactDeep({ type: 'log', level: 'info', message: `x ${SECRET}` } as RitualEvent, makeRedactor([SECRET]));
    expect(JSON.stringify(e)).not.toContain(SECRET);
  });
});

// ---------- rate limiter ----------

describe('RateLimiter', () => {
  it('allows max requests per window per key and reports when to retry', () => {
    let now = 0;
    const l = new RateLimiter(2, 1000, () => now);
    expect(l.take('a').ok).toBe(true);
    expect(l.take('a').ok).toBe(true);
    const third = l.take('a');
    expect(third).toEqual({ ok: false, retryAfterSec: 1 });
    expect(l.take('b').ok).toBe(true);
    now = 1001;
    expect(l.take('a').ok).toBe(true);
  });

  it('never allows more than max inside one window (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 5 }), fc.array(fc.integer({ min: 0, max: 999 }), { maxLength: 40 }), (max, times) => {
        let now = 0;
        const l = new RateLimiter(max, 1000, () => now);
        let allowed = 0;
        for (const t of [...times].sort((x, y) => x - y)) {
          now = t;
          if (l.take('k').ok) allowed++;
        }
        expect(allowed).toBeLessThanOrEqual(max);
      }),
    );
  });
});

// ---------- store ----------

describe('RitualStore', () => {
  const mk = (over: Partial<ConstructorParameters<typeof RitualStore>[0]> = {}) =>
    new RitualStore({ ttlMs: 1000, maxEvents: 5, redact: makeRedactor([SECRET]), ...over });

  it('replays past events, then streams new ones', () => {
    const s = mk();
    const r = s.create(URL_OK);
    s.append(r.id, { type: 'log', level: 'info', message: 'one' });
    const seen: number[] = [];
    const unsub = s.subscribe(r.id, 1, (i) => seen.push(i));
    s.append(r.id, { type: 'log', level: 'info', message: 'two' });
    unsub?.();
    s.append(r.id, { type: 'log', level: 'info', message: 'three' });
    expect(seen).toEqual([1, 2]);
  });

  it('keeps structural events but drops logs beyond the cap', () => {
    const s = mk({ maxEvents: 3 });
    const r = s.create(URL_OK);
    for (let i = 0; i < 10; i++) s.append(r.id, { type: 'log', level: 'info', message: String(i) });
    s.append(r.id, { type: 'phase', phase: 'ritual' });
    expect(r.events.map((e) => e.type)).toEqual(['phase', 'log', 'log', 'phase']);
    expect(r.droppedLogs).toBe(8);
    expect(r.phase).toBe('ritual');
  });

  it('stores outputs before announcing done', () => {
    const s = mk();
    const r = s.create(URL_OK);
    let patchWhenDone: string | null = 'unset';
    s.subscribe(r.id, 0, (_i, e) => {
      if (e.type === 'done') patchWhenDone = r.patch;
    });
    s.finish(r.id, { patch: 'P', report: 'R', safe: true, revived: true });
    expect(patchWhenDone).toBe('P');
    expect(r.status).toBe('done');
    expect(r.safe).toBe(true);
  });

  it('marks a ritual with no result as failed and ignores later events', () => {
    const s = mk();
    const r = s.create(URL_OK);
    s.finish(r.id, null);
    expect(r.status).toBe('failed');
    s.append(r.id, { type: 'log', level: 'info', message: 'late' });
    expect(r.events.at(-1)?.type).toBe('error');
  });

  it('redacts secrets in events and outputs', () => {
    const s = mk();
    const r = s.create(URL_OK);
    s.append(r.id, { type: 'log', level: 'info', message: SECRET });
    s.finish(r.id, { patch: SECRET, report: SECRET, safe: false, revived: false });
    expect(JSON.stringify(r)).not.toContain(SECRET);
  });

  it('sweeps finished rituals after the ttl and stuck ones after twice the ttl', () => {
    let now = 0;
    const s = mk({ now: () => now });
    const done = s.create(URL_OK);
    s.finish(done.id, { patch: '', report: '', safe: true, revived: true });
    const stuck = s.create(URL_OK);
    now = 1500;
    expect(s.sweep()).toBe(1);
    expect(s.get(done.id)).toBeUndefined();
    expect(s.get(stuck.id)).toBeDefined();
    now = 2500;
    expect(s.sweep()).toBe(1);
  });
});

// ---------- config ----------

describe('loadConfig', () => {
  const ok = { WORKER_SECRET: SECRET, KIRO_API_KEY: 'ksk_x' };

  it('applies defaults', () => {
    expect(loadConfig(ok)).toMatchObject({ port: 8787, host: '127.0.0.1', maxConcurrent: 2, ratePerHour: 3, allowHostEngine: false });
  });

  it('refuses unsafe or incomplete configuration', () => {
    expect(() => loadConfig({ KIRO_API_KEY: 'k' })).toThrow('WORKER_SECRET');
    expect(() => loadConfig({ WORKER_SECRET: 'short', KIRO_API_KEY: 'k' })).toThrow('24');
    expect(() => loadConfig({ WORKER_SECRET: SECRET })).toThrow('NO_MODEL=1');
    expect(() => loadConfig({ ...ok, ALLOW_HOST_ENGINE: '1' })).toThrow('only one');
    expect(() => loadConfig({ WORKER_SECRET: SECRET, LLM_BASE_URL: 'http://127.0.0.1:3001/v1' })).toThrow('together');
    expect(() => loadConfig({ ...ok, PORT: '99999' })).toThrow('PORT');
    expect(() => loadConfig({ ...ok, MAX_CONCURRENT: '0' })).toThrow('MAX_CONCURRENT');
  });

  it('accepts an OpenAI-compatible endpoint and keeps the key out of plain-text networks', () => {
    const llm = { WORKER_SECRET: SECRET, LLM_BASE_URL: 'http://127.0.0.1:3001/v1', LLM_API_KEY: 'freellmapi-abc' };
    expect(loadConfig(llm).llm).toEqual({ baseUrl: 'http://127.0.0.1:3001/v1', apiKey: 'freellmapi-abc', model: 'auto' });
    expect(loadConfig({ ...llm, LLM_MODEL: 'auto:smart' }).llm?.model).toBe('auto:smart');
    expect(() => loadConfig({ ...llm, LLM_BASE_URL: 'http://example.com/v1' })).toThrow('https');
    expect(() => loadConfig({ ...llm, LLM_BASE_URL: 'ftp://127.0.0.1/v1' })).toThrow('http');
    expect(() => loadConfig({ ...llm, LLM_BASE_URL: 'not a url' })).toThrow('valid URL');
    expect(loadConfig({ ...llm, LLM_BASE_URL: 'https://api.example.com/v1' }).llm?.baseUrl).toBe('https://api.example.com/v1');
    expect(() => loadConfig({ ...llm, KIRO_API_KEY: 'k' })).toThrow('only one');
  });

  it('runs with no model and no key when asked for explicitly', () => {
    const c = loadConfig({ WORKER_SECRET: SECRET, NO_MODEL: '1' });
    expect(c).toMatchObject({ noModel: true, kiroApiKey: null, llm: null, allowHostEngine: false });
    expect(() => loadConfig({ WORKER_SECRET: SECRET, NO_MODEL: '1', KIRO_API_KEY: 'k' })).toThrow('only one');
    expect(loadConfig({ WORKER_SECRET: SECRET, NO_MODEL: '0', KIRO_API_KEY: 'k' }).noModel).toBe(false);
  });

  it('allows the host engine only when asked for explicitly', () => {
    expect(loadConfig({ WORKER_SECRET: SECRET, ALLOW_HOST_ENGINE: '1' }).allowHostEngine).toBe(true);
  });
});

// ---------- http app ----------

interface Sse {
  id: string;
  event: RitualEvent;
}

async function readSse(url: string, headers: Record<string, string>): Promise<Sse[]> {
  const res = await fetch(url, { headers });
  const reader = (res.body as ReadableStream<Uint8Array>).getReader();
  const dec = new TextDecoder();
  const out: Sse[] = [];
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const id = /^id: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (id !== undefined && data) out.push({ id, event: JSON.parse(data) as RitualEvent });
    }
  }
  return out;
}

describe('worker HTTP app', () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => {
    await Promise.all(closers.splice(0).map((c) => c()));
  });

  const auth = { 'x-worker-secret': SECRET, 'content-type': 'application/json', 'x-client-id': 'visitor-1' };
  const okResult: StartResult = { reportMarkdown: '# report', patch: 'diff --git a/x b/x', safe: true, revived: true };

  async function boot(over: Partial<AppDeps> = {}) {
    const store = new RitualStore({ ttlMs: 60_000, maxEvents: 100, redact: makeRedactor([SECRET]) });
    const calls: string[] = [];
    const app = createApp({
      secret: SECRET,
      store,
      limiter: new RateLimiter(100, 60_000),
      maxConcurrent: 2,
      heartbeatMs: 50,
      start: async (r, emit) => {
        calls.push(r.url);
        emit({ type: 'phase', phase: 'autopsy' });
        emit({ type: 'log', level: 'info', message: 'hello' });
        return okResult;
      },
      ...over,
    });
    await new Promise<void>((r) => app.listen(0, '127.0.0.1', r));
    closers.push(() => new Promise<void>((r) => { app.closeAllConnections(); app.close(() => r()); }));
    const base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
    const post = (body: unknown, headers: Record<string, string> = auth) =>
      fetch(`${base}/rituals`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
    return { base, store, calls, post };
  }

  it('answers /health without a secret and demands the secret everywhere else', async () => {
    const { base } = await boot();
    expect((await fetch(`${base}/health`)).status).toBe(200);
    expect((await fetch(`${base}/rituals/abc`)).status).toBe(401);
    expect((await fetch(`${base}/rituals/abc`, { headers: { 'x-worker-secret': 'wrong' } })).status).toBe(401);
  });

  it('rejects bad requests before doing any work', async () => {
    const { post, calls, base } = await boot();
    expect((await post('not json')).status).toBe(400);
    expect((await post({})).status).toBe(400);
    expect((await post({ url: 5 })).status).toBe(400);
    expect((await post({ url: 'https://gitlab.com/a/b' })).status).toBe(400);
    expect((await post({ url: `https://github.com/a/${'b'.repeat(300)}` })).status).toBe(400);
    expect((await post(JSON.stringify({ url: URL_OK, pad: 'x'.repeat(5000) }))).status).toBe(413);
    expect((await fetch(`${base}/rituals`, { headers: auth })).status).toBe(405);
    expect(calls).toEqual([]);
  });

  it('runs a ritual and streams its events, then ends the stream', async () => {
    const { post, base } = await boot();
    const res = await post({ url: `${URL_OK}.git` });
    expect(res.status).toBe(202);
    const { id } = (await res.json()) as { id: string };
    expect(id).toMatch(/^[0-9a-f]{24}$/);

    const events = await readSse(`${base}/rituals/${id}/events`, auth);
    expect(events.map((e) => e.event.type)).toEqual(['phase', 'phase', 'log', 'done']);
    expect(events.map((e) => e.id)).toEqual(['0', '1', '2', '3']);
    const done = events.at(-1)?.event;
    expect(done?.type === 'done' && done.reportMarkdown).toBe('# report');
    expect(done?.type === 'done' && done.revived).toBe(true);

    const snap = (await (await fetch(`${base}/rituals/${id}`, { headers: auth })).json()) as Record<string, unknown>;
    expect(snap).toMatchObject({ status: 'done', phase: 'done', safe: true, url: URL_OK });
  });

  it('serves the patch and report once ready, and 409 before', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const { post, base } = await boot({ start: async () => { await gate; return okResult; } });
    const { id } = (await (await post({ url: URL_OK })).json()) as { id: string };
    expect((await fetch(`${base}/rituals/${id}/patch`, { headers: auth })).status).toBe(409);
    expect((await fetch(`${base}/rituals/${id}/report`, { headers: auth })).status).toBe(409);
    release();
    await readSse(`${base}/rituals/${id}/events`, auth);
    const patch = await fetch(`${base}/rituals/${id}/patch`, { headers: auth });
    expect(patch.status).toBe(200);
    expect(patch.headers.get('content-type')).toContain('text/x-diff');
    expect(patch.headers.get('content-disposition')).toContain('resurrection.patch');
    expect(await patch.text()).toBe('diff --git a/x b/x');
    const report = await fetch(`${base}/rituals/${id}/report`, { headers: auth });
    expect(report.headers.get('content-type')).toContain('text/markdown');
    expect(await report.text()).toBe('# report');
  });

  it('resumes a stream after Last-Event-ID', async () => {
    const { post, base } = await boot();
    const { id } = (await (await post({ url: URL_OK })).json()) as { id: string };
    await readSse(`${base}/rituals/${id}/events`, auth);
    const resumed = await readSse(`${base}/rituals/${id}/events`, { ...auth, 'last-event-id': '1' });
    expect(resumed.map((e) => e.id)).toEqual(['2', '3']);
  });

  it('streams live events to a client that connects while the ritual runs', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const { post, base } = await boot({
      start: async (_r, emit) => {
        emit({ type: 'log', level: 'info', message: 'before' });
        await gate;
        emit({ type: 'log', level: 'info', message: 'after' });
        return okResult;
      },
    });
    const { id } = (await (await post({ url: URL_OK })).json()) as { id: string };
    const reading = readSse(`${base}/rituals/${id}/events`, auth);
    setTimeout(release, 150);
    const messages = (await reading).flatMap((e) => (e.event.type === 'log' ? [e.event.message] : []));
    expect(messages).toEqual(['before', 'after']);
  });

  it('starts a bundled sample, with its own limit and a clear label', async () => {
    const seenRituals: { url: string; sample?: string }[] = [];
    const { post, base } = await boot({
      limiter: new RateLimiter(1, 60_000),
      sampleLimiter: new RateLimiter(3, 60_000),
      start: async (r) => { seenRituals.push({ url: r.url, sample: r.sample }); return okResult; },
    });
    const first = await post({ sample: 'dead-lib' });
    expect(first.status).toBe(202);
    const { id } = (await first.json()) as { id: string };
    expect(seenRituals).toEqual([{ url: 'sample:dead-lib', sample: 'dead-lib' }]);
    const snap = (await (await fetch(`${base}/rituals/${id}`, { headers: auth })).json()) as { url: string };
    expect(snap.url).toBe('sample:dead-lib');
    // The GitHub limit (1) is separate from the sample limit (3).
    expect((await post({ sample: 'dead-lib' })).status).toBe(202);
    expect((await post({ sample: 'dead-lib' })).status).toBe(202);
    expect((await post({ sample: 'dead-lib' })).status).toBe(429);
    expect((await post({ url: URL_OK })).status).toBe(202);
    expect((await post({ url: URL_OK })).status).toBe(429);
  });

  it('rejects unknown samples and does not let a sample name smuggle in a url', async () => {
    const { post, calls } = await boot();
    for (const sample of ['nope', '', 5, null, '__proto__', 'constructor', ['dead-lib']]) {
      expect((await post({ sample })).status, JSON.stringify(sample)).toBe(400);
    }
    expect(calls).toEqual([]);
  });

  it('limits requests per client and still serves other clients', async () => {
    const { post } = await boot({ limiter: new RateLimiter(2, 60_000) });
    expect((await post({ url: URL_OK })).status).toBe(202);
    expect((await post({ url: URL_OK })).status).toBe(202);
    const blocked = await post({ url: URL_OK });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await post({ url: URL_OK }, { ...auth, 'x-client-id': 'visitor-2' })).status).toBe(202);
  });

  it('refuses new rituals while the worker is full, without using up the visitor quota', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const { post, base } = await boot({
      maxConcurrent: 1,
      limiter: new RateLimiter(2, 60_000),
      start: async () => { await gate; return okResult; },
    });
    const first = (await (await post({ url: URL_OK })).json()) as { id: string };
    const busy = await post({ url: URL_OK });
    expect(busy.status).toBe(503);
    expect(busy.headers.get('retry-after')).toBe('30');
    release();
    await readSse(`${base}/rituals/${first.id}/events`, auth);
    expect((await post({ url: URL_OK })).status).toBe(202);
  });

  it('removes secrets from streamed events', async () => {
    const { post, base } = await boot({
      start: async (_r, emit) => { emit({ type: 'log', level: 'info', message: `leak ${SECRET}` }); return okResult; },
    });
    const { id } = (await (await post({ url: URL_OK })).json()) as { id: string };
    const text = JSON.stringify(await readSse(`${base}/rituals/${id}/events`, auth));
    expect(text).not.toContain(SECRET);
    expect(text).toContain('[redacted]');
  });

  it('turns a crash or an empty result into a failed ritual with a generic message', async () => {
    const crash = await boot({ start: async () => { throw new Error(`boom ${SECRET}`); }, log: () => {} });
    const a = (await (await crash.post({ url: URL_OK })).json()) as { id: string };
    const ev = await readSse(`${crash.base}/rituals/${a.id}/events`, auth);
    const last = ev.at(-1)?.event;
    expect(last?.type).toBe('error');
    expect(JSON.stringify(ev)).not.toContain('boom');

    const empty = await boot({ start: async () => null });
    const b = (await (await empty.post({ url: URL_OK })).json()) as { id: string };
    await readSse(`${empty.base}/rituals/${b.id}/events`, auth);
    const snap = (await (await fetch(`${empty.base}/rituals/${b.id}`, { headers: auth })).json()) as { status: string };
    expect(snap.status).toBe('failed');
  });

  it('answers 404 for unknown or malformed ritual ids', async () => {
    const { base } = await boot();
    expect((await fetch(`${base}/rituals/${'0'.repeat(24)}`, { headers: auth })).status).toBe(404);
    expect((await fetch(`${base}/rituals/not-an-id/events`, { headers: auth })).status).toBe(404);
    expect((await fetch(`${base}/nope`, { headers: auth })).status).toBe(404);
  });
});
