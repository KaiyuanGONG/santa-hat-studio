import { getDevice, withDevice } from '@/server/device';
import { AppError, toResponse } from '@/server/errors';
import { reportGift, reportPage } from '@/server/gifts';
import { readJsonObject, shortText } from '@/server/input';
import { guardMutation } from '@/server/origin';

export const dynamic = 'force-dynamic';

export async function POST(req: Request): Promise<Response> {
  const refused = guardMutation(req, 'json');
  if (refused) return refused;
  const device = getDevice(req);
  let res: Response;
  try {
    const body = await readJsonObject(req);
    if (('slug' in body) === ('giftId' in body)) throw new AppError('bad_input', 400);
    const reporter = { device: device.id, ipHash: device.ipHash };
    const result = 'slug' in body
      ? await reportPage({ ...reporter, slug: shortText(body.slug) })
      : await reportGift({ ...reporter, giftId: shortText(body.giftId) });
    res = Response.json(result);
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return withDevice(res, device);
}
