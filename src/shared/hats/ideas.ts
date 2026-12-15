import { normalizeWord } from '../text';
import type { HatSpec } from '../types';
import type { NewShape } from './kit';

// Each suggestion has one colour story across both languages and all five cuts.
// The full embroidery directions stay in server/ai/prompts.ts.
type Style = Omit<HatSpec, 'id' | 'name' | 'from'> & { shape: NewShape; accent: string };
const styles = {
  wCats: { shape: 'earflap', body: '#F1DEC0', brim: '#A45A33', accent: '#D87A3C', accent2: '#562D23', pattern: 'face', topper: 'none', seed: 39 },
  wBerries: { shape: 'beret', body: '#F3BBC4', brim: '#A63853', accent: '#FFF0D7', pattern: 'hearts', topper: 'none', seed: 29 },
  wRest: { shape: 'beanie', body: '#233558', brim: '#FFF0D7', accent: '#F7CC75', pattern: 'stars', topper: 'pom', seed: 27 },
  wSoft: { shape: 'fisherman', body: '#843246', brim: '#641F37', accent: '#FFD2BF', pattern: 'hearts', topper: 'none', seed: 55 },
  wLate: { shape: 'beanie', body: '#493663', brim: '#A99ACA', accent: '#FFE3A0', pattern: 'stars', topper: 'pom', seed: 41 },
  wShow: { shape: 'pointy', body: '#BC2239', brim: '#FFF3D9', accent: '#FFC45F', accent2: '#FFF3D9', pattern: 'fair', topper: 'pom', seed: 33 },
} as const satisfies Record<string, Style>;

export type KnitIdeaId = keyof typeof styles;
const words = new Map<string, KnitIdeaId>([
  ['橘猫开会', 'wCats'], ['cat nap', 'wCats'],
  ['草莓牛奶', 'wBerries'], ['berries', 'wBerries'], ['strawberry milk', 'wBerries'],
  ['今天不上班', 'wRest'], ['不加班', 'wRest'], ['off duty', 'wRest'],
  ['嘴硬心软', 'wSoft'], ['softie', 'wSoft'],
  ['夜猫子', 'wLate'], ['up late', 'wLate'],
  ['显眼包', 'wShow'], ['goofball', 'wShow'],
]);

export function knitIdea(word: string) {
  const id = words.get(normalizeWord(word));
  if (!id) return;
  const style = styles[id];
  return { ...style, id, pom: style.brim, brimStyle: style.shape === 'pointy' ? 'fur' : 'rib' } as const;
}

export function isKnitIdea(id: string): id is KnitIdeaId {
  return Object.hasOwn(styles, id);
}
