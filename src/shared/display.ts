import { PRESETS } from './hats/kit';
import { rarityRank } from './rarity';
import { STARTERS } from './types';
import type { HatSpec, HatImage, PageDisplay, PublicGift, PublicPage, Starter } from './types';

export const STYLES: readonly Starter[] = STARTERS;
const winter = {
  oat: { ...PRESETS.gold, id: 'oat', name: '燕麦短帽', from: '燕麦', shape: 'fisherman', pattern: 'plain', body: '#E8D5B6', brim: '#E7CAAB' },
  berry: { ...PRESETS.love, id: 'berry', name: '红莓贝雷帽', from: '红莓', shape: 'beret', body: '#BD1339', brim: '#821331', accent: '#FFE7CD' },
  flap: { ...PRESETS.shiba, id: 'flap', name: '栗子护耳帽', from: '栗子', shape: 'earflap', pattern: 'fair', body: '#9E5739', brim: '#74402D' },
  pine: { ...PRESETS.classic, id: 'pine', name: '松绿提花圣诞帽', from: '松针', pattern: 'fair', body: '#105338', accent: '#FFF8E3', accent2: '#CC382E' },
} satisfies Record<string, HatSpec>;
const starterSpecs = { ...PRESETS, ...winter };

export function isStarter(gift?: PublicGift): boolean {
  return gift?.self === true && gift.hat.source === 'preset';
}

export function personalGift(hat: PublicGift['hat']): PublicGift {
  return { id: 'private-' + hat.id, giverName: '', message: '', createdAt: '', self: true, hat };
}

// Display-only samples. A starter never grants a rarity, points or achievements.
export function sampleTier(gift: PublicGift) {
  if (!isStarter(gift)) return null;
  switch (gift.hat.spec.id) {
    case 'pine':
    case 'night': return 'SSR';
    case 'berry':
    case 'deer': return 'SR';
    default: return null;
  }
}

const placements: Record<Starter, [w: number, h: number, ax: number, ay?: number]> = {
  classic: [339, 331, 150], cat: [300, 307, 150], night: [300, 315, 150],
  deer: [300, 305, 150.31], melon: [303, 318, 151.59],
  // Align to the bottom centre of the ribbing, not the overhang or the ear tips.
  oat: [307, 228, 153], berry: [431, 282, 195, 260],
  flap: [370, 300, 185, 214], pine: [323, 293, 152],
};
export function starterImage(style: Starter): HatImage {
  const [w, h, ax, ay = h * 0.965] = placements[style];
  return { url: '/knits/' + style + '.webp', w, h, ax, ay, bw: 300 };
}

/** A free style is a skin of the single starter gift. Never send a synthetic gift id to the server. */
export function starterGift(style: Starter, self?: PublicGift): PublicGift {
  const id = self?.id ?? 'sample-' + style;
  return { id, giverName: '', message: '', createdAt: '', self: true, ...self,
    hat: { id: self?.hat.id ?? id, image: starterImage(style), status: 'ready', source: 'preset', spec: starterSpecs[style], rarity: 'N' } };
}

export function mainGift(page: PublicPage): PublicGift | undefined {
  const id = page.display ? page.display.main : page.worn.at(-1);
  const gift = page.gifts.find(g => g.id === id);
  return isStarter(gift) ? starterGift(page.display?.starter ?? 'classic', gift) : gift;
}

export type Hanger = { key: string; gift: PublicGift; style?: Starter };
export function samples(selected?: Starter, self?: PublicGift): Hanger[] {
  return STYLES.filter(style => selected !== style).map(style => ({
    key: 'sample-' + style, style, gift: starterGift(style, self),
  }));
}

export function displayOf(p: PublicPage): PageDisplay {
  const main = mainGift(p)?.id ?? null;
  if (p.display) return { ...p.display, main };
  const featured = p.gifts.filter(g => !g.self && g.id !== main).reverse()
    .sort((a, b) => rarityRank(b.hat.rarity) - rarityRank(a.hat.rarity)).slice(0, 4).map(g => g.id);
  return { main, featured, fit: null };
}

export function hangers(p: PublicPage): Hanger[] {
  const { main, featured, starter } = displayOf(p);
  const self = p.gifts.find(isStarter);
  const pins: Hanger[] = featured.flatMap(id => {
    const gift = p.gifts.find(g => g.id === id && id !== main && !isStarter(g));
    return gift ? [{ key: id, gift }] : [];
  });
  const free = self ? samples(self.id === main ? starter ?? 'classic' : undefined, self) : [];
  // When switching from the starter to a gift keep the previous style in reach.
  if (starter && self?.id !== main) free.sort((a, b) => Number(b.style === starter) - Number(a.style === starter));
  return [...pins, ...free].slice(0, 4);
}

export function changeHat(p: PublicPage, id: string | null, style?: Starter): PageDisplay {
  const display = displayOf(p), previous = mainGift(p);
  const pins = display.featured.filter(v => v !== id && v !== previous?.id);
  if (previous && !isStarter(previous) && previous.id !== id) {
    pins.splice(Math.max(0, display.featured.indexOf(id ?? '')), 0, previous.id);
  }
  return { ...display, ...(style ? { starter: style } : {}), main: id, featured: pins.slice(0, 4) };
}
