// A page's score and achievements, from the gifts it has received. The owner's own hat (self) never counts.
import { RARITIES, RARITY_POINTS, type Rarity } from '@/shared/rarity';

export type AchievementId = 'first' | 'three' | 'ten' | 'twentyfive' | 'sr' | 'ssr' | 'ur' | 'allTiers' | 'threeAvatars';
export const ACHIEVEMENT_IDS: readonly AchievementId[] = ['first', 'three', 'ten', 'twentyfive', 'sr', 'ssr', 'ur', 'allTiers', 'threeAvatars'];

type ScoreGift = { self: boolean; hat: { rarity: Rarity } };
type AchievementGift = { self: boolean; hat: { rarity: Rarity; source: 'avatar' | 'word' | 'preset' } };

export const pageScore = (gifts: ScoreGift[]): number =>
  gifts.reduce((sum, g) => (g.self ? sum : sum + RARITY_POINTS[g.hat.rarity]), 0);

export function tierCounts(gifts: ScoreGift[]): Record<Rarity, number> {
  const counts: Record<Rarity, number> = { N: 0, R: 0, SR: 0, SSR: 0, UR: 0 };
  for (const g of gifts) if (!g.self) counts[g.hat.rarity]++;
  return counts;
}

export function achievements(gifts: AchievementGift[]): AchievementId[] {
  const received = gifts.filter(g => !g.self);
  const n = received.length;
  const counts = tierCounts(received);
  const avatars = received.filter(g => g.hat.source === 'avatar').length;
  const checks: Record<AchievementId, boolean> = {
    first: n >= 1,
    three: n >= 3,
    ten: n >= 10,
    twentyfive: n >= 25,
    sr: counts.SR > 0,
    ssr: counts.SSR > 0,
    ur: counts.UR > 0,
    allTiers: RARITIES.every(r => counts[r] > 0),
    threeAvatars: avatars >= 3,
  };
  return ACHIEVEMENT_IDS.filter(id => checks[id]);
}
