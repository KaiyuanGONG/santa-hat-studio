import { createHmac } from 'node:crypto';
import { expect, test } from 'vitest';
import { pickRarity, type Rarity } from '@/shared/rarity';
import { env } from './env';
import { rollRarity } from './rarity';

test('rollRarity is stable per source hash and device, and respects the tables', () => {
  expect(rollRarity('avatar', 'abc', 'a')).toBe(rollRarity('avatar', 'abc', 'a'));
  expect(rollRarity('preset', 'preset:classic', 'a')).toBe('N');
  const tiers = Array.from({ length: 4000 }, (_, i) => rollRarity('avatar', 'h' + i, 'a'));
  const share = (r: Rarity) => tiers.filter(t => t === r).length / tiers.length;
  expect(share('N')).toBe(0); expect(share('R')).toBeGreaterThan(0.55); expect(share('UR')).toBeGreaterThan(0.008); expect(share('UR')).toBeLessThan(0.04);
});

test('the first six HMAC bytes cover the exact source, normalized content and device tuple', () => {
  for (const source of ['avatar', 'word'] as const) {
    for (const [hash, device] of [['word:好运', 'a'], ['abc', 'b:c'], ['abc:b', 'c'], ['word:"雪"', 'abc']]) {
      const input = 'rarity:v2:' + JSON.stringify([source, hash, device]);
      const u = createHmac('sha256', env.deviceSecret).update(input).digest().readUIntBE(0, 6) / 2 ** 48;
      expect(rollRarity(source, hash, device)).toBe(pickRarity(source, u));
    }
  }
});

test('independent draws for the same word can differ or tie', () => {
  const tiers = Array.from({ length: 100 }, (_, i) => rollRarity('word', 'word:好运', 'device-' + i));
  expect(new Set(tiers).size).toBeGreaterThan(1);
  expect(new Set(tiers).size).toBeLessThan(tiers.length);
});
