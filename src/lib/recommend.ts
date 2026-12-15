import type { Anchor, Starter } from '@/shared/types';
import { anchorFromAnalysis } from '@/shared/placement';

/** Match a yarn to the cropped picture, without sending pixels or identifiers off device.
 * Sample the edges a little more heavily: they are the backdrop behind the crown. */
export function recommendHat(pixels: Uint8ClampedArray, head?: Anchor): Starter {
  let weight = 0, light = 0, chroma = 0, warmth = 0, green = 0, reds = 0;
  const n = Math.sqrt(pixels.length / 4);
  for (let i = 0; i < pixels.length; i += 4) {
    const x = (i / 4 % n) / n, y = Math.floor(i / 4 / n) / n;
    const k = x < .16 || x > .84 || y < .24 ? 2 : 1;
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    weight += k;
    light += (.24 * r + .62 * g + .14 * b) * k;
    chroma += (Math.max(r, g, b) - Math.min(r, g, b)) * k;
    warmth += (r - b) * k;
    green += (g - (r + b) / 2) * k;
    if (r > g * 1.45 && r > b * 1.35 && r > 100) reds += k;
  }
  if (!weight) return 'classic';
  if (chroma / weight < 13 || light / weight < 76) return 'oat';
  if (head && head.y < head.w * .56) return warmth > 30 * weight ? 'oat' : 'berry';
  if (green / weight > 15) return 'classic';
  if (reds / weight > .13) return 'pine';
  if (light / weight > 187) return warmth < 0 ? 'classic' : 'night';
  if (warmth / weight > 38) return 'pine';
  if (warmth / weight < -15) return 'berry';
  return chroma / weight < 34 ? 'night' : 'classic';
}

type DetectedFace = {
  boundingBox: { x: number; y: number; width: number; height: number };
  landmarks?: { type: string; locations: { x: number; y: number }[] }[];
};
type Detector = new (options: { fastMode: boolean; maxDetectedFaces: number }) => {
  detect(input: HTMLCanvasElement): Promise<DetectedFace[]>;
};

/** Optional on-device platform detector. Do not pause a crop for an unresponsive browser. */
async function nativeAnchor(canvas: HTMLCanvasElement): Promise<Anchor | undefined> {
  const FaceDetector = (window as Window & { FaceDetector?: Detector }).FaceDetector;
  if (!FaceDetector) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const matches = await Promise.race([
      new FaceDetector({ fastMode: true, maxDetectedFaces: 4 }).detect(canvas),
      new Promise<DetectedFace[]>(resolve => { timer = setTimeout(() => resolve([]), 360); }),
    ]);
    const face = matches.sort((a, b) => b.boundingBox.width - a.boundingBox.width)[0];
    if (!face) return;
    const b = face.boundingBox, n = canvas.width;
    if (b.width < n * 0.095 || b.height < n * 0.09) return;
    const eyes = face.landmarks?.filter(l => l.type === 'eye').flatMap(l => l.locations.slice(0, 1))
      .sort((a, b) => a.x - b.x) ?? [];
    const [left, right] = eyes;
    const angle = left && right ? Math.atan2(right.y - left.y, right.x - left.x) : 0;
    const eyeY = left && right ? (left.y + right.y) / 2 : b.y + b.height * .39;
    return anchorFromAnalysis({ hasHead: true, eyeLineY: eyeY / n, tiltDeg: angle * 180 / Math.PI,
      headLeftX: (b.x - b.width * .08) / n, headRightX: (b.x + b.width * 1.08) / n });
  } catch { return; }
  finally { clearTimeout(timer); }
}

export type LocalAnchor = Anchor & { cat?: boolean };

/** A browser-native face detector, when present, and a tiny local fallback.
 * Only luminance goes to the same-origin worker. Slow or blocked worker
 * downloads must never stop someone from choosing or saving a picture. */
export async function localAnchor(canvas: HTMLCanvasElement): Promise<LocalAnchor | undefined> {
  const native = await nativeAnchor(canvas);
  if (native || typeof Worker === 'undefined') return native;
  const n = 132, c = document.createElement('canvas');
  let worker: Worker | undefined, timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    c.width = c.height = n;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, n, n);
    const rgba = ctx.getImageData(0, 0, n, n).data;
    const mono = new Uint8Array(n * n);
    for (let i = 0; i < mono.length; i++) {
      mono[i] = Math.round(rgba[4*i] * .299 + rgba[4*i+1] * .587 + rgba[4*i+2] * .114);
    }
    const task = worker = new Worker(new URL('./locator/worker.ts', import.meta.url));
    return await new Promise<LocalAnchor | undefined>(resolve => {
      timeout = setTimeout(() => resolve(undefined), 2200);
      task.onmessage = event => resolve(event.data);
      task.onerror = event => { event.preventDefault(); resolve(undefined); };
      task.postMessage(mono, [mono.buffer]);
    });
  } catch { return; }
  finally { clearTimeout(timeout); worker?.terminate(); c.width = c.height = 0; }
}
