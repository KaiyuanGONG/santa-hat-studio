import { test, expect } from '@playwright/test';
import { createPageViaApi } from './helpers';

test.use({ hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

test('nine free hats, five examples and a private export before creating a page', async ({ page }) => {
  const submitted: string[] = [];
  page.on('request', r => { if (!['GET', 'HEAD'].includes(r.method())) submitted.push(new URL(r.url()).pathname); });
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const pins = page.locator('[data-hat-rail] [data-slot]');
  const badge = page.getByText('AI 融合效果', { exact: true });
  await expect(pins).toHaveCount(4);
  await expect(button('眼镜')).toHaveAttribute('aria-pressed', 'true');
  await expect(badge).toBeVisible();
  const seen = new Set<string>();
  for (const row of ['换一批', '上一批']) {
    for (let i = 0; i < 4; i++) {
      const pin = pins.nth(i), title = await pin.getAttribute('aria-label');
      seen.add(title!);
      await pin.tap();
      await expect(pin).not.toHaveAttribute('aria-label', title!);
      await expect(badge).toHaveCount(0);
      seen.add((await pin.getAttribute('aria-label'))!);
      await pin.tap();
    }
    await button(row).tap();
  }
  expect(seen.size).toBe(9);
  for (const sample of ['眼镜', '日常照', '猫猫', '漫画', '旅行照', '眼镜']) {
    await button(sample).tap();
    await expect(button(sample)).toHaveAttribute('aria-pressed', 'true');
    await expect(badge).toBeVisible();
  }
  await button('对比原图').tap();
  await expect(badge).toHaveCount(0);
  await button('戴回帽子').tap();
  await expect(badge).toBeVisible();
  await page.getByLabel('传我的头像试戴').setInputFiles('public/examples/girl.webp');
  await button('就用这张').tap();
  await expect(badge).toHaveCount(0);
  await expect(page.getByLabel('你的名字')).toHaveCount(0);
  await expect(page.getByText('保存头像', { exact: true })).toBeVisible();
  const entry = page.locator('.home-row');
  const open = entry.getByRole('button', { name: '进入试戴间', exact: true });
  for (const [width, height] of [[320, 568], [375, 667], [390, 844]]) {
    await page.setViewportSize({ width, height });
    const target = page.locator('[data-hat-rail]');
    await expect.poll(async () => {
      const rail = (await target.boundingBox())!;
      const paper = (await page.locator('.home-form').boundingBox())!;
      return paper.y - rail.y - rail.height;
    }).toBeGreaterThanOrEqual(13);
    await expect(open).toBeInViewport({ ratio: 1 });
    await expect(entry.getByText('AI 融合', { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(entry.getByText('调整一下，试试 AI 融合', { exact: true })).toBeInViewport({ ratio: 1 });
  }
  await open.tap();
  const room = page.getByRole('dialog');
  await expect(room.getByRole('button', { name: /AI 融合/ })).toBeVisible();
  await expect(button('原图满版')).toHaveAttribute('aria-pressed', 'true');
  const width = Number(await room.getByLabel('帽檐宽度').inputValue());
  expect(width).toBeGreaterThanOrEqual(28);
  expect(width).toBeLessThanOrEqual(42);
  await button('直接保存').tap();
  await expect(room.locator('img')).toBeVisible();
  expect(await room.locator('img').evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([1024, 1024]);
  await expect(room.getByText('用一个词形容我，给我织顶帽子。')).toBeVisible();
  await room.getByRole('button', { name: '分享给朋友' }).tap();
  await expect(page.getByLabel('你的名字')).toBeVisible();
  await button('返回试戴').tap();
  await expect(open).toBeVisible();
  expect(submitted).toEqual([]);
});

test('a finished sample is drawn exactly once and never becomes the editable photo', async ({ page }) => {
  // A solid sample makes even a small extra hat on the forehead detectable.
  await page.route('**/examples/studio-classic.webp', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#24ca68"/></svg>',
  }));
  await page.goto('/');
  await expect(page.getByText('AI 融合效果', { exact: true })).toBeVisible();
  const printed = () => page.locator('main > canvas').evaluate((canvas: HTMLCanvasElement) => {
    const side = Math.min(canvas.width * .54, canvas.height * .26, 270 * canvas.width / innerWidth);
    const pixels = canvas.getContext('2d')!.getImageData(canvas.width / 2 - side * .24,
      canvas.height * .515 - side * .38, side * .48, side * .32).data;
    return pixels.every((value, i) => value === [36, 202, 104, 255][i % 4]);
  });
  await expect.poll(printed).toBe(true);
  await page.getByRole('button', { name: '对比原图' }).tap();
  await expect.poll(printed).toBe(false);
  await page.getByRole('button', { name: '戴回帽子' }).tap();
  await expect.poll(printed).toBe(true);
  await page.locator('[data-hat-rail] [data-slot]').first().tap();
  await expect.poll(printed).toBe(false);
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
  for (const idea of ['嘴硬心软', '夜猫子', '显眼包']) {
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
  await expect(page.getByText('AI blend', { exact: true })).toBeVisible();
  const samples = page.getByRole('group', { name: 'Try a sample avatar' });
  await expect(samples.getByRole('button')).toHaveCount(5);
  await expect(samples.getByRole('button', { name: 'Glasses' })).toHaveAttribute('aria-pressed', 'true');
  await expect(samples.getByRole('button', { name: 'Travel' })).toBeInViewport({ ratio: 1 });
  await page.locator('input[type=file]').setInputFiles('public/examples/girl.webp');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Use photo').tap();
  const entry = page.locator('.home-row');
  const open = entry.getByRole('button', { name: 'Open fitting room', exact: true });
  await expect(open).toBeInViewport({ ratio: 1 });
  await expect(entry.getByText('AI blend', { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(entry.getByText('Adjust the fit, then try AI blend', { exact: true })).toBeInViewport({ ratio: 1 });
  await open.tap();
  const room = page.getByRole('dialog');
  await expect(room.getByRole('button', { name: /AI blend/ })).toBeEnabled();
  await button('Close fitting room').tap();
  await button('Share with friends').tap();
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
    await expect(button('Back')).toBeInViewport({ ratio: 1 });
    await expect(button('Create my hat page')).toBeInViewport({ ratio: 1 });
  }
  await button('Back').tap();
  await expect(open).toBeVisible();
});
