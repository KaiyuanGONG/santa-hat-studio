import { test, expect } from '@playwright/test';
import { createPageViaApi } from './helpers';

test.use({ hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

test('nine free hats, four examples and a private export before creating a page', async ({ page }) => {
  const submitted: string[] = [];
  page.on('request', r => { if (!['GET', 'HEAD'].includes(r.method())) submitted.push(new URL(r.url()).pathname); });
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const pins = page.locator('[data-hat-rail] [data-slot]');
  await expect(pins).toHaveCount(4);
  const seen = new Set<string>();
  for (const row of ['换一排帽子', '上一排帽子']) {
    for (let i = 0; i < 4; i++) {
      const pin = pins.nth(i), title = await pin.getAttribute('aria-label');
      seen.add(title!);
      await pin.tap();
      await expect(pin).not.toHaveAttribute('aria-label', title!);
      seen.add((await pin.getAttribute('aria-label'))!);
      await pin.tap();
    }
    await button(row).tap();
  }
  expect(seen.size).toBe(9);
  for (const sample of ['猫猫', '漫画', '旅行照', '日常照']) {
    await button(sample).tap();
    await expect(button(sample)).toHaveAttribute('aria-pressed', 'true');
  }
  await button('看原图').tap();
  await button('看戴帽效果').tap();
  await page.getByLabel('用我的照片免费试戴').setInputFiles('public/examples/girl.webp');
  await button('就用这张').tap();
  await expect(page.getByLabel('你的名字')).toHaveCount(0);
  await button('调整并免费保存').tap();
  const room = page.getByRole('dialog');
  await expect(button('原图满版')).toHaveAttribute('aria-pressed', 'true');
  const width = Number(await room.getByLabel('帽檐宽度').inputValue());
  expect(width).toBeGreaterThanOrEqual(28);
  expect(width).toBeLessThanOrEqual(42);
  await button('直接保存').tap();
  await expect(room.locator('img')).toBeVisible();
  expect(await room.locator('img').evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([1024, 1024]);
  await button('应用到预览').tap();
  await button('邀请朋友送帽子').tap();
  await expect(page.getByLabel('你的名字')).toBeVisible();
  await button('返回试戴').tap();
  await expect(button('调整并免费保存')).toBeVisible();
  expect(submitted).toEqual([]);
});

test('the owner can select a winter style, visitors see it, and there is still just one starter', async ({ page, request, browser, baseURL }) => {
  const { slug, ownerToken } = await createPageViaApi(request);
  await page.addInitScript(([s, k]) => localStorage.setItem('owner:' + s, k), [slug, ownerToken]);
  await page.goto('/p/' + slug);
  await page.getByRole('button', { name: '展馆', exact: true }).tap();
  const strip = page.locator('[data-starter-style]');
  await expect(strip).toHaveCount(9);
  const saved = page.waitForResponse(r => r.url().endsWith('/display') && r.ok());
  await page.locator('[data-starter-style="flap"]').tap();
  await saved;
  const state = await (await request.get('/api/pages/' + slug)).json();
  expect(state.display.starter).toBe('flap');
  expect(state.gifts).toHaveLength(1);
  expect(state.score).toBe(0);
  const visitor = await browser.newPage({ baseURL, locale: 'zh-CN' });
  await visitor.goto('/p/' + slug);
  await visitor.getByRole('button', { name: '展馆', exact: true }).click();
  await expect(visitor.locator('[data-starter-style]')).toHaveCount(0);
  await expect(visitor.locator('.gal-tile')).toHaveCount(1);
  await visitor.close();
});

test('a prompt suggestion fills in the word without spending an attempt', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request);
  let jobs = 0;
  page.on('request', r => { if (r.url().endsWith('/api/hats') && r.method() === 'POST') jobs++; });
  await page.goto('/p/' + slug);
  await page.getByRole('button', { name: '送 TA 一顶' }).tap();
  const word = page.getByLabel('用一个词织帽子');
  for (const idea of ['红莓贝雷', '纯白短帽', '蓝雪花圣诞']) {
    await page.getByRole('button', { name: idea, exact: true }).tap();
    await expect(word).toHaveValue(idea);
  }
  expect(jobs).toBe(0);
});

test('English invite leaves the whole frame visible on short phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Switch to English', exact: true }).tap();
  await expect(page.getByRole('button', { name: '切换到中文' })).toBeVisible();
  await page.locator('input[type=file]').setInputFiles('public/examples/girl.webp');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Use this').tap();
  await button('Invite friends to send hats').tap();
  await page.getByLabel('Your name', { exact: true }).fill('Happy cat');
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [[320, 568], [375, 667], [390, 844]]) {
    await page.setViewportSize({ width, height });
    const target = page.locator('[data-hat-rail]');
    const paper = page.locator('.home-form');
    await expect.poll(async () => {
      const rail = (await target.boundingBox())!;
      const form = (await paper.boundingBox())!;
      // Allow for the stitched border outside the hit area.
      return form.y - rail.y - rail.height;
    }).toBeGreaterThanOrEqual(14);
    await expect(button('Back to preview')).toBeInViewport({ ratio: 1 });
    await expect(button('Create my page & invite friends')).toBeInViewport({ ratio: 1 });
  }
  await button('Back to preview').tap();
  await expect(button('Adjust & save for free')).toBeVisible();
});
