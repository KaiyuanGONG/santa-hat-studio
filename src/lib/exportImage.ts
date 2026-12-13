// The hatted avatar as a real picture the owner (or a friend) can save and use as a profile picture. Browser only,
// except the layout functions (pure). Avatars and AI hat pictures are same-origin (/img/...), so the canvas is never
// tainted.
import { drawSkin, type Skin } from '@/shared/hats/render';
import { stackSlots, type Slot } from '@/shared/placement';
import { defaultFit } from '@/shared/portrait';
import { drawPortrait, EXPORT_SIZE, patchFrame, square } from './portraitCanvas';
import type { Anchor, HatImage, HatSpec, PortraitFit } from '@/shared/types';
import { rrect } from '@/sweater/gift';

/** The most space the tall picture adds above the avatar square, as a fraction of its side. */
export const MAX_HEAD_ROOM = 0.6;
/** Air kept between the highest hat pixel and the picture's top edge, as a fraction of the side. */
export const TOP_MARGIN = 0.03;
/** The exported picture's width (and the avatar square's side), in px. */
export { drawPortrait, EXPORT_SIZE };
/** How long one picture (the avatar or a hat) may take to load and decode. */
const LOAD_LIMIT_MS = 6000;
/** A pixel counts as part of a hat from this alpha up (anti-aliased fringes below it do not). */
export const SOLID = 16;
/** When hats would come within TOP_MARGIN of the top edge, the stack's room shrinks by this factor and is tried again. */
const SHRINK = 0.9;
const MAX_TRIES = 20;

/** The page's resting tilts: worn hats lean ±0.07 rad in turn (stage.ts, tilt0). */
const resting = (count: number) => Array.from({ length: count }, (_, i) => ({ th: (i % 2 ? -1 : 1) * 0.07, dy: 0, sq: 0 }));

/** The stack's slots on an avatar square of side `size` whose top edge is at `top`, the stack shrunk to fit `avail`. */
function slotsAt(size: number, anchor: Anchor, count: number, top: number, avail: number): Slot[] {
  return stackSlots({
    base: { x: anchor.x * size, y: top + anchor.y * size, w: anchor.w * size, tilt: anchor.tilt },
    count,
    avail,
    per: resting(count),
  });
}

/** The height the stack maths reserves above the anchor for `count` hats of first width `w` (stackSlots' total). */
function stackHeight(w: number, count: number): number {
  if (count === 0) return 0;
  let tot = w * 0.42;
  for (let i = 0; i < count; i++) tot += w * Math.pow(0.93, i) * 0.5;
  return tot;
}

/**
 * The room the page's stage gives a stack above its anchor, in avatar sides: stage.ts layout() (`size`, `acy`) and
 * slots() (`avail = max(60, anchor y − labelBottom)`) for a stage of w×h px whose label ends at `labelBottom`.
 */
export function pageStackRoom(o: { w: number; h: number; labelBottom: number; anchorY: number }): number {
  const size = Math.min(Math.min(o.w, 520) * 0.54, o.h * 0.26, 270), acy = o.h * 0.565;
  const anchorAt = acy - size / 2 + o.anchorY * size;
  return Math.max(60, anchorAt - o.labelBottom) / size;
}

/**
 * The tall picture's layout: the avatar square (side `size`) under `head` px of head-room, and the hats' slots on it.
 * The stack gets the page's room (`room`, in avatar sides; unlimited when omitted), so hats are as big relative to the
 * avatar as on the page; the head-room grows to hold the stack (plus TOP_MARGIN), up to MAX_HEAD_ROOM, beyond which
 * the stack shrinks to fit. Bottom hat first.
 */
export function tallLayout(o: { size: number; anchor: Anchor; count: number; room?: number }): { head: number; slots: Slot[] } {
  const { size, anchor, count } = o, maxHead = size * MAX_HEAD_ROOM, margin = size * TOP_MARGIN;
  const avail = Math.min((o.room ?? Infinity) * size, anchor.y * size + maxHead - margin);
  const height = Math.min(avail, stackHeight(anchor.w * size, count));
  const head = Math.min(maxHead, Math.max(0, height - anchor.y * size + margin));
  return { head, slots: slotsAt(size, anchor, count, head, avail) };
}

/** Where the hats go on the tall picture (see tallLayout), in its pixels: y counts from the top of the head-room. */
export function avatarLayout(o: { size: number; anchor: Anchor; count: number; room?: number }): Slot[] {
  return tallLayout(o).slots;
}

/* ---------- drawing (browser only) ---------- */

export interface ExportHat { spec: HatSpec; image: HatImage | null }

export const aborted = () => new DOMException('aborted', 'AbortError');

/** An image from `url`, decoded; rejects after LOAD_LIMIT_MS or when `signal` aborts (its timer is cleared either way). */
export function loadImage(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(aborted()); return; }
    const im = new Image();
    im.decoding = 'async';
    let settled = false;
    const finish = (err: Error | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (err) { im.src = ''; reject(err); } else resolve(im);
    };
    const onAbort = () => finish(aborted());
    const timer = setTimeout(() => finish(new Error('timeout')), LOAD_LIMIT_MS);
    signal?.addEventListener('abort', onAbort);
    im.src = url;
    im.decode().then(
      () => finish(im.naturalWidth && im.naturalHeight ? null : new Error('empty')),
      (e: unknown) => finish(e instanceof Error ? e : new Error('decode')),
    );
  });
}

export function canvas(w: number, h: number, readBack = true): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: readBack });
  if (!g) throw new Error('no canvas');
  g.imageSmoothingQuality = 'high';
  return { c, g };
}
/** Gives a canvas's memory back at once (Safari keeps it until collected otherwise, and caps the total). */
export function release(c: HTMLCanvasElement): void { c.width = 0; c.height = 0; }

/** Decode the avatar and each hat only once, even when the editor redraws during a drag. */
export async function loadPortrait(avatarUrl: string, hats: ExportHat[], signal?: AbortSignal) {
  const [avatar, ...pictures] = await Promise.all([
    loadImage(avatarUrl, signal),
    ...hats.map(async ({ image }) => {
      if (!image) return null;
      // Keep the starter artwork consistent with the preview. Offer a retry instead of another design.
      if (image.url.startsWith('/knits/')) return loadImage(image.url, signal);
      return loadImage(image.url, signal).catch(() => null);
    }),
  ]);
  if (signal?.aborted) throw aborted();
  const skins: Skin[] = hats.map((h, i) => {
    const img = pictures[i] ?? null, im = h.image;
    return img && im ? { spec: h.spec, img, meta: im, mix: 1 } : { spec: h.spec, img: null, meta: null, mix: 0 };
  });
  return { avatar: avatar!, skins };
}

/** The first row of `c` holding a hat pixel, or Infinity. */
function firstHatRow(c: HTMLCanvasElement, g: CanvasRenderingContext2D): number {
  const d = g.getImageData(0, 0, c.width, c.height).data, row = c.width * 4;
  for (let i = 3; i < d.length; i += 4) if (d[i]! >= SOLID) return Math.floor(i / row);
  return Infinity;
}

/**
 * Lays the stack out on `scratch` (hats only) with its avatar square's top at `top`, starting with `avail` room, and
 * shrinks the room until no hat pixel lies within `margin` of the top edge. Returns the slots and the first hat row.
 */
function fitStack(scratch: { c: HTMLCanvasElement; g: CanvasRenderingContext2D }, size: number, top: number, anchor: Anchor, skins: Skin[], avail: number, margin: number): { slots: Slot[]; first: number } {
  const { c, g } = scratch;
  for (let i = 0; ; i++) {
    const slots = slotsAt(size, anchor, skins.length, top, avail);
    g.clearRect(0, 0, c.width, c.height);
    slots.forEach((q, k) => { const s = skins[k]; if (s) drawSkin(g, s, q.x, q.y, q.w, q.a); });
    const first = firstHatRow(c, g);
    if (first >= margin || i >= MAX_TRIES) return { slots, first };
    avail *= SHRINK;
  }
}

export function toPng(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob(b => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
}

export type AvatarShape = 'square' | 'tall';

export interface AvatarRender {
  avatarUrl: string; anchor: Anchor; hats: ExportHat[];
  /** The page's room for the stack, in avatar sides (pageStackRoom); unlimited when omitted. */
  room?: number;
  size?: number;
  /** A saved single-hat composition, or null for automatic fitting. */
  fit?: PortraitFit | null;
}

/** A prepared picture: everything loaded and laid out; png() draws and encodes one shape. release() lets go of it all. */
export interface AvatarRenderer {
  /** The tall picture differs from the square one (some hat reaches above the avatar). */
  hasTall: boolean;
  /** The default shape for a profile picture. */
  defaultShape: AvatarShape;
  /** How far the tall picture's hats reach above the avatar square, as a fraction of its side. */
  headRatio: number;
  png(shape: AvatarShape): Promise<Blob>;
  /**
   * Draws the tall picture's content on `g` without its head-room fill: the avatar square at (x, y), side `side`, its
   * corners rounded by `radius`, then the hats as in the tall picture (up to headRatio·side above y), each with a soft
   * shadow `shadow` device px wide.
   */
  drawOn(g: CanvasRenderingContext2D, x: number, y: number, side: number, o?: { radius?: number; shadow?: number }): void;
  release(): void;
}

/**
 * Single-hat exports never measure or shrink a stack. The optional group souvenir still
 * uses the old stack layout; its tall PNG sits on the same knitted cloth as the patch.
 */
export async function prepareAvatar(o: AvatarRender, signal?: AbortSignal): Promise<AvatarRenderer> {
  const size = Math.round(o.size ?? EXPORT_SIZE);
  const stack = o.hats.length > 1 && o.fit === undefined;
  const fit = o.fit ?? defaultFit(o.anchor);
  let images: Awaited<ReturnType<typeof loadPortrait>> | null =
    await loadPortrait(o.avatarUrl, stack ? o.hats : o.hats.slice(-1), signal);
  let head = 0, slots: Slot[] = [];
  if (stack) {
    const maxHead = Math.round(size * MAX_HEAD_ROOM), margin = Math.round(size * TOP_MARGIN);
    const scratch = canvas(size, size + maxHead);
    try {
      const avail = Math.min((o.room ?? Infinity) * size, o.anchor.y * size + maxHead - margin);
      const measured = fitStack(scratch, size, maxHead, o.anchor, images.skins, avail, margin);
      head = measured.first === Infinity ? 0 : Math.min(maxHead, Math.max(0, maxHead - measured.first + margin));
      slots = measured.slots.map(q => ({ ...q, y: q.y - maxHead }));
    } finally { release(scratch.c); }
  }

  const renderer: AvatarRenderer = {
    hasTall: stack && head > 0,
    defaultShape: 'square',
    headRatio: head / size,
    drawOn(g, x, y, side, d = {}) {
      if (!images) throw new Error('released');
      if (!stack) {
        drawPortrait(g, images.avatar, images.skins[0] ?? null, fit, x, y, side, d.radius);
        return;
      }
      const k = side / size, [sx, sy, sd] = square(images.avatar), shadow = d.shadow ?? 0;
      g.save();
      rrect(g, x, y, side, side, d.radius ?? 0); g.clip();
      g.fillStyle = '#fff5db'; g.fillRect(x, y, side, side);
      g.drawImage(images.avatar, sx, sy, sd, sd, x, y, side, side);
      g.restore();
      slots.forEach((q, i) => {
        const skin = images?.skins[i]; if (!skin) return;
        g.save();
        if (shadow > 0) { g.shadowColor = 'rgba(0,0,0,.3)'; g.shadowBlur = shadow; g.shadowOffsetY = shadow / 2; }
        drawSkin(g, skin, x + q.x * k, y + q.y * k, q.w * k, q.a);
        g.restore();
      });
    },
    async png(shape) {
      if (!images) throw new Error('released');
      const souvenir = shape === 'tall' && stack;
      const { c, g } = canvas(size, size + (souvenir ? head : 0), false);
      try {
        if (souvenir) {
          const inset = size * 0.045;
          g.drawImage(patchFrame(), 0, 0, size, c.height);
          renderer.drawOn(g, inset, head + inset, size - inset * 2, { radius: size * 0.055, shadow: size * 0.012 });
        } else {
          drawPortrait(g, images.avatar, images.skins.at(-1) ?? null, fit, 0, 0, size);
        }
        return await toPng(c);
      } finally { release(c); }
    },
    release() { images = null; },
  };
  return renderer;
}

/** One picture of the avatar wearing `hats`: the square one by default (see prepareAvatar). */
export async function renderAvatarPng(o: AvatarRender & { shape?: AvatarShape }): Promise<Blob> {
  const r = await prepareAvatar(o);
  try { return await r.png(o.shape ?? 'square'); } finally { r.release(); }
}
