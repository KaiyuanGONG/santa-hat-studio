import type { Analysis, Anchor } from './types';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Where a hat sits on an avatar, as fractions of the avatar square (spec §6). */
export function anchorFromAnalysis(a: Pick<Analysis, 'hasHead' | 'eyeLineY' | 'headLeftX' | 'headRightX' | 'tiltDeg'>): Anchor {
  const span = a.headRightX - a.headLeftX;
  if (!a.hasHead || !(span >= 0.08)) return { x: 0.17, y: 0.11, w: 0.5, tilt: -0.42, corner: true };
  return {
    x: (a.headLeftX + a.headRightX) / 2,
    y: clamp(a.eyeLineY - 0.32 * span, 0.08, 0.7),
    w: span * 1.15,
    tilt: clamp((a.tiltDeg * Math.PI) / 180, -0.5, 0.5),
    corner: false,
  };
}

export interface Slot { x: number; y: number; w: number; a: number }

/** Pixel slots for a stack of hats, first hat at `base`, each next one 0.93x as wide, shrunk to fit `avail`. */
export function stackSlots(o: {
  base: { x: number; y: number; w: number; tilt: number };
  count: number;
  avail: number;
  lean?: number;
  per?: { th: number; dy: number; sq: number }[];
}): Slot[] {
  const { base, count, avail, lean = 0, per = [] } = o;
  let tot = base.w * 0.42;
  for (let i = 0; i < count; i++) tot += base.w * Math.pow(0.93, i) * 0.5;
  const k = Math.min(1, avail / tot);
  const out: Slot[] = [];
  let x = base.x;
  let y = base.y;
  for (let i = 0; i < count; i++) {
    const p = per[i] ?? { th: 0, dy: 0, sq: 0 };
    const w = base.w * Math.pow(0.93, i) * k;
    const a = base.tilt + lean * (i + 1) * 0.55 + p.th;
    out.push({ x, y: y + p.dy, w, a });   // dy offsets this hat only (settle bounce), as in the prototype
    const seat = w * 0.5 * (1 - p.sq * 0.3);
    x += Math.sin(a) * seat;
    y -= Math.cos(a) * seat;
  }
  return out;
}
