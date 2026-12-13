import { test, expect, type Page } from '@playwright/test';
import { createPageViaApi } from './helpers';

test.use({ hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

async function basket(page: Page) {
  const response = await page.request.get('/api/hats/personal');
  expect(response.status()).toBe(200);
  return response.json();
}

test('self-knit with words and chosen cut, then rewear without another request', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', r => { if (r.method() === 'POST') posts.push(new URL(r.url()).pathname); });
  await page.goto('/');
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  await button('给自己织').tap();
  await button('橘猫开会').tap();
  await button('贝雷').tap();
  await button('蔓越莓').tap();
  expect(posts).toEqual([]);
  await button('织好试戴').tap();
  const room = page.getByRole('dialog', { name: '试戴间' });
  await expect(room.locator('[data-knit-label]')).toContainText('橘猫开会', { timeout: 15_000 });
  await expect(room.locator('[data-knit-label]')).toContainText('概率');
  await expect(button(/免费融合/)).toHaveCount(0); // a demo, not a user upload
  const { hats, triesLeft } = await basket(page);
  expect(hats).toHaveLength(1);
  expect(hats[0]).toMatchObject({ status: 'ready', source: 'word', spec: { shape: 'beret', body: '#B32640' } });
  expect(triesLeft).toBe(2);
  await button('应用到预览').tap();
  await page.reload();
  await button('给自己织').tap();
  await button(/试戴 .*橘猫开会/).tap();
  await expect(room.locator('[data-knit-label]')).toContainText('橘猫开会');
  expect(posts).toEqual(['/api/hats/prepare', '/api/hats']);
  expect((await basket(page)).triesLeft).toBe(2);
});

test('photo picker accepts the same file repeatedly and uploads only the final idea', async ({ page }) => {
  const jobs: string[] = [];
  page.on('request', r => { if (r.method() === 'POST') jobs.push(new URL(r.url()).pathname); });
  await page.goto('/');
  const room = page.getByRole('dialog');
  await page.getByRole('button', { name: '给自己织' }).tap();
  await room.getByRole('button', { name: '用一张图' }).tap();
  for (const id of ['tabby', 'tabby', 'girl', 'tabby', 'tabby']) {
    const next = room.locator('input[type=file]');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), next.tap()]);
    await chooser.setFiles('public/examples/' + id + '.webp');
    await expect(room.getByLabel('换张图')).toBeEnabled();
    await expect(room.getByRole('button', { name: '织好试戴' })).toBeEnabled();
    expect(await next.inputValue()).toBe('');
  }
  expect(jobs).toEqual([]);
  await room.getByRole('button', { name: '护耳' }).tap();
  await room.getByRole('button', { name: '织好试戴' }).tap();
  await expect(room.locator('[data-knit-label]')).toContainText('概率', { timeout: 15_000 });
  const result = await basket(page);
  expect(result.hats[0]).toMatchObject({ source: 'avatar', spec: { shape: 'earflap' }, status: 'ready' });
  expect(result.triesLeft).toBe(2);
  expect(jobs).toEqual(['/api/hats/prepare', '/api/hats']);
});

test('an ordinary owner can attach once, without any friend points or public access to the private basket', async ({ page, request, baseURL, browser }) => {
  const { slug, ownerToken } = await createPageViaApi(page.request);
  await page.addInitScript(([s, k]) => localStorage.setItem('owner:' + s, k), [slug, ownerToken]);
  await page.goto('/p/' + slug);
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  await button('给自己织').tap();
  await button('草莓牛奶').tap();
  await button('织好试戴').tap();
  const room = page.getByRole('dialog', { name: '试戴间' });
  await expect(room.getByText(/戴到头像页后/).filter({ visible: true })).toBeVisible({ timeout: 15_000 });
  const state = async () => (await request.get('/api/pages/' + slug)).json();
  expect((await state()).gifts).toHaveLength(1);
  await button('直接保存').tap();
  await expect(room.getByText(/戴到头像页后/).filter({ visible: true })).toBeVisible();
  expect((await state()).gifts).toHaveLength(1);
  const done = page.waitForResponse(r => r.url().endsWith('/display') && r.ok());
  await button(/^戴到头像页$/).tap();
  await done;
  await expect(room).toHaveCount(0);
  const visible = await state();
  expect(visible.gifts).toHaveLength(2);
  const second = visible.gifts.find((g: { id: string }) => g.id === visible.display.main);
  expect(second).toMatchObject({ self: true, hat: { word: '草莓牛奶' } });
  expect(visible).toMatchObject({ score: 0, giftCount: 0 });
  expect((await (await page.request.get('/api/fusion')).json()).earned).toBe(false);
  expect((await (await request.get('/api/hats/personal')).json()).hats).toEqual([]);
  const visitor = await browser.newPage({ baseURL, locale: 'zh-CN' });
  try {
    await visitor.goto('/p/' + slug);
    await expect(visitor.getByRole('button', { name: '展馆', exact: true })).toBeVisible();
    await expect(visitor.getByRole('button', { name: '给自己织', exact: true })).toHaveCount(0);
    await expect(visitor.getByRole('button', { name: /免费融合/ })).toHaveCount(0);
  } finally { await visitor.close(); }
});

test('self-knit cannot request a forced rarity, combine page and personal state or bypass idea validation', async ({ request }) => {
  const variants: Record<string, string>[] = [{ rarity: 'SSR' }, { slug: 'x' }, { shape: 'not-a-cut' }, { yarn: 'invalid' }];
  for (const extra of variants) {
    const result = await request.post('/api/hats', { multipart: { personal: '1', type: 'word', word: '晴天', ...extra } });
    expect(result.status()).toBe(400);
  }
  const state = await (await request.get('/api/hats/personal')).json();
  expect(state).toMatchObject({ hats: [], triesLeft: 3 });
});
