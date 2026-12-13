import { hsl2hex, mix, rgb2hsl, shade } from './color';

test('conversions', () => {
  expect(hsl2hex(0, 100, 50)).toBe('#ff0000');
  expect(shade('#808080', -0.5)).toBe('#404040');
  expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
  const [h, s, l] = rgb2hsl(47, 154, 148); expect(Math.round(h)).toBe(177); expect(Math.round(s)).toBe(53); expect(Math.round(l)).toBe(39);
});
