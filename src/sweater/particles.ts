import { shade } from '@/shared/color';
import { rarityRank, type Rarity } from '@/shared/rarity';
import type { HatSpec } from '@/shared/types';

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const CREAM = '#FFF8EA';

/** A tier's yarn colour. SSR has no single colour: it uses RAINBOW. */
export const TIER_COLOR: Record<Exclude<Rarity, 'SSR'>, string> = { N: CREAM, R: '#5B8DEF', SR: '#A56BFF', UR: '#F2B83B' };
/** The six yarns an SSR burst cycles through. */
export const RAINBOW = ['#FF5A5F', '#FF9F43', '#FFD23F', '#3DDC97', '#4FA9FF', '#A56BFF'];
/** How many stitches fly out when a hat of this tier is revealed. */
export const TIER_PARTS: Record<Rarity, number> = { N: 12, R: 24, SR: 40, SSR: 70, UR: 110 };

/** A little knitted "V" of yarn (or a snow puff, or for the top tiers a four-point sparkle) thrown out of a burst. */
export interface Particle { x: number; y: number; vx: number; vy: number; rot: number; vr: number; col: string; life: number; s: number; snow: boolean; star: boolean }

export function burst(parts: Particle[], x: number, y: number, cols: string[], n: number, snow: boolean): void {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, v = 160 + Math.random() * 420;
    parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 260, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 12, col: cols[i % cols.length], life: 0.9 + Math.random() * 0.5, s: 7 + Math.random() * 8, snow: snow && i % 3 === 0, star: false });
  }
}

/** The yarns of a tier's burst: the tier colour in three shades plus a cream thread (SSR: the six rainbow yarns). */
export function tierColors(r: Rarity): string[] {
  if (r === 'SSR') return RAINBOW;
  const c = TIER_COLOR[r];
  return r === 'N' ? [CREAM, shade(CREAM, -0.1), '#FFFFFF'] : [c, shade(c, 0.28), shade(c, -0.18), CREAM];
}

/**
 * The reveal burst out of the gift box at (x, y): TIER_PARTS[r] stitches fountaining up, higher and longer-lived for
 * rarer tiers. N and R throw a few snow puffs with the yarn; SR and up throw sparkles.
 */
export function tierBurst(parts: Particle[], x: number, y: number, r: Rarity): void {
  const cols = tierColors(r), n = TIER_PARTS[r], lift = 1 + rarityRank(r) * 0.14, every = r === 'SSR' || r === 'UR' ? 3 : 4;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.25, v = (220 + Math.random() * 520) * lift;
    const odd = i % every === every - 1, star = odd && (r === 'SR' || r === 'SSR' || r === 'UR');
    parts.push({ x: x + (Math.random() - 0.5) * 40, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 12, col: cols[i % cols.length], life: (1 + Math.random() * 0.6) * (0.85 + lift * 0.15), s: 7 + Math.random() * 8 + (star ? 3 : 0), snow: odd && !star, star });
  }
}

/** Yarn colours for a hat's burst; `xmas` is the page's Christmas colour. */
export function hatColors(spec: HatSpec, xmas: string): string[] {
  return [spec.body, spec.brim, xmas, CREAM, spec.pom || spec.body, '#3DDC97'];
}

/** Moves the particles and drops the dead ones, in place (no new array per frame); returns `parts`. */
export function stepParticles(parts: Particle[], dt: number): Particle[] {
  let n = 0;
  for (const p of parts) {
    p.vy += 1500 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.life -= dt;
    if (p.life > 0) parts[n++] = p;
  }
  parts.length = n;
  return parts;
}

/** A four-point sparkle of radius r at the origin (filled with the current fill style). */
export function sparkle(g: CanvasRenderingContext2D, r: number): void {
  const k = r * 0.22;
  g.beginPath(); g.moveTo(0, -r); g.quadraticCurveTo(k, -k, r, 0); g.quadraticCurveTo(k, k, 0, r); g.quadraticCurveTo(-k, k, -r, 0); g.quadraticCurveTo(-k, -k, 0, -r); g.fill();
}

export function drawParticles(g: CanvasRenderingContext2D, parts: Particle[]): void {
  for (const p of parts) {
    g.save(); g.globalAlpha = clamp(p.life * 2, 0, 1); g.translate(p.x, p.y); g.rotate(p.rot);
    if (p.snow) { g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, p.s * 0.3, 0, TAU); g.fill(); }
    else if (p.star) { g.fillStyle = p.col; sparkle(g, p.s * 0.62); g.fillStyle = '#FFFDF5'; sparkle(g, p.s * 0.26); }
    else { g.strokeStyle = p.col; g.lineWidth = p.s * 0.45; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(-p.s * 0.5, -p.s * 0.6); g.lineTo(0, p.s * 0.4); g.lineTo(p.s * 0.5, -p.s * 0.6); g.stroke(); }
    g.restore();
  }
}
