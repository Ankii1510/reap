import { describeFailure, problemResponse, RITUAL_ID_RE, unavailableResponse, workerFetch, WorkerUnavailable } from '@/lib/worker';

/** Status of one ritual: its address, phase and whether it finished. */
export async function GET(_request: Request, ctx: RouteContext<'/api/rituals/[id]'>): Promise<Response> {
  const { id } = await ctx.params;
  if (!RITUAL_ID_RE.test(id)) return problemResponse({ status: 404, error: 'This ritual no longer exists.' });
  try {
    const res = await workerFetch(`/rituals/${id}`);
    if (!res.ok) return problemResponse(await describeFailure(res));
    const s = (await res.json()) as { id: string; url: string; status: string; phase: string; safe: boolean | null };
    return Response.json(
      { id: s.id, url: s.url, status: s.status, phase: s.phase, safe: s.safe },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (err) {
    if (err instanceof WorkerUnavailable) return unavailableResponse();
    throw err;
  }
}
