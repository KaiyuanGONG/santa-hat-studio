// The page as the sweater page keeps it in state, and how sending or hiding a gift changes it. Pure.
import { starterGift, isStarter } from '@/shared/display';
import { RARITIES, type Rarity } from '@/shared/rarity';
import { pageScore, tierCounts } from '@/shared/score';
import type { PublicGift, PublicPage } from '@/shared/types';
import { wearOnTop } from '@/shared/worn';

/** The worn gifts in `worn` order (bottom first); unknown ids are skipped. */
export function wornGifts(p: PublicPage): PublicGift[] {
  const byId = new Map(p.gifts.map(g => [g.id, g]));
  return p.worn.flatMap(id => {
    const gift = byId.get(id);
    return isStarter(gift) ? starterGift(p.display?.starter ?? 'classic', gift) : gift ?? [];
  });
}

/** The page already has this gift: the server answered a send with an existing gift (it de-duplicates by page and hat). */
export const hasGift = (p: PublicPage, gift: PublicGift): boolean => p.gifts.some(g => g.id === gift.id);

/**
 * The page after a gift was sent: the gift is added (once) and, as the server does, put on top of the worn list (the
 * bottom one leaving past MAX_WORN). A gift the page already had changes nothing on the head.
 */
export function withGift(p: PublicPage, gift: PublicGift): PublicPage {
  const known = hasGift(p, gift);
  const gifts = known ? p.gifts.map(g => (g.id === gift.id ? gift : g)) : [...p.gifts, gift];
  return { ...p, gifts, worn: known ? p.worn : wearOnTop(p.worn, gift.id), score: pageScore(gifts), percentile: null, giftCount: p.giftCount + (known || gift.self ? 0 : 1) };
}

/** The gift this visitor gave here (`viewer.gave`), if it is still on the page: one the owner took off no longer counts. */
export function givenGift(p: PublicPage): PublicGift | null {
  const id = p.viewer.gave;
  return id ? (p.gifts.find(g => g.id === id) ?? null) : null;
}

/** The page after this visitor sent `gift`: the gift is added (withGift) and remembered as theirs. */
export const withSentGift = (p: PublicPage, gift: PublicGift): PublicPage => ({ ...withGift(p, gift), viewer: { ...p.viewer, gave: gift.id } });

/** The page after a gift was hidden (reported, or taken off by the owner): `giftCount` counts visible gifts. */
export function withoutGift(p: PublicPage, id: string): PublicPage {
  const gifts = p.gifts.filter(g => g.id !== id);
  const removed = p.gifts.some(g => g.id === id && !g.self);
  const display = !p.display || p.display.main === id ? null : { ...p.display, featured: p.display.featured.filter(v => v !== id) };
  return { ...p, ...(p.display ? { display } : {}), gifts, score: pageScore(gifts), percentile: null, worn: p.worn.filter(w => w !== id), giftCount: removed ? Math.max(0, p.giftCount - 1) : p.giftCount };
}

/** A tries count and the sequence number of the request it came from (requests are numbered in the order they were sent). */
export interface TriesCount { seq: number; n: number }
/** The count after request `seq` answered `n`: an answer to an older request than the one already applied changes nothing. */
export const newerCount = (c: TriesCount, seq: number, n: number): TriesCount => (seq > c.seq ? { seq, n } : c);

/**
 * The worn list after the owner taps "wear" or "take off" on a gift: a worn gift comes off (the list may become empty);
 * another one goes on top, and at MAX_WORN the bottom one makes room. An id that is not a gift of the page changes nothing.
 */
export function toggleWorn(p: PublicPage, giftId: string): string[] {
  const known = new Set(p.gifts.map(g => g.id));
  const worn = p.worn.filter(id => known.has(id));
  if (!known.has(giftId)) return worn;
  return worn.includes(giftId) ? worn.filter(id => id !== giftId) : wearOnTop(worn, giftId);
}

/** The page wearing `worn` (bottom first). */
export const withWorn = (p: PublicPage, worn: string[]): PublicPage => ({ ...p, worn });

/** The gallery's header numbers: friends' hats per tier, the score they make, and how many there are. The owner's own hat counts for nothing. */
export function galleryStats(p: PublicPage): { counts: Record<Rarity, number>; score: number; friends: number } {
  return { counts: tierCounts(p.gifts), score: pageScore(p.gifts), friends: p.gifts.filter(g => !g.self).length };
}

/** The gallery's order: friends' hats newest first (gifts arrive oldest first), then the owner's own hat. */
export function galleryOrder(p: PublicPage): PublicGift[] {
  const friends = p.gifts.filter(g => !g.self).reverse();
  return [...friends, ...p.gifts.filter(g => g.self)];
}

/** The highest tier among friends' hats on the page, or null when there are none. */
export function bestTier(p: PublicPage): Rarity | null {
  let best = -1;
  for (const g of p.gifts) if (!g.self) best = Math.max(best, RARITIES.indexOf(g.hat.rarity));
  return best < 0 ? null : RARITIES[best];
}

/** The tiers that have at least one hat, highest first, each with its count (the gallery's tier row). */
export const bestFirst = (counts: Record<Rarity, number>): [Rarity, number][] =>
  [...RARITIES].reverse().flatMap((r): [Rarity, number][] => (counts[r] > 0 ? [[r, counts[r]]] : []));

/** "Ahead of x %" as a whole percent, or null when it is not worth saying (no figure, or below 1 %). */
export function shownPercent(percentile: number | null): number | null {
  if (percentile === null) return null;
  const pct = Math.floor(percentile * 100);
  return pct >= 1 ? pct : null;
}
