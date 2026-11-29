import { clientId, describeFailure, problemResponse, unavailableResponse, workerFetch, WorkerUnavailable } from '@/lib/worker';

const MAX_BODY_CHARS = 1000;

/** Starts a ritual. Only a GitHub `url` or the name of a bundled `sample` is passed on to the worker. */
export async function POST(request: Request): Promise<Response> {
  let text: string;
  try {
    text = await request.text();
  } catch {
    return problemResponse({ status: 400, error: 'The request body could not be read.' });
  }
  if (text.length > MAX_BODY_CHARS) return problemResponse({ status: 413, error: 'That request was too large.' });

  let input: { url?: unknown; sample?: unknown };
  try {
    input = JSON.parse(text) as typeof input;
  } catch {
    return problemResponse({ status: 400, error: 'The request must be JSON.' });
  }
  if (input === null || typeof input !== 'object') return problemResponse({ status: 400, error: 'The request must be a JSON object.' });

  const payload =
    typeof input.sample === 'string' ? { sample: input.sample } : typeof input.url === 'string' ? { url: input.url } : null;
  if (!payload) return problemResponse({ status: 400, error: 'Give a GitHub repository URL.' });

  try {
    const res = await workerFetch('/rituals', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-client-id': clientId(request.headers) },
      body: JSON.stringify(payload),
    });
    if (res.status === 202) {
      const { id } = (await res.json()) as { id?: unknown };
      if (typeof id !== 'string') return problemResponse({ status: 502, error: 'The ritual worker had a problem. Please try again.' });
      return Response.json({ id }, { status: 202, headers: { 'cache-control': 'no-store' } });
    }
    return problemResponse(await describeFailure(res));
  } catch (err) {
    if (err instanceof WorkerUnavailable) return unavailableResponse();
    throw err;
  }
}
