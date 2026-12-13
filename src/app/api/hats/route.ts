import { SHAPES, YARNS, type Yarn } from '@/shared/hats/custom';
import { UPLOAD_MAX_BYTES } from '@/shared/limits';
import { RARITIES, type Rarity } from '@/shared/rarity';
import { isAdmin } from '@/server/admin';
import { getDevice, withDevice } from '@/server/device';
import { AppError, toResponse } from '@/server/errors';
import { makeHat, type HatSource } from '@/server/hats';
import { shortText } from '@/server/input';
import { guardMutation } from '@/server/origin';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function parseSource(form: FormData): Promise<HatSource> {
  const type = form.get('type');
  if (type === 'avatar') {
    const avatar = form.get('avatar');
    if (!avatar || typeof avatar === 'string') throw new AppError('bad_input', 400);
    if (avatar.size > UPLOAD_MAX_BYTES) throw new AppError('bad_image', 400);
    return { type, bytes: new Uint8Array(await avatar.arrayBuffer()) };
  }
  if (type === 'word') return { type, word: shortText(form.get('word')) };
  if (type === 'preset') return { type, id: shortText(form.get('preset')) };
  throw new AppError('bad_input', 400);
}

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
    const personal = form.get('personal') === '1';
    if (personal && (form.has('slug') || form.has('rarity'))) throw new AppError('bad_input', 400);
    const slug = personal ? '' : shortText(form.get('slug'));
    if (!personal && !slug) throw new AppError('bad_input', 400);
    const shape = SHAPES.find(s => s === form.get('shape'));
    const yarn = (Object.keys(YARNS) as Yarn[]).find(c => c === form.get('yarn'));
    if ((form.has('shape') && !shape) || (form.has('yarn') && !yarn) || (!personal && (shape || yarn))) {
      throw new AppError('bad_input', 400);
    }
    const source = await parseSource(form);
    // Only the operator may set the tier (`makeHat` ignores it for anyone else).
    const rawRarity = form.get('rarity');
    const rarity = RARITIES.find((r): r is Rarity => r === rawRarity);
    const id = form.get('jobId');
    if (id !== null && (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))) {
      throw new AppError('bad_input', 400);
    }
    // A cookie-less upload could never retrieve or give its hat. Do not start a paid job.
    if (id && device.setCookie) throw new AppError('cookies_required', 400);
    const out = await makeHat({ slug, source, jobId: id ?? undefined, device: device.id, ipHash: device.ipHash, admin: !personal && isAdmin(req),
      personal: personal ? { shape, yarn } : undefined, rarity }, { startedAt });
    res = Response.json(out, { status: 200 });
  } catch (e) {
    res = toResponse(e);
  }
  res.headers.set('Cache-Control', 'no-store');
  return withDevice(res, device);
}
