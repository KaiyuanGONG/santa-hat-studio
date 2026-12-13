import { stitchLayout } from '@/lib/stageLayout';
import { shade } from '@/shared/color';
import { graphemes } from '@/shared/text';
import type { Palette } from '@/shared/types';
import { DEER, FLAKE, LETTERS, TREE } from './motifs';

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
/** Most device pixels per CSS pixel the stage canvas and the fabric use (spec-2 §10). */
export const MAX_DPR = 1.5;
const NAME_FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","WenQuanYi Zen Hei",sans-serif';

export type FabricGrid = { sw: number; sh: number; cols: number; rows: number; n0: number; n1: number };
export type Bulge = { x: number; y: number; k: number };
type Warp = (x: number, y: number) => { dx: number; dy: number; k: number } | null;

export function fabricGrid(w: number, h: number, home = false): FabricGrid {
  const { sw, sh, n0, n1 } = stitchLayout(w, h, home);
  return { sw, sh, cols: Math.ceil(w / sw) + 1, rows: Math.ceil(h / sh) + 1, n0, n1 };
}

/**
 * Cell values: 0|1 field, 2 tone-on-tone, 3 cream, 4 accent, 5 Christmas red. `nameMask` is asked with absolute rows.
 * `band`: what the name band (rows n0 to n1 - 1) holds: the knitted name ('name', the default) or, for a name the
 * fabric cannot knit, a knitted MERRY XMAS ('xmas'; `nameMask` is not asked then).
 */
export function designCells(o: { cols: number; rows: number; n0: number; n1: number; d0: number; nameMask: (c: number, r: number) => boolean; band?: 'name' | 'xmas' }): Uint8Array {
  const { cols, rows, n0, n1, d0 } = o, cells = new Uint8Array(cols * rows), band = d0 >= 0;
  const xmas = o.band === 'xmas' ? xmasMask(cols, n1 - n0) : null;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    let v = hash(c + ':' + r) % 3 === 0 ? 1 : 0;
    if (r === n0 - 2 || r === n1 + 1 || (band && (r === d0 - 2 || r === d0 + 12))) v = (c % 4 === 0) ? 3 : (c % 4 === 2 ? 5 : v);
    else if (r === n0 - 1 || r === n1 + 2 || (band && (r === d0 - 3 || r === d0 + 13))) v = (c % 2) ? 3 : v;
    else if (r >= n0 && r < n1) { if (xmas ? xmas(c, r - n0) : o.nameMask(c, r)) v = 3; }
    else if (band && r >= d0 && r < d0 + 11) {
      const off = Math.floor((cols - 22 * Math.floor(cols / 22)) / 2), u = (((c - off) % 22) + 22) % 22, rr = r - d0;
      if (u < 12) { const ch = DEER[rr][u]; if (ch === 'X') v = 3; else if (ch === 'R') v = 5; }
      else if (u >= 14 && u < 21 && rr >= 3) { const ch = TREE[rr - 3][u - 14]; if (ch === 'X') v = 3; else if (ch === 'S') v = 4; else if (ch === 'T') v = 5; }
    }
    else if (r > n1 + 5 && (!band || r < d0 - 5 || r > d0 + 15)) {
      const gx = Math.floor(c / 13), gy = Math.floor((r - n1) / 12), h = hash('f' + gx + ',' + gy), ox = gx * 13 + 2 + h % 4, oy = n1 + gy * 12 + 2 + (h >> 3) % 4, lx = c - ox, ly = r - oy;
      if ((gx + gy) % 2 === 0 && lx >= 0 && lx < 7 && ly >= 0 && ly < 7 && FLAKE[ly][lx] === 'X') v = 2;
    }
    cells[r * cols + c] = v;
  }
  return cells;
}

/**
 * Mask of the knitted name; `r` is relative to the first row of the name band (rowsHigh rows tall), so offset by n0 when
 * passing to designCells. Null when the fabric cannot knit this name: longer than 6 graphemes (as isKnittedName in
 * lib/labels.ts), no canvas to draw it on, or nothing of it shows (characters the font cannot draw): the band then
 * gets MERRY XMAS (designCells `band: 'xmas'`).
 */
export function nameMask(name: string, cols: number, rowsHigh: number, measure?: CanvasRenderingContext2D): ((c: number, r: number) => boolean) | null {
  const count = graphemes(name, 7).length;
  if (count === 0 || count > 6) return null;
  let tx = measure;
  if (!tx) { const tc = document.createElement('canvas'); tc.width = cols; tc.height = rowsHigh; tx = tc.getContext('2d', { willReadFrequently: true }) ?? undefined; }
  if (!tx) return null;
  const px = Math.min(rowsHigh - 1, Math.floor((Math.min(cols, 56) - 6) / Math.max(2, count)));
  tx.textBaseline = 'middle'; tx.textAlign = 'center'; tx.font = '700 ' + px + 'px ' + NAME_FONT; tx.fillText(name, cols / 2, rowsHigh / 2 + 0.5);
  const data = tx.getImageData(0, 0, cols, rowsHigh).data;
  let lit = false;
  for (let i = 3; i < data.length && !lit; i += 4) lit = data[i] > 96;
  if (!lit) return null;
  return (c, r) => c >= 0 && c < cols && r >= 0 && r < rowsHigh && data[(r * cols + c) * 4 + 3] > 96;
}

/** Columns a line of LETTERS takes: 5 a letter, 2 a space, 1 between characters. */
const lineWidth = (s: string): number => [...s].reduce((w, ch) => w + (ch === ' ' ? 2 : 5), 0) + s.length - 1;

/**
 * The knitted MERRY XMAS (5×7 letters) for a name band `rowsHigh` rows tall, centred: one line where the band is wide
 * enough, MERRY over XMAS where it is tall enough (15 rows), else XMAS alone (a short band on a phone). A column of
 * stitches is kept clear at each side. Rows relative to the band, as nameMask.
 */
export function xmasMask(cols: number, rowsHigh: number): (c: number, r: number) => boolean {
  const layouts = [['MERRY XMAS'], ['MERRY', 'XMAS'], ['XMAS']];
  const lines = layouts.find(ls => ls.length * 8 - 1 <= rowsHigh && Math.max(...ls.map(lineWidth)) + 2 <= cols) ?? [];
  const on = new Uint8Array(cols * rowsHigh), top = Math.floor((rowsHigh - (lines.length * 8 - 1)) / 2);
  lines.forEach((s, i) => {
    let x = Math.floor((cols - lineWidth(s)) / 2);
    for (const ch of s) {
      const glyph = LETTERS[ch];
      if (!glyph) { x += 3; continue; }
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (glyph[r][c] === 'X') on[(top + i * 8 + r) * cols + x + c] = 1;
      x += 6;
    }
  });
  return (c, r) => c >= 0 && c < cols && r >= 0 && r < rowsHigh && on[r * cols + c] === 1;
}

/** `dpr`: backing pixels per px (default: the screen's, at most MAX_DPR); a one-off picture passes its own scale. */
export function createFabric(o: { width: number; height: number; palette: Palette; cells: Uint8Array; grid: ReturnType<typeof fabricGrid>; dpr?: number }) {
  const { width: W, height: H, palette, cells, grid } = o, { sw, sh, cols, rows } = grid, u = Math.min(W, 520);
  const pal = [palette.bg, shade(palette.bg, 0.045), palette.bgLift, palette.cream, palette.accent, palette.xmas];
  const dpr = o.dpr ?? Math.min(MAX_DPR, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  const base = document.createElement('canvas'); base.width = Math.ceil(W * dpr); base.height = Math.ceil(H * dpr);
  const bx = base.getContext('2d') as CanvasRenderingContext2D; bx.scale(dpr, dpr);
  let knit = 0, painted = 0;

  function stitches(ctx: CanvasRenderingContext2D, r0: number, r1: number, c0: number, c1: number, warp?: Warp): void {
    const paths = pal.map(() => new Path2D());
    for (let r = Math.max(0, r0); r < Math.min(rows, r1); r++) for (let c = Math.max(0, c0); c < Math.min(cols, c1); c++) {
      let x = (c + 0.5) * sw, y = (r + 1) * sh, k = 1;
      if (warp) { const w = warp(x, y - sh * 0.5); if (!w) continue; x += w.dx; y += w.dy; k = w.k; }
      const p = paths[cells[r * cols + c]]; p.moveTo(x - sw * 0.29 * k, y - sh * (0.5 + 0.5 * k)); p.lineTo(x, y - sh * 0.1); p.lineTo(x + sw * 0.29 * k, y - sh * (0.5 + 0.5 * k));
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const pass of [0, 1]) for (let i = 0; i < paths.length; i++) { ctx.strokeStyle = pass ? pal[i] : shade(pal[i], -0.24); ctx.lineWidth = sw * (pass ? 0.36 : 0.52); ctx.stroke(paths[i]); }
  }

  /**
   * Paint rows up to r1, one row at a time: each row's backing covers the tails of the row above and its stitches then
   * overlap it, exactly as when the sweater knits in row by row. Painting many rows in one pass (reduced motion, a
   * resize) used to stroke every dark outline first and every light ply on top, which gave thinner, tree-like stitches.
   */
  function paintTo(r1: number): void {
    if (r1 <= painted) return;
    const back = shade(palette.bg, -0.34);
    for (let r = painted; r < r1; r++) { bx.fillStyle = back; bx.fillRect(0, r * sh, W, sh + 1); stitches(bx, r, r + 1, 0, cols); }
    painted = r1;
  }

  const self = {
    get knitted() { return knit; },
    total: rows,
    knitRows(n: number): void {
      const r1 = Math.min(rows, knit + n); if (r1 <= knit) return;
      paintTo(Math.ceil(r1)); knit = r1;
    },
    /** Jump to `n` visible rows (fractions allowed). Rows already painted are never repainted, so going down is O(1). Stale rows below the visible line are kept on purpose; call clear() before drawing a different design. */
    setKnitted(n: number): void { const r = clamp(n, 0, rows); paintTo(Math.ceil(r)); knit = r; },
    clear(): void { bx.clearRect(0, 0, W, H); knit = 0; painted = 0; },
    /** Gives the backing canvas's memory back at once (a one-off fabric, such as a share card's); not drawn after this. */
    release(): void { base.width = 0; base.height = 0; },
    draw(g: CanvasRenderingContext2D, d: { time: number; bulge: Bulge | null }): void {
      if (knit < rows) { g.fillStyle = '#FFF8EA'; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(15,46,44,.16)'; for (let r = 0; r < rows; r++) for (let c = r % 2; c < cols; c += 2) g.fillRect((c + 0.5) * sw - 0.6, (r + 0.5) * sh - 0.6, 1.2, 1.2); }
      const y = knit * sh; if (y <= 0) return;
      g.drawImage(base, 0, 0, base.width, Math.min(base.height, y * dpr), 0, 0, W, Math.min(H, y));
      if (knit < rows) { const lx = (d.time * 900) % W; g.strokeStyle = '#d9cdb4'; g.lineWidth = 4; g.lineCap = 'round'; g.beginPath(); g.moveTo(-10, y + 2); g.lineTo(W + 10, y + 2); g.stroke(); g.strokeStyle = palette.bg; g.lineWidth = 2.5; g.beginPath(); g.moveTo(lx, y); g.bezierCurveTo(lx + 60, y + 80, W * 0.7, y + 40, W + 30, y + 160); g.stroke(); }
      const b = d.bulge;
      if (b && b.k > 0.01) {
        const R = 96, st = b.k, bxp = b.x, byp = b.y;
        g.save(); g.beginPath(); g.arc(bxp, byp, R, 0, TAU); g.clip(); g.fillStyle = shade(palette.bg, -0.34); g.fillRect(bxp - R, byp - R, R * 2, R * 2);
        stitches(g, Math.floor((byp - R) / sh) - 2, Math.ceil((byp + R) / sh) + 2, Math.floor((bxp - R) / sw) - 2, Math.ceil((bxp + R) / sw) + 2, (x, yy) => { const dx = x - bxp, dy = yy - byp, dd = Math.hypot(dx, dy); if (dd > R + sw * 2) return null; const f = Math.pow(Math.max(0, 1 - dd / R), 2) * st, push = f * 26 / (dd + 12); return { dx: dx * push, dy: dy * push, k: 1 + f * 0.9 }; });
        const sh2 = g.createRadialGradient(bxp, byp, 0, bxp, byp, R); sh2.addColorStop(0, 'rgba(0,0,0,' + 0.24 * st + ')'); sh2.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = sh2; g.fillRect(bxp - R, byp - R, R * 2, R * 2); g.restore();
      }
      const v = g.createRadialGradient(W / 2, H * 0.45, u * 0.3, W / 2, H * 0.5, Math.max(W, H) * 0.75); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.26)'); g.save(); g.beginPath(); g.rect(0, 0, W, y); g.clip(); g.fillStyle = v; g.fillRect(0, 0, W, H); g.restore();
    },
  };
  return self;
}
