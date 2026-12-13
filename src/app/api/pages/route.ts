import { UPLOAD_MAX_BYTES } from '@/shared/limits';
import { getDevice, withDevice } from '@/server/device';
import { AppError, toResponse } from '@/server/errors';
import { shortText } from '@/server/input';
import { guardMutation } from '@/server/origin';
import { createPage } from '@/server/pages';

export const dynamic = 'force-dynamic';
/** Decoding, moderation and analysis of the picture; the analysis may retry once. */
export const maxDuration = 30;

export async function POST(req: Request): Promise<Response> {
  const startedAt = Date.now();
  const refused = guardMutation(req, 'multipart');
  if (refused) return refused;
  const device = getDevice(req);
  let res: Response;
  try {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new AppError('bad_input', 400);
    }
    const name = shortText(form.get('name'));
    const avatar = form.get('avatar');
    const rawLocale = form.get('locale');
    const locale = rawLocale === null ? 'en' : shortText(rawLocale);
    // The page this one was made from: a malformed value is dropped by createPage, never an error.
    const rawRef = form.get('ref');
    const ref = typeof rawRef === 'string' ? rawRef : undefined;
    if (!avatar || typeof avatar === 'string') throw new AppError('bad_input', 400);
    if (avatar.size > UPLOAD_MAX_BYTES) throw new AppError('bad_image', 400);
    const bytes = new Uint8Array(await avatar.arrayBuffer());
    const out = await createPage({ name, avatar: bytes, device: device.id, locale, ipHash: device.ipHash, ref, startedAt });
    res = Response.json(out, { status: 201 });
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return withDevice(res, device);
}
