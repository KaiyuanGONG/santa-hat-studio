import { IP_OWNER_TRIES_PER_HOUR } from '@/shared/limits';
import { getDevice, withDevice } from '@/server/device';
import { AppError, toResponse } from '@/server/errors';
import { shortText } from '@/server/input';
import { admitAttempt, HOUR_MS } from '@/server/limits';
import { ownedPage } from '@/server/pages';
import { guardMutation } from '@/server/origin';

export const dynamic = 'force-dynamic';

/**
 * Whether the header `x-owner-token` owns the page (the manage link is verified before the browser stores it):
 * 204, else `forbidden` 403 (an unknown page included). Every attempt is admitted first (`owner_try`).
 */
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }): Promise<Response> {
  const refused = guardMutation(req, 'none');
  if (refused) return refused;
  const device = getDevice(req);
  let res: Response;
  try {
    await admitAttempt({ rule: 'ip_owner', kind: 'owner_try', max: IP_OWNER_TRIES_PER_HOUR, sinceMs: HOUR_MS, ipHash: device.ipHash, device: device.id });
    const token = req.headers.get('x-owner-token');
    if (!token) throw new AppError('forbidden', 403);
    try {
      await ownedPage(shortText((await ctx.params).slug), token);
    } catch (e) {
      if (e instanceof AppError && e.code === 'not_found') throw new AppError('forbidden', 403);
      throw e;
    }
    res = new Response(null, { status: 204 });
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return withDevice(res, device);
}
