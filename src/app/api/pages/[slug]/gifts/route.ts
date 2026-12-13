import { isAdmin } from '@/server/admin';
import { getDevice, withDevice } from '@/server/device';
import { toResponse } from '@/server/errors';
import { createGiftOnce } from '@/server/gifts';
import { readJsonObject, shortText } from '@/server/input';
import { guardMutation } from '@/server/origin';

export const dynamic = 'force-dynamic';

export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }): Promise<Response> {
  const refused = guardMutation(req, 'json');
  if (refused) return refused;
  const device = getDevice(req);
  let res: Response;
  try {
    const b = await readJsonObject(req);
    const [hatId, giverName, message] = [shortText(b.hatId), shortText(b.giverName), shortText(b.message)];
    const slug = shortText((await ctx.params).slug);
    const { gift, created } = await createGiftOnce({ slug, hatId, giverName, message, device: device.id, ipHash: device.ipHash, admin: isAdmin(req) });
    res = Response.json(gift, { status: created ? 201 : 200 });
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return withDevice(res, device);
}
