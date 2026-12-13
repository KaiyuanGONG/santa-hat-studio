import { getDevice, withDevice } from '@/server/device';
import { AppError, toResponse } from '@/server/errors';
import { removeGift } from '@/server/gifts';
import { shortText } from '@/server/input';
import { guardMutation } from '@/server/origin';

export const dynamic = 'force-dynamic';

/** The page owner takes a hat off their page (header `x-owner-token`, as for deleting the page). */
export async function DELETE(req: Request, ctx: { params: Promise<{ slug: string; giftId: string }> }): Promise<Response> {
  const refused = guardMutation(req, 'none');
  if (refused) return refused;
  const device = getDevice(req);
  let res: Response;
  try {
    const token = req.headers.get('x-owner-token');
    if (!token) throw new AppError('forbidden', 403);
    const { slug, giftId } = await ctx.params;
    await removeGift({ slug: shortText(slug), giftId: shortText(giftId), ownerToken: token });
    res = new Response(null, { status: 204 });
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return withDevice(res, device);
}
