import { readDeviceId } from '@/server/device';
import { toResponse } from '@/server/errors';
import { sewingBasket } from '@/server/personal';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  let res: Response;
  try { res = Response.json(await sewingBasket(readDeviceId(req))); }
  catch (e) { res = toResponse(e); }
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}
