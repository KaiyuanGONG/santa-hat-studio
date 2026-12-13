import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { AI_CHECK_TIMEOUT_MS, IP_PAGES_PER_HOUR, IP_TRACK_PER_HOUR, MAX_WORN, NAME_MAX, TRIES_PER_PAGE } from '@/shared/limits';
import { paletteFromPixels } from '@/shared/palette';
import { anchorFromAnalysis } from '@/shared/placement';
import { cleanText } from '@/shared/text';
import { PRESETS } from '@/shared/hats/kit';
import { pageScore } from '@/shared/score';
import type { Analysis, PageDisplay, PublicGift, PublicPage } from '@/shared/types';
import { getAI } from './ai';
import { errorKind as errorName } from './ai/types';
import { AppError } from './errors';
import { avatarKey, normalizeAvatar } from './images';
import { failStaleHat, isStalePending } from './jobs';
import { admitAnalysis, admitAttempt, HOUR_MS, rateLimited } from './limits';
import { toPublicGift, toPublicPage } from './public';
import { getRepo } from './repo';
import { allVisible, displaySchema } from './repo/display';
import { DuplicateError, type GiftRow, type HatRow, type PageRow } from './repo/types';
import { getStorage } from './storage';
import { viewerFor } from './viewer';

import { isSlug, SLUG_CHARS, SLUG_LENGTH } from '@/shared/slug';
export { isSlug };

const LOCALE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const NEUTRAL: Analysis = { v: 1, subject: 'other', hasHead: false, eyeLineY: 0, headLeftX: 0, headRightX: 0, tiltDeg: 0, traits: '', flagged: false, flagReason: '' };

export function newSlug(): string {
  let s = '';
  for (let i = 0; i < SLUG_LENGTH; i++) s += SLUG_CHARS[randomInt(SLUG_CHARS.length)];
  return s;
}

/** The live page for a slug. Anything not shaped like a slug is null without a database query. */
export async function findPage(slug: string): Promise<PageRow | null> {
  return isSlug(slug) ? getRepo().getPageBySlug(slug) : null;
}

const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

/**
 * Analysis never blocks the caller: one retry, then a neutral analysis (the hat hangs on the corner). Every call that
 * goes to the provider is admitted against the day's soft budget first and recorded as spend (an attempt may be billed
 * even when it fails); once the budget is spent (or the admission itself fails) no call is made and the neutral
 * analysis is used, so page creation and hat making never fail because of it.
 */
export async function analyzeOrNeutral(png512: Uint8Array, who: { device: string; ipHash?: string; pageId?: string }, deadlineMs = Date.now() + 2 * AI_CHECK_TIMEOUT_MS): Promise<Analysis> {
  const { analyzer } = getAI();
  let error: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (Date.now() >= deadlineMs) break;
    let admitted = false;
    try {
      admitted = await admitAnalysis(who);
    } catch (e) {
      console.warn('analysis admission failed', { error: errorName(e) });
    }
    if (!admitted) return { ...NEUTRAL };
    try {
      const remaining = deadlineMs - Date.now();
      if (remaining <= 0) break;
      return await analyzer.analyze(png512, AbortSignal.timeout(Math.min(AI_CHECK_TIMEOUT_MS, remaining)));
    } catch (e) {
      error = e;   // retry once, then fall through
    }
  }
  console.warn('analysis fell back to neutral', { error: errorName(error) });
  return { ...NEUTRAL };
}

/**
 * The page's visible gifts, oldest first, each with its hat (hats read in one query; a gift whose hat is gone is
 * skipped). A hat given while pending whose job was then killed is settled here as the tier-N kit hat (written
 * best-effort; shown so either way).
 */
async function giftsWithHats(pageId: string): Promise<{ gift: GiftRow; hat: HatRow }[]> {
  const repo = getRepo();
  const rows = await repo.listGifts(pageId);
  const hats = new Map((await repo.getHatsByIds([...new Set(rows.map((g) => g.hatId))])).map((h) => [h.id, h]));
  for (const [id, hat] of hats) {
    if (!isStalePending(hat)) continue;
    const failed: HatRow = { ...hat, status: 'failed', rarity: 'N' };
    hats.set(id, await failStaleHat(hat).catch((e: unknown) => { console.warn('stale hat not settled', { hat: id, error: errorName(e) }); return failed; }));
  }
  return rows.flatMap((gift) => {
    const hat = hats.get(gift.hatId);
    return hat ? [{ gift, hat }] : [];
  });
}

const scoreOf = (gifts: { gift: GiftRow; hat: HatRow }[]): number => pageScore(gifts.map(({ gift, hat }) => ({ self: gift.self, hat })));

const PERCENTILE_TTL_MS = 60_000;
const PERCENTILE_CACHE_MAX = 500;
const percentiles = new Map<number, { value: number | null; at: number }>();

/** Tests: forget the cached percentiles. */
export function resetPercentileCache(): void {
  percentiles.clear();
}

/** The share of scored pages below this score, cached per score value for a minute; null for no score or on failure. */
async function percentileOf(score: number): Promise<number | null> {
  if (score <= 0) return null;
  const now = Date.now();
  const hit = percentiles.get(score);
  if (hit && now - hit.at < PERCENTILE_TTL_MS) return hit.value;
  try {
    const value = await getRepo().percentile(score);
    if (percentiles.size >= PERCENTILE_CACHE_MAX) percentiles.clear();
    percentiles.set(score, { value, at: now });
    return value;
  } catch (e) {
    console.warn('percentile failed', { error: errorName(e) });
    return null;
  }
}

/** The owner's own first hat: a classic red Santa hat, given as a `self` gift (never a friend, never scored). */
async function addOwnHat(page: PageRow): Promise<PublicGift | null> {
  try {
    const repo = getRepo();
    const hat = await repo.createHat({ kind: 'kit', source: 'preset', sourceHash: 'preset:classic', deviceId: page.deviceId, spec: PRESETS.classic, imageKey: null, image: null, status: 'ready', rarity: 'N' });
    const gift = await repo.createGift({ pageId: page.id, hatId: hat.id, giverName: '', message: '', deviceId: page.deviceId, self: true });
    return toPublicGift(gift, hat);
  } catch (e) {
    console.warn('own hat failed', { error: errorName(e) });
    return null;
  }
}

export async function createPage(o: {
  name: string;
  avatar: Uint8Array;
  device: string;
  locale: string;
  ipHash?: string;
  /** The page this one was made from (`?from=`); kept only when it has the shape of a slug. */
  ref?: string;
  startedAt?: number;
}): Promise<{ page: PublicPage; ownerToken: string }> {
  const repo = getRepo();
  const deadlineMs = (o.startedAt ?? Date.now()) + 2 * AI_CHECK_TIMEOUT_MS;
  // Every attempt counts toward the IP cap: admitted and written in one step before any image or AI work.
  if (o.ipHash) await admitAttempt({ rule: 'ip_pages', kind: 'page_try', max: IP_PAGES_PER_HOUR, sinceMs: HOUR_MS, ipHash: o.ipHash, device: o.device });
  else await repo.addEvent({ kind: 'page_try', deviceId: o.device });
  const name = cleanText(o.name, NAME_MAX);
  if (!name) throw new AppError('bad_input', 400);
  const img = await normalizeAvatar(o.avatar);

  const { moderator } = getAI();
  if (deadlineMs <= Date.now()) throw new AppError('moderation_unavailable', 503);
  const [mod, analysis] = await Promise.all([
    moderator.check({ text: name, png: img.png512 }, AbortSignal.timeout(Math.max(0, deadlineMs - Date.now()))),
    analyzeOrNeutral(img.png512, { device: o.device, ipHash: o.ipHash }, deadlineMs),
  ]);
  if (!mod.ok || analysis.flagged) throw new AppError('blocked', 422);

  const palette = paletteFromPixels(img.rgba40);
  const anchor = anchorFromAnalysis(analysis);

  const ownerToken = randomBytes(32).toString('base64url');
  const row = {
    ownerTokenHash: hashToken(ownerToken),
    deviceId: o.device,
    name,
    analysis,
    palette,
    anchor,
    locale: LOCALE.test(o.locale) ? o.locale : 'en',
    ref: o.ref && isSlug(o.ref) ? o.ref : null,
  };
  // The avatar is stored under a per-page key, so it is written once the slug is settled.
  const store = async (slug: string) => {
    const key = avatarKey(img.hash, slug);
    await getStorage().put(key, img.webp, 'image/webp');
    return key;
  };
  async function insert() {
    const slug = newSlug();
    const key = await store(slug);
    try {
      return await repo.createPage({ ...row, slug, avatarKey: key });
    } catch (error) {
      // A lost response can conceal a committed write. Defer ambiguous cases to maintenance.
      try {
        if ((await repo.isLiveAvatar(key)) === false) await getStorage().delete(key);
      } catch (cause) {
        console.warn('orphan avatar cleanup deferred', { error: errorName(cause) });
      }
      throw error;
    }
  }
  const page = await insert().catch((error: unknown) => {
    if (error instanceof DuplicateError) return insert();
    throw error;
  });
  try {
    await repo.addEvent({ kind: 'page', deviceId: o.device, ipHash: o.ipHash, pageId: page.id });
  } catch (e) {
    console.warn('page event failed', { page: page.slug, error: errorName(e) });
  }
  const own = await addOwnHat(page);
  const viewer = { gave: null, triesLeft: TRIES_PER_PAGE, admin: false };
  return { page: toPublicPage(page, own ? [own] : [], 0, { percentile: null, viewer }), ownerToken };
}

/**
 * The public page for a slug, with what `who` may do on it (no `who`: a visitor without a device cookie).
 * The score is computed from the visible gifts (and written back when the stored one differs); the percentile is
 * cached per score value.
 */
export async function getPublicPage(slug: string, who?: { device: string | null; admin: boolean }): Promise<PublicPage | null> {
  const repo = getRepo();
  const page = await findPage(slug);
  if (!page) return null;
  const [joined, viewer] = await Promise.all([
    giftsWithHats(page.id),
    viewerFor(page, who?.device ?? null, who?.admin ?? false),
  ]);
  // The score shown is the one these gifts make; a stored score that drifted (racing writers, a hat that later failed
  // and became N) is repaired here.
  const score = scoreOf(joined);
  if (score !== page.score) {
    try {
      await repo.refreshPageScore(page.id);
    } catch (e) {
      console.warn('score update failed', { page: page.id, error: errorName(e) });
    }
  }
  const percentile = await percentileOf(score);
  const gifts = joined.map(({ gift, hat }) => toPublicGift(gift, hat));
  const count = gifts.filter(gift => !gift.self).length;
  return toPublicPage({ ...page, score }, gifts, count, { percentile, viewer });
}

/** The page, when `ownerToken` is its owner token: not_found for an unknown page, forbidden for a wrong token. */
export async function ownedPage(slug: string, ownerToken: string): Promise<PageRow> {
  const page = await findPage(slug);
  if (!page) throw new AppError('not_found', 404);
  const given = Buffer.from(hashToken(ownerToken));
  const stored = Buffer.from(page.ownerTokenHash);
  if (given.length !== stored.length || !timingSafeEqual(given, stored)) throw new AppError('forbidden', 403);
  return page;
}

/**
 * The owner deletes their page, in this order: (1) the page row is marked deleted and blanked (name, analysis, display, worn
 * list, score, ref); this must succeed, and from then on the page is gone for everyone: no gift can land on it
 * (create_gift checks the page is live under its lock, 0006) and `/img` no longer serves its avatar (it serves an
 * avatar only while a live page has it); (2) every gift row of the page goes (the giver names and messages with them;
 * reports on those gifts cascade); a gift being inserted when the row was marked waits on it and is then refused, so
 * none survives; (3) the avatar file goes from storage. Steps 2 and 3 are best-effort and logged (the operations
 * guide has the SQL that catches up on a failure). Hat rows stay: they belong to the givers, and a hat may be the
 * original that copies elsewhere point to, so their pictures stay too.
 */
export async function deletePage(slug: string, ownerToken: string): Promise<void> {
  const page = await ownedPage(slug, ownerToken);
  const repo = getRepo();
  await repo.erasePage(page.id, NEUTRAL);
  try {
    await repo.deletePageGifts(page.id);
  } catch (e) {
    console.warn('gift delete failed', { page: page.slug, error: errorName(e) });
  }
  try {
    if ((await repo.isLiveAvatar(page.avatarKey)) === false) await getStorage().delete(page.avatarKey);
  } catch (e) {
    console.warn('avatar delete failed', { page: page.slug, error: errorName(e) });
  }
}

/**
 * The owner chooses which hats the page wears, bottom to top: at most MAX_WORN ids (after duplicates are removed, first
 * occurrence kept), each a visible gift of this page (the owner's own `self` hat included). An empty list means "wear
 * nothing" and is stored as such (null is the default, the newest hats). The token is checked before the ids.
 */
export async function setWorn(slug: string, ownerToken: string, worn: string[]): Promise<string[]> {
  const page = await ownedPage(slug, ownerToken);
  const ids = [...new Set(worn)];
  if (ids.length > MAX_WORN) throw new AppError('bad_input', 400);
  const visible = new Set((await giftsWithHats(page.id)).map(({ gift }) => gift.id));
  if (!ids.every((id) => visible.has(id))) throw new AppError('bad_input', 400);
  const current = { worn: page.worn, visible: [...visible] };
  if (!(await getRepo().setWorn(page.id, ids, current))) throw new AppError('bad_input', 409);
  return ids;
}

/** Publish a portrait choice independently of the legacy stack, including an explicit "no hat". */
export async function setDisplay(slug: string, ownerToken: string, raw: unknown): Promise<PageDisplay> {
  const page = await ownedPage(slug, ownerToken);
  const parsed = displaySchema.safeParse(raw);
  if (!parsed.success) throw new AppError('bad_input', 400);
  const display = parsed.data;
  const visible = new Set((await giftsWithHats(page.id)).map(({ gift }) => gift.id));
  if (!allVisible(display, visible)) throw new AppError('bad_input', 400);
  if (!(await getRepo().setDisplay(page.id, display, page.display ?? null))) throw new AppError('bad_input', 409);
  return display;
}

/** What a page's visitors may report doing there (spec-2 §9). */
export const TRACK_KINDS = ['share', 'save', 'card', 'want'] as const;
export type TrackKind = (typeof TRACK_KINDS)[number];

/**
 * Records one `track:<kind>` event for the page, like every other page event keyed by the page id; nothing is written
 * for a slug with no live page. One atomic admission per network and kind: IP_TRACK_PER_HOUR events of this kind per hour (the
 * cap is per kind, so per-kind statistics need no cross-kind count).
 */
export async function trackPage(o: { kind: TrackKind; slug: string; device: string; ipHash: string }): Promise<void> {
  const page = await findPage(o.slug);
  if (!page) return;
  const kind = 'track:' + o.kind;
  const refused = await getRepo().admit({
    checks: [{ name: 'ip_track', kind, ipHash: o.ipHash, sinceMs: HOUR_MS, max: IP_TRACK_PER_HOUR }],
    event: { kind, deviceId: o.device, ipHash: o.ipHash, pageId: page.id },
  });
  if (refused) throw rateLimited('ip_track', o.ipHash);
}
