import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { UPLOAD_MAX_BYTES } from '@/shared/limits';
import type { HatShape } from '@/shared/types';
import { TEMPLATE_HAT_PNG_BASE64 } from './ai/template-hat';
import { AppError } from './errors';

// Every decoder gets the same guard rails: still frames only, bounded pixel count, strict decoding.
const SAFE = { animated: false, limitInputPixels: 24_000_000, failOn: 'error' } as const;

// Only these bundled silhouettes may be read. Leave space around the edge so the model sees the complete outline.
const referenceFiles: Record<HatShape, string | null> = {
  pointy: 'classic', beanie: 'night', fisherman: 'oat', beret: 'berry', earflap: 'flap', tall: null,
};
const references = new Map<HatShape, Promise<Buffer | null>>();

/** Neutral yarn keeps the shape and stitches without fixing the colours of the new hat. */
export function knitTemplate(shape: HatShape = 'tall'): Promise<Buffer | null> {
  if (!Object.hasOwn(referenceFiles, shape)) return Promise.resolve(null);
  const cached = references.get(shape);
  if (cached) return cached;
  const file = referenceFiles[shape];
  const png = file === null
    ? Promise.resolve(Buffer.from(TEMPLATE_HAT_PNG_BASE64, 'base64'))
    : readFile(join(process.cwd(), 'public', 'knits', file + '.webp'))
      .then(data => sharp(data, SAFE)
        .resize(896, 896, { fit: 'contain', background: '#0000' })
        .extend({ top: 64, bottom: 64, left: 64, right: 64, background: '#0000' })
        .grayscale().linear(0.5, 98).png().toBuffer())
      .catch(() => null);
  references.set(shape, png);
  return png;
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** Per-page key: pages made from the same picture must not share one object, or deleting one would break the other. */
export const avatarKey = (hash: string, slug: string) =>
  `a/${createHash('sha256').update(`${hash}:${slug}`).digest('hex')}.webp`;
export const hatKey = (webp: Uint8Array) => `h/${sha256(webp).slice(0, 24)}.webp`;

export async function normalizeAvatar(
  input: Uint8Array,
): Promise<{ webp: Uint8Array; png512: Uint8Array; hash: string; rgba40: Uint8Array }> {
  if (input.length === 0 || input.length > UPLOAD_MAX_BYTES) throw new AppError('bad_image', 400);
  try {
    const webp = await sharp(input, SAFE).rotate().resize(1024, 1024, { fit: 'cover' }).webp({ quality: 86 }).toBuffer();
    const png512 = await sharp(webp, SAFE).resize(512, 512).png().toBuffer();
    const rgba40 = await sharp(webp, SAFE).resize(40, 40).ensureAlpha().raw().toBuffer();
    return { webp, png512, hash: sha256(webp), rgba40 };
  } catch {
    throw new AppError('bad_image', 400);
  }
}

const ALPHA_ON = 40;
const CUFF_PX = 300;
const MAX_SIDE = 1200;
const MAX_PIXELS = 1600;

export interface HatPlacement { w: number; h: number; ax: number; ay: number; bw: number }

async function opaqueFraction(png: Uint8Array): Promise<number> {
  const { data } = await sharp(png, SAFE).resize(64, 64, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let on = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > ALPHA_ON) on++;
  return on / (data.length / 4);
}

/** Leftmost and rightmost "on" pixel on one row of the cropped box, or null when the row is empty. */
function rowSpan(alpha: Uint8Array, width: number, y: number): [number, number] | null {
  let left = -1;
  let right = -1;
  for (let x = 0; x < width; x++) {
    if (alpha[y * width + x] > ALPHA_ON) {
      if (left < 0) left = x;
      right = x;
    }
  }
  return left < 0 ? null : [left, right];
}

// Ear panels extend below the forehead. Find the last band covering the middle half,
// ignoring gaps in the knit, the two side panels and isolated flecks below the cuff.
function earflapBand(alpha: Uint8Array, w: number, h: number): number {
  const left = Math.floor(w / 4), right = w - left;
  let run = 0;
  for (let y = h - 1; y >= Math.floor(h * 0.45); y--) {
    let filled = 0;
    for (let i = y * w + left; i < y * w + right; i++) if (alpha[i] > ALPHA_ON) filled++;
    run = filled >= (right - left) * 0.8 ? run + 1 : 0;
    if (run === 3) return y + run;
  }
  return h;
}

/**
 * `image.w/h/ax/ay/bw` are layout units (the cuff is 300 units wide, or less under the size cap).
 * The stored file holds up to 2x as many pixels, never upscaled past the model's own pixels.
 */
export async function finishHat(png: Uint8Array, shape?: HatShape): Promise<{ webp: Uint8Array; image: HatPlacement }> {
  try {
    const frac = await opaqueFraction(png);
    if (frac < 0.05 || frac > 0.95) throw new AppError('bad_image', 422);

    const { data, info } = await sharp(png, SAFE).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width, height } = info;
    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > ALPHA_ON) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          maxY = y;
        }
      }
    }
    if (maxX < 0) throw new AppError('bad_image', 422);

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const alpha = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) alpha[y * bw + x] = data[((minY + y) * width + minX + x) * 4 + 3];

    // Measure the head opening, not the ear tips or the wide overhang of a beret.
    const bottom = shape === 'earflap' ? earflapBand(alpha, bw, bh) : bh;
    const inset = shape === 'beret' ? 0.05 : 0.1;
    let span = rowSpan(alpha, bw, bottom - 1 - Math.floor(bottom * inset));
    if (!span) {
      let widest = 0;
      for (let y = bottom - 1; y >= Math.floor(bottom * 0.8); y--) {
        const s = rowSpan(alpha, bw, y);
        if (s && s[1] - s[0] + 1 > widest) { widest = s[1] - s[0] + 1; span = s; }
      }
    }
    if (!span) throw new AppError('bad_image', 422);

    const cuffW = span[1] - span[0] + 1;
    const scale = Math.min(CUFF_PX / cuffW, MAX_SIDE / Math.max(bw, bh));
    const w = Math.max(1, Math.round(bw * scale));
    const h = Math.max(1, Math.round(bh * scale));

    const pixelScale = Math.min(2 * scale, 1, MAX_PIXELS / Math.max(bw, bh));
    const pw = Math.max(1, Math.round(bw * pixelScale));
    const ph = Math.max(1, Math.round(bh * pixelScale));

    const webp = await sharp(data, { raw: { width, height, channels: 4 } })
      .extract({ left: minX, top: minY, width: bw, height: bh })
      .resize(pw, ph, { fit: 'fill' })
      .webp({ quality: 80 })
      .toBuffer();

    const ay = 0.965 * h * (bottom / bh);
    return { webp, image: { w, h, ax: ((span[0] + span[1] + 1) / 2) * scale, ay, bw: Math.round(cuffW * scale) } };
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError('bad_image', 422);
  }
}
