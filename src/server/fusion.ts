import sharp from 'sharp';
import { AI_TIMEOUT_MS, HAT_ROUTE_MS } from '@/shared/limits';
import { FUSION_HAT_SIZE, FUSION_MAX_BYTES } from '@/shared/fusion';
import { getAI } from './ai';
import { errorKind, FusionBlocked, isDefiniteRefusal, ProviderError, type FusionReference } from './ai/types';
import { env } from './env';
import { AppError } from './errors';
import { completed, fusionBalance } from './fusionPolicy';
import { admitAttempt, DAY_MS, generationChecks, HOUR_MS, rateLimited, refundGeneration } from './limits';
import { getRepo } from './repo';

const SIZE = 1024;
const SAFE = { animated: false, limitInputPixels: SIZE * SIZE, failOn: 'error' } as const;
// Both paths use one 1024 px low quality edit. A second input costs more
// image tokens. Ambiguous failures may still be billed.
export const FUSION_RESERVE_USD = 0.04;
export const FUSION_REFS_RESERVE_USD = 0.045;

async function cleanFrame(bytes: Uint8Array, kind: 'frame' | 'hat' | 'output') {
  const size = kind === 'hat' ? FUSION_HAT_SIZE : SIZE;
  if (!bytes.length) throw new AppError('bad_image', 400);
  try {
    const image = sharp(bytes, { ...SAFE, limitInputPixels: size * size });
    const meta = await image.metadata();
    if (meta.format !== 'png' || meta.width !== size || meta.height !== size || (meta.pages ?? 1) !== 1) {
      throw new AppError('bad_image', 422);
    }
    if (kind === 'hat' && !meta.hasAlpha) throw new AppError('bad_image', 422);
    if (meta.hasAlpha) {
      const alpha = (await image.stats()).channels.at(-1)!;
      // The isolated hat has broad transparent margins. Require both a cutout
      // and visible material, without applying the portrait's coverage rule.
      if (kind === 'hat' ? alpha.min > 0 || alpha.max < 245 : alpha.mean < 80 || (kind === 'output' && alpha.min < 245)) {
        throw new AppError('bad_image', 422);
      }
    }
    // Discard metadata, colour profiles and any non-image payload.
    return await image.toColourspace('srgb').png().toBuffer();
  } catch { throw new AppError('bad_image', 422); }
}

function editFailure(e: unknown): AppError {
  if (e instanceof FusionBlocked) {
    console.warn('fusion blocked', { stage: e.stage, categories: e.categories });
    return new AppError('blocked', 422);
  }
  const unavailable = (e instanceof ProviderError && (e.status >= 500 || [401, 403, 408, 429].includes(e.status)))
    || e instanceof TypeError || (e instanceof Error && ['AbortError', 'TimeoutError'].includes(e.name));
  console.warn('fusion failed', { error: errorKind(e) });
  return unavailable ? new AppError('fusion_unavailable', 503) : new AppError('fusion_failed', 502);
}

/** The editor filters private inputs and outputs. No extra moderation requests,
 * storage writes, automatic retries or publishing. A valid PNG costs one credit. */
export async function blendPortrait(input: {
  deviceId: string; ipHash: string; bytes: Uint8Array; reference?: FusionReference;
}, signal: AbortSignal) {
  const { deviceId, ipHash } = input;
  const { status, used } = await fusionBalance(deviceId);
  if (!status.enabled) throw new AppError('not_found', 404);
  if (!status.remaining) throw new AppError('tries_exhausted', 429);
  await admitAttempt({ rule: 'fusion_try', kind: 'fusion_try', max: 100, sinceMs: HOUR_MS, ipHash, device: deviceId });
  const ai = getAI();
  if (!ai.fuse) throw new AppError('not_found', 404);
  if (input.bytes.length + (input.reference?.hat.length ?? 0) > FUSION_MAX_BYTES) throw new AppError('bad_image', 413);
  const frame = await cleanFrame(input.bytes, 'frame');
  const reference = input.reference && { guide: input.reference.guide, hat: await cleanFrame(input.reference.hat, 'hat') };
  signal.throwIfAborted();
  const repo = getRepo();
  // Keep the 70 s crash lock, but release a failed edit so a different photo
  // can be tried immediately. Admission rejects stale attempts atomically.
  const release = { ...completed(deviceId), kind: 'fusion_release', pageId: 'fusion:' + used };
  const attempt = await repo.countEvents(release);
  const current = { ...release, name: 'busy', max: attempt + 1 };
  const pageId = attempt ? release.pageId + ':' + attempt : release.pageId;
  const costUsd = reference ? FUSION_REFS_RESERVE_USD : FUSION_RESERVE_USD;
  const refusal = await repo.admit({
    checks: [
      { name: 'spent', ...completed(deviceId), max: used + 1 },
      current,
      { name: 'busy', kind: 'gen', pageId, deviceId, sinceMs: HAT_ROUTE_MS + 10_000, max: 1 },
      ...generationChecks(deviceId, ipHash),
    ],
    budget: { sinceMs: DAY_MS, maxUsd: env.softBudgetUsd },
    event: { kind: 'gen', pageId, ipHash, deviceId, costUsd },
  });
  if (refusal === 'spent' || refusal === 'busy') throw new AppError('fusion_busy', 409);
  if (refusal) throw rateLimited('fusion_' + refusal, ipHash);
  let png: Uint8Array;
  try {
    signal.throwIfAborted();
    const raw = await ai.fuse(frame, AbortSignal.any([signal, AbortSignal.timeout(AI_TIMEOUT_MS)]), reference);
    png = await cleanFrame(raw, 'output');
    signal.throwIfAborted();
  } catch (e) {
    if (isDefiniteRefusal(e)) await refundGeneration({ device: deviceId, ipHash, pageId, costUsd });
    await repo.admit({
      checks: [current],
      event: { kind: release.kind, deviceId, pageId: release.pageId },
    }).catch(() => console.warn('fusion release failed'));
    throw editFailure(e);
  }
  const spent = await repo.admit({
    checks: [{ name: 'spent', ...completed(deviceId), max: used + 1 }, current],
    event: { kind: 'fusion_done', deviceId, ipHash, pageId },
  });
  if (spent) throw new AppError('fusion_busy', 409);
  return { png, remaining: status.remaining - 1 };
}
