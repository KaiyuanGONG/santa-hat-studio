import sharp from 'sharp';
import { test, expect } from 'vitest';
import { recommendHat } from './recommend';
import { detectHead } from './locator/detect';
import { exampleFit, examples, localFit, transferFit } from './demoAvatar';
import { starterImage } from '@/shared/display';
import { headroom } from './fusionFrame';

const solid = (...rgb: number[]) => new Uint8ClampedArray(Array.from({ length: 16 }, () => [...rgb, 255]).flat());

test('suggest a contrasting yarn locally, with a shorter crown on close-ups', () => {
  expect(recommendHat(solid(45, 122, 74))).toBe('classic');
  expect(recommendHat(solid(230, 198, 171))).toBe('night');
  expect(recommendHat(solid(206, 93, 65))).toBe('pine');
  expect(recommendHat(solid(111, 111, 111))).toBe('oat');
  expect(recommendHat(solid(90, 163, 191))).toBe('classic'); // teal favours the red Santa hat
  expect(recommendHat(solid(90, 124, 191))).toBe('berry');
  expect(recommendHat(solid(206, 93, 65), { x: .6, y: .16, w: .8, tilt: 0, corner: false })).toBe('oat');
});

test('a blank picture prompts a line, and the sample tabby is found without a web request', async () => {
  expect(detectHead(new Uint8Array(132 * 132).fill(150))).toBeUndefined();
  const cat = await sharp('public/examples/tabby.webp').resize(132, 132).removeAlpha().greyscale().raw().toBuffer();
  const result = detectHead(cat);
  expect(result?.cat).toBe(true);
  expect(result?.x).toBeCloseTo(.52, 1);
  expect(result?.y).toBeCloseTo(.50, 1);
  const brim = localFit(result!, 'classic'), flap = localFit(result!, 'flap');
  expect(flap.w).toBeGreaterThan(brim.w * 1.4);
  expect(flap.y).toBeLessThan(brim.y);
  const adjusted = transferFit({ ...brim, y: brim.y + .025, w: brim.w * 1.15 }, brim, flap);
  expect(adjusted.w).toBeCloseTo(flap.w * 1.15);
  expect(adjusted.y).toBeCloseTo(flap.y + .025);
});

test('an oversized brim on the cat gets breathing room only when the crown needs it', () => {
  const shot = exampleFit(examples[1], 'flap');
  expect(headroom(shot, starterImage('flap'))).toBe(0);
  expect(headroom({ ...shot, y: .12, w: .9 }, starterImage('classic'))).toBeGreaterThan(.1);
  expect(headroom({ ...shot, y: .12, w: .9, mode: 'patch' }, starterImage('classic'))).toBe(0);
});
