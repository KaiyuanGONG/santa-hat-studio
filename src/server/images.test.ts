import sharp from 'sharp';
import { describe, expect, test } from 'vitest';
import { avatarKey, finishHat, hatKey, normalizeAvatar } from './images';

const clear = { r: 0, g: 0, b: 0, alpha: 0 };

describe('normalizeAvatar', () => {
  test('avatar is squared, re-encoded and hashed', async () => {
    const jpg = await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#2f9a94' } })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Copyright: 'x' } } })
      .toBuffer();
    const out = await normalizeAvatar(jpg);
    const meta = await sharp(out.webp).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([1024, 1024, 'webp']);
    expect(meta.exif).toBeUndefined();
    expect(out.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(out.rgba40.length).toBe(40 * 40 * 4);
    expect((await sharp(out.png512).metadata()).width).toBe(512);
    expect(avatarKey(out.hash, 'abcdefg')).toMatch(/^a\/[0-9a-f]{64}\.webp$/);
    expect(avatarKey(out.hash, 'abcdefg')).not.toBe(avatarKey(out.hash, 'abcdefh'));
  });

  test.each([
    ['not an image', Buffer.from('%PDF-1.7 hello')],
    ['empty', Buffer.alloc(0)],
    ['too large', Buffer.alloc(8_000_001)],
  ])('rejects %s', async (_n, buf) => {
    await expect(normalizeAvatar(buf)).rejects.toMatchObject({ code: 'bad_image', status: 400 });
  });

  test('a picture over 24 megapixels is refused before decoding; one of exactly 24 megapixels is accepted', async () => {
    const png = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#2f9a94' } }).png({ compressionLevel: 9 }).toBuffer();
    await expect(normalizeAvatar(await png(5000, 4801))).rejects.toMatchObject({ code: 'bad_image', status: 400 });   // 24.005 MP
    await expect(normalizeAvatar(await png(5000, 4800))).resolves.toMatchObject({ hash: expect.any(String) });       // 24 MP
  }, 20_000);

  test('a tiny or animated image becomes one still square', async () => {
    const gif = await sharp({ create: { width: 3, height: 3, channels: 4, background: '#f00' } }).gif().toBuffer();
    expect((await sharp((await normalizeAvatar(gif)).webp).metadata()).pages ?? 1).toBe(1);
  });
});

describe('finishHat', () => {
  test('ear panels survive the crop without pulling the forehead anchor below the band', async () => {
    const hat = await sharp(Buffer.from(`<svg width="800" height="800">
      <rect x="100" y="100" width="600" height="450" fill="red"/>
      <rect x="120" y="550" width="90" height="120" fill="green"/>
      <rect x="600" y="550" width="80" height="80" fill="green"/>
    </svg>`)).png().toBuffer();
    const { image, webp } = await finishHat(hat, 'earflap');
    expect(image).toMatchObject({ w: 300, h: 285, bw: 300, ax: 150 });
    expect(image.ay).toBeCloseTo(225 * 0.965);
    expect(await sharp(webp).metadata()).toMatchObject({ width: 600, height: 570, hasAlpha: true });
  });

  test('a beret anchors to its narrow band, preserving the wider offset crown', async () => {
    const hat = await sharp(Buffer.from(`<svg width="800" height="600">
      <rect x="40" y="50" width="690" height="460" fill="red"/>
      <rect x="160" y="510" width="500" height="40" fill="green"/>
    </svg>`)).png().toBuffer();
    const { image } = await finishHat(hat, 'beret');
    expect(image).toMatchObject({ w: 414, h: 300, bw: 300, ax: 222 });
  });

  test('hat cut-out is trimmed and anchored at its cuff', async () => {
    const hat = await sharp({ create: { width: 1024, height: 1024, channels: 4, background: clear } })
      .composite([
        { input: await sharp({ create: { width: 600, height: 500, channels: 4, background: '#d8404f' } }).png().toBuffer(), left: 212, top: 300 },
      ])
      .png()
      .toBuffer();
    const { image, webp } = await finishHat(hat);
    expect(image.bw).toBe(300);
    expect(image.w).toBe(300);
    expect(image.h).toBe(250);
    expect(image.ax).toBeCloseTo(150, 0);
    expect(image.ay).toBeCloseTo(250 * 0.965, 0);
    const meta = await sharp(webp).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([600, 500, 'webp']);
    expect(hatKey(webp)).toMatch(/^h\/[0-9a-f]{24}\.webp$/);
  });

  test('stores up to 2x the metadata pixels and anchors at the cuff, not the box centre', async () => {
    const block = (width: number, height: number) => sharp({ create: { width, height, channels: 4, background: '#d8404f' } }).png().toBuffer();
    const hat = await sharp({ create: { width: 1024, height: 1024, channels: 4, background: clear } })
      .composite([
        { input: await block(400, 300), left: 612, top: 300 },
        { input: await block(600, 100), left: 162, top: 600 },
      ])
      .png()
      .toBuffer();
    const { image, webp } = await finishHat(hat);
    expect(image.bw).toBe(300);
    expect(image.ax).toBeCloseTo(150, 0);
    const meta = await sharp(webp).metadata();
    expect(Math.abs(meta.width! - 2 * image.w)).toBeLessThanOrEqual(1);
    expect(Math.abs(meta.height! - 2 * image.h)).toBeLessThanOrEqual(1);
    expect(meta.hasAlpha).toBe(true);
  });

  test('never upscales beyond the source pixels', async () => {
    const hat = await sharp({ create: { width: 256, height: 256, channels: 4, background: clear } })
      .composite([{ input: await sharp({ create: { width: 200, height: 150, channels: 4, background: '#d8404f' } }).png().toBuffer(), left: 20, top: 40 }])
      .png()
      .toBuffer();
    const { image, webp } = await finishHat(hat);
    expect(image.bw).toBe(300);
    expect((await sharp(webp).metadata()).width).toBe(200);
  });

  test('a hat with a tiny cuff is capped at 1200 px and reports the real cuff width', async () => {
    // tall thin spike: 16 px wide, 240 px high -> naive scale ~19x
    const hat = await sharp({ create: { width: 256, height: 256, channels: 4, background: clear } })
      .composite([{ input: await sharp({ create: { width: 16, height: 240, channels: 4, background: '#d8404f' } }).png().toBuffer(), left: 100, top: 8 }])
      .png()
      .toBuffer();
    const { image } = await finishHat(hat);
    expect(Math.max(image.w, image.h)).toBeLessThanOrEqual(1200);
    expect(image.bw).toBeLessThan(300);
  });

  test.each([
    ['fully transparent', clear],
    ['fully opaque', { r: 9, g: 9, b: 9, alpha: 1 }],
  ])('rejects a %s "hat"', async (_n, background) => {
    const png = await sharp({ create: { width: 256, height: 256, channels: 4, background } }).png().toBuffer();
    await expect(finishHat(png)).rejects.toMatchObject({ code: 'bad_image', status: 422 });
  });

  test('rejects bytes that are not an image', async () => {
    await expect(finishHat(Buffer.from('nope'))).rejects.toMatchObject({ code: 'bad_image', status: 422 });
  });
});
