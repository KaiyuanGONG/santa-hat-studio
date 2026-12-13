import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { TRIES_PER_PAGE } from '@/shared/limits';
import { setAIForTests } from './ai';
import { createGift } from './gifts';
import { makeHat } from './hats';
import { createPage, getPublicPage } from './pages';
import { getRepo, resetMemoryRepo } from './repo';
import { resetMemoryStorage } from './storage';
import { viewerFor } from './viewer';

let jpeg: Buffer;
let slug: string;
beforeAll(async () => {
  jpeg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2f9a94' } }).jpeg().toBuffer();
});
beforeEach(async () => {
  resetMemoryRepo();
  resetMemoryStorage();
  setAIForTests(null);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  slug = (await createPage({ name: 'Mia', avatar: jpeg, device: 'owner', locale: 'en' })).page.slug;
});
afterEach(() => { vi.restoreAllMocks(); });

const pageRow = async () => (await getRepo().getPageBySlug(slug))!;

test('viewer: tries left and the gift this device gave', async () => {
  expect(await viewerFor(await pageRow(), 'd1', false)).toEqual({ gave: null, triesLeft: 3, admin: false });
  const made = await makeHat({ slug, source: { type: 'avatar', bytes: jpeg }, device: 'd1', ipHash: 'i' }, { schedule: () => {} });
  expect(made.triesLeft).toBe(2);
  expect(await viewerFor(await pageRow(), 'd1', false)).toEqual({ gave: null, triesLeft: 2, admin: false });
  const gift = await createGift({ slug, hatId: made.hat.id, giverName: 'Bo', message: '', device: 'd1', ipHash: 'i' });
  const after = await viewerFor(await pageRow(), 'd1', false);
  expect(after.gave).toBe(gift.id);
  expect(after.triesLeft).toBe(2);
  // no cookie: nothing is known about this visitor
  expect(await viewerFor(await pageRow(), null, false)).toEqual({ gave: null, triesLeft: 3, admin: false });
  // the public page carries the same viewer
  expect((await getPublicPage(slug, { device: 'd1', admin: false }))!.viewer).toEqual({ gave: gift.id, triesLeft: 2, admin: false });
  expect((await getPublicPage(slug))!.viewer).toEqual({ gave: null, triesLeft: TRIES_PER_PAGE, admin: false });
});

test('viewer: presets leave the tries alone; tries never go below zero; another page has its own; admin is echoed', async () => {
  await makeHat({ slug, source: { type: 'preset', id: 'shiba' }, device: 'd2', ipHash: 'i' });
  expect((await viewerFor(await pageRow(), 'd2', false)).triesLeft).toBe(TRIES_PER_PAGE);
  const page = await pageRow();
  for (let i = 0; i < TRIES_PER_PAGE + 2; i++) await getRepo().addEvent({ kind: 'try', deviceId: 'd2', ipHash: 'i', pageId: page.id });
  expect((await viewerFor(page, 'd2', false)).triesLeft).toBe(0);
  const other = (await createPage({ name: 'Leo', avatar: jpeg, device: 'owner2', locale: 'en' })).page.slug;
  expect((await viewerFor((await getRepo().getPageBySlug(other))!, 'd2', false)).triesLeft).toBe(TRIES_PER_PAGE);
  expect((await viewerFor(page, 'd2', true)).admin).toBe(true);
});
