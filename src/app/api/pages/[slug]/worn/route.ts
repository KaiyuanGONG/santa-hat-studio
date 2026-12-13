import { getDevice, withDevice } from '@/server/device';
import { AppError, toResponse } from '@/server/errors';
import { readJsonObject, shortText } from '@/server/input';
import { guardMutation } from '@/server/origin';
import { setWorn } from '@/server/pages';

export const dynamic = 'force-dynamic';

/** The owner (header `x-owner-token`) sets the worn hats, bottom to top: JSON `{ worn: string[] }` → 200 `{ worn }`. */
export async function PUT(req: Request, ctx: { params: Promise<{ slug: string }> }): Promise<Response> {
  const refused = guardMutation(req, 'json');
  if (refused) return refused;
  const device = getDevice(req);
  let res: Response;
  try {
    const token = req.headers.get('x-owner-token');
    if (!token) throw new AppError('forbidden', 403);
    const raw = (await readJsonObject(req)).worn;
    if (!Array.isArray(raw)) throw new AppError('bad_input', 400);
    const worn = raw.map(shortText);
    res = Response.json({ worn: await setWorn(shortText((await ctx.params).slug), token, worn) }, { status: 200 });
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return withDevice(res, device);
}
