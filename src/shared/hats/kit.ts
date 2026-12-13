import type { HatPattern, HatShape, HatSpec, HatTopper } from '@/shared/types';
import { shade } from '@/shared/color';

export const TAU = Math.PI * 2;
export const COLS = 22;
export const BRIM = 3;
// In stitch-width units, shared by Canvas and the link preview SVG.
export const EARFLAP = { offset: 9.6, path: 'M-2.2 -1.3 C-2.2 0.45 -1.68 3.1 0.25 3.1 C2.2 3.1 1.83 0.25 1.7 -1.3 Z' };

export interface ShapeDef { rows: number; brim?: number; prof: (t: number) => number; bend: (t: number) => number }
export const SHAPES: Record<HatShape, ShapeDef> = {
  beanie: { rows: 13, prof: t => Math.sqrt(Math.max(0, 1 - Math.pow(t, 2.2))), bend: () => 0 },
  fisherman: { rows: 9, brim: 5, prof: t => Math.sqrt(1 - t ** 2.5), bend: () => 0 },
  beret: { rows: 10, brim: 2, prof: t => 1.31 * Math.sqrt(1 - ((t - 0.35) / 0.65) ** 2), bend: t => -0.5 - 2.8 * Math.sin(Math.PI * t) - 0.8 * t },
  earflap: { rows: 13, prof: t => Math.sqrt(1 - t ** 2.45), bend: () => 0 },
  // Still used by old saved specs. New hats never roll this shape.
  tall: { rows: 15, prof: t => t < 0.5 ? 1 - t * 0.06 : 0.97 * Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.5) / 0.5, 2.3))), bend: () => 0 },
  pointy: { rows: 18, prof: t => Math.pow(1 - t, 0.8) * 0.97 + 0.05, bend: t => 7 * t * t },
};

/** Seeded generator: same seed, same sequence, on client and server. */
export function rng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
export function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function hash2(a: number, b: number, c: number): number {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul((c | 0) + 1, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

export type NewShape = Exclude<HatShape, 'tall'>;
const SHAPE_HINTS: [RegExp, NewShape][] = [
  [/贝雷|画家帽|beret|béret/i, 'beret'],
  [/护耳|雷锋帽|ear.?flap|trapper|ushanka/i, 'earflap'],
  [/短帽|水手帽|渔夫|无球|宽翻边|fisher|watch cap/i, 'fisherman'],
  [/球帽|毛球|绒球|beanie|pom.?pom/i, 'beanie'],
  [/圣诞|尖帽|尖顶|垂尖|xmas|santa|christmas|pointy/i, 'pointy'],
];
export function shapeHint(text: string): NewShape | undefined {
  return SHAPE_HINTS.find(([re]) => re.test(text))?.[1];
}

// Keep shape, stitch pattern and topper in step for both photo and word hats.
// Mixing each choice separately also spreads nearby photo seeds across styles.
const STYLES = ['pointy', 'beanie', 'fisherman', 'beret', 'earflap'] as const;
const PATTERNS: Record<NewShape, HatPattern[]> = {
  pointy: ['fair', 'stripes', 'fair', 'dots', 'stars'],
  beanie: ['stripes', 'dots', 'fair', 'hearts', 'stars'],
  fisherman: ['plain', 'plain', 'dots', 'plain', 'stripes'],
  beret: ['plain', 'dots', 'hearts', 'plain'],
  earflap: ['fair', 'dots', 'stripes', 'fair', 'hearts'],
};
export function knitStyle(seed: number, hint?: NewShape, detail?: HatPattern): Pick<HatSpec, 'shape' | 'pattern' | 'topper'> {
  const shape = hint ?? STYLES[hash2(seed, 1, 0) % STYLES.length] ?? 'beanie';
  const options = PATTERNS[shape];
  const pattern = detail ?? options[hash2(seed, 2, 0) % options.length] ?? 'plain';
  const topper: HatTopper = shape === 'pointy' ? 'pom'
    : shape === 'beanie' ? (pattern === 'stars' ? 'star' : 'pom')
    : shape === 'earflap' && (seed & 1) ? 'pom' : 'none';
  return { shape, pattern, topper };
}

/** Colour of the stitch in column c (centred), row r, for the spec's pattern. */
export function patColor(s: HatSpec, c: number, r: number): string {
  const A = s.body, B = s.accent || shade(s.body, 0.5), D = s.accent2 || '#2a2030', ci = Math.round(c + 100);
  const pattern: HatPattern = s.pattern;
  switch (pattern) {
    case 'stripes': return (Math.floor(r / 2) % 2) ? B : A;
    case 'melon': return (ci % 4 === 0) ? B : A;
    case 'dots': return (r % 3 === 1 && (ci + (Math.floor(r / 3) % 2) * 2) % 4 === 0) ? B : A;
    case 'stars': return hash2(ci, r, s.seed) % 9 === 0 ? B : A;
    case 'fair': {
      if (s.shape === 'pointy' && (r === 0 || r === 10)) return ci % 2 ? D : A;
      if (r === 2 || r === 8) return B;
      if (r < 3 || r > 7) return A;
      const m = Math.abs((ci % 6) - 3), rr = Math.abs(r - 5);
      return (rr + (3 - m) <= 2) ? B : ((rr === 0 && m === 0) ? D : A);
    }
    case 'face': {
      const ac = Math.abs(c);
      if (r <= 3 && ac < 4.6 - r * 0.6) return B;
      if (r === 6 && ac > 3 && ac < 5.2) return D;
      if (r === 4 && ac < 1.2) return D;
      return A;
    }
    case 'hearts': {
      if (s.shape === 'beret') {
        const x = Math.abs((ci % 7) - 3);
        return (r >= 2 && r <= 4 && x <= r - 2) || (r === 5 && x > 0 && x < 3) ? B : A;
      }
      const m = ((ci % 6) + 6) % 6 - 3, rr = (r % 5);
      if (r < 1 || r > 9) return A;
      return ((rr === 3 && (Math.abs(m) === 1)) || (rr === 2 && Math.abs(m) <= 2 && m !== 3) || (rr === 1 && Math.abs(m) <= 1) || (rr === 0 && m === 0)) ? B : A;
    }
    default: return A;
  }
}

export type PresetId = 'shiba' | 'cat' | 'girl' | 'melon' | 'night' | 'gold' | 'love' | 'shore' | 'deer' | 'classic';
export const PRESETS: Record<PresetId, HatSpec> = {
  shiba: { id: 'shiba', name: '柴犬帽', from: '毛茸茸的耳朵', shape: 'earflap', body: '#E2A45F', brim: '#D9954A', accent: '#FFF1DA', accent2: '#2A2030', pattern: 'face', topper: 'dog', ear: '#C07F3C', earIn: '#FFE3C4', seed: 3 },
  cat: { id: 'cat', name: '橘猫耳朵帽', from: '橘色条纹', shape: 'beanie', body: '#F4A93C', brim: '#2F9A94', accent: '#D98324', pattern: 'stripes', topper: 'cat', ear: '#E8932E', earIn: '#F7C9C0', seed: 17 },
  girl: { id: 'girl', name: '波点帽', from: '粉色毛球', shape: 'beanie', body: '#3B2A4A', brim: '#33233F', accent: '#F2A7BC', pattern: 'dots', topper: 'pom', pom: '#F2A7BC', seed: 21 },
  melon: { id: 'melon', name: '西瓜毛线帽', from: '西瓜配色', shape: 'beanie', body: '#EE5566', brim: '#3FA24F', accent: '#2A2030', pattern: 'dots', topper: 'pom', pom: '#EE5566', seed: 5 },
  night: { id: 'night', name: '星夜毛线帽', from: '月亮和星星', shape: 'beanie', body: '#27306A', brim: '#222A5C', accent: '#FFE28A', pattern: 'stars', topper: 'pom', pom: '#27306A', seed: 9 },
  gold: { id: 'gold', name: '暴富帽', from: '「暴富」', shape: 'fisherman', body: '#EFB339', brim: '#D88D1A', accent: '#FFF1AD', pattern: 'dots', topper: 'none', seed: 11 },
  love: { id: 'love', name: '脱单帽', from: '「脱单」', shape: 'beret', body: '#F6A6B8', brim: '#C13C59', accent: '#C13C59', pattern: 'hearts', topper: 'none', seed: 19 },
  shore: { id: 'shore', name: '上岸帽', from: '「上岸」', shape: 'fisherman', body: '#1F5FA8', brim: '#163F74', accent: '#FFFFFF', pattern: 'fair', topper: 'none', seed: 23 },
  deer: { id: 'deer', name: '驯鹿角帽', from: '「驯鹿」', shape: 'earflap', body: '#7A4E2B', brim: '#6E4525', accent: '#F4E3C7', accent2: '#D8404F', pattern: 'fair', topper: 'antler', seed: 13 },
  classic: { id: 'classic', name: '经典红帽', from: '2017 年', shape: 'pointy', body: '#D8404F', brim: '#FFFFFF', brimStyle: 'fur', pattern: 'plain', topper: 'pom', pom: '#FFFFFF', seed: 15 },
};
