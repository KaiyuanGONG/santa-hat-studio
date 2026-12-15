import { MAX_WORN } from '@/shared/limits';
import type { PublicGift, PublicHat, PublicPage, Viewer } from '@/shared/types';
import { displaySchema, visibleDisplay } from './repo/display';
import type { GiftRow, HatRow, PageRow } from './repo/types';

/** The source hash of a copied hat: this prefix + the original's hash (`copy:word:…` or `copy:<picture hash>`). */
export const COPY = 'copy:';
// `wordcopy:` is the copy form of hats made before copies were shared across devices.
const WORD_HASH = /^(?:copy:)?(?:knit:[a-z]+:[a-z]+:)?(?:word|word-v2|wordcopy):([^]*)$/;
export const sourceWord = (hash: string) => WORD_HASH.exec(hash)?.[1];

export function toPublicHat(h: HatRow): PublicHat {
  const out: PublicHat = {
    id: h.id,
    spec: h.spec,
    image: h.imageKey && h.image ? { ...h.image, url: `/img/${h.imageKey}` } : null,
    status: h.status === 'blocked' ? 'failed' : h.status,
    source: h.source,
    rarity: h.rarity,
  };
  const word = h.source === 'word' ? sourceWord(h.sourceHash) : undefined;
  if (word) out.word = word;
  return out;
}

export function toPublicGift(g: GiftRow, h: HatRow): PublicGift {
  return { id: g.id, hat: toPublicHat(h), giverName: g.giverName, message: g.message, createdAt: g.createdAt, self: g.self };
}

/** The ids of the gifts the page wears, bottom first: the owner's choice among `giftIds` (visible, oldest first), else the newest MAX_WORN. */
export function wornIds(p: Pick<PageRow, 'worn'>, giftIds: string[]): string[] {
  const ids = new Set(giftIds);
  return p.worn ? p.worn.filter((id) => ids.has(id)) : giftIds.slice(-MAX_WORN);
}

/** `gifts` are the visible gifts, oldest first (the self gift, once there is one, is the oldest). */
export function toPublicPage(p: PageRow, gifts: PublicGift[], count: number, extra: { percentile: number | null; viewer: Viewer }): PublicPage {
  const ids = gifts.map(g => g.id);
  const worn = wornIds(p, ids);
  // The page and gifts are read separately. Never publish an id removed between those reads.
  const display = p.display ? displaySchema.safeParse(p.display).data : null;
  return {
    slug: p.slug,
    name: p.name,
    avatarUrl: `/img/${p.avatarKey}`,
    anchor: p.anchor,
    palette: p.palette,
    gifts,
    worn,
    display: visibleDisplay(display, new Set(ids)),
    giftCount: count,
    score: p.score,
    percentile: extra.percentile,
    viewer: extra.viewer,
  };
}
