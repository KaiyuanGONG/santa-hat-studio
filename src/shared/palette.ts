import { hex2rgb, hsl2hex, rgb2hex, rgb2hsl } from './color';
import type { Palette } from './types';

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const norm = (h: number): number => ((h % 360) + 360) % 360;

export function derive(domHex: string, accHex: string): Palette {
  const [h0, s0, l] = rgb2hsl(...hex2rgb(domHex));
  let h = h0, s = s0;
  let [h2, s2, l2] = rgb2hsl(...hex2rgb(accHex));
  if (s < 12) s = 30;                                   // greyish avatar: still give it a mood
  let dh = Math.abs(h - h2);
  if (dh > 180) dh = 360 - dh;
  if (dh < 100 || s2 < 25) { h2 = h + 180; s2 = 85; l2 = 64; }
  h = norm(h);
  h2 = norm(h2);
  const S = clamp(s, 38, 68);
  const L = clamp(l, 36, 50);
  const A = clamp(s2, 70, 96), AL = clamp(l2, 60, 68);
  const ink = hsl2hex(h, 45, 13);
  const xmas = h < 28 || h > 325 ? '#F2B83B' : '#D8404F';
  return {
    bg: hsl2hex(h, S, L),
    bgDeep: hsl2hex(h, S, L - 11),
    bgLift: hsl2hex(h, S * 0.9, L + 9),
    soft: hsl2hex(h, 45, 93),
    ink,
    cream: '#FFF8EA',
    accent: hsl2hex(h2, A, AL),
    accentDeep: hsl2hex(h2, A, AL - 18),
    hue: h,
    hue2: h2,
    xmas,
    xmasInk: xmas === '#D8404F' ? '#FFF8EA' : ink,
  };
}

interface Bin { w: number; cnt: number; r: number; g: number; b: number; ch: number }

/** rgba: raw RGBA bytes of a square image of any size. */
export function paletteFromPixels(rgba: Uint8ClampedArray | Uint8Array): Palette {
  const bins: Bin[] = Array.from({ length: 24 }, () => ({ w: 0, cnt: 0, r: 0, g: 0, b: 0, ch: 0 }));
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const [h, s, l] = rgb2hsl(rgba[i], rgba[i + 1], rgba[i + 2]);
    if (l > 94 || l < 6) continue;
    const chroma = (s / 100) * (1 - Math.abs((2 * l) / 100 - 1));
    const b = bins[Math.floor(h / 15) % 24];
    b.cnt++; b.w += 1 + 3 * chroma; b.ch += chroma; b.r += rgba[i]; b.g += rgba[i + 1]; b.b += rgba[i + 2];
  }
  const live = bins.map((b, i) => ({ ...b, i })).filter((b) => b.cnt > 0);
  if (!live.length) return derive('#3b5b8c', '#f2a23a');
  live.sort((a, b) => b.w - a.w);
  const dom = live[0], total = live.reduce((s, b) => s + b.cnt, 0);
  const far = live
    .filter((b) => { let k = Math.abs(b.i - dom.i); if (k > 12) k = 24 - k; return k >= 3 && b.cnt / total > 0.02; })
    .sort((a, b) => (b.ch / b.cnt) * Math.sqrt(b.cnt) - (a.ch / a.cnt) * Math.sqrt(a.cnt));
  const hx = (b: Bin): string => rgb2hex(b.r / b.cnt, b.g / b.cnt, b.b / b.cnt);
  return derive(hx(dom), far.length ? hx(far[0]) : hx(dom));
}
