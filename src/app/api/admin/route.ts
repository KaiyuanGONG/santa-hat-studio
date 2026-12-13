import { adminCookie, adminEnabled, checkAdminKey } from '@/server/admin';
import { getDevice, withDevice } from '@/server/device';
import { toResponse } from '@/server/errors';
import { readJsonObject } from '@/server/input';
import { guardMutation } from '@/server/origin';

export const dynamic = 'force-dynamic';

const notFound = (): Response => Response.json({ error: 'not_found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });

/**
 * The operator proves the key once (JSON `{ key }`) and gets the operator cookie: 204. Every refusal is 404, the same
 * answer an unknown route gives, so the endpoint never reveals whether a key is configured: no key configured, a
 * cross-site request or wrong content type (the shared same-site check), a malformed body, a wrong key, or an attempt
 * over the hourly cap. The submitted key is never logged.
 */
export async function POST(req: Request): Promise<Response> {
  if (!adminEnabled() || guardMutation(req, 'json')) return notFound();
  const device = getDevice(req);
  let res: Response;
  try {
    // A malformed body is an attempt without a key: it is admitted (and counted) like a wrong one.
    const body = await readJsonObject(req).catch(() => null);
    if (await checkAdminKey({ key: body?.key, device: device.id, ipHash: device.ipHash })) {
      res = new Response(null, { status: 204 });
      res.headers.append('set-cookie', adminCookie());
    } else {
      res = notFound();
    }
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return withDevice(res, device);
}
