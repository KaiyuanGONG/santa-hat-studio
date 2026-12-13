import { describe, expect, test } from 'vitest';
import type { Rarity } from '@/shared/rarity';
import { achievements, pageScore, tierCounts } from '@/shared/score';

type Source = 'avatar' | 'word' | 'preset';
const g = (rarity: Rarity, self = false, source: Source = 'avatar') => ({ self, hat: { rarity, source } });

describe('score', () => {
  test('score ignores the self gift', () => {
    expect(pageScore([g('N', true), g('R'), g('SSR'), g('UR')])).toBe(243);
    expect(tierCounts([g('N', true), g('R'), g('R'), g('UR')])).toEqual({ N: 0, R: 2, SR: 0, SSR: 0, UR: 1 });
    expect(achievements([g('N', true)])).toEqual([]);
    expect(achievements([g('R'), g('SR'), g('SSR')])).toEqual(expect.arrayContaining(['first', 'three', 'sr', 'ssr', 'threeAvatars']));
    expect(achievements([g('N', false, 'preset'), g('R'), g('SR'), g('SSR'), g('UR')])).toContain('allTiers');
  });
  test('count achievements step at 1, 3, 10 and 25 friend gifts', () => {
    const n = (k: number) => achievements(Array.from({ length: k }, () => g('N', false, 'preset')));
    expect(n(1)).toEqual(['first']);
    expect(n(3)).toEqual(['first', 'three']);
    expect(n(10)).toEqual(['first', 'three', 'ten']);
    expect(n(25)).toEqual(['first', 'three', 'ten', 'twentyfive']);
  });
  test('ur and threeAvatars', () => {
    expect(achievements([g('UR')])).toEqual(['first', 'ur']);
    expect(achievements([g('N', false, 'word'), g('N', false, 'word'), g('R'), g('R'), g('R', true)])).not.toContain('threeAvatars');
  });
});
