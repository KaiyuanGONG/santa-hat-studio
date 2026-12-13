import sharp from 'sharp';
import { beforeAll, describe, expect, test } from 'vitest';
import { PRESETS } from '@/shared/hats/kit';
import { hatFromWord } from '@/shared/hats/fromWord';
import { hatGeometry } from '@/shared/hats/render';
import { derive } from '@/shared/palette';
import { hex2rgb } from '@/shared/color';
import type { Anchor } from '@/shared/types';
import { finishHat } from './images';
import { composeOgImage, defaultOgImage, iconImage, kitHat, ogLayout, type OgHat } from './ogImage';

const BG = '#2F6FB0';
const AVATAR_BLUE = '#1E3C8C';
const HAT_RED = '#D8202E';
const ANCHOR: Anchor = { x: 0.5, y: 0.3, w: 0.6, tilt: 0, corner: false };

let avatar: Buffer;
let red: OgHat;

/** A plain red hat (a dome on a wider cuff) through the real finishing step, as an AI picture would be stored. */
async function redHat(): Promise<OgHat> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400">
    <path d="M80 300 Q80 60 200 60 Q320 60 320 300 Z" fill="${HAT_RED}"/><rect x="60" y="290" width="280" height="60" rx="12" fill="${HAT_RED}"/></svg>`;
  const { webp, image } = await finishHat(await sharp(Buffer.from(svg)).png().toBuffer());
  return { webp, image };
}

async function pixel(png: Uint8Array, x: number, y: number): Promise<[number, number, number]> {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (Math.round(y) * info.width + Math.round(x)) * 3;
  return [data[i]!, data[i + 1]!, data[i + 2]!];
}
const raw = async (png: Uint8Array) => (await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })).data;
const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

beforeAll(async () => {
  avatar = await sharp({ create: { width: 512, height: 512, channels: 3, background: AVATAR_BLUE } }).png().toBuffer();
  red = await redHat();
});

describe('composeOgImage', () => {
  test('a 1200×630 PNG: the hat is red inside its area, the corner is the knitted border', async () => {
    const png = await composeOgImage({ avatar, hats: [red], anchor: ANCHOR, bg: BG });
    const meta = await sharp(png).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['png', 1200, 630]);

    // A point on the hat's axis, a third of its height above the cuff's bottom-centre.
    const { slot, q } = ogLayout(ANCHOR, [red.image]).hats[0]!;
    const up = red.image.h * q * 0.33;
    const inHat = await pixel(png, slot.x + Math.sin(slot.a) * up, slot.y - Math.cos(slot.a) * up);
    expect(dist(inHat, hex2rgb(HAT_RED))).toBeLessThan(40);

    // The corner is the lighter knitted border in the page palette: near bgLift, far from the hat and the avatar.
    const corner = await pixel(png, 4, 4);
    expect(dist(corner, hex2rgb(derive(BG, BG).bgLift))).toBeLessThan(60);
    expect(dist(corner, hex2rgb(HAT_RED))).toBeGreaterThan(100);
    expect(dist(corner, hex2rgb(AVATAR_BLUE))).toBeGreaterThan(60);
  });

  test('the avatar is 420 px when there are no hats, centred, with rounded corners', async () => {
    const png = await composeOgImage({ avatar, hats: [], anchor: ANCHOR, bg: BG });
    const L = ogLayout(ANCHOR, []);
    expect(L.size).toBe(420);
    expect(L.x0).toBe(600 - 210);
    expect(dist(await pixel(png, L.x0 + 210, L.y0 + 300), hex2rgb(AVATAR_BLUE))).toBeLessThan(10);
    expect(dist(await pixel(png, L.x0 + 20, L.y0 + 20), hex2rgb(AVATAR_BLUE))).toBeGreaterThan(30);   // rounded corner
  });

  test('legacy stacks use only their last hat and never shrink the avatar or rotate the brim', () => {
    const L = ogLayout(ANCHOR, [red.image, red.image]);
    expect(L.size).toBe(420);
    expect(L.hats).toHaveLength(1);
    expect(L.hats[0].slot).toEqual({ x: L.x0 + 0.5 * L.size, y: L.y0 + 0.3 * L.size, w: 0.6 * L.size, a: 0 });
  });

  test('a custom square crop is panned and zoomed under the saved tilted brim', async () => {
    const split = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#00ff00"/><rect width="256" height="512" fill="#1e3c8c"/></svg>');
    const fit = { mode: 'photo' as const, zoom: 2, dx: 0.5, dy: 0, x: 0.68, y: 0.66, w: 0.39, tilt: 0.26 };
    const png = await composeOgImage({ avatar: split, hats: [red], anchor: ANCHOR, bg: BG, fit });
    const L = ogLayout(ANCHOR, [red.image], fit);
    expect(L.hats[0].slot.a).toEqual(fit.tilt);
    expect(dist(await pixel(png, L.x0 + L.size * 0.75, L.y0 + L.size * 0.85), hex2rgb(AVATAR_BLUE))).toBeLessThan(12);
    expect(dist(await pixel(png, L.x0 + L.size * 0.68, L.y0 + L.size * 0.55), hex2rgb(HAT_RED))).toBeLessThan(30);
  });

  test('a clipped forehead gets the same patch window and a visible brim above the eyes', async () => {
    const anchor = { ...ANCHOR, y: 0.08, w: 0.94 };
    const png = await composeOgImage({ avatar, hats: [red], anchor, bg: BG });
    const L = ogLayout(anchor, [red.image]);
    expect(L.pose.mode).toBe('patch');
    const sample = async (x: number, y: number) => pixel(png, L.x0 + L.size * x, L.y0 + L.size * y);
    expect(dist(await sample(0.5, 0.65), hex2rgb(AVATAR_BLUE))).toBeLessThan(12);
    expect(dist(await sample(0.1, 0.65), hex2rgb(AVATAR_BLUE))).toBeGreaterThan(45);
    expect(dist(await sample(0.5, 0.38), hex2rgb(HAT_RED))).toBeLessThan(30);
  });

  const CORNER: Anchor = { x: 0.17, y: 0.11, w: 0.5, tilt: -0.42, corner: true };
  const cases = (): [string, Anchor, OgHat[]][] => [
    ['one ready-made hat', ANCHOR, [kitHat(PRESETS.classic)!]],
    ['a stack of three', ANCHOR, [kitHat(PRESETS.classic)!, red, kitHat(PRESETS.deer)!]],
    ['a corner anchor', CORNER, [kitHat(PRESETS.classic)!, red]],
  ];

  test('every square stays inside the chat card safe area, including tilted hats', () => {
    for (const [name, anchor, hats] of cases()) {
      const L = ogLayout(anchor, hats.map((h) => h.image));
      expect(L.x0, name).toBeGreaterThanOrEqual(285);
      expect(L.x0 + L.size, name).toBeLessThanOrEqual(915);
      expect(L.y0, name).toBeGreaterThanOrEqual(60);
      expect(L.y0 + L.size, name).toBeLessThanOrEqual(590);
      expect(L.size, name).toBe(420);
    }
  });

  test('safe area (pixels): within 60 px of the top, left and right edges the image is the bare background', { timeout: 15_000 }, async () => {
    const bare = await raw(await composeOgImage({ avatar, hats: [], anchor: ANCHOR, bg: BG }));
    for (const [name, anchor, hats] of cases()) {
      const img = await raw(await composeOgImage({ avatar, hats, anchor, bg: BG }));
      let worst = 0;
      for (let y = 0; y < 630; y++) for (let x = 0; x < 1200; x++) {
        if (y >= 60 && x >= 60 && x < 1140) continue;
        const i = (y * 1200 + x) * 3;
        worst = Math.max(worst, dist([img[i]!, img[i + 1]!, img[i + 2]!], [bare[i]!, bare[i + 1]!, bare[i + 2]!]));
      }
      expect(worst, name).toBeLessThan(45);   // the same fabric (palette rounding aside); a hat pixel would differ far more
    }
  });

  test('an unusable colour falls back to teal instead of reaching the SVG', async () => {
    const png = await composeOgImage({ avatar, hats: [], anchor: ANCHOR, bg: '"/><script>' });
    expect((await sharp(png).metadata()).height).toBe(630);
  });
});

describe('kitHat', () => {
  test('dynamic previews place the cuff, ear flaps, beret stem and folded pom at the canvas anchors', async () => {
    for (const word of ['素色短帽', '护耳帽', '贝雷帽', '撞色圣诞帽', '毛球帽']) {
      const spec = hatFromWord(word), { webp, image } = kitHat(spec);
      const { data, info } = await sharp(webp).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const alpha = (x: number, y: number) => data[(Math.round(image.ay + y) * info.width + Math.round(image.ax + x)) * 4 + 3];
      const { topperAt } = hatGeometry(spec, image.bw);
      if (spec.shape === 'earflap') {
        expect(alpha(0, 23)).toBe(0);
        for (const sign of [-1, 1]) expect(alpha(sign * 123, 23)).toBe(255);
      } else if (spec.shape === 'beret') {
        expect(alpha(topperAt.x - 6, topperAt.y - 15)).toBe(255);
      } else if (spec.shape === 'fisherman') {
        // A fixed three-row brim would leave a hole under the short crown.
        expect(alpha(0, -47)).toBe(255);
      } else {
        expect(alpha(topperAt.x, topperAt.y)).toBe(255);
      }
    }
  });

  test('ready-made sprites and bespoke knits both have renderable thumbnail art', async () => {
    for (const id of ['classic', 'shiba', 'girl', 'gold', 'love', 'deer'] as const) expect(kitHat(PRESETS[id])?.image.bw).toBe(300);
    expect(kitHat(hatFromWord('暴富'))).not.toBeNull();             // the gold preset under another name
    for (const spec of [PRESETS.cat, hatFromWord('橡皮擦')]) {
      const knit = kitHat(spec);
      const { width, height } = await sharp(knit.webp).metadata();
      expect([width, height]).toEqual([knit.image.w, knit.image.h]);
      expect((await sharp(knit.webp).stats()).channels[3]?.max).toBe(255);
    }
  });
});

describe('default image and icons', () => {
  test('the default preview is 1200×630; icons are square at the size asked', async () => {
    expect(await sharp(await defaultOgImage()).metadata()).toMatchObject({ format: 'png', width: 1200, height: 630 });
    for (const size of [512, 180, 32]) expect(await sharp(await iconImage(size)).metadata()).toMatchObject({ width: size, height: size });
  });
});
