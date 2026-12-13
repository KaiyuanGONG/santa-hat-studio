import sharp from 'sharp';
import { AI_TIMEOUT_MS, DEVICE_HATS_PER_DAY, IP_GENERATIONS_PER_DAY, IP_GENERATIONS_PER_HOUR } from '@/shared/limits';
import { getAI, type AI } from './ai';
import { env } from './env';
import { AppError } from './errors';
import { DAY_MS, HOUR_MS } from './limits';
import { ownedPage } from './pages';
import { getRepo } from './repo';
import { getStorage } from './storage';

// Keep in sync with expandedFit in shared/portrait.ts. The source stays flush with the bottom.
const SIZE = 1024;
const PHOTO = 656;
const LEFT = (SIZE - PHOTO) / 2;
const TOP = SIZE - PHOTO;
const FEATHER = 12;
const PADDING = { top: TOP, bottom: 0, left: LEFT, right: LEFT, background: '#00000000' };
const SAFE = { animated: false, limitInputPixels: SIZE * SIZE, failOn: 'error' } as const;
// Accounting reservation, not the actual invoice. Ambiguous failures may still be billed.
const RESERVE_USD = 0.10;

export function outpaintEnabled(): boolean {
  return process.env.SANTA_ENABLE_OUTPAINT === '1' || (process.env.NODE_ENV !== 'production' && env.ai === 'mock');
}

/** Reinsert the exact resized photo. Only a narrow strip OUTSIDE its three exposed edges is blended. */
async function restorePortrait(generated: Uint8Array, photo: Buffer): Promise<Buffer> {
  const image = sharp(generated, SAFE);
  const meta = await image.metadata();
  if (meta.format !== 'png' || meta.width !== SIZE || meta.height !== SIZE) {
    throw new AppError('bad_image', 422);
  }
  // Reject empty margins but allow an encoder's near-opaque antialiasing noise.
  if (meta.hasAlpha && (await image.stats()).channels.at(-1)!.min < 250) {
    throw new AppError('bad_image', 422);
  }
  const { data, info } = await sharp(photo)
    .extend({ top: FEATHER, bottom: 0, left: FEATHER, right: FEATHER, extendWith: 'copy' })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge = Math.min(y, x, width - 1 - x);
      if (edge < FEATHER) data[(y * width + x) * channels + 3] = Math.round(255 * edge / FEATHER);
    }
  }
  return image.flatten({ background: '#fff5e3' }).composite([{ input: data, raw: { width, height, channels }, left: LEFT - FEATHER, top: TOP - FEATHER }]).png().toBuffer();
}

/** No asset write. Admit only after decoding the stored avatar, immediately before the single edit request. */
export async function expandPortrait(
  avatar: Uint8Array,
  ai: Pick<AI, 'moderator' | 'outpaint'>,
  signal: AbortSignal,
  reserve: () => Promise<void>,
): Promise<Buffer> {
  signal.throwIfAborted();
  if (!ai.outpaint) throw new Error('outpainting unavailable');
  const photo = await sharp(avatar, SAFE).resize(PHOTO, PHOTO).flatten({ background: '#fff5e3' }).ensureAlpha().png().toBuffer();
  const [canvas, mask] = await Promise.all([
    sharp(photo).extend(PADDING).png().toBuffer(),
    sharp({ create: { width: PHOTO, height: PHOTO, channels: 4, background: '#ffffff' } }).extend(PADDING).png().toBuffer(),
  ]);
  signal.throwIfAborted();
  await reserve();
  signal.throwIfAborted();
  const generated = await ai.outpaint(canvas, mask, AbortSignal.any([signal, AbortSignal.timeout(AI_TIMEOUT_MS)]));
  signal.throwIfAborted();
  const png = await restorePortrait(generated, photo);
  signal.throwIfAborted();
  const result = await ai.moderator.check({ png }, signal);
  if (!result.ok) throw new AppError('blocked', 422);
  signal.throwIfAborted();
  return png;
}

/** One successful expansion per page. A failed edit can be retried after the route's execution window. */
export async function expandOwnedPage(o: {
  slug: string; ownerToken: string; device: string; ipHash: string; signal: AbortSignal;
}): Promise<Buffer> {
  const page = await ownedPage(o.slug, o.ownerToken);
  if (page.analysis.flagged) throw new AppError('blocked', 422);
  const asset = await getStorage().get(page.avatarKey);
  if (!asset) throw new AppError('not_found', 404);
  const repo = getRepo();
  const ids = { pageId: page.id, deviceId: o.device, ipHash: o.ipHash };
  // The check is over the page's entire lifetime. Leave a day of slack between database and application clocks.
  const lifetime = Math.max(0, Date.now() - Date.parse(page.createdAt)) + DAY_MS;
  const once = { name: 'done', kind: 'outpaint_done', pageId: page.id, sinceMs: lifetime, max: 1 };
  const png = await expandPortrait(asset.bytes, getAI(), o.signal, async () => {
    const refused = await repo.admit({
      checks: [
        once,
        { name: 'busy', kind: 'outpaint', pageId: page.id, sinceMs: 75_000, max: 1 },
        { name: 'attempts', kind: 'outpaint', pageId: page.id, sinceMs: DAY_MS, max: 2 },
        { name: 'device', kind: 'outpaint', deviceId: o.device, sinceMs: DAY_MS, max: DEVICE_HATS_PER_DAY },
        { name: 'ip_hour', kind: 'outpaint', ipHash: o.ipHash, sinceMs: HOUR_MS, max: IP_GENERATIONS_PER_HOUR },
        { name: 'ip_day', kind: 'outpaint', ipHash: o.ipHash, sinceMs: DAY_MS, max: IP_GENERATIONS_PER_DAY },
      ],
      budget: { sinceMs: DAY_MS, maxUsd: env.softBudgetUsd },
      event: { kind: 'outpaint', ...ids, costUsd: RESERVE_USD },
    });
    if (refused) throw new AppError(refused === 'done' ? 'tries_exhausted' : 'rate_limited', 429);
  });
  // The owner could have deleted the page in another tab during the edit.
  if (!await repo.isLiveAvatar(page.avatarKey)) throw new AppError('not_found', 404);
  o.signal.throwIfAborted();
  if (await repo.admit({ checks: [once], event: { kind: once.kind, ...ids } })) throw new AppError('tries_exhausted', 429);
  return png;
}
