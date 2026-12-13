import sharp from 'sharp';
import { AI_TIMEOUT_MS, HAT_ROUTE_MS } from '@/shared/limits';
import { FUSION_MAX_BYTES } from '@/shared/fusion';
import { getAI } from './ai';
import { isDefiniteRefusal } from './ai/types';
import { env } from './env';
import { AppError } from './errors';
import { completed, fusionBalance } from './fusionPolicy';
import { admitAttempt, DAY_MS, generationChecks, HOUR_MS, rateLimited, refundGeneration } from './limits';
import { getRepo } from './repo';

const SIZE = 1024;
const SAFE = { animated: false, limitInputPixels: SIZE * SIZE, failOn: 'error' } as const;
// One 1024 px low quality image edit with one input. Conservative reservation,
// shared with hat jobs and analysis. Ambiguous failures may still be billed.
export const FUSION_RESERVE_USD = 0.04;

async function cleanFrame(bytes: Uint8Array, output = false) {
  if (!bytes.length || (!output && bytes.length > FUSION_MAX_BYTES)) throw new AppError('bad_image', 400);
  try {
    const image = sharp(bytes, SAFE);
    const meta = await image.metadata();
    if (meta.format !== 'png' || meta.width !== SIZE || meta.height !== SIZE || (meta.pages ?? 1) !== 1) {
      throw new AppError('bad_image', 422);
    }
    if (meta.hasAlpha) {
      const alpha = (await image.stats()).channels.at(-1)!;
      if (alpha.mean < 80 || (output && alpha.min < 245)) throw new AppError('bad_image', 422);
    }
    // Discard metadata, colour profiles and any non-image payload.
    return await image.toColourspace('srgb').png().toBuffer();
  } catch { throw new AppError('bad_image', 422); }
}

/** Consume a user credit only for a valid, moderated result. No storage write
 * or repeat image call. Attempts still count against shared anti-abuse limits. */
export async function blendPortrait(input: { deviceId: string; ipHash: string; bytes: Uint8Array }, signal: AbortSignal) {
  const { deviceId, ipHash } = input;
  const { status, used } = await fusionBalance(deviceId);
  if (!status.enabled) throw new AppError('not_found', 404);
  if (!status.remaining) throw new AppError('tries_exhausted', 429);
  await admitAttempt({ rule: 'fusion_try', kind: 'fusion_try', max: 100, sinceMs: HOUR_MS, ipHash, device: deviceId });
  const ai = getAI();
  if (!ai.fuse) throw new AppError('not_found', 404);
  const frame = await cleanFrame(input.bytes);
  const moderate = async (pic: Uint8Array) => {
    signal.throwIfAborted();
    const png = await sharp(pic, SAFE).resize(512, 512).png().toBuffer();
    if (!(await ai.moderator.check({ png }, signal)).ok) throw new AppError('blocked', 422);
  };
  await moderate(frame);
  signal.throwIfAborted();
  const repo = getRepo();
  // One short lock per credit. A stale balance fails the first check. A parallel
  // request for this credit fails the second. A new credit can be used immediately.
  const pageId = 'fusion:' + used;
  const costUsd = FUSION_RESERVE_USD;
  const refusal = await repo.admit({
    checks: [
      { name: 'spent', ...completed(deviceId), max: used + 1 },
      { name: 'busy', kind: 'gen', pageId, deviceId, sinceMs: HAT_ROUTE_MS + 10_000, max: 1 },
      ...generationChecks(deviceId, ipHash),
    ],
    budget: { sinceMs: DAY_MS, maxUsd: env.softBudgetUsd },
    event: { kind: 'gen', pageId, ipHash, deviceId, costUsd },
  });
  if (refusal === 'spent' || refusal === 'busy') throw new AppError('fusion_busy', 409);
  if (refusal) throw rateLimited('fusion_' + refusal, ipHash);
  let raw: Uint8Array;
  try {
    signal.throwIfAborted();
    raw = await ai.fuse(frame, AbortSignal.any([signal, AbortSignal.timeout(AI_TIMEOUT_MS)]));
  } catch (e) {
    if (isDefiniteRefusal(e)) await refundGeneration({ device: deviceId, ipHash, pageId, costUsd });
    throw e;
  }
  const png = await cleanFrame(raw, true);
  await moderate(png);
  signal.throwIfAborted();
  const spent = await repo.admit({
    checks: [{ name: 'spent', ...completed(deviceId), max: used + 1 }],
    event: { kind: 'fusion_done', deviceId, ipHash, pageId },
  });
  if (spent) throw new AppError('fusion_busy', 409);
  return { png, remaining: status.remaining - 1 };
}
