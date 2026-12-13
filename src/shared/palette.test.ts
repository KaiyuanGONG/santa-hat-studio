import { hex2rgb, rgb2hsl } from './color';
import { derive, paletteFromPixels } from './palette';

test('teal avatar keeps Christmas red', () => {
  const p = derive('#2F9A94', '#F4AD4C');
  expect(p.xmas).toBe('#D8404F'); expect(p.xmasInk).toBe('#FFF8EA'); expect(Math.round(p.hue)).toBe(177);
  const [, , l] = rgb2hsl(...hex2rgb(p.bg)); expect(l).toBeGreaterThanOrEqual(35); expect(l).toBeLessThanOrEqual(51);
});
test('reddish avatar switches the accent to gold', () => {
  const p = derive('#E58AA3', '#3B2A4A');
  expect(p.xmas).toBe('#F2B83B'); expect(p.xmasInk).toBe(p.ink);
  expect(Math.abs(p.hue2 - ((p.hue + 180) % 360))).toBeLessThan(1);   // accent hue too close → complement
});
test('grey or empty pixels still give a usable palette', () => {
  expect(() => derive('#808080', '#808080')).not.toThrow();
  const p = paletteFromPixels(new Uint8ClampedArray(40 * 40 * 4));   // fully transparent
  expect(p.bg).toMatch(/^#[0-9a-f]{6}$/i);
});
