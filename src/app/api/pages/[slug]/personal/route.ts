import { getDevice } from '@/server/device';
import { AppError, toResponse } from '@/server/errors';
import { readJsonObject, shortText } from '@/server/input';
import { guardMutation } from '@/server/origin';
import { attachPersonalHat } from '@/server/personal';

export async function POST(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  const refused = guardMutation(req, 'json');
  if (refused) return refused;
  let res: Response;
  try {
    const device = getDevice(req), token = req.headers.get('x-owner-token');
    if (!token || device.setCookie) throw new AppError('forbidden', 403);
    const id = shortText((await readJsonObject(req)).hatId);
    const gift = await attachPersonalHat({ slug: shortText((await ctx.params).slug),
      id, token, device: device.id, ipHash: device.ipHash });
    res = Response.json({ gift });
  } catch (e) { res = toResponse(e); }
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}
