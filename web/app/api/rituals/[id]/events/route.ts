import { describeFailure, problemResponse, RITUAL_ID_RE, unavailableResponse, workerFetch, WorkerUnavailable } from '@/lib/worker';

/**
 * Live events of a ritual as server-sent events. The browser reconnects by itself and sends
 * `Last-Event-ID`, which is passed on so the worker resumes where the stream stopped.
 */
export async function GET(request: Request, ctx: RouteContext<'/api/rituals/[id]/events'>): Promise<Response> {
  const { id } = await ctx.params;
  if (!RITUAL_ID_RE.test(id)) return problemResponse({ status: 404, error: 'This ritual no longer exists.' });

  const last = request.headers.get('last-event-id');
  const headers: Record<string, string> = last !== null && /^\d{1,9}$/.test(last) ? { 'last-event-id': last } : {};
  try {
    const res = await workerFetch(`/rituals/${id}/events`, { headers, signal: request.signal });
    if (!res.ok || !res.body) return problemResponse(await describeFailure(res));
    return new Response(res.body, {
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        'x-accel-buffering': 'no',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (err) {
    if (err instanceof WorkerUnavailable) return unavailableResponse();
    if (err instanceof Error && err.name === 'AbortError') return new Response(null, { status: 499 });
    throw err;
  }
}
