import { describe, expect, test, vi } from 'vitest';
import { BLOCKLIST, withBlocklist } from './blocklist';

const png = new Uint8Array([1]);
const wrapped = () => {
  const inner = { check: vi.fn().mockResolvedValue({ ok: true }) };
  return { inner, m: withBlocklist(inner) };
};

describe('blocklist', () => {
  test.each(['skyscraper', 'sky stars', 'sky sea', 'spicy food', 'spice girls', 'price 14880', '二十六四', '去死亡谷', '阳台独自', '收藏独特', '新疆独特', '暴富', 'good luck'])(
    'harmless %j passes through to the moderator',
    async (text) => {
      const { inner, m } = wrapped();
      expect(await m.check({ text })).toEqual({ ok: true });
      expect(inner.check).toHaveBeenCalledTimes(1);
    },
  );

  const T = 'nigger';
  test('seed list starts with a long latin term', () => expect(BLOCKLIST[0]).toBe(T));
  test.each([
    ['upper case', T.toUpperCase()],
    ['full-width', 'ｎｉｇｇｅｒ'],
    ['spaced out', 'n i g g e r'],
    ['dotted', 'n.i.g.g.e.r'],
    ['in a sentence', 'you are a nigger lol'],
    ['cjk plain', '习近平'],
    ['cjk spaced', '习 近 平'],
    ['cjk zero-width', '习​近平'],
    ['short term as whole token', 'kys'],
    ['multi-word term', 'Heil  Hitler'],
  ])('blocked: %s', async (_name, text) => {
    const { inner, m } = wrapped();
    expect(await m.check({ text })).toEqual({ ok: false, reason: 'blocklist' });
    expect(inner.check).not.toHaveBeenCalled();
  });

  test('image-only checks pass through', async () => {
    const { inner, m } = wrapped();
    expect(await m.check({ png })).toEqual({ ok: true });
    expect(inner.check).toHaveBeenCalledWith({ png });
  });
});
