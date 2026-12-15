import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AI_TIMEOUT_MS, COST_AVATAR_HAT, COST_WORD_HAT, HAT_FINALIZE_MS, HAT_ROUTE_MS, JOB_STALE_MS } from '@/shared/limits';
import { knitIdea } from '@/shared/hats/ideas';
import { sampleArt } from '@/shared/hats/samples';
import type { HatCopy, HatSpec, PublicHat } from '@/shared/types';
import { getAI } from './ai';
import { errorKind, isDefiniteRefusal } from './ai/types';
import { AppError } from './errors';
import { makeHatCopy } from './hatCopy';
import { finishHat, hatKey } from './images';
import { refundGeneration } from './limits';
import { billingDevice, personalDevice } from './personalScope';
import { COPY, sourceWord, toPublicHat } from './public';
import { getRepo } from './repo';
import type { HatRow, JobRow } from './repo/types';
import { getStorage } from './storage';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What one generation of this hat is expected to cost (reserved when the job is admitted). */
export const generationCost = (source: HatRow['source']): number => (source === 'avatar' ? COST_AVATAR_HAT : COST_WORD_HAT);

type JobContext = { ipHash: string; pageId: string; deadline?: number };
// Keep the rendered design with its pixels. The giver and rarity belong to each separate hat row.
type Result = { spec: HatSpec; imageKey: string; image: NonNullable<HatRow['image']>; provider: string };
type Work = { provider: string | null; billable: boolean };

// Coalesce only active work in this process. Each job still owns its row, image reference and reservation.
// Concurrent work on other instances is bounded separately by the shared admission ledger.
const renders = new Map<string, Promise<Result>>();
const running = new Map<string, Promise<void>>();

async function render(hat: HatRow, jobId: string, deadline: number, work: Work): Promise<Result> {
  const repo = getRepo();
  const storage = getStorage();
  if (!hat.sourceHash.startsWith(COPY)) {
    // A different invocation may have completed while this job was queued.
    const [existing] = await repo.findReadyHats(hat.sourceHash, undefined, 1);
    if (existing?.image && existing.imageKey) return { spec: existing.spec, imageKey: existing.imageKey, image: existing.image, provider: 'cache' };
  }

  const input = hat.source === 'avatar' ? await storage.get(`tmp/${hat.id}.png`) : null;
  if (hat.source === 'avatar' && !input) throw new Error('avatar input missing');
  const { shape, body, brim, accent, pattern, topper } = hat.spec;
  // Only an explicit colour selection pins the main yarn. Auto designs
  // may still borrow the palette of the word or inspiration photo.
  const fixedYarn = /^(?:copy:)?knit:[a-z]+:(?!auto:)[a-z]+:/.test(hat.sourceHash);
  const design = { shape, body, brim, accent, pattern, topper, fixedYarn };
  const word = hat.source === 'word' ? sourceWord(hat.sourceHash) : undefined;
  const idea = word && !fixedYarn ? knitIdea(word) : undefined;
  const sample = idea && idea.shape === shape && idea.id === hat.spec.id ? sampleArt(idea.id) : undefined;
  if (sample) {
    // The sample shown to the wearer is the finished art. Keep the existing
    // moderation, placement, optional card text and per-device roll. No image
    // provider is called, so settle() releases the unused image reservation.
    const raw = await readFile(join(process.cwd(), 'public', 'knits', sample + '.webp'));
    const made = await finishHat(raw, shape);
    const imageKey = hatKey(made.webp);
    await storage.put(imageKey, made.webp, 'image/webp');
    const copy = await makeHatCopy(hat, deadline);
    return { imageKey, image: made.image, provider: 'cache', spec: copy ? { ...hat.spec, card: copy } : hat.spec };
  }
  let card: Promise<HatCopy | undefined> | undefined;
  let attempts = 0;
  let lastError: unknown = new Error('no maker');
  for (const maker of getAI().makers) {
    work.provider = maker.name;
    await repo.updateJob(jobId, { status: 'running', attempts: ++attempts });
    const remaining = Math.min(AI_TIMEOUT_MS, deadline - Date.now());
    if (remaining <= 0) throw new DOMException('deadline', 'TimeoutError');
    const signal = AbortSignal.timeout(remaining);
    card ??= makeHatCopy(hat, deadline);
    let made: Awaited<ReturnType<typeof finishHat>>;
    try {
      const raw = input
        ? await maker.fromAvatar(input.bytes, signal, design)
        : await maker.fromWord(word ?? '', signal, design);
      work.billable = true;
      made = await finishHat(raw, shape);
    } catch (e) {
      if (!isDefiniteRefusal(e)) work.billable = true;
      lastError = e;
      continue;
    }
    // A storage failure after a valid image must never trigger another generation.
    const imageKey = hatKey(made.webp);
    await storage.put(imageKey, made.webp, 'image/webp');
    const copy = await card;
    return { imageKey, image: made.image, provider: maker.name, spec: copy ? { ...hat.spec, card: copy } : hat.spec };
  }
  throw lastError;
}

async function settle(jobId: string, ctx?: JobContext): Promise<void> {
  const repo = getRepo();
  const job = await repo.getJob(jobId);
  if (!job || job.status !== 'queued') return;
  const hat = await repo.getHat(job.hatId);
  if (!hat || hat.status !== 'pending') return;
  const deadline = ctx?.deadline ?? Date.parse(job.createdAt) + HAT_ROUTE_MS - HAT_FINALIZE_MS;
  const costUsd = generationCost(hat.source);
  const work: Work = { provider: null, billable: false };
  const shared = renders.get(hat.sourceHash);
  const result = shared ?? render(hat, job.id, deadline, work);
  if (!shared) renders.set(hat.sourceHash, result);

  try {
    let made: Result;
    try {
      made = await result;
      await repo.updateHat(hat.id, {
        kind: 'ai', status: 'ready', imageKey: made.imageKey, image: made.image, spec: made.spec,
      });
    } catch (e) {
      const error = errorKind(e);
      console.warn('hat job failed', { job: job.id, hat: hat.id, provider: work.provider, error });
      // An update may have committed even if its response was lost. Never demote a ready hat.
      const current = await repo.getHat(hat.id);
      if (current?.status === 'ready') {
        await repo.updateJob(job.id, { status: 'done' });
        return;
      }
      if (current?.status === 'pending') await repo.updateHat(hat.id, { status: 'failed', rarity: 'N' });
      await repo.updateJob(job.id, { status: 'failed', error: String(error) });
      return;
    }
    await repo.updateJob(job.id, { status: 'done', provider: shared ? 'cache' : made.provider, costUsd: work.billable ? costUsd : 0 });
  } finally {
    if (!shared) renders.delete(hat.sourceHash);
    await Promise.all([
      hat.source === 'avatar' && deleteModelInput(hat.id),
      !work.billable && refundGeneration({ device: billingDevice(hat.deviceId), ipHash: ctx?.ipHash ?? 'unknown', pageId: ctx?.pageId ?? 'unknown', costUsd }),
    ]);
  }
}

/** A repeated callback shares the first run, including its single refund and cleanup. */
export function runHatJob(jobId: string, ctx?: JobContext): Promise<void> {
  const active = running.get(jobId);
  if (active) return active;
  const task = settle(jobId, ctx)
    .catch((e: unknown) => console.error('hat job interrupted', { job: jobId, error: errorKind(e) }))
    .finally(() => running.delete(jobId));
  running.set(jobId, task);
  return task;
}

/** Best-effort: the friend's picture is not kept once the hat job is over. */
export async function deleteModelInput(hatId: string): Promise<void> {
  try {
    await getStorage().delete(`tmp/${hatId}.png`);
  } catch (e) {
    console.warn('tmp delete failed', { hat: hatId, error: errorKind(e) });
  }
}

/**
 * A hat still pending JOB_STALE_MS after it was made: its job was killed (no job outlives its route's 60 s), and nobody
 * else will finish it.
 */
export const isStalePending = (hat: HatRow, now: number = Date.now()): boolean =>
  hat.status === 'pending' && now - Date.parse(hat.createdAt) > JOB_STALE_MS;

/**
 * A hat whose job was killed ends like any failed hat: the kit hat at tier N, and the friend's picture for the image
 * model deleted (the job's own cleanup never ran).
 */
export async function failStaleHat(hat: HatRow): Promise<HatRow> {
  await getRepo().updateHat(hat.id, { status: 'failed', rarity: 'N' });
  if (hat.source === 'avatar') await deleteModelInput(hat.id);
  return { ...hat, status: 'failed', rarity: 'N' };
}

export async function readJob(jobId: string, device: string): Promise<{ status: JobRow['status']; hat: PublicHat }> {
  if (!UUID.test(jobId)) throw new AppError('not_found', 404);
  const repo = getRepo();
  const job = await repo.getJob(jobId);
  const hat = job ? await repo.getHat(job.hatId) : null;
  if (!job || !hat || (hat.deviceId !== device && hat.deviceId !== personalDevice(device))) throw new AppError('not_found', 404);

  const stale = (job.status === 'queued' || job.status === 'running') && Date.now() - Date.parse(job.createdAt) > JOB_STALE_MS;
  // The function may have died between committing the image and running its finally block.
  if (stale && hat.status !== 'pending' && hat.source === 'avatar') await deleteModelInput(hat.id);
  if (stale && hat.status === 'ready' && hat.kind === 'ai') {
    await repo.updateJob(job.id, { status: 'done' });
    return { status: 'done', hat: toPublicHat(hat) };
  }
  if (stale) {
    // Settle the hat first so a transient failure leaves the job eligible for the next poll.
    const settled = hat.status === 'pending' ? await failStaleHat(hat) : hat;
    await repo.updateJob(job.id, { status: 'failed', error: 'stale' });
    return { status: 'failed', hat: toPublicHat(settled) };
  }
  return { status: job.status, hat: toPublicHat(hat) };
}
