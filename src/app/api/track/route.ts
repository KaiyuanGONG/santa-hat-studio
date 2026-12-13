import { getDevice, withDevice } from '@/server/device';
import { AppError, toResponse } from '@/server/errors';
import { readJsonObject, shortText } from '@/server/input';
import { guardMutation } from '@/server/origin';
import { isSlug, TRACK_KINDS, trackPage, type TrackKind } from '@/server/pages';

export const dynamic = 'force-dynamic';

/** Counts one share, save, card or want on a page: JSON `{ kind, slug }` → 204 (also for a page that is gone). */
export async function POST(req: Request): Promise<Response> {
  const refused = guardMutation(req, 'json');
  if (refused) return refused;
  const device = getDevice(req);
  let res: Response;
  try {
    const b = await readJsonObject(req);
    const kind = TRACK_KINDS.find((k): k is TrackKind => k === b.kind);
    const slug = shortText(b.slug);
    if (!kind || !isSlug(slug)) throw new AppError('bad_input', 400);
    await trackPage({ kind, slug, device: device.id, ipHash: device.ipHash });
    res = new Response(null, { status: 204 });
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return withDevice(res, device);
}
