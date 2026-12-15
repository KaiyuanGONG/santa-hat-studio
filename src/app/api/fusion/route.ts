import { FUSION_MAX_BYTES, FUSION_VERSION, parseFusionGuide } from '@/shared/fusion';
import type { FusionReference } from '@/server/ai/types';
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

// A multipart body can omit Content-Length. Cap the stream before the parser
// buffers it, with a little room for field headers and the short numeric guide.
async function fusionForm(req: Request): Promise<FormData> {
  let remaining = FUSION_MAX_BYTES + 4096;
  if (Number(req.headers.get('content-length')) > remaining) throw new AppError('bad_image', 413);
  if (!req.body) throw new AppError('bad_input', 400);
  const body = req.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      remaining -= chunk.byteLength;
      if (remaining < 0) throw new AppError('bad_image', 413);
      controller.enqueue(chunk);
    },
  }), { preventCancel: true }); // Stop reading without closing the transport before the 413.
  const headers = { 'Content-Type': req.headers.get('content-type')! };
  const form = await new Response(body, { headers }).formData().catch(() => {
    throw remaining < 0 ? new AppError('bad_image', 413) : new AppError('bad_input', 400);
  });
  const fields = new Set(['frame', 'hat', 'guide', 'scope', 'slug']);
  for (const name of form.keys()) {
    if (!fields.delete(name)) throw new AppError('bad_input', 400);
  }
  return form;
}

function pngFile(file: FormDataEntryValue | null): File {
  if (!file || typeof file === 'string' || file.type !== 'image/png' || !file.size) throw new AppError('bad_image', 400);
  return file;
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
    const form = await fusionForm(req);
    const scope = form.get('scope');
    if (scope === 'page') {
      const token = req.headers.get('x-owner-token');
      if (!token) throw new AppError('forbidden', 403);
      await ownedPage(shortText(form.get('slug')), token);
    } else if (scope !== 'local' || form.has('slug')) throw new AppError('bad_input', 400);
    const file = pngFile(form.get('frame'));
    const hat = form.has('hat') ? pngFile(form.get('hat')) : null;
    if (file.size + (hat?.size ?? 0) > FUSION_MAX_BYTES) throw new AppError('bad_image', 413);
    let reference: FusionReference | undefined;
    if (hat || form.has('guide')) {
      const guide = parseFusionGuide(form.get('guide'));
      if (!guide || !hat) throw new AppError('bad_input', 400);
      reference = { hat: new Uint8Array(await hat.arrayBuffer()), guide };
    }
    const result = await blendPortrait({
      deviceId: device.id, ipHash: device.ipHash, bytes: new Uint8Array(await file.arrayBuffer()), reference,
    }, signal);
    return privateResponse(new Response(new Uint8Array(result.png), {
      headers: { 'Content-Type': 'image/png', 'X-Fusion-Remaining': String(result.remaining) },
    }));
  } catch (e) { return privateResponse(toResponse(e)); }
}
