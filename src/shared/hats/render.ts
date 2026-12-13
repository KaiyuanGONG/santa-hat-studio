import type { HatImage, HatSpec } from '@/shared/types';
import { shade } from '@/shared/color';
import { BRIM, COLS, EARFLAP, SHAPES, TAU, patColor, rng } from './kit';

export interface Stitch { row: number; x: number; y: number; sw: number; color: string; shade: number }
export interface HatGeometry {
  w: number; h: number; ax: number; ay: number; rows: number;
  brimRows: number; topperAt: { x: number; y: number };
  stitches: Stitch[]; live: { x: number; y: number } | null;
}

/* ---------- layout shared by geometry and drawing (all pure) ---------- */
interface Metrics { cw: number; ch: number; R: number; brim: number; total: number; half: number; w: number; h: number; ax: number; ay: number }
function metrics(spec: HatSpec, size: number): Metrics {
  const cw = size / (COLS + 1.4), ch = cw * 0.86;
  const { rows, brim = BRIM } = SHAPES[spec.shape], R = folded(spec) ? STRAIGHT_ROWS + FOLD.length : rows;
  const total = brim + R;
  const below = spec.shape === 'earflap' ? cw * 3.5 : 0;
  const w = Math.ceil(size * 1.8), h = Math.ceil(total * ch + cw * 10.5 + below);
  return { cw, ch, R, brim, total, half: COLS / 2, w, h, ax: w / 2, ay: h - cw * 1.2 - below };
}
const smileAt = (m: Metrics, x: number): number => -0.6 * m.ch * Math.pow(x / (m.half * m.cw), 2);

// The original plain, furry red hat keeps its exact upright tip. New Santa
// hats knit back down over the right shoulder after reaching the crown.
const folded = (s: HatSpec) => s.shape === 'pointy' && !(s.pattern === 'plain' && s.brimStyle === 'fur');
const STRAIGHT_ROWS = 15;
const FOLD: [number, number, number][] = [
  // centre (columns), height above cuff (rows), half-width (columns)
  [2.95, 14.95, 2.95], [3.85, 15.77, 2.8], [5.1, 16.3, 2.28],
  [6.4, 16.35, 2.11], [7.55, 15.92, 1.97], [8.65, 15.15, 1.92],
  [9.55, 14.25, 1.78], [10.23, 13.35, 1.66], [10.7, 12.41, 1.47],
];
function rowGeom(spec: HatSpec, m: Metrics, r: number): { hw: number; cx: number; y: number } {
  const shp = SHAPES[spec.shape], t = (r + 0.5) / m.R;
  if (folded(spec)) {
    const tip = FOLD[r - STRAIGHT_ROWS];
    if (tip) return { hw: tip[2], cx: tip[0] * m.cw, y: -(m.brim + tip[1]) * m.ch };
    return { hw: 10.45 - r * 0.51, cx: 2.3 * (r / (STRAIGHT_ROWS - 1)) ** 3 * m.cw, y: -(m.brim + r) * m.ch };
  }
  return { hw: Math.max(0.7, (m.half - 0.7) * shp.prof(t)), cx: shp.bend(t) * m.cw, y: -(m.brim + r) * m.ch };
}
function topperAt(spec: HatSpec, m: Metrics) {
  const row = rowGeom(spec, m, m.R - 1);
  if (folded(spec)) return { x: row.cx + m.cw * 0.65, y: row.y + m.ch * 1.9 };
  const lift = spec.topper === 'pom' ? 1.7 : spec.topper === 'star' ? 2.2 : 0;
  return { x: row.cx, y: row.y - m.ch - m.cw * lift };
}

/** Every body stitch of the hat at `progress`, in the order they are knitted. Pure and deterministic. */
export function hatGeometry(spec: HatSpec, size: number, progress = 1): HatGeometry {
  const m = metrics(spec, size), { cw, ch, R, total, brim } = m;
  const rnd = rng(spec.seed || 7), shown = progress * total;
  const stitches: Stitch[] = [];
  let live: { x: number; y: number } | null = null;
  for (let r = 0; r < R; r++) {
    const sh = shown - brim - r;
    if (sh <= 0) break;
    const { hw, cx, y } = rowGeom(spec, m, r);
    const slope = spec.shape === 'beret' ? -0.12 * (r / R) : 0;
    const stitchY = (x: number) => y + smileAt(m, x - cx) + slope * (x - cx);
    const n = Math.max(1, Math.round(hw * 2)), sw = 2 * hw * cw / n, x0 = cx - hw * cw;
    const upto = sh >= 1 ? n : Math.ceil(n * sh), dir = r % 2;
    for (let i = 0; i < upto; i++) {
      const k = dir ? n - 1 - i : i, x = x0 + (k + 0.5) * sw, yy = stitchY(x);
      const edge = Math.abs((k + 0.5) / n * 2 - 1);
      const f = -0.24 * edge * edge + (rnd() - 0.5) * 0.05 + 0.07 * (r / R);
      stitches.push({ row: r, x, y: yy, sw, color: patColor(spec, k - n / 2 + 0.5, r), shade: f });
      if (sh < 1 && i === upto - 1) live = { x, y: yy - ch * 0.5 };
    }
    if (sh >= 1 && shown - brim - (r + 1) <= 0) {
      const k = dir ? 0 : n - 1, x = x0 + (k + 0.5) * sw;
      live = { x, y: stitchY(x) - ch * 0.5 };
    }
  }
  if (shown > 0 && shown < brim) live = { x: 0, y: -shown * ch };
  return { w: m.w, h: m.h, ax: m.ax, ay: m.ay, rows: total, brimRows: brim, topperAt: topperAt(spec, m), stitches, live: progress < 1 ? live : null };
}

/* ---------- canvas painting ---------- */
type Pt = [number, number];

function feltPath(g: CanvasRenderingContext2D, pts: Pt[]): void {
  const [first, ...rest] = pts;
  if (!first) return;
  g.beginPath(); g.moveTo(first[0], first[1]);
  for (const p of rest) g.lineTo(p[0], p[1]);
  g.closePath();
}
function feltShape(g: CanvasRenderingContext2D, pts: Pt[], col: string, cw: number): void {
  g.save(); g.lineJoin = 'round';
  feltPath(g, pts); g.fillStyle = col; g.strokeStyle = col; g.lineWidth = cw * 1.1; g.stroke(); g.fill();
  g.strokeStyle = shade(col, -0.18); g.lineWidth = cw * 0.22; feltPath(g, pts); g.stroke();
  g.setLineDash([cw * 0.5, cw * 0.45]); g.strokeStyle = shade(col, 0.45); g.lineWidth = cw * 0.16;
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  feltPath(g, pts.map((p): Pt => [cx + (p[0] - cx) * 0.8, cy + (p[1] - cy) * 0.8])); g.stroke(); g.restore();
}
function fuzzBall(g: CanvasRenderingContext2D, x: number, y: number, rad: number, col: string, cw: number, rnd: () => number): void {
  g.save(); g.fillStyle = shade(col, -0.22); g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill(); g.lineCap = 'round'; g.lineWidth = cw * 0.3;
  for (let i = 0; i < 190; i++) {
    const a = rnd() * TAU, d = Math.sqrt(rnd()) * rad * 0.95, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d, len = rad * 0.4, aa = a + (rnd() - 0.5) * 1.1;
    g.strokeStyle = shade(col, (rnd() - 0.5) * 0.32 + (py < y ? 0.1 : -0.1));
    g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(aa) * len, py + Math.sin(aa) * len); g.stroke();
  }
  g.restore();
}

/** Ears (dog, cat) and antlers sit behind the body. k is the 0..1 grow-in. */
function paintBehindToppers(g: CanvasRenderingContext2D, spec: HatSpec, m: Metrics, k: number): void {
  const { cw, R } = m;
  g.save();
  if (spec.topper === 'dog' || spec.topper === 'cat') {
    const dog = spec.topper === 'dog', gy = rowGeom(spec, m, Math.floor(R * (dog ? 0.5 : 0.62)));
    for (const sd of [-1, 1]) {
      const bx = sd * cw * (dog ? 6.6 : 5.6), by = gy.y, hgt = cw * (dog ? 8.2 : 7.2) * k, wd = cw * (dog ? 3.1 : 2.9);
      feltShape(g, [[bx - wd, by], [bx + sd * cw * 1.3, by - hgt], [bx + wd, by]], spec.ear || shade(spec.body, -0.18), cw);
      feltShape(g, [[bx - wd * 0.42, by], [bx + sd * cw * 0.9, by - hgt * 0.68], [bx + wd * 0.42, by]], spec.earIn || '#f6c9bd', cw * 0.6);
    }
  }
  if (spec.topper === 'antler') {
    g.lineWidth = cw * 1.25;
    for (const pass of [0, 1]) for (const sd of [-1, 1]) {
      g.strokeStyle = pass ? '#a06a36' : '#6f4520'; g.lineWidth = cw * (pass ? 0.5 : 1.3);
      const bx = sd * cw * 4.2, by = rowGeom(spec, m, Math.floor(R * 0.75)).y, o = pass ? -cw * 0.18 : 0;
      g.beginPath(); g.moveTo(bx, by + o); g.quadraticCurveTo(bx + sd * cw * 1.5, by - cw * 4 * k + o, bx + sd * cw * 4.5 * k, by - cw * 8.5 * k + o);
      g.moveTo(bx + sd * cw * 1.6 * k, by - cw * 4 * k + o); g.lineTo(bx + sd * cw * 5.2 * k, by - cw * 4.4 * k + o);
      g.moveTo(bx + sd * cw * 2.8 * k, by - cw * 6.2 * k + o); g.lineTo(bx + sd * cw * 1.7 * k, by - cw * 9.2 * k + o); g.stroke();
    }
  }
  g.restore();
}

/** The beret has a short knitted stem instead of a separate ornament. */
function paintTopToppers(g: CanvasRenderingContext2D, spec: HatSpec, m: Metrics, k: number): void {
  const { cw } = m, { x: tx, y: cy } = topperAt(spec, m);
  if (spec.shape === 'beret') {
    g.save(); g.translate(tx, cy); g.scale(cw * k, cw * k);
    g.lineWidth = 1.25; g.strokeStyle = shade(spec.brim, -0.22);
    g.beginPath(); g.moveTo(0, 0.4); g.quadraticCurveTo(-0.15, -1.15, -0.92, -1.65); g.stroke();
    g.lineWidth = 0.54; g.strokeStyle = shade(spec.brim, 0.18);
    g.beginPath(); g.moveTo(-0.22, 0.02); g.lineTo(-0.51, -0.95); g.stroke(); g.restore();
    return;
  }
  if (spec.topper === 'pom') fuzzBall(g, tx, cy, cw * 3.2 * k, spec.pom || spec.accent || '#ffffff', cw, rng(31));
  if (spec.topper === 'star') {
    const pts: Pt[] = [], rad = cw * 3.9 * k;
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * TAU / 10, rr = i % 2 ? rad * 0.46 : rad;
      pts.push([tx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
    feltShape(g, pts, spec.star || spec.accent || '#ffe28a', cw * 0.8);
  }
}

/** Short lined flaps sit beneath the outer fifths of the cuff, clear of the eyes. */
function paintEarflaps(g: CanvasRenderingContext2D, spec: HatSpec, m: Metrics, progress: number): void {
  const flap = new Path2D(EARFLAP.path);
  for (const sign of [-1, 1]) {
    g.save(); g.translate(sign * EARFLAP.offset * m.cw, 0); g.scale(sign * m.cw, m.cw * progress);
    g.fillStyle = shade(spec.brim, -0.18); g.fill(flap);
    g.lineWidth = 0.46; g.strokeStyle = shade(spec.brim, -0.38); g.stroke(flap);
    g.lineWidth = 0.28; g.strokeStyle = shade(spec.brim, 0.3); g.stroke(flap);
    g.clip(flap);
    for (let r = 0; r < 3; r++) for (let c = -2; c <= 1; c++) {
      const x = c + 0.45 + r * 0.13, y = r * 0.82 - 0.12;
      g.lineWidth = 0.39; g.strokeStyle = r === 1 ? spec.body : shade(spec.brim, 0.09);
      g.beginPath(); g.moveTo(x - 0.29, y); g.lineTo(x, y + 0.63); g.lineTo(x + 0.29, y); g.stroke();
    }
    g.restore();
  }
}

/** Body rows: a dark backing per stitch, then the two-pass knit "V" on top, row by row. */
function paintBody(g: CanvasRenderingContext2D, spec: HatSpec, m: Metrics, stitches: Stitch[]): void {
  const { ch } = m, back = shade(spec.body, -0.3);
  for (let a = 0; a < stitches.length;) {
    let b = a;
    const row = stitches[a]?.row;
    while (b < stitches.length && stitches[b]?.row === row) b++;
    const rowStitches = stitches.slice(a, b);
    for (const s of rowStitches) { g.fillStyle = back; g.fillRect(s.x - s.sw * 0.53, s.y - ch * 1.06, s.sw * 1.06, ch * 1.12); }
    for (const s of rowStitches) {
      for (const pass of [0, 1]) {
        g.strokeStyle = shade(s.color, pass ? s.shade : s.shade - 0.2); g.lineWidth = s.sw * (pass ? 0.36 : 0.5);
        g.beginPath(); g.moveTo(s.x - s.sw * 0.29, s.y - ch * 1.0); g.lineTo(s.x, s.y - ch * 0.1); g.lineTo(s.x + s.sw * 0.29, s.y - ch * 1.0); g.stroke();
      }
    }
    a = b;
  }
}

/** Soft shadow where the cuff folds over the body. */
function paintCuffShadow(g: CanvasRenderingContext2D, m: Metrics): void {
  const { cw, ch, half } = m;
  g.save(); g.strokeStyle = 'rgba(20,10,30,.22)'; g.lineWidth = ch * 0.6; g.beginPath();
  for (let i = 0; i <= 20; i++) {
    const x = (i / 20 * 2 - 1) * (half - 0.6) * cw, yy = -m.brim * ch + smileAt(m, x) - ch * 0.05;
    if (i) g.lineTo(x, yy); else g.moveTo(x, yy);
  }
  g.stroke(); g.restore();
}

/** Ribbed cuff, with fur fuzz on top for brimStyle 'fur'. */
function paintCuff(g: CanvasRenderingContext2D, spec: HatSpec, m: Metrics, brimRows: number): void {
  const { cw, ch, half } = m;
  const bw = (half + 0.55) * cw, step = 2 * bw / (COLS + 1), bh = brimRows * ch;
  for (const pass of [0, 1]) for (let k = 0; k <= COLS; k++) {
    const x = -bw + (k + 0.5) * step, yy = smileAt(m, x) * 0.8, edge = Math.abs(x / bw);
    const col = (k % 2) ? spec.brim : shade(spec.brim, -0.1), f = -0.26 * edge * edge;
    g.strokeStyle = shade(col, pass ? f : f - 0.26); g.lineWidth = step * (pass ? 0.72 : 1.0);
    g.beginPath(); g.moveTo(x, yy - step * 0.3); g.lineTo(x, yy - bh + step * 0.25); g.stroke();
  }
  if (spec.brimStyle === 'fur' && brimRows >= m.brim) {
    const r2 = rng(99); g.lineWidth = cw * 0.28;
    for (let i = 0; i < 420; i++) {
      const x = (r2() * 2 - 1) * bw, yy = smileAt(m, x) * 0.8 - r2() * bh, a = r2() * TAU;
      g.strokeStyle = shade(spec.brim, (r2() - 0.6) * 0.22);
      g.beginPath(); g.moveTo(x, yy); g.lineTo(x + Math.cos(a) * cw * 0.9, yy + Math.sin(a) * cw * 0.9); g.stroke();
    }
  }
}

/** Paints the whole hat into g, origin at the cuff's bottom-centre. topper is the 0..1 grow-in. */
function paintHat(g: CanvasRenderingContext2D, spec: HatSpec, size: number, progress: number, topper: number): void {
  const m = metrics(spec, size), shown = progress * m.total;
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (spec.shape === 'earflap' && shown > 0) paintEarflaps(g, spec, m, Math.min(1, shown / m.brim));
  if (topper > 0) paintBehindToppers(g, spec, m, topper);
  paintBody(g, spec, m, hatGeometry(spec, size, progress).stitches);
  if (shown > m.brim) paintCuffShadow(g, m);
  const brimRows = Math.min(m.brim, shown);
  if (brimRows > 0) paintCuff(g, spec, m, brimRows);
  if (topper > 0) paintTopToppers(g, spec, m, topper);
}

interface Sprite { canvas: HTMLCanvasElement; w: number; h: number; ax: number; ay: number }

/**
 * Paints the hat into `into` (a new canvas when omitted). Resizing a canvas clears it and resets its transform, so a
 * reused one starts clean.
 */
function renderSprite(spec: HatSpec, size: number, progress: number, topper: number, into?: HTMLCanvasElement): Sprite | null {
  if (typeof document === 'undefined') return null;
  const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  const m = metrics(spec, size), cv = into ?? document.createElement('canvas');
  cv.width = Math.ceil(m.w * dpr); cv.height = Math.ceil(m.h * dpr);
  const g = cv.getContext('2d');
  if (!g) return null;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.translate(m.ax, m.ay);
  paintHat(g, spec, size, progress, topper);
  return { canvas: cv, w: m.w, h: m.h, ax: m.ax, ay: m.ay };
}

/** One canvas for every knit-in frame: a partial hat is drawn straight away and never kept, so it can be reused. */
let scratch: HTMLCanvasElement | null = null;
function knitInSprite(spec: HatSpec, size: number, progress: number): Sprite | null {
  if (typeof document === 'undefined') return null;
  scratch ??= document.createElement('canvas');
  return renderSprite(spec, size, progress, 0, scratch);
}

const SPRITE_CACHE_MAX = 64;
const spriteCache = new Map<string, Sprite>();

/** Cache key from every field the drawing reads (not the id) plus the rounded size. */
export function spriteKey(spec: HatSpec, size: number): string {
  const f = [spec.shape, spec.body, spec.brim, spec.accent, spec.accent2, spec.pattern, spec.topper, spec.pom, spec.star, spec.ear, spec.earIn, spec.brimStyle, spec.seed];
  return f.map(v => v ?? '').join('|') + '@' + Math.round(size);
}
function hatSprite(spec: HatSpec, size: number): Sprite | null {
  const key = spriteKey(spec, size);
  let s = spriteCache.get(key);
  if (!s) {
    const made = renderSprite(spec, size, 1, 1);
    if (!made) return null;
    if (spriteCache.size >= SPRITE_CACHE_MAX) {
      const oldest = spriteCache.keys().next().value;
      if (oldest !== undefined) spriteCache.delete(oldest);
    }
    spriteCache.set(key, s = made);
  }
  return s;
}

/** Draw a hat so that the bottom-centre of its cuff sits at (x, y); `size` is the cuff width in px. */
export function drawHat(ctx: CanvasRenderingContext2D, spec: HatSpec, x: number, y: number, size: number, rot?: number, scale?: number, progress?: number): void {
  const s = (progress != null && progress < 1) ? knitInSprite(spec, size, progress) : hatSprite(spec, size), k = scale == null ? 1 : scale;
  if (!s) return;
  ctx.save(); ctx.translate(x, y); if (rot) ctx.rotate(rot); ctx.scale(k, k);
  ctx.drawImage(s.canvas, -s.ax, -s.ay, s.w, s.h); ctx.restore();
}

export interface Skin { spec: HatSpec; img: CanvasImageSource | null; meta: Omit<HatImage, 'url'> | null; mix: number }

/** The knitted preview cross-faded with the AI-knitted picture (`mix` 0..1) once it is loaded. */
export function drawSkin(ctx: CanvasRenderingContext2D, skin: Skin, x: number, y: number, size: number, rot?: number, scale?: number, progress?: number): void {
  const k = scale == null ? 1 : scale, { img, meta } = skin, m = (img && meta) ? skin.mix : 0;
  if (m < 1) { const a = ctx.globalAlpha; ctx.globalAlpha = a * (1 - m); drawHat(ctx, skin.spec, x, y, size, rot, k, progress); ctx.globalAlpha = a; }
  if (m > 0 && img && meta) {
    const q = size / meta.bw * k, a = ctx.globalAlpha;
    ctx.save(); ctx.globalAlpha = a * m; ctx.translate(x, y); if (rot) ctx.rotate(rot);
    ctx.drawImage(img, -meta.ax * q, -meta.ay * q, meta.w * q, meta.h * q); ctx.restore();
  }
}
