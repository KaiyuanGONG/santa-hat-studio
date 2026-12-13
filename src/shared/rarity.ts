// Gacha tiers for hats: which tier a new hat gets, and what each tier is worth on a page's score.
export const RARITIES = ['N', 'R', 'SR', 'SSR', 'UR'] as const;
export type Rarity = typeof RARITIES[number];
export type RaritySource = 'preset' | 'word' | 'avatar';

/** Odds per hat source; each row sums to 1. A missing tier cannot be drawn for that source. */
export const RARITY_ODDS: Record<RaritySource, Partial<Record<Rarity, number>>> = {
  preset: { N: 1 },
  word: { N: 0.74, R: 0.22, SR: 0.03, SSR: 0.009, UR: 0.001 },
  avatar: { R: 0.6, SR: 0.28, SSR: 0.1, UR: 0.02 },
};

/** Points one gift of this tier adds to the page score. */
export const RARITY_POINTS: Record<Rarity, number> = { N: 1, R: 3, SR: 10, SSR: 40, UR: 200 };

export const rarityRank = (r: Rarity): number => RARITIES.indexOf(r);

/** Walks the tiers in order, accumulating the source's odds; the first tier whose cumulative odds exceed `u` wins. `u` is clamped to [0, 1). */
export function pickRarity(source: RaritySource, u: number): Rarity {
  const x = Number.isFinite(u) ? Math.min(Math.max(u, 0), 1 - Number.EPSILON) : 0;
  const odds = RARITY_ODDS[source];
  let acc = 0;
  let last: Rarity = 'N';
  for (const r of RARITIES) {
    const p = odds[r] ?? 0;
    if (p <= 0) continue;
    last = r;
    acc += p;
    if (x < acc) return r;
  }
  return last;
}
