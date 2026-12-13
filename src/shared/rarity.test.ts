import { describe, expect, test } from 'vitest';
import { pickRarity, RARITIES, RARITY_ODDS, rarityRank } from '@/shared/rarity';

describe('rarity', () => {
  test('pickRarity walks the table in tier order', () => {
    expect(pickRarity('preset', 0.999)).toBe('N');
    expect([0, 0.739, 0.74, 0.959, 0.96, 0.989, 0.99, 0.9989, 0.999, 0.9999].map(u => pickRarity('word', u)))
      .toEqual(['N', 'N', 'R', 'R', 'SR', 'SR', 'SSR', 'SSR', 'UR', 'UR']);
    expect([0, 0.599, 0.6, 0.879, 0.88, 0.979, 0.98, 0.9999].map(u => pickRarity('avatar', u))).toEqual(['R', 'R', 'SR', 'SR', 'SSR', 'SSR', 'UR', 'UR']);
  });
  test('odds sum to 1 for every source', () => {
    for (const t of Object.values(RARITY_ODDS)) expect(Object.values(t).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });
  test('u outside [0, 1) is clamped, and rounding past the total gives the last tier with odds', () => {
    expect(pickRarity('avatar', -5)).toBe('R');
    expect(pickRarity('avatar', 7)).toBe('UR');
    expect(pickRarity('word', 1)).toBe('UR');
    expect(pickRarity('preset', 1)).toBe('N');
  });
  test('rarityRank is the index in tier order', () => {
    expect(RARITIES.map(rarityRank)).toEqual([0, 1, 2, 3, 4]);
  });
});
