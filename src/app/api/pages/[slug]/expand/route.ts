import { IP_OWNER_TRIES_PER_HOUR } from '@/shared/limits';
import { getDevice, withDevice } from '@/server/device';
import { AppError, toResponse } from '@/server/errors';
import { shortText } from '@/server/input';
import { admitAttempt, HOUR_MS } from '@/server/limits';
import { guardMutation } from '@/server/origin';
import { expandOwnedPage, outpaintEnabled } from '@/server/outpaint';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Next can supply an empty stream for a bodyless POST. Read at most one chunk, never an entire upload.
async function hasBody(req: Request): Promise<boolean> {
  if (Number(req.headers.get('content-length')) > 0) return true;
  if (!req.body) return false;
  const reader = req.body.getReader();
  try {
    return !(await reader.read()).done;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }): Promise<Response> {
  const refused = guardMutation(req, 'none');
  if (refused) return refused;
  if (!outpaintEnabled()) return Response.json({ error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  const device = getDevice(req);
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(55_000)]);
  let res: Response;
  try {
    if (await hasBody(req)) throw new AppError('bad_input', 400);
    await admitAttempt({ rule: 'ip_owner', kind: 'owner_try', max: IP_OWNER_TRIES_PER_HOUR, sinceMs: HOUR_MS, ipHash: device.ipHash, device: device.id });
    const ownerToken = req.headers.get('x-owner-token');
    if (!ownerToken) throw new AppError('forbidden', 403);
    const png = await expandOwnedPage({
      slug: shortText((await ctx.params).slug), ownerToken: shortText(ownerToken), device: device.id, ipHash: device.ipHash, signal,
    });
    res = new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png', 'X-Content-Type-Options': 'nosniff' } });
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return withDevice(res, device);
}
