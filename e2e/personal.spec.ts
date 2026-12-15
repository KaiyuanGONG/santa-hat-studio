import { test, expect, type Page } from '@playwright/test';
import { createPageViaApi } from './helpers';

test.use({ hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

async function basket(page: Page) {
  const response = await page.request.get('/api/hats/personal');
  expect(response.status()).toBe(200);
  return response.json();
}

test('sample cards pair a real hat with the matching cut and share from a demo without publishing it', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', r => { if (r.method() === 'POST') posts.push(new URL(r.url()).pathname); });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (url: string) => { document.documentElement.dataset.copiedUrl = url; },
    } });
  });
  await page.goto('/?ref=example');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('定制专属帽子').tap();
  for (const [word, cut, art] of [
    ['橘猫开会', '护耳', 'idea-orange'], ['草莓牛奶', '贝雷', 'idea-milk'], ['今天不上班', '毛球', 'idea-leave'],
  ] as const) {
    await button(word).tap();
    await expect(button(word).locator('img')).toHaveAttribute('src', '/knits/' + art + '.webp');
    await expect(button(cut)).toHaveAttribute('aria-pressed', 'true');
    await expect(button(cut).locator('img')).toHaveAttribute('src', '/knits/' + art + '.webp');
  }
  expect(posts).toEqual([]);
  await button('织好试戴').tap();
  await expect(page.getByRole('dialog', { name: '试戴间' })).toContainText('今天不上班', { timeout: 15_000 });
  await button('直接保存').tap();
  const finish = page.getByRole('dialog', { name: '新头像做好了' });
  await finish.getByRole('button', { name: '分享给朋友' }).tap();
  const share = page.getByRole('dialog', { name: '分享给朋友' });
  await share.getByRole('button', { name: '复制网站链接' }).tap();
  await expect(page.locator('html')).toHaveAttribute('data-copied-url', new URL('/', page.url()).href);
  await share.getByRole('button', { name: '关闭' }).tap();
  await expect(finish).toBeVisible();
  await button('做张晒帽卡').tap();
  await page.getByRole('dialog', { name: '晒帽卡' }).getByRole('button', { name: '分享给朋友' }).tap();
  await share.getByLabel('传我的头像试戴').setInputFiles('public/examples/girl.webp');
  await button('就用这张').tap();
  await expect(page.getByLabel('你的名字')).toBeFocused();
  expect(posts).toEqual(['/api/hats/prepare', '/api/hats']);
});

test('self-knit with words and chosen cut, then rewear without another request', async ({ page }) => {
  const posts: string[] = [];
  page.on('request', r => { if (r.method() === 'POST') posts.push(new URL(r.url()).pathname); });
  await page.goto('/');
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  await button('定制专属帽子').tap();
  await button('橘猫开会').tap();
  await button('贝雷').tap();
  await expect(page.getByRole('group', { name: '毛线色' })).toHaveCount(0);
  await expect(page.getByText('换了帽型，AI 会用同一主题重新设计图案。')).toBeVisible();
  expect(posts).toEqual([]);
  await button('织好试戴').tap();
  const room = page.getByRole('dialog', { name: '试戴间' });
  await expect(room.locator('[data-knit-label]')).toContainText('橘猫开会', { timeout: 15_000 });
  await expect(room.locator('[data-knit-label]')).toContainText('概率');
  await expect(button(/AI 融合/)).toHaveCount(0); // a demo, not a user upload
  const { hats, triesLeft } = await basket(page);
  expect(hats).toHaveLength(1);
  expect(hats[0]).toMatchObject({ status: 'ready', source: 'word', spec: { shape: 'beret', body: expect.stringMatching(/^#[0-9a-f]{6}$/i) } });
  expect(hats[0].spec.fixedYarn).not.toBe(true);
  expect(triesLeft).toBe(2);
  await button('戴好了').tap();
  await page.reload();
  await button('定制专属帽子').tap();
  await button(/试戴 .*橘猫开会/).tap();
  await expect(room.locator('[data-knit-label]')).toContainText('橘猫开会');
  expect(posts).toEqual(['/api/hats/prepare', '/api/hats']);
  await button('戴好了').tap();
  await button('我的展馆').tap();
  const gallery = page.getByRole('dialog', { name: '我的展馆' });
  await gallery.getByRole('button', { name: /橘猫开会/ }).tap();
  await expect(gallery).toBeHidden();
  await expect(room.locator('[data-knit-label]')).toContainText('橘猫开会');
  expect(posts).toEqual(['/api/hats/prepare', '/api/hats']);
  expect((await basket(page)).triesLeft).toBe(2);
});

test('photo picker accepts the same file repeatedly and uploads only the final idea', async ({ page }) => {
  const jobs: string[] = [];
  page.on('request', r => { if (r.method() === 'POST') jobs.push(new URL(r.url()).pathname); });
  await page.goto('/');
  const room = page.getByRole('dialog');
  await page.getByRole('button', { name: '定制专属帽子' }).tap();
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
  await button('定制专属帽子').tap();
  await button('草莓牛奶').tap();
  await button('织好试戴').tap();
  const room = page.getByRole('dialog');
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
    await expect(visitor.getByRole('button', { name: '定制专属帽子', exact: true })).toHaveCount(0);
    await expect(visitor.getByRole('button', { name: /AI 融合/ })).toHaveCount(0);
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

test('home gallery offers nine hats and opens the owner shelf on a separate page', async ({ page, request }) => {
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('我的展馆').tap();
  const shelf = page.getByRole('dialog', { name: '我的展馆' });
  await expect(shelf.locator('canvas')).toHaveCount(9);
  // A disabled (inert) home form cannot intercept taps, but must not paint over the hats either.
  const layers = await page.evaluate(() => ['.sheet[role=dialog]', '.home-form'].map(
    sel => Number(getComputedStyle(document.querySelector(sel)!).zIndex),
  ));
  expect(layers[0]).toBeGreaterThan(layers[1]);
  await expect(shelf.getByRole('link')).toHaveCount(0);
  await shelf.getByRole('button', { name: '星夜毛线帽' }).tap();
  await expect(shelf).toHaveCount(0);
  await button('进入试戴间').tap();
  await expect(page.locator('[data-knit-label]')).toContainText('星夜毛线帽');
  await button('关闭试戴间').tap();

  const { slug, ownerToken } = await createPageViaApi(request);
  await page.evaluate(([s, k]) => localStorage.setItem('owner:' + s, k), [slug, ownerToken]);
  await page.reload();
  await button('我的展馆').tap();
  const gifts = shelf.getByRole('link', { name: '去主页看朋友送的帽子' });
  await expect(gifts).toHaveAttribute('href', '/p/' + slug + '#gallery');
  const opened = page.waitForEvent('popup');
  await gifts.tap();
  const other = await opened;
  await expect(other.getByRole('dialog', { name: /展馆/ })).toBeVisible();
  expect(new URL(other.url()).hash).toBe('');
  await expect(shelf).toBeVisible();
  await other.close();
});
