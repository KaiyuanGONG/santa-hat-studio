// Browser-only image helpers. Every upload goes through downscaleImage (or the cropper, which already
// outputs at most 1024 px), so phone photos stay well under the host's 4.5 MB body limit.
import { ApiError } from './api';

export type Decoded = { src: CanvasImageSource; w: number; h: number; close(): void };

/** Clear each native picker after change. Cancel never starts work, even in browsers without a cancel event. */
export function takePhoto(input: HTMLInputElement): File | undefined {
  const file = input.files?.[0];
  input.value = '';
  return file;
}

// Some mobile decoders and canvas encoders never settle after a tab has been backgrounded.
// The bitmap API has no cancellation handle, so release any result that arrives after the deadline.
function bounded<T>(work: Promise<T>, releaseLate?: (value: T) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      reject(new ApiError('bad_image', 0));
    }, 12_000);
    work.then(value => {
      clearTimeout(timer);
      if (expired) releaseLate?.(value);
      else resolve(value);
    }, () => {
      clearTimeout(timer);
      reject(new ApiError('bad_image', 0));
    });
  });
}

/** Decodes with EXIF orientation applied; falls back to an <img> element. Rejects with ApiError('bad_image'). */
export async function decodeImage(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    // Unsupported formats may still decode via <img>. A timeout stops this attempt entirely.
    const work = Promise.resolve().then(() => createImageBitmap(file, { imageOrientation: 'from-image' })).catch(() => null);
    const bm = await bounded(work, late => late?.close());
    if (bm?.width && bm.height) return { src: bm, w: bm.width, h: bm.height, close: () => bm.close() };
    bm?.close();
  }
  if (typeof document === 'undefined') throw new ApiError('bad_image', 0);
  const im = new Image();
  const url = URL.createObjectURL(file);
  const close = () => im.removeAttribute('src');
  try {
    im.src = url;
    await bounded(im.decode());
    if (!im.naturalWidth || !im.naturalHeight) throw new Error('empty');
    return { src: im, w: im.naturalWidth, h: im.naturalHeight, close };
  } catch {
    close();
    throw new ApiError('bad_image', 0);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Resolves with the canvas contents as a JPEG, or rejects with ApiError('bad_image'). */
export function canvasToJpeg(c: HTMLCanvasElement, quality = 0.9): Promise<Blob> {
  return bounded(new Promise<Blob>((resolve, reject) => c.toBlob(b => (b ? resolve(b) : reject()), 'image/jpeg', quality)));
}

/** A JPEG (quality 0.9) no larger than `max` on its longer side, upright. */
export async function downscaleImage(file: Blob, max = 1024): Promise<Blob> {
  const img = await decodeImage(file);
  try {
    const k = Math.min(1, max / Math.max(img.w, img.h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.w * k));
    c.height = Math.max(1, Math.round(img.h * k));
    const g = c.getContext('2d');
    if (!g) throw new ApiError('bad_image', 0);
    g.fillStyle = '#fff';                                  // transparent PNGs become white, not black
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img.src, 0, 0, c.width, c.height);
    try {
      return await canvasToJpeg(c);
    } finally {
      c.width = c.height = 0;
    }
  } finally {
    img.close();
  }
}

/**
 * Decodes, then keeps only an upright copy no larger than `max` on its longer side (a canvas) and
 * releases the decoded original at once, so a 48-megapixel photo does not stay in memory. close() frees the copy.
 */
export async function workingCopy(file: Blob, max = 2048): Promise<Decoded> {
  const img = await decodeImage(file);
  try {
    const k = Math.min(1, max / Math.max(img.w, img.h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.w * k));
    c.height = Math.max(1, Math.round(img.h * k));
    const g = c.getContext('2d');
    if (!g) throw new ApiError('bad_image', 0);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img.src, 0, 0, c.width, c.height);
    return { src: c, w: c.width, h: c.height, close: () => { c.width = 0; c.height = 0; } };
  } finally {
    img.close();
  }
}
