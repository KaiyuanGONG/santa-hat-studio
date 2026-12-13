import { PERSONAL_SCOPE } from './personalScope';
import { AppError } from './errors';
import { errorKind } from './ai/types';
import { env } from './env';
import { getRepo } from './repo';
import type { Check } from './repo/types';
import {
  COST_ANALYSIS,
  COST_HAT_COPY,
  DEVICE_HATS_PER_DAY,
  IP_GENERATIONS_PER_DAY,
  IP_GENERATIONS_PER_HOUR,
  IP_TRIES_PER_HOUR,
  TRIES_PER_PAGE,
} from '@/shared/limits';

// Three rules behind every guard here: the device cookie is free to mint, so anything that matters also keys on the
// IP hash; attempts are counted (written before the expensive work), not successes; and every guard is ONE atomic
// repo call (`admit`) that checks and records together, so a burst of parallel requests cannot all pass.

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
/** "Any age" for tries on a page: longer than any page or cookie lives. */
const ANY_AGE_MS = 400 * DAY_MS;

/** The 429 for a per-IP rule, logged with the rule and a short IP-hash prefix (nothing else). */
export function rateLimited(rule: string, ipHash: string): AppError {
  console.warn('rate limited', { rule, ip: ipHash.slice(0, 6) });
  return new AppError('rate_limited', 429);
}

const triesQuery = (device: string, pageId: string) => ({ kind: 'try', deviceId: device, pageId, sinceMs: pageId === PERSONAL_SCOPE ? DAY_MS : ANY_AGE_MS });

/** AI tries this device has used on the page (ready-made hats record no device, so they never count). */
export const triesUsed = (device: string, pageId: string): Promise<number> => getRepo().countEvents(triesQuery(device, pageId));

/**
 * Admits one hat request with one atomic `admit` that records its `try` event. Every request counts against the
 * per-IP hourly cap. An AI request (`ai`, the default) also takes one of the device's TRIES_PER_PAGE tries on this page
 * (the operator skips that check) and its event carries the device; a ready-made hat's event carries none, so it never
 * spends a try. Parallel requests cannot all pass.
 */
export async function assertCanTry(o: {
  device: string;
  ipHash: string;
  pageId: string;
  ai?: boolean;
  admin?: boolean;
}): Promise<{ triesLeft: number }> {
  const repo = getRepo();
  const ai = o.ai ?? true;
  const mine = triesQuery(o.device, o.pageId);
  const checks: Check[] = [{ name: 'ip_tries', kind: 'try', ipHash: o.ipHash, sinceMs: HOUR_MS, max: IP_TRIES_PER_HOUR }];
  if (ai && !o.admin) checks.push({ name: 'tries', ...mine, max: TRIES_PER_PAGE });
  const refused = await repo.admit({
    checks,
    event: { kind: 'try', deviceId: ai ? o.device : undefined, ipHash: o.ipHash, pageId: o.pageId },
  });
  if (refused === 'ip_tries') throw rateLimited('ip_tries', o.ipHash);
  if (refused) throw new AppError('tries_exhausted', 429);
  // Read after the admission, so this try is included (a parallel one may be too: never below zero).
  return { triesLeft: Math.max(0, TRIES_PER_PAGE - (await repo.countEvents(mine))) };
}

/** One atomic admission for a per-IP attempt cap: the event is recorded, or a logged 429 and nothing written. */
export async function admitAttempt(o: {
  rule: string;
  kind: string;
  max: number;
  sinceMs: number;
  ipHash: string;
  device: string;
  pageId?: string;
}): Promise<void> {
  const refused = await getRepo().admit({
    checks: [{ name: o.rule, kind: o.kind, ipHash: o.ipHash, pageId: o.pageId, sinceMs: o.sinceMs, max: o.max }],
    event: { kind: o.kind, deviceId: o.device, ipHash: o.ipHash, pageId: o.pageId },
  });
  if (refused) throw rateLimited(o.rule, o.ipHash);
}

type Spend = { device: string; ipHash: string; pageId: string; costUsd: number };

export function generationChecks(device: string, ipHash: string): Check[] {
  return [
    { name: 'gen_device', kind: 'gen', deviceId: device, sinceMs: DAY_MS, max: DEVICE_HATS_PER_DAY },
    { name: 'gen_ip_hour', kind: 'gen', ipHash, sinceMs: HOUR_MS, max: IP_GENERATIONS_PER_HOUR },
    { name: 'gen_ip_day', kind: 'gen', ipHash, sinceMs: DAY_MS, max: IP_GENERATIONS_PER_DAY },
  ];
}

const GENERATION_SKIPPED: Record<string, string> = { gen_device: 'device_cap', gen_ip_hour: 'ip_cap', gen_ip_day: 'ip_day_cap', budget: 'budget' };

/**
 * Whether the image model may be used for this hat; never refuses the hat itself. One atomic admission checks the
 * device's daily cap, the IP's hourly and daily caps and the day's soft budget, and records the `gen` reservation with
 * its cost (attempts are counted, refunds or not; in-flight work is visible to the next admission).
 */
export async function admitGeneration(o: Spend): Promise<boolean> {
  const refused = await getRepo().admit({
    checks: generationChecks(o.device, o.ipHash),
    budget: { sinceMs: DAY_MS, maxUsd: env.softBudgetUsd },
    event: { kind: 'gen', deviceId: o.device, ipHash: o.ipHash, pageId: o.pageId, costUsd: o.costUsd },
  });
  if (refused === null) return true;
  console.warn('generation skipped', { reason: GENERATION_SKIPPED[refused] ?? refused });
  return false;
}

/** No submission or a definite refusal. Never retry an ambiguous refund against the append-only ledger. */
export async function refundGeneration(o: Spend): Promise<void> {
  try {
    await getRepo().addEvent({ kind: 'gen_refund', deviceId: o.device, ipHash: o.ipHash, pageId: o.pageId, costUsd: -o.costUsd });
  } catch (e) {
    console.error('generation refund failed', { error: errorKind(e) });
  }
}

/**
 * Whether one analyzer call may go to the provider: one atomic admission against the day's soft budget that records
 * the call's cost when admitted (an attempt may be billed even when it fails). Refused once the budget is spent: the
 * caller then uses the neutral analysis. No count cap of its own: every analysis already sits behind an admitted
 * per-network attempt (`ip_pages` for a page, `ip_tries` for a hat), at most two calls each.
 */
export async function admitAnalysis(o: { device: string; ipHash?: string; pageId?: string }): Promise<boolean> {
  const refused = await getRepo().admit({
    checks: [],
    budget: { sinceMs: DAY_MS, maxUsd: env.softBudgetUsd },
    event: { kind: 'analysis', deviceId: o.device, ipHash: o.ipHash, pageId: o.pageId, costUsd: COST_ANALYSIS },
  });
  if (refused === null) return true;
  console.warn('analysis skipped', { reason: refused });
  return false;
}

/** Optional copy is admitted once per new render. A failed image refund never refunds a separate text call. */
export async function admitHatCopy(deviceId: string): Promise<boolean> {
  const refused = await getRepo().admit({
    checks: [],
    budget: { sinceMs: DAY_MS, maxUsd: env.softBudgetUsd },
    event: { kind: 'hat_copy', deviceId, costUsd: COST_HAT_COPY },
  });
  return refused === null;
}
