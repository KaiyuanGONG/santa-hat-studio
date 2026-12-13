import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { POST } from '@/app/api/pages/[slug]/expand/route';
import { setAIForTests } from './ai';
import { mockAI } from './ai/mock';
import { resetEnvForTests } from './env';
import { AppError } from './errors';
import { DAY_MS } from './limits';
import { expandPortrait, outpaintEnabled } from './outpaint';
import { createPage, deletePage } from './pages';
import { getRepo, resetMemoryRepo } from './repo';
import { getStorage, resetMemoryStorage } from './storage';

let original: Buffer, blue: Buffer;
const dummy = () => new AbortController().signal;
const solid = (background: string, width = 1024) =>
  sharp({ create: { width, height: width, channels: 4, background } }).png().toBuffer();

beforeAll(async () => {
  original = await solid('#e61955', 512);
  blue = await solid('#1248f2');
});
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('unexpected network request'); }));
  vi.stubEnv('REPO', 'memory');
  vi.stubEnv('AI_PROVIDER', 'mock');
  vi.stubEnv('MOCK_AI_DELAY_MS', '0');
  vi.stubEnv('MOCK_AI_FAIL', '0');
  vi.stubEnv('SANTA_ENABLE_OUTPAINT', '');
  vi.stubEnv('SOFT_BUDGET_USD', '30');
  vi.stubEnv('DEVICE_SECRET', 'test-only');
  resetEnvForTests();
  resetMemoryRepo();
  resetMemoryStorage();
  setAIForTests(mockAI());
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  resetEnvForTests();
  setAIForTests(null);
});

async function pixels(png: Uint8Array) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height, info.channels]).toEqual([1024, 1024, 4]);
  return (x: number, y: number) => {
    const offset = (y * 1024 + x) * 4;
    return Array.from(data.subarray(offset, offset + 4));
  };
}

async function pageFixture() {
  const { page: { slug }, ownerToken } = await createPage({ name: '雪', avatar: original, device: 'd', locale: 'zh-CN' });
  const page = (await getRepo().getPageBySlug(slug))!;
  const post = (overrides: Record<string, string> = {}, body?: string) =>
    POST(new Request('https://example.test/api/pages/' + slug + '/expand', {
      method: 'POST', headers: { origin: 'https://example.test', 'x-owner-token': ownerToken, ...overrides }, body,
    }), { params: Promise.resolve({ slug }) });
  return { page, ownerToken, post };
}

describe('portrait edit', () => {
  test('only the top and sides are editable, and even a full redraw cannot replace the original', async () => {
    const reserve = vi.fn(async () => {});
    const check = vi.fn(async () => ({ ok: true }));
    const png = await expandPortrait(original, {
      async outpaint(canvas, mask) {
        expect(reserve).toHaveBeenCalledOnce();
        for (const image of [canvas, mask]) {
          const at = await pixels(image);
          expect(at(0, 1023)[3]).toBe(0);
          expect(at(512, 367)[3]).toBe(0);
          expect(at(184, 368)[3]).toBe(255);
          expect(at(839, 1023)[3]).toBe(255);
          expect(at(840, 1023)[3]).toBe(0);
        }
        return blue;
      },
      moderator: { check },
    }, dummy(), reserve);
    expect(check).toHaveBeenCalledWith({ png }, expect.any(AbortSignal));
    const at = await pixels(png);
    expect(at(50, 50)).toEqual([18, 72, 242, 255]);
    expect(at(512, 720)).toEqual([230, 25, 85, 255]);
    expect(at(184, 368)).toEqual(at(512, 720));
    expect(at(839, 1023)).toEqual(at(512, 720));
    expect(at(180, 640)[0]).toBeGreaterThan(18);
    expect(at(180, 640)[0]).toBeLessThan(230);
  });

  test('completes a nearly opaque image without altering the central photograph', async () => {
    const png = await expandPortrait(original, { ...mockAI(), outpaint: () => solid('#1248f2fe') }, dummy(), async () => {});
    const at = await pixels(png);
    expect(at(0, 0)[3]).toBe(255);
    expect(at(512, 720)).toEqual([230, 25, 85, 255]);
  });

  test('rejects aborts and invalid input before reservation, and broken or transparent provider output before delivery', async () => {
    const reserve = vi.fn(async () => {});
    const ai = mockAI();
    await expect(expandPortrait(original, ai, AbortSignal.abort(), reserve)).rejects.toThrow();
    await expect(expandPortrait(Buffer.from('bad'), ai, dummy(), reserve)).rejects.toThrow();
    expect(reserve).not.toHaveBeenCalled();
    for (const output of [original, await solid('#00000000')]) {
      await expect(expandPortrait(original, { ...ai, outpaint: async () => output }, dummy(), reserve)).rejects.toMatchObject({ code: 'bad_image' });
    }
  });
});

describe('owner-only expansion route', () => {
  test('requires explicit enablement in production and never admits a disabled request', async () => {
    const { post } = await pageFixture();
    vi.stubEnv('NODE_ENV', 'production');
    expect(outpaintEnabled()).toBe(false);
    const result = await post();
    expect(result.status).toBe(503);
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(await getRepo().countEvents({ kind: 'owner_try', sinceMs: DAY_MS })).toBe(0);
    vi.stubEnv('SANTA_ENABLE_OUTPAINT', '1');
    expect(outpaintEnabled()).toBe(true);
  });

  test('rejects foreign origins, wrong owners, uploads and deleted pages before generation', async () => {
    const { page, ownerToken, post } = await pageFixture();
    expect((await post({ origin: 'https://other.test' })).status).toBe(403);
    expect((await post({ 'x-owner-token': '' })).status).toBe(403);
    expect((await post({ 'x-owner-token': 'wrong' })).status).toBe(403);
    expect((await post({}, 'any image')).status).toBe(400);
    await deletePage(page.slug, ownerToken);
    expect((await post()).status).toBe(404);
    expect(await getRepo().countEvents({ kind: 'outpaint', sinceMs: DAY_MS })).toBe(0);
  });

  test('parallel owners share a single reservation and success without any page or avatar write', async () => {
    const { page, post } = await pageFixture();
    const stored = await getStorage().get(page.avatarKey);
    const before = await getRepo().sumCost(DAY_MS);
    const ai = mockAI();
    const outpaint = vi.fn(ai.outpaint!);
    setAIForTests({ ...ai, outpaint });
    const responses = await Promise.all([post(), post({ 'x-forwarded-for': '192.0.2.1' })]);
    expect(responses.map(r => r.status).sort()).toEqual([200, 429]);
    const ok = responses.find(r => r.ok)!;
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect(ok.headers.get('cache-control')).toBe('no-store');
    await pixels(new Uint8Array(await ok.arrayBuffer()));
    expect(await (await post()).json()).toEqual({ error: 'tries_exhausted' });
    expect(outpaint).toHaveBeenCalledOnce();
    expect(await getRepo().sumCost(DAY_MS)).toBeCloseTo(before + 0.1);
    expect(await getRepo().getPageBySlug(page.slug)).toEqual(page);
    expect(await getStorage().get(page.avatarKey)).toEqual(stored);
  });

  test('the shared daily budget refuses without a provider call or a spent attempt', async () => {
    const { post } = await pageFixture();
    await getRepo().addEvent({ kind: 'gen', costUsd: 29.95 });
    const outpaint = vi.fn(async () => blue);
    setAIForTests({ ...mockAI(), outpaint });
    expect((await post()).status).toBe(429);
    expect(outpaint).not.toHaveBeenCalled();
    expect(await getRepo().countEvents({ kind: 'outpaint', sinceMs: DAY_MS })).toBe(0);
  });

  test('a provider failure never echoes details or retries automatically, then a later attempt can succeed', async () => {
    const { post } = await pageFixture();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const outpaint = vi.fn().mockRejectedValueOnce(new Error('private response')).mockResolvedValueOnce(blue);
    setAIForTests({ ...mockAI(), outpaint });
    const failure = await post();
    expect(failure.status).toBe(500);
    expect(await failure.json()).toEqual({ error: 'internal' });
    expect(error.mock.calls.flat().join(' ')).not.toContain('private response');
    expect(outpaint).toHaveBeenCalledOnce();
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 76_000);
    expect((await post()).status).toBe(200);
    clock.mockReturnValue(now + 401 * DAY_MS);
    expect(await (await post()).json()).toEqual({ error: 'tries_exhausted' });
    expect(outpaint).toHaveBeenCalledTimes(2);
  });

  test('deleting the page while an edit is in progress prevents delivery', async () => {
    const { post, page, ownerToken } = await pageFixture();
    setAIForTests({ ...mockAI(), outpaint: async () => {
      await deletePage(page.slug, ownerToken);
      return blue;
    } });
    expect((await post()).status).toBe(404);
    expect(await getRepo().countEvents({ kind: 'outpaint_done', sinceMs: DAY_MS })).toBe(0);
  });

  test('moderation fails closed, keeps the cost and allows just one retry after cooling down', async () => {
    const { post } = await pageFixture();
    const outpaint = vi.fn(async () => blue);
    const check = vi.fn().mockRejectedValueOnce(new AppError('moderation_unavailable', 503)).mockResolvedValueOnce({ ok: false });
    setAIForTests({ ...mockAI(), outpaint, moderator: { check } });
    const first = await post();
    expect(first.status).toBe(503);
    expect(await first.json()).toEqual({ error: 'moderation_unavailable' });
    expect((await post()).status).toBe(429);
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 76_000);
    expect(await (await post()).json()).toEqual({ error: 'blocked' });
    clock.mockReturnValue(now + 152_000);
    expect((await post()).status).toBe(429);
    expect(outpaint).toHaveBeenCalledTimes(2);
    expect(await getRepo().countEvents({ kind: 'outpaint_done', sinceMs: DAY_MS })).toBe(0);
  });
});
