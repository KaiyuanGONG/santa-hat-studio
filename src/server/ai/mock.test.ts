import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import sharp from 'sharp';
import { PRESETS } from '@/shared/hats/kit';
import { finishHat } from '../images';
import { mockAI, mockHatPng, mockHue } from './mock';
import { getAI, setAIForTests } from './index';

const png = new Uint8Array([1]);
beforeEach(() => { vi.stubEnv('AI_PROVIDER', 'mock'); setAIForTests(null); });
afterEach(() => { vi.unstubAllEnvs(); setAIForTests(null); });

describe('mock AI', () => {
  test('analyzer returns the fixed cartoon analysis', async () => {
    expect(await mockAI().analyzer.analyze(png)).toEqual({ v: 1, subject: 'cartoon', hasHead: true, eyeLineY: 0.58, headLeftX: 0.22, headRightX: 0.78, tiltDeg: 0, traits: 'orange cartoon cat', flagged: false, flagReason: '' });
  });
  test('a detailed photo does not lock every mock request to the demo cat silhouette', async () => {
    const picture = await sharp(Buffer.from('<svg width="64" height="64"><rect width="32" height="64" fill="white"/></svg>')).png().toBuffer();
    expect((await mockAI().analyzer.analyze(picture)).traits).toBe('varied tones');
  });
  test('all five local styles yield distinct transparent outlines with a usable cuff', async () => {
    const maker = mockAI().makers[0], signal = new AbortController().signal;
    const outlines = new Set<string>();
    for (const shape of ['pointy', 'beanie', 'fisherman', 'beret', 'earflap'] as const) {
      const design = { ...PRESETS.love, shape, pattern: shape === 'fisherman' ? 'plain' as const : 'fair' as const };
      const raw = await maker.fromAvatar(png, signal, design);
      const alpha = await sharp(raw).resize(48, 48).extractChannel('alpha').raw().toBuffer();
      outlines.add(alpha.toString('base64'));
      expect(alpha[0]).toBe(0);
      expect(alpha[24 * 48 + 24]).toBeGreaterThan(240);
      const { image } = await finishHat(raw, shape);
      expect(image.bw).toBe(300);
      expect(image.ax).toBeGreaterThanOrEqual(145);
      expect(image.ax).toBeLessThan(image.w * 0.65);
      if (shape === 'earflap') expect(image.ay).toBeLessThan(image.h * 0.8);
      if (shape === 'fisherman') expect(image.h).toBeLessThan(image.w * 0.85);
    }
    expect(outlines.size).toBe(5);
  }, 15_000);
  test('a word design can switch from plain yarn to a patterned cone without changing shape', async () => {
    const maker = mockAI().makers[0], signal = new AbortController().signal;
    const plain = await maker.fromWord('snow', signal, PRESETS.classic);
    const jacquard = await maker.fromWord('snow', signal, { ...PRESETS.classic, pattern: 'fair' });
    expect(Buffer.from(plain).equals(Buffer.from(jacquard))).toBe(false);
    expect((await finishHat(plain, 'pointy')).image).toEqual((await finishHat(jacquard, 'pointy')).image);
  });
  test('a solid knit has no accent-coloured cuff even if design metadata contains a second dye', async () => {
    const design = { ...PRESETS.classic, shape: 'fisherman' as const, body: '#f5f5f5', brim: '#991122', accent: '#a40044' };
    const raw = await mockHatPng('white', design);
    const pixels = await sharp(raw).resize(64, 64).removeAlpha().raw().toBuffer();
    for (let i = 0; i < pixels.length; i += 3) {
      if (pixels[i] !== pixels[i + 1] || pixels[i] !== pixels[i + 2]) throw new Error('unexpected accent yarn');
    }
  });
  test('maker returns a 1024px transparent hat-shaped png, dyed per source and the same for the same source', async () => {
    const m = mockAI().makers[0]!, signal = new AbortController().signal;
    const out = await m.fromWord('x', signal);
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height, info.channels]).toEqual([1024, 1024, 4]);
    const at = (x: number, y: number) => [...data.subarray((y * 1024 + x) * 4, (y * 1024 + x) * 4 + 4)];
    expect(at(5, 5)[3]).toBe(0);                      // transparent around the hat
    expect(at(512, 500)[3]).toBeGreaterThan(240);     // the hat's body is opaque
    const [r, g, b] = at(512, 500);
    expect(Math.max(r!, g!, b!) - Math.min(r!, g!, b!)).toBeGreaterThan(40);   // dyed, not the white template
    expect(Buffer.from(await m.fromWord('x', signal)).equals(Buffer.from(out))).toBe(true);
    expect(mockHue('word:x')).not.toBe(mockHue('word:y'));
    const avatar = await m.fromAvatar(new Uint8Array([1, 2, 3]), signal);
    expect(Buffer.from(avatar).equals(Buffer.from(out))).toBe(false);
  });
  test('the image pipeline reads the mock hat as a hat: a cuff near the bottom, the full 300-unit width', async () => {
    const { image } = await finishHat(await mockHatPng('word:x'));
    expect(image.bw).toBe(300);
    expect(image.h).toBeGreaterThan(image.bw * 0.8);
  });
  // env is read once per module instance, so each env-dependent case loads a fresh copy.
  const freshMock = async () => { vi.resetModules(); return (await import('./mock')).mockAI(); };
  test('maker throws when MOCK_AI_FAIL', async () => {
    vi.stubEnv('MOCK_AI_FAIL', '1');
    await expect((await freshMock()).makers[0].fromAvatar(png, new AbortController().signal)).rejects.toThrow();
  });
  test('maker honours abort while waiting', async () => {
    vi.stubEnv('MOCK_AI_DELAY_MS', '5000');
    const c = new AbortController(); const p = (await freshMock()).makers[0].fromWord('x', c.signal); c.abort();
    await expect(p).rejects.toThrow();
  });
  test('moderator blocks BLOCKME only', async () => {
    const m = mockAI().moderator;
    expect(await m.check({ text: 'hi BLOCKME' })).toEqual({ ok: false, reason: 'blocked' });
    expect(await m.check({ text: 'hello' })).toEqual({ ok: true });
  });
  test('getAI is the mock set by default, wrapped by the blocklist, and cached/stubbable', async () => {
    const ai = getAI();
    expect(getAI()).toBe(ai);
    expect(ai.makers.length).toBe(1);
    expect(await ai.moderator.check({ text: 'hello' })).toEqual({ ok: true });
    const stub = { analyzer: ai.analyzer, makers: [], moderator: ai.moderator };
    setAIForTests(stub);
    expect(getAI()).toBe(stub);
  });
});
