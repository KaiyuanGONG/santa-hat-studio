import { isAdmin } from '@/server/admin';
import { getDevice, readDeviceId, withDevice } from '@/server/device';
import { AppError, toResponse } from '@/server/errors';
import { shortText } from '@/server/input';
import { guardMutation } from '@/server/origin';
import { deletePage, getPublicPage } from '@/server/pages';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ slug: string }> };

/** Reading a page never mints a device cookie: an absent or invalid one is a visitor without a device. */
export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  let res: Response;
  try {
    const page = await getPublicPage(shortText((await ctx.params).slug), { device: readDeviceId(req), admin: isAdmin(req) });
    if (!page) throw new AppError('not_found', 404);
    res = Response.json(page);
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

export async function DELETE(req: Request, ctx: Ctx): Promise<Response> {
  const refused = guardMutation(req, 'none');
  if (refused) return refused;
  const device = getDevice(req);
  let res: Response;
  try {
    const token = req.headers.get('x-owner-token');
    if (!token) throw new AppError('forbidden', 403);
    await deletePage(shortText((await ctx.params).slug), token);
    res = new Response(null, { status: 204 });
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return withDevice(res, device);
}
