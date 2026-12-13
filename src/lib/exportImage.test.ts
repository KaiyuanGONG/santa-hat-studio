import { vi } from 'vitest';
import { PRESETS } from '@/shared/hats/kit';
import { defaultFit } from '@/shared/portrait';
import { prepareAvatar, avatarLayout, MAX_HEAD_ROOM, pageStackRoom, tallLayout, TOP_MARGIN } from './exportImage';
import { stackSlots } from '@/shared/placement';
import type { Anchor } from '@/shared/types';

const SIZE = 1024;
const resting = (n: number) => Array.from({ length: n }, (_, i) => ({ th: (i % 2 ? -1 : 1) * 0.07, dy: 0, sq: 0 }));

/** The page's slots for the same anchor, in avatar pixels scaled to SIZE (stage.ts slots(): side `side`, `room` px). */
function pageSlots(anchor: Anchor, count: number, room: number) {
  return stackSlots({ base: { x: anchor.x * SIZE, y: anchor.y * SIZE, w: anchor.w * SIZE, tilt: anchor.tilt }, count, avail: room * SIZE, per: resting(count) });
}

// A 390 × 844 phone: the stage's avatar is 210 px, its top at 372 px; the label ends at about 257 px.
const PHONE = { w: 390, h: 844, labelBottom: 257 };

test('the page\'s room for the stack follows the stage\'s layout', () => {
  // size = min(390·0.54, 844·0.26, 270) = 210.6; anchor at 0.5654·844 − 105.3 + 0.08·210.6 = 388.7 px
  expect(pageStackRoom({ ...PHONE, anchorY: 0.08 })).toBeCloseTo((844 * 0.565 - 210.6 / 2 + 0.08 * 210.6 - 257) / 210.6, 5);
  // never less than the stage's 60 px floor
  expect(pageStackRoom({ w: 390, h: 844, labelBottom: 900, anchorY: 0.1 })).toBeCloseTo(60 / 210.6, 5);
});

test('three hats at a high anchor: every slot\'s top ≥ 0 and the hats are as wide as on the page', () => {
  const anchor: Anchor = { x: 0.5, y: 0.08, w: 0.6, tilt: 0, corner: false };
  const room = pageStackRoom({ ...PHONE, anchorY: anchor.y });
  const { head, slots } = tallLayout({ size: SIZE, anchor, count: 3, room });
  expect(slots).toHaveLength(3);
  expect(head).toBeGreaterThan(0);
  expect(head).toBeLessThanOrEqual(SIZE * MAX_HEAD_ROOM);
  const page = pageSlots(anchor, 3, room);
  slots.forEach((s, i) => {
    expect(s.y - s.w / 2).toBeGreaterThanOrEqual(0);     // the stack maths gives each hat half its cuff width of height
    expect(s.w).toBeCloseTo(page[i]!.w, 6);             // the page's size, relative to the avatar
    expect(s.a).toBeCloseTo(page[i]!.a, 6);
    expect(s.x).toBeCloseTo(page[i]!.x, 6);
    expect(s.y).toBeCloseTo(page[i]!.y + head, 6);       // the same place on the avatar, under the head-room
  });
  expect(avatarLayout({ size: SIZE, anchor, count: 3, room })).toEqual(slots);
});

test('the head-room grows with the stack, and stops at 60 %: then the stack shrinks to fit it', () => {
  const anchor: Anchor = { x: 0.5, y: 0.3, w: 0.5, tilt: 0, corner: false };
  const heads = [1, 2, 3].map(n => tallLayout({ size: SIZE, anchor, count: n }).head);
  expect(heads[1]!).toBeGreaterThan(heads[0]!);
  expect(heads[2]!).toBeGreaterThanOrEqual(heads[1]!);
  // a very tall stack with unlimited page room: capped head-room, the stack shrunk, every slot top still ≥ 0
  const big: Anchor = { x: 0.5, y: 0.08, w: 0.9, tilt: 0, corner: false };
  const { head, slots } = tallLayout({ size: SIZE, anchor: big, count: 3 });
  expect(head).toBeCloseTo(SIZE * MAX_HEAD_ROOM);
  expect(slots[0]!.w).toBeLessThan(0.9 * SIZE);
  for (const s of slots) expect(s.y - s.w / 2).toBeGreaterThanOrEqual(SIZE * TOP_MARGIN - 1e-6);
});

test('hats low on the head need no head-room', () => {
  const anchor: Anchor = { x: 0.5, y: 0.7, w: 0.3, tilt: 0, corner: false };
  const { head, slots } = tallLayout({ size: SIZE, anchor, count: 1 });
  expect(head).toBe(0);
  expect(slots[0]!.y).toBeCloseTo(0.7 * SIZE);
  expect(slots[0]!.w).toBeCloseTo(0.3 * SIZE);
});

test('a corner-mode anchor keeps the hat at the corner, at the page\'s size', () => {
  const anchor: Anchor = { x: 0.17, y: 0.11, w: 0.5, tilt: -0.42, corner: true };
  const room = pageStackRoom({ ...PHONE, anchorY: anchor.y });
  const { head, slots: [s] } = tallLayout({ size: SIZE, anchor, count: 1, room });
  expect(s!.x).toBeCloseTo(0.17 * SIZE);
  expect(s!.y).toBeCloseTo(head + 0.11 * SIZE);
  expect(s!.w).toBeCloseTo(pageSlots(anchor, 1, room)[0]!.w, 6);
  expect(s!.a).toBeCloseTo(-0.42 + 0.07);          // the anchor's tilt plus the page's resting tilt
  expect(s!.y - s!.w / 2).toBeGreaterThanOrEqual(0);
});

test('no hats: no slots and no head-room', () => {
  expect(tallLayout({ size: SIZE, anchor: { x: 0.5, y: 0.3, w: 0.5, tilt: 0, corner: false }, count: 0 })).toEqual({ head: 0, slots: [] });
});

test.each([
  { x: 0.17, y: 0.11, w: 0.5, tilt: -0.42, corner: true },
  { x: 0.45, y: 0.08, w: 0.94, tilt: 0.35, corner: false },
  { x: 0.5, y: 0.45, w: 0.4, tilt: 0, corner: false },
])('a profile picture never shrinks the hat into the top margin at y=$y', anchor => {
  const fit = defaultFit(anchor);
  expect(fit.w * SIZE).toBeGreaterThan(390);
  expect(fit.y).toBeGreaterThanOrEqual(0.25);
});

test('ordinary 1.1 export clips the crown, never the brim width, and uses no stack scratch canvas', async () => {
  const calls = { drawImage: vi.fn(), translate: vi.fn(), rotate: vi.fn() };
  const ctx = {
    ...calls, globalAlpha: 1, scale: vi.fn(), getTransform: () => ({ a: 1, b: 0 }), save() {}, restore() {}, beginPath() {}, moveTo() {}, closePath() {},
    arcTo() {}, clip() {}, fillRect() {},
  };
  const output: number[][] = [], files: string[] = [];
  class Picture {
    naturalWidth = 1200;
    naturalHeight = 1000;
    src = '';
    async decode() { files.push(this.src); }
  }
  vi.stubGlobal('Image', Picture);
  vi.stubGlobal('document', { createElement: () => ({
    width: 0, height: 0, getContext: () => ctx,
    toBlob(done: (blob: Blob) => void) {
      output.push([this.width, this.height]);
      done(new Blob(['picture'], { type: 'image/png' }));
    },
  }) });
  try {
    const anchor = { x: 0.5, y: 0.08, w: 0.93, tilt: 0.22, corner: false };
    const hat = { spec: PRESETS.classic, image: { url: 'selected', ax: 150, ay: 285, w: 300, h: 300, bw: 300 } };
    const fit = { ...defaultFit(anchor, 'photo'), zoom: 2, dx: 0.25, dy: -0.25 };
    const picture = await prepareAvatar({
      avatarUrl: 'avatar', anchor, hats: [{ ...hat, image: { ...hat.image, url: 'wall-only' } }, hat], fit,
    });
    expect(files).toEqual(['avatar', 'selected']);
    expect(picture.defaultShape).toBe('square');
    expect(picture.hasTall).toBe(false);
    expect(picture.headRatio).toBe(0);
    expect((await picture.png('square')).type).toBe('image/png');
    expect(output).toEqual([[1024, 1024]]);
    expect(calls.drawImage.mock.calls[0].slice(1)).toEqual([225, 375, 500, 500, 0, 0, 1024, 1024]);
    expect(ctx.scale).toHaveBeenCalledWith(1, 0.74);
    // Tint and ambient sampling use additional draws before the final worn layer.
    expect(calls.drawImage.mock.calls.at(-1)?.[3]).toBeCloseTo(0.93 * 1024);
    expect(calls.rotate).toHaveBeenCalledWith(anchor.tilt);
    expect(calls.translate).toHaveBeenCalledWith(fit.x * 1024, fit.y * 1024);
    picture.release();
    await expect(picture.png('square')).rejects.toThrow('released');
  } finally { vi.unstubAllGlobals(); }
});
