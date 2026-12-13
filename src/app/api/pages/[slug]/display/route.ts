import { getDevice, withDevice } from '@/server/device';
import { AppError, toResponse } from '@/server/errors';
import { readJsonObject, shortText } from '@/server/input';
import { guardMutation } from '@/server/origin';
import { setDisplay } from '@/server/pages';

export const dynamic = 'force-dynamic';

/** Owner-only. The request is a PageDisplay and the public result is returned as { display }. */
export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }): Promise<Response> {
  const refused = guardMutation(req, 'json');
  if (refused) return refused;
  const device = getDevice(req);
  let res: Response;
  try {
    const token = req.headers.get('x-owner-token');
    if (!token) throw new AppError('forbidden', 403);
    const display = await setDisplay(shortText((await ctx.params).slug), token, await readJsonObject(req));
    res = Response.json({ display });
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return withDevice(res, device);
}
