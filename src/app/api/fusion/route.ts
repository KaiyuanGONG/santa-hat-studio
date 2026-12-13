import { FUSION_MAX_BYTES, FUSION_VERSION } from '@/shared/fusion';
import { getDevice, readDeviceId } from '@/server/device';
import { AppError, toResponse } from '@/server/errors';
import { blendPortrait } from '@/server/fusion';
import { fusionBalance, fusionPolicy } from '@/server/fusionPolicy';
import { shortText } from '@/server/input';
import { guardMutation } from '@/server/origin';
import { ownedPage } from '@/server/pages';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function privateResponse(res: Response) {
  res.headers.set('Cache-Control', 'private, no-store');
  res.headers.set('X-Content-Type-Options', 'nosniff');
  return res;
}

export async function GET(req: Request) {
  try {
    return privateResponse(Response.json((await fusionBalance(readDeviceId(req))).status));
  } catch (e) { return privateResponse(toResponse(e)); }
}

export async function POST(req: Request) {
  const refused = guardMutation(req, 'multipart');
  if (refused) return refused;
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(55_000)]);
  try {
    if (!fusionPolicy().enabled) throw new AppError('not_found', 404);
    const device = getDevice(req);
    if (device.setCookie) throw new AppError('cookies_required', 400);
    if (req.headers.get('x-confirm-fusion') !== FUSION_VERSION) throw new AppError('forbidden', 403);
    if (Number(req.headers.get('content-length')) > FUSION_MAX_BYTES + 4096) throw new AppError('bad_image', 413);
    const form = await req.formData().catch(() => { throw new AppError('bad_input', 400); });
    const file = form.get('frame'), scope = form.get('scope');
    if (scope === 'page') {
      const token = req.headers.get('x-owner-token');
      if (!token) throw new AppError('forbidden', 403);
      await ownedPage(shortText(form.get('slug')), token);
    } else if (scope !== 'local' || form.has('slug')) throw new AppError('bad_input', 400);
    if (!file || typeof file === 'string' || file.type !== 'image/png' || file.size > FUSION_MAX_BYTES) {
      throw new AppError('bad_image', 400);
    }
    const result = await blendPortrait({ deviceId: device.id, ipHash: device.ipHash, bytes: new Uint8Array(await file.arrayBuffer()) }, signal);
    return privateResponse(new Response(new Uint8Array(result.png), {
      headers: { 'Content-Type': 'image/png', 'X-Fusion-Remaining': String(result.remaining) },
    }));
  } catch (e) { return privateResponse(toResponse(e)); }
}
