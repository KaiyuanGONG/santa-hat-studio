import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { COST_ANALYSIS, COST_WORD_HAT, DEVICE_HATS_PER_DAY, IP_GENERATIONS_PER_DAY, IP_GENERATIONS_PER_HOUR, IP_TRIES_PER_HOUR, TRIES_PER_PAGE } from '@/shared/limits';
import { getRepo, resetMemoryRepo } from './repo';
import { admitAnalysis, admitGeneration, assertCanTry, rateLimited, refundGeneration } from './limits';

/** A generation recorded earlier (what admitGeneration writes when it admits). */
const gen = (o: { device: string; ipHash: string; costUsd?: number }) =>
  getRepo().addEvent({ kind: 'gen', deviceId: o.device, ipHash: o.ipHash, pageId: 'p', costUsd: o.costUsd ?? 0 });
const genCount = (q: { deviceId?: string; ipHash?: string }) => getRepo().countEvents({ kind: 'gen', ...q, sinceMs: 1e9 });

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetMemoryRepo();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); });

describe('limits', () => {
  test('TRIES_PER_PAGE tries per page, then refused; another page starts fresh', async () => {
    for (let i = TRIES_PER_PAGE - 1; i >= 0; i--)
      expect((await assertCanTry({ device: 'd', ipHash: 'i', pageId: 'p1' })).triesLeft).toBe(i);
    await expect(assertCanTry({ device: 'd', ipHash: 'i', pageId: 'p1' })).rejects.toMatchObject({
      code: 'tries_exhausted',
      status: 429,
    });
    expect((await assertCanTry({ device: 'd', ipHash: 'i', pageId: 'p2' })).triesLeft).toBe(TRIES_PER_PAGE - 1);
  });

  test('a refused try is not recorded', async () => {
    for (let i = 0; i < TRIES_PER_PAGE; i++) await assertCanTry({ device: 'd', ipHash: 'i', pageId: 'p1' });
    await assertCanTry({ device: 'd', ipHash: 'i', pageId: 'p1' }).catch(() => undefined);
    expect(await getRepo().countEvents({ kind: 'try', deviceId: 'd', pageId: 'p1', sinceMs: 1e9 })).toBe(TRIES_PER_PAGE);
  });

  test('an IP with IP_TRIES_PER_HOUR tries in the last hour is rate limited, whatever the device; not recorded; logged', async () => {
    const repo = getRepo();
    for (let i = 0; i < IP_TRIES_PER_HOUR - 1; i++) await repo.addEvent({ kind: 'try', deviceId: 'd' + i, ipHash: 'abcdef0123456789', pageId: 'p' + (i % 7) });
    expect((await assertCanTry({ device: 'fresh', ipHash: 'abcdef0123456789', pageId: 'p1' })).triesLeft).toBe(TRIES_PER_PAGE - 1);
    await expect(assertCanTry({ device: 'fresh2', ipHash: 'abcdef0123456789', pageId: 'p2' })).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
    expect(await repo.countEvents({ kind: 'try', ipHash: 'abcdef0123456789', sinceMs: 1e9 })).toBe(IP_TRIES_PER_HOUR);
    expect(warn).toHaveBeenCalledWith('rate limited', { rule: 'ip_tries', ip: 'abcdef' });
    expect((await assertCanTry({ device: 'fresh2', ipHash: 'other', pageId: 'p2' })).triesLeft).toBe(TRIES_PER_PAGE - 1);
  });

  test('a ready-made hat request is counted against the network only: no device try, the device keeps its tries', async () => {
    const repo = getRepo();
    for (let i = 0; i < 5; i++) expect((await assertCanTry({ device: 'd', ipHash: 'i', pageId: 'p1', ai: false })).triesLeft).toBe(TRIES_PER_PAGE);
    expect(await repo.countEvents({ kind: 'try', ipHash: 'i', pageId: 'p1', sinceMs: 1e9 })).toBe(5);
    expect(await repo.countEvents({ kind: 'try', deviceId: 'd', sinceMs: 1e9 })).toBe(0);
    expect((await assertCanTry({ device: 'd', ipHash: 'i', pageId: 'p1' })).triesLeft).toBe(TRIES_PER_PAGE - 1);
    for (let i = 5; i < IP_TRIES_PER_HOUR - 1; i++) await repo.addEvent({ kind: 'try', ipHash: 'i', pageId: 'p' });
    await expect(assertCanTry({ device: 'd', ipHash: 'i', pageId: 'p1', ai: false })).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
  });

  test('admin: no per-device tries, still the per-network cap; tries left never below zero', async () => {
    for (let i = 0; i < TRIES_PER_PAGE + 3; i++) expect((await assertCanTry({ device: 'adm', ipHash: 'i', pageId: 'p1', admin: true })).triesLeft).toBe(Math.max(0, TRIES_PER_PAGE - 1 - i));
    const repo = getRepo();
    for (let i = 0; i < IP_TRIES_PER_HOUR; i++) await repo.addEvent({ kind: 'try', ipHash: 'full', pageId: 'p' });
    await expect(assertCanTry({ device: 'adm', ipHash: 'full', pageId: 'p1', admin: true })).rejects.toMatchObject({ code: 'rate_limited' });
  });

  test('rateLimited logs the rule and a 6-character IP prefix only', () => {
    const e = rateLimited('ip_pages', '0123456789abcdef');
    expect(e).toMatchObject({ code: 'rate_limited', status: 429 });
    expect(warn).toHaveBeenCalledWith('rate limited', { rule: 'ip_pages', ip: '012345' });
  });

  test('20 parallel tries from one device on one page: exactly TRIES_PER_PAGE pass, the rest are tries_exhausted', async () => {
    const got = await Promise.allSettled(Array.from({ length: 20 }, () => assertCanTry({ device: 'd', ipHash: 'i', pageId: 'p1' })));
    expect(got.filter((r) => r.status === 'fulfilled')).toHaveLength(TRIES_PER_PAGE);
    expect(got.every((r) => r.status === 'fulfilled' || (r.reason as { code: string }).code === 'tries_exhausted')).toBe(true);
    expect(await getRepo().countEvents({ kind: 'try', deviceId: 'd', pageId: 'p1', sinceMs: 1e9 })).toBe(TRIES_PER_PAGE);
  });

  test('device generation cap: admitted one below the cap (and recorded), refused at it; tries still allowed', async () => {
    for (let i = 0; i < DEVICE_HATS_PER_DAY - 1; i++) await gen({ device: 'd', ipHash: 'i' + i });
    expect(await admitGeneration({ device: 'd', ipHash: 'z', pageId: 'p', costUsd: 0 })).toBe(true);
    expect(await genCount({ deviceId: 'd' })).toBe(DEVICE_HATS_PER_DAY);
    expect(await admitGeneration({ device: 'd', ipHash: 'z', pageId: 'p', costUsd: 0 })).toBe(false);
    expect(await genCount({ deviceId: 'd' })).toBe(DEVICE_HATS_PER_DAY);   // a refusal records nothing
    expect(warn).toHaveBeenCalledWith('generation skipped', { reason: 'device_cap' });
    expect((await assertCanTry({ device: 'd', ipHash: 'z', pageId: 'p9' })).triesLeft).toBe(TRIES_PER_PAGE - 1);
  });

  test('ip hourly generation cap applies to a fresh device; another IP is unaffected', async () => {
    for (let i = 0; i < IP_GENERATIONS_PER_HOUR - 1; i++) await gen({ device: 'd' + i, ipHash: 'shared' });
    expect(await admitGeneration({ device: 'fresh', ipHash: 'shared', pageId: 'p', costUsd: 0 })).toBe(true);
    expect(await admitGeneration({ device: 'fresh2', ipHash: 'shared', pageId: 'p', costUsd: 0 })).toBe(false);
    expect(warn).toHaveBeenCalledWith('generation skipped', { reason: 'ip_cap' });
    expect(await admitGeneration({ device: 'fresh2', ipHash: 'other', pageId: 'p', costUsd: 0 })).toBe(true);
    expect((await assertCanTry({ device: 'fresh', ipHash: 'shared', pageId: 'p' })).triesLeft).toBe(TRIES_PER_PAGE - 1);
  });

  test('ip daily generation cap: IP_GENERATIONS_PER_DAY in 24 hours, even when spread over earlier hours', async () => {
    expect(IP_GENERATIONS_PER_DAY).toBe(200);
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() - 3 * 3_600_000);
      for (let i = 0; i < IP_GENERATIONS_PER_DAY - 1; i++) await gen({ device: 'd' + i, ipHash: 'busy' });
      vi.useRealTimers();
      expect(await admitGeneration({ device: 'fresh', ipHash: 'busy', pageId: 'p', costUsd: 0 })).toBe(true);
      expect(await admitGeneration({ device: 'fresh2', ipHash: 'busy', pageId: 'p', costUsd: 0 })).toBe(false);
      expect(warn).toHaveBeenCalledWith('generation skipped', { reason: 'ip_day_cap' });
    } finally {
      vi.useRealTimers();
    }
  });

  test('budget: a reservation that would take the day past the soft budget is refused; one that fits exactly is admitted', async () => {
    await gen({ device: 'x', ipHash: 'x', costUsd: 30 - COST_WORD_HAT });
    expect(await admitGeneration({ device: 'a', ipHash: 'a', pageId: 'p', costUsd: COST_WORD_HAT })).toBe(true);
    expect(await admitGeneration({ device: 'b', ipHash: 'b', pageId: 'p', costUsd: COST_WORD_HAT })).toBe(false);
    expect(warn).toHaveBeenCalledWith('generation skipped', { reason: 'budget' });
    expect(await getRepo().sumCost(60_000)).toBeCloseTo(30);
  });

  test('budget: with $0.01 left, 50 parallel reservations admit none', async () => {
    await gen({ device: 'x', ipHash: 'x', costUsd: 29.99 });
    const got = await Promise.all(Array.from({ length: 50 }, (_, n) => admitGeneration({ device: 'd' + n, ipHash: 'i' + n, pageId: 'p', costUsd: COST_WORD_HAT })));
    expect(got.filter(Boolean)).toHaveLength(0);
  });

  test('a refund offsets a reservation in the spend but not in the generation count', async () => {
    expect(await admitGeneration({ device: 'd', ipHash: 'i', pageId: 'p', costUsd: 0.042 })).toBe(true);
    await refundGeneration({ device: 'd', ipHash: 'i', pageId: 'p', costUsd: 0.042 });
    expect(await getRepo().sumCost(60_000)).toBeCloseTo(0);
    expect(await getRepo().countEvents({ kind: 'gen', deviceId: 'd', sinceMs: 60_000 })).toBe(1);
    expect(await getRepo().countEvents({ kind: 'gen_refund', deviceId: 'd', sinceMs: 60_000 })).toBe(1);
  });

  test('analysis spend is admitted, recorded and counts toward the budget', async () => {
    expect(await admitAnalysis({ device: 'd', ipHash: 'i', pageId: 'p' })).toBe(true);
    expect(await admitAnalysis({ device: 'd' })).toBe(true);
    expect(await getRepo().countEvents({ kind: 'analysis', deviceId: 'd', sinceMs: 60_000 })).toBe(2);
    expect(await getRepo().sumCost(60_000)).toBeCloseTo(2 * COST_ANALYSIS);
  });

  test('analysis once the budget is spent: refused, logged, nothing recorded', async () => {
    await gen({ device: 'x', ipHash: 'x', costUsd: 30 - COST_ANALYSIS });
    expect(await admitAnalysis({ device: 'd', ipHash: 'i' })).toBe(true);           // the last call that fits
    expect(await admitAnalysis({ device: 'd', ipHash: 'i' })).toBe(false);
    expect(warn).toHaveBeenCalledWith('analysis skipped', { reason: 'budget' });
    expect(await getRepo().countEvents({ kind: 'analysis', deviceId: 'd', sinceMs: 60_000 })).toBe(1);
    expect(await getRepo().sumCost(60_000)).toBeCloseTo(30);
  });
});
