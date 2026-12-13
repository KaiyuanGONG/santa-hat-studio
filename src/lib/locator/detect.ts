// OpenCV 4.12.0 LBP rectangles and coefficients. See public/locate/NOTICE.txt.
// The worker only looks for a useful position. It has no identity or memory.
import tables from './tables.json';
import type { Anchor } from '@/shared/types';

type Model = typeof tables.face;
type Hit = { x: number; y: number; w: number; cat: boolean; tilt: number };

// Sum a single rectangle in the padded integral image. h is already in rows.
function rect(a: Int32Array, p: number, w: number, h: number) {
  return a[p] + a[p + w + h] - a[p + w] - a[p + h];
}

function matches(image: Int32Array, stride: number, offset: number, model: Model) {
  for (let k = 0; k < model.length; k++) {
    const stage = model[k];
    let score = 0;
    for (let j = 0; j < stage.r.length; j++) {
      const row = stage.r[j];
      const p = offset + row[0] + row[1] * stride, w = row[2], h = row[3] * stride;
      const mid = rect(image, p + w + h, w, h);
      // Clockwise from top left. The result indexes a 256-bit mask.
      const mask = (rect(image, p, w, h) >= mid ? 128 : 0) |
        (rect(image, p + w, w, h) >= mid ? 64 : 0) |
        (rect(image, p + 2*w, w, h) >= mid ? 32 : 0) |
        (rect(image, p + 2*w + h, w, h) >= mid ? 16 : 0) |
        (rect(image, p + 2*w + 2*h, w, h) >= mid ? 8 : 0) |
        (rect(image, p + w + 2*h, w, h) >= mid ? 4 : 0) |
        (rect(image, p + 2*h, w, h) >= mid ? 2 : 0) |
        (rect(image, p + h, w, h) >= mid ? 1 : 0);
      score += (row[4 + (mask >> 5)] >>> (mask & 31)) & 1 ? row[12] : row[13];
    }
    if (score < stage.t - 1e-5) return false;
  }
  return true;
}

function integral(luma: Uint8Array, side: number, n: number, cos: number, sin: number) {
  const stride = n + 1, image = new Int32Array(stride * stride);
  const position = (x: number) => Math.max(0, Math.min(side - 1.001, x * side / n + side / 2 - .5));
  for (let y = 0; y < n; y++) {
    let total = 0;
    for (let x = 0; x < n; x++) {
      const dx = x + .5 - n / 2, dy = y + .5 - n / 2;
      const px = position(dx * cos - dy * sin), py = position(dx * sin + dy * cos);
      const i = Math.floor(px), j = Math.floor(py);
      const fx = px - i, fy = py - j, at = j * side + i;
      const top = luma[at] * (1-fx) + luma[at+1] * fx;
      const bottom = luma[at+side] * (1-fx) + luma[at+side+1] * fx;
      total += Math.round(top * (1-fy) + bottom * fy);
      image[(y+1)*stride+x+1] = image[y*stride+x+1] + total;
    }
  }
  return image;
}

function search(luma: Uint8Array, side: number, tilt: number, max: number) {
  const hits: Hit[] = [];
  const c = Math.cos(tilt), s = Math.sin(tilt);
  for (let n = 24; n <= max; n += Math.max(1, Math.round(n * .075))) {
    const image = integral(luma, side, n, c, s);
    for (let y = 0; y <= n - 24; y++) {
      for (let x = 0; x <= n - 24; x++) {
        const offset = y * (n + 1) + x;
        const face = matches(image, n + 1, offset, tables.face);
        if (!face && !matches(image, n + 1, offset, tables.cat)) continue;
        const u = (x + 12) / n - .5, v = (y + 12) / n - .5;
        hits.push({ x: .5 + u*c - v*s, y: .5 + u*s + v*c, w: 24/n, tilt, cat: !face });
        if (hits.length >= 180) return hits;
      }
    }
  }
  return hits;
}

/** Require agreement across nearby positions and scales. A single high
 * scoring window is often a sleeve, a building or one eye in a close-up. */
export function detectHead(luma: Uint8Array): (Anchor & { cat: boolean }) | undefined {
  const side = Math.sqrt(luma.length);
  if (!Number.isInteger(side) || side < 24) return;
  const hits = [...search(luma, side, 0, 100), ...search(luma, side, -.38, 90), ...search(luma, side, .38, 90)];
  let group: Hit[] = [];
  for (const h of hits) {
    const near = hits.filter(p => p.cat === h.cat && Math.abs(h.x - p.x) < h.w * .19 &&
      Math.abs(h.y - p.y) < h.w * .19 && Math.abs(h.w - p.w) < h.w * .26);
    if (near.length > group.length) group = near;
  }
  if (group.length < 6) return;
  const avg = (axis: 'x' | 'y' | 'w' | 'tilt') => group.reduce((a, b) => a + b[axis], 0) / group.length;
  const span = avg('w'), cat = group[0].cat, tilt = avg('tilt');
  if (cat && (group.length < 8 || Math.abs(tilt) > .3)) return;
  const rise = span * (cat ? .255 : .35);
  const x = avg('x') + Math.sin(tilt) * rise, y = avg('y') - Math.cos(tilt) * rise;
  if (x < .1 || x > .9 || y < .025 || y > .68 || avg('y') > .8) return;
  // The face window includes some hair on a large close-up. Widen it
  // mainly on smaller portraits where the hair lies outside the window.
  const hair = Math.max(1.02, Math.min(1.24, 1.46 - .68 * span));
  return { x, y, w: span * (cat ? .81 : hair), tilt, cat, corner: false };
}
