import { describeFailure, problemResponse, RITUAL_ID_RE, unavailableResponse, workerFetch, WorkerUnavailable } from '@/lib/worker';

/** The finished patch, once the ritual is done. */
export async function GET(_request: Request, ctx: RouteContext<'/api/rituals/[id]/patch'>): Promise<Response> {
  const { id } = await ctx.params;
  if (!RITUAL_ID_RE.test(id)) return problemResponse({ status: 404, error: 'This ritual no longer exists.' });
  try {
    const res = await workerFetch(`/rituals/${id}/patch`);
    if (res.status === 409) return problemResponse({ status: 409, error: 'The patch is not ready yet.' });
    if (!res.ok) return problemResponse(await describeFailure(res));
    return new Response(await res.text(), {
      headers: {
        'content-type': 'text/x-diff; charset=utf-8',
        'content-disposition': 'attachment; filename="resurrection.patch"',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (err) {
    if (err instanceof WorkerUnavailable) return unavailableResponse();
    throw err;
  }
}
