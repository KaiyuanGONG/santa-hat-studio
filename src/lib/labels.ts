// What the sweater page says about a page and its hats. Pure: every string comes from the messages via `tr`.
import { hash, PRESETS, type PresetId } from '@/shared/hats/kit';
import type { MessageKey } from '@/shared/messages';
import { RARITIES, RARITY_ODDS, type Rarity, type RaritySource } from '@/shared/rarity';
import { graphemes } from '@/shared/text';
import { STARTERS, type Starter, type PublicHat } from '@/shared/types';

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

const isPreset = (id: string): id is PresetId | Starter => Object.hasOwn(PRESETS, id) || STARTERS.some(x => x === id);

/** The giver as shown: their name, or (when they left it empty) the default name in the viewer's language. */
export const giverLabel = (name: string, tr: Translate): string => name || tr('sign.nameDefault');

/** The hat's name: 「word」帽 for word hats, the preset's name, else "avatar hat". Never spec.name (kit strings are Chinese). */
export function hatTitle(h: PublicHat, tr: Translate): string {
  if (h.source === 'word' && h.word) return tr('hat.fromWord', { word: h.word });
  if (isPreset(h.spec.id)) return tr(`hat.${h.spec.id}`);
  return tr('hat.fromAvatar');
}

/** Where the hat came from, for the material line: 「word」, the preset's origin, or "<giver>'s picture". */
function hatOrigin(h: PublicHat, giver: string | null, tr: Translate): string {
  if (h.source === 'word' && h.word) return tr('from.word', { word: h.word });
  if (giver === null) return tr('from.yourAvatar');
  return tr('from.avatar', { name: giverLabel(giver, tr) });
}

/** null means the giver hasn't signed yet. An empty string is a gift sent without a name. */
export function hatMaterial(h: PublicHat, giver: string | null, tr: Translate): string {
  const material = isPreset(h.spec.id) ? tr(`mat.${h.spec.id}`) : tr('mat.other', { from: hatOrigin(h, giver, tr) });
  return tr('card.material', { material });
}

/** Presets whose hat came from a word; their tiles say 「来自「暴富」」. The others are described by their caption alone. */
const WORD_THEMED: ReadonlySet<PresetId> = new Set<PresetId>(['gold', 'love', 'shore', 'deer']);
/** The caption under a ready-made hat's tile in the pick sheet. */
export const presetCaption = (id: PresetId, tr: Translate): string => (WORD_THEMED.has(id) ? tr('card.from', { from: tr(`from.${id}`) }) : tr(`from.${id}`));

/** A probability as a percent: whole numbers bare ('22%'), anything else with one decimal ('12.5%'). */
export function percentText(p: number): string {
  const pct = p * 100, whole = Math.round(pct);
  return Math.abs(pct - whole) < 1e-9 ? `${whole}%` : `${pct.toFixed(1)}%`;
}

/** The published odds of this tier for this source ('10%'); '' when the source cannot produce the tier (old or operator-made hats). */
export function oddsText(source: RaritySource, rarity: Rarity): string {
  const p = RARITY_ODDS[source][rarity];
  return p ? percentText(p) : '';
}

/** Every tier a source can give, with its published odds: 'R 60% · SR 28% · SSR 10% · UR 2%' (a no-break space inside each pair). */
export function oddsLine(source: RaritySource): string {
  // A no-break space inside each pair: a tier and its odds never wrap apart.
  return RARITIES.flatMap(r => { const p = RARITY_ODDS[source][r]; return p ? [`${r}\u00a0${percentText(p)}`] : []; }).join(' · ');
}

/** The card's line under the title: the tier's name and the odds of that tier for this hat's source; the name alone without odds. */
export function tierLine(h: PublicHat, tr: Translate): string {
  const tier = tr(`tier.${h.rarity}`);
  if (h.status !== 'ready') return tier;
  const odds = oddsText(h.source, h.rarity);
  return odds ? tr('card.tierLine', { tier, odds }) : tier;
}

/** A stable four-digit card number for a gift. */
export const cardNumber = (giftId: string): number => (hash(giftId) % 9000) + 1000;

/** "14 days to Christmas" in the visitor's local time; Christmas Day and the days after it get their own line. */
export function christmasLine(now: Date, tr: Translate): string {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  if (m === 11 && d === 25) return tr('page.xmasToday');
  if (m === 11 && d > 25) return tr('page.merryXmas');
  const days = Math.round((Date.UTC(y, 11, 25) - Date.UTC(y, m, d)) / 86_400_000);
  return tr('page.daysToXmas', { days });
}

/** The stage knits names of at most 6 graphemes (see sweater/fabric.ts nameMask); longer names go on the label. */
export const isKnittedName = (name: string): boolean => graphemes(name, 7).length <= 6;

/** Share cards and the gallery distinguish gifts that count for points from the starter hat. */
export function hatCounts(friends: number, total: number, tr: Translate): string {
  const gifts = tr('gallery.gifts', { n: friends });
  return total > friends ? gifts + ' · ' + tr('gallery.starter', { n: total - friends }) : gifts;
}
