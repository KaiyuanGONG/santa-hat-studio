import { after } from 'next/server';
import { customDesign, type CustomDesign } from '@/shared/hats/custom';
import { PERSONAL_SCOPE, personalDevice } from './personalScope';
import { PRESETS } from '@/shared/hats/kit';
import { hatFromTraits } from '@/shared/hats/fromTraits';
import { hatFromWord } from '@/shared/hats/fromWord';
import { knitIdea } from '@/shared/hats/ideas';
import { AI_CHECK_TIMEOUT_MS, HAT_FINALIZE_MS, HAT_ROUTE_MS, PAGE_MAX_GIFTS, TRIES_PER_PAGE, UPLOAD_MAX_BYTES, WORD_MAX } from '@/shared/limits';
import { paletteFromPixels } from '@/shared/palette';
import { cleanText, graphemes, normalizeWord } from '@/shared/text';
import type { Rarity } from '@/shared/rarity';
import type { HatSpec, MakeHatResult } from '@/shared/types';
import { getAI } from './ai';
import { errorKind } from './ai/types';
import { AppError } from './errors';
import { normalizeAvatar } from './images';
import { deleteModelInput, generationCost, runHatJob } from './jobs';
import { admitGeneration, assertCanTry, refundGeneration, triesUsed } from './limits';
import { analyzeOrNeutral, findPage } from './pages';
import { COPY, toPublicHat } from './public';
import { rollRarity } from './rarity';
import { getRepo } from './repo';
import type { HatRow } from './repo/types';
import { getStorage } from './storage';

export type HatSource =
  | { type: 'avatar'; bytes: Uint8Array }
  | { type: 'word'; word: string }
  | { type: 'preset'; id: string };

type Schedule = (run: () => Promise<void>) => void;

/** After the response, keep the function alive for the job (Next's `after`; it only works inside a request). */
const defaultSchedule: Schedule = (run) => after(run);

const isPreset = (id: string): id is keyof typeof PRESETS => Object.prototype.hasOwnProperty.call(PRESETS, id);

/**
 * Makes a hat for a friend to give on a page. Order: page → not the page's owner → cheap validation → the device has
 * not given here yet → the try is admitted (a ready-made hat: per-network cap only; a word or picture: also one of the
 * device's TRIES_PER_PAGE) → roll a tier for this device and source → reuse the ready image when one exists
 * (no moderation, analysis or generation) → otherwise moderation and analysis, then admit the generation.
 * `admin` (the operator) skips the owner, one-gift and per-device try rules and may set `rarity` for an AI hat.
 */
export async function makeHat(
  o: { slug: string; source: HatSource; device: string; ipHash: string; admin?: boolean; jobId?: string; rarity?: Rarity; personal?: CustomDesign },
  deps: { schedule?: Schedule; startedAt?: number } = {},
): Promise<MakeHatResult> {
  const deadline = (deps.startedAt ?? Date.now()) + HAT_ROUTE_MS - HAT_FINALIZE_MS;
  const repo = getRepo();
  const { personal } = o;
  if (personal && (o.slug || o.rarity || !o.jobId || o.source.type === 'preset')) throw new AppError('bad_input', 400);
  const page = personal ? { id: PERSONAL_SCOPE, deviceId: '' } : await findPage(o.slug);
  const ownerId = personal ? personalDevice(o.device) : o.device;
  if (!page) throw new AppError('not_found', 404);
  const admin = !personal && o.admin === true;
  if (!admin && o.device === page.deviceId) throw new AppError('forbidden', 403);

  // Cheap validation first: a bad request must not burn a try. Anything that costs CPU or money (decoding the
  // picture, moderation, analysis) comes after the try is taken.
  const src = o.source;
  let word = '';
  if (src.type === 'word') {
    word = normalizeWord(src.word);
    if (!word || graphemes(word, WORD_MAX + 1).length > WORD_MAX) throw new AppError('bad_input', 400);
  } else if (src.type === 'preset') {
    if (!isPreset(src.id)) throw new AppError('bad_input', 400);
  } else if (src.bytes.length === 0 || src.bytes.length > UPLOAD_MAX_BYTES) {
    throw new AppError('bad_image', 400);
  }

  if (!personal && !admin && (await repo.findGiftByDevice(page.id, o.device))) throw new AppError('already_gave', 409);
  // The actual gift insert checks again under the page lock. A page already full should cost no try or model call.
  if (!personal && (await repo.countVisibleGifts(page.id)) >= PAGE_MAX_GIFTS) throw new AppError('page_full', 409);

  if (src.type === 'preset' && isPreset(src.id)) {
    const { triesLeft } = await assertCanTry({ device: o.device, ipHash: o.ipHash, pageId: page.id, ai: false });
    const hat = await repo.createHat({ kind: 'kit', source: 'preset', sourceHash: 'preset:' + src.id, deviceId: ownerId, spec: PRESETS[src.id], imageKey: null, image: null, status: 'ready', rarity: 'N' });
    return { hat: toPublicHat(hat), jobId: null, triesLeft };
  }

  // A retried upload with an existing receipt must not spend another try or schedule another render.
  // The job ID is not a credential. Only the original signed device can use the result.
  if (o.jobId) {
    const prior = await repo.getJob(o.jobId);
    if (prior) {
      const priorHat = await repo.getHat(prior.hatId);
      if (!priorHat || priorHat.deviceId !== ownerId) throw new AppError('not_found', 404);
      const left = Math.max(0, TRIES_PER_PAGE - await triesUsed(o.device, page.id));
      return { hat: toPublicHat(priorHat), jobId: prior.id, triesLeft: left };
    }
  }
  const { triesLeft } = await assertCanTry({ device: o.device, ipHash: o.ipHash, pageId: page.id, admin });
  const done = (hat: HatRow): MakeHatResult => ({ hat: toPublicHat(hat), jobId: null, triesLeft });

  const forced = admin ? o.rarity : undefined;
  const source: 'avatar' | 'word' = src.type === 'word' ? 'word' : 'avatar';
  let avatar: Awaited<ReturnType<typeof normalizeAvatar>> | null = null;
  let sourceHash: string;
  if (src.type === 'word') {
    sourceHash = 'word:' + word;
  } else {
    if (src.type !== 'avatar') throw new AppError('bad_input', 400);
    avatar = await normalizeAvatar(src.bytes);
    sourceHash = avatar.hash;
  }

  // The artwork and its card copy are shared. Each new hat has the giver's own tier even on a hit against a legacy original.
  const rarity = forced ?? rollRarity(source, sourceHash, o.device);
  // Old shared originals used hash-picked colours. Only rotate the curated artwork,
  // keeping the exact word, the wearer's tier and all existing hats intact.
  if (source === 'word' && knitIdea(word)) sourceHash = 'word-v2:' + word;
  if (personal?.shape || personal?.yarn) {
    // Style variants change the shared artwork, never the device's rarity roll.
    sourceHash = 'knit:' + (personal.shape ?? 'auto') + ':' + (personal.yarn ?? 'auto') + ':' + sourceHash;
  }
  const [original] = await repo.findReadyHats(sourceHash, undefined, 1);
  if (original) {
    const copy = await repo.createHat({ kind: 'ai', source, sourceHash: COPY + sourceHash, deviceId: ownerId, spec: original.spec, imageKey: original.imageKey, image: original.image, status: 'ready', rarity });
    return done(copy);
  }

  const { moderator } = getAI();
  const checkDeadline = Math.min(deadline, Date.now() + 2 * AI_CHECK_TIMEOUT_MS);
  const remaining = checkDeadline - Date.now();
  if (remaining <= 0) throw new AppError('moderation_unavailable', 503);
  const signal = AbortSignal.timeout(remaining);
  let spec: HatSpec;
  if (src.type === 'word') {
    // Moderate the cleaned text with its original case (the lowercased key is only for lookup).
    if (!(await moderator.check({ text: cleanText(src.word, Number.MAX_SAFE_INTEGER) }, signal)).ok) throw new AppError('blocked', 422);
    spec = hatFromWord(word);
  } else if (avatar) {
    const img = avatar;
    const [mod, analysis] = await Promise.all([
      moderator.check({ png: img.png512 }, signal),
      analyzeOrNeutral(img.png512, { device: o.device, ipHash: o.ipHash, pageId: page.id }, checkDeadline),
    ]);
    if (!mod.ok || analysis.flagged) throw new AppError('blocked', 422);
    spec = hatFromTraits(analysis.traits, paletteFromPixels(img.rgba40), parseInt(img.hash.slice(0, 8), 16) % 1000);
  } else {
    throw new AppError('bad_input', 400);
  }

  if (personal) spec = customDesign(spec, personal);

  // Keep operator overrides out of the shared cache even if they happen to match the operator's own roll.
  const storedHash = forced === undefined ? sourceHash : COPY + sourceHash;

  // One atomic admission: the caps, the budget and the reservation together. A refusal (or a failed admission:
  // no record, no job) still gives the kit hat, tier N, with no error.
  let funded = false;
  const reservation = { device: o.device, ipHash: o.ipHash, pageId: page.id, costUsd: generationCost(source) };
  try {
    funded = Date.now() < deadline && await admitGeneration(reservation);
  } catch (e) {
    console.error('generation admission failed', { error: errorKind(e) });
  }
  let hat: HatRow;
  try {
    hat = await repo.createHat({ kind: 'kit', source, sourceHash: storedHash, deviceId: ownerId, spec, imageKey: null, image: null, status: funded ? 'pending' : 'failed', rarity: funded ? rarity : 'N' });
  } catch (e) {
    if (funded) await refundGeneration(reservation);
    throw e;
  }
  if (!funded) return done(hat);

  let jobId: string | null = null;
  try {
    if (avatar) await getStorage().put(`tmp/${hat.id}.png`, avatar.png512, 'image/png');
    const job = await repo.createJob(hat.id, o.jobId);
    jobId = job.id;
    (deps.schedule ?? defaultSchedule)(() => runHatJob(job.id, { ipHash: o.ipHash, pageId: page.id, deadline }));
  } catch (e) {
    console.warn('hat job not started', { hat: hat.id, error: errorKind(e) });
    await refundGeneration(reservation);
    if (avatar) await deleteModelInput(hat.id);
    const log = (err: unknown) => console.error('hat fallback failed', { error: errorKind(err) });
    await repo.updateHat(hat.id, { status: 'failed', rarity: 'N' }).catch(log);
    if (jobId) await repo.updateJob(jobId, { status: 'failed', error: 'schedule' }).catch(log);
    return done({ ...hat, status: 'failed', rarity: 'N' });
  }
  return { hat: toPublicHat(hat), jobId, triesLeft };
}
