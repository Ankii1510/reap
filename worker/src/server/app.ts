import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { RitualEvent } from '@necromancer/shared';
import { isSampleId, sampleLabel, type SampleId } from '../pipeline/sample';
import { parseGithubUrl } from '../repo/githubUrl';
import type { RateLimiter } from './rateLimit';
import { RITUAL_ID_RE, type RitualRecord, type RitualStore } from './store';

export interface StartResult {
  reportMarkdown: string;
  patch: string;
  safe: boolean;
  revived: boolean;
}

export interface AppDeps {
  secret: string;
  store: RitualStore;
  limiter: RateLimiter;
  /** Samples cost no model time, so they get their own, looser limit. Defaults to `limiter`. */
  sampleLimiter?: RateLimiter;
  maxConcurrent: number;
  /** Runs one ritual. Returns null after emitting an `error` event. */
  start: (ritual: { id: string; url: string; sample?: SampleId }, emit: (e: RitualEvent) => void) => Promise<StartResult | null>;
  log?: (message: string) => void;
  heartbeatMs?: number;
}

const MAX_BODY_BYTES = 4096;
const MAX_URL_CHARS = 200;

class BodyTooLarge extends Error {}

const digest = (s: string): Buffer => createHash('sha256').update(s).digest();
const safeEqual = (a: string, b: string): boolean => timingSafeEqual(digest(a), digest(b));

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(text);
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    req.on('data', (c: Buffer) => {
      if (failed) return;
      size += c.length;
      if (size > limit) {
        failed = true;
        reject(new BodyTooLarge());
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!failed) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

const snapshot = (r: RitualRecord) => ({
  id: r.id,
  url: r.url,
  status: r.status,
  phase: r.phase,
  eventCount: r.events.length,
  safe: r.safe,
});

export function createApp(deps: AppDeps): Server {
  const log = deps.log ?? (() => {});

  async function run(rec: RitualRecord, sample?: SampleId): Promise<void> {
    const emit = (e: RitualEvent): void => deps.store.append(rec.id, e);
    try {
      const out = await deps.start({ id: rec.id, url: rec.url, sample }, emit);
      deps.store.finish(rec.id, out && { patch: out.patch, report: out.reportMarkdown, safe: out.safe, revived: out.revived });
    } catch (err) {
      log(`ritual ${rec.id} crashed: ${err instanceof Error ? err.message : String(err)}`);
      emit({ type: 'error', message: 'The ritual failed unexpectedly.' });
      deps.store.finish(rec.id, null);
    }
  }

  function sse(req: IncomingMessage, res: ServerResponse, id: string, url: URL): void {
    const header = req.headers['last-event-id'];
    const last = Number(Array.isArray(header) ? header[0] : header ?? url.searchParams.get('last') ?? '-1');
    const from = Number.isInteger(last) && last >= -1 ? last + 1 : 0;

    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      'x-content-type-options': 'nosniff',
    });
    res.write(': connected\n\n');

    let closed = false;
    let unsubscribe: (() => void) | null = null;
    const heartbeat = setInterval(() => res.write(': ping\n\n'), deps.heartbeatMs ?? 15_000);
    const close = (): void => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      unsubscribe?.();
      res.end();
    };
    req.on('close', close);

    unsubscribe = deps.store.subscribe(id, from, (index, event) => {
      if (closed) return;
      res.write(`id: ${index}\ndata: ${JSON.stringify(event)}\n\n`);
      if (event.type === 'done' || event.type === 'error') close();
    });
    if (!unsubscribe) close();
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://worker.local');
    const method = req.method ?? 'GET';
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/health' && method === 'GET') return send(res, 200, { ok: true });

    const given = req.headers['x-worker-secret'];
    if (typeof given !== 'string' || !safeEqual(given, deps.secret)) return send(res, 401, { error: 'unauthorized' });

    if (path === '/rituals') {
      if (method !== 'POST') return send(res, 405, { error: 'method not allowed' }, { allow: 'POST' });

      let payload: unknown;
      try {
        payload = JSON.parse(await readBody(req, MAX_BODY_BYTES));
      } catch (err) {
        if (err instanceof BodyTooLarge) return send(res, 413, { error: 'request body too large' }, { connection: 'close' });
        return send(res, 400, { error: 'body must be JSON' });
      }
      const body = (payload ?? {}) as { url?: unknown; sample?: unknown };
      let label: string;
      let sample: SampleId | undefined;
      if (body.sample !== undefined) {
        if (!isSampleId(body.sample)) return send(res, 400, { error: 'unknown sample' });
        sample = body.sample;
        label = sampleLabel(sample);
      } else {
        const raw = body.url;
        if (typeof raw !== 'string' || raw.length > MAX_URL_CHARS) return send(res, 400, { error: 'url is required' });
        const parsed = parseGithubUrl(raw);
        if (!parsed.ok) return send(res, 400, { error: parsed.error });
        label = parsed.ref.webUrl;
      }

      if (deps.store.runningCount() >= deps.maxConcurrent) {
        return send(res, 503, { error: 'The worker is busy. Try again in a minute.' }, { 'retry-after': '30' });
      }
      const clientHeader = req.headers['x-client-id'];
      const client = (typeof clientHeader === 'string' && clientHeader ? clientHeader : 'anonymous').slice(0, 100);
      const limiter = sample ? (deps.sampleLimiter ?? deps.limiter) : deps.limiter;
      const taken = limiter.take(createHash('sha256').update(client).digest('hex'));
      if (!taken.ok) {
        return send(res, 429, { error: 'Rate limit reached. Try again later.', retryAfterSec: taken.retryAfterSec }, { 'retry-after': String(taken.retryAfterSec) });
      }

      const rec = deps.store.create(label);
      send(res, 202, { id: rec.id });
      void run(rec, sample);
      return;
    }

    const m = /^\/rituals\/([^/]+)(?:\/(events|patch|report))?$/.exec(path);
    if (!m || !RITUAL_ID_RE.test(m[1] as string)) return send(res, 404, { error: 'not found' });
    if (method !== 'GET') return send(res, 405, { error: 'method not allowed' }, { allow: 'GET' });
    const rec = deps.store.get(m[1] as string);
    if (!rec) return send(res, 404, { error: 'unknown ritual' });

    switch (m[2]) {
      case undefined:
        return send(res, 200, snapshot(rec));
      case 'events':
        return sse(req, res, rec.id, url);
      case 'patch':
        if (rec.patch === null) return send(res, 409, { error: 'not ready' });
        return send(res, 200, rec.patch, { 'content-type': 'text/x-diff; charset=utf-8', 'content-disposition': 'attachment; filename="resurrection.patch"' });
      default:
        if (rec.report === null) return send(res, 409, { error: 'not ready' });
        return send(res, 200, rec.report, { 'content-type': 'text/markdown; charset=utf-8' });
    }
  }

  return createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      log(`request failed: ${err instanceof Error ? err.message : String(err)}`);
      if (!res.headersSent) send(res, 500, { error: 'internal error' });
      else res.end();
    });
  });
}
