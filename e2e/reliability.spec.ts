import { expect, test, type Page } from '@playwright/test';
import { createPageViaApi, friendGiftViaApi, waitForStage } from './helpers';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const selectAvatar = async (page: Page) => {
  await page.locator('input[type="file"]').setInputFiles('docs/ai/av_cat.png');
  await expect(page.locator('.crop-box canvas')).toBeVisible();
};

test('crop brightness is reversible, independent of zoom, and resets on a new photo', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  await selectAvatar(page);
  const dialog = page.getByRole('dialog', { name: '把头像放正' });
  const zoom = dialog.getByRole('slider', { name: '缩放' });
  const brightness = dialog.getByRole('slider', { name: '亮度' });
  const reset = button(page, '还原亮度');
  const light = () => dialog.locator('canvas').evaluate((el: HTMLCanvasElement) => {
    const data = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += data[i]! + data[i + 1]! + data[i + 2]!;
    return sum / (el.width * el.height * 3);
  });
  await expect(brightness).toHaveValue('0');
  await expect(reset).toBeDisabled();
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
  await zoom.press('ArrowRight');
  const scale = await zoom.inputValue();
  const initial = await light();
  await brightness.press('End');
  await expect.poll(light).toBeGreaterThan(initial + 5);
  await brightness.press('Home');
  await expect.poll(light).toBeLessThan(initial - 5);
  await reset.click();
  await expect(brightness).toHaveValue('0');
  await expect(zoom).toHaveValue(scale);
  await expect.poll(light).toBeCloseTo(initial, 1);
  await brightness.press('End');
  await expect(brightness).toHaveValue('30');
  await dialog.getByLabel('重选一张').setInputFiles('docs/ai/av_dog.png');
  await expect(brightness).toHaveValue('0');
  await expect(reset).toBeDisabled();
  await expect(zoom).toHaveValue('0');
});

for (const dpr of [1, 2]) {
  test(`DPR ${dpr}: crop preview and confirmed avatar match after zoom and brightness changes`, async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL, locale: 'zh-CN', deviceScaleFactor: dpr, viewport: { width: 390, height: 844 } });
    await page.goto('/');
    await selectAvatar(page);
    await page.getByRole('slider', { name: '缩放' }).press('ArrowRight');
    await page.getByRole('slider', { name: '亮度' }).press(dpr === 1 ? 'End' : 'Home');
    const canvas = page.locator('.crop-box canvas');
    await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) =>
      [el.width, el.height, el.parentElement!.clientWidth * devicePixelRatio])).toEqual([300 * dpr, 300 * dpr, 300 * dpr]);
    const preview = await canvas.evaluate((el: HTMLCanvasElement) => {
      const c = document.createElement('canvas'); c.width = c.height = 24;
      const ctx = c.getContext('2d')!; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(el, 0, 0, 24, 24);
      return Array.from(ctx.getImageData(0, 0, 24, 24).data);
    });
    await button(page, '就用这张').click();
    const delta = await page.locator('.avatar-tile img').evaluate(async (img: HTMLImageElement, before) => {
      await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = 24;
      const ctx = c.getContext('2d')!; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, 24, 24);
      const after = ctx.getImageData(0, 0, 24, 24).data;
      return after.reduce((n, v, i) => n + Math.abs(v - before[i]!), 0) / after.length;
    }, preview);
    expect(delta).toBeLessThan(9);
    await page.close();
  });
}

test('storage refused: back up before leaving, manage on arrival and restore after a reload', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Unavailable', 'QuotaExceededError'); };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw Error('unavailable'); } } });
  });
  await page.goto('/');
  const chooser = page.waitForEvent('filechooser');
  await page.getByLabel('传我的头像试戴').click();
  await (await chooser).setFiles('docs/ai/av_cat.png');
  await button(page, '就用这张').click();
  await button(page, '分享给朋友').click();
  await button(page, '填个名字，开收帽子').click();
  await expect(page.getByLabel('你的名字')).toBeFocused();
  await page.getByLabel('你的名字').fill('小满');
  await button(page, '建好主页，去收帽子').click();
  await expect(page.getByText(/当前浏览器无法保存管理权/)).toBeVisible();
  const link = await page.locator('.ownerkey input').inputValue();
  await button(page, '存好了').click();
  await expect(page.locator('.ownerkey input')).toBeVisible();
  await button(page, '复制管理链接').click();
  await expect(page.getByText(/手动复制/)).toBeVisible();
  await button(page, '存好了').click();
  await expect(button(page, '管理头像页')).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(button(page, '举报此页面')).toBeVisible({ timeout: 15_000 });
  await page.goto(link);
  await expect(page.getByText(/当前浏览器无法保存管理权/)).toBeVisible();
  expect(new URL(page.url()).hash.length).toBe(0);
  await button(page, '复制管理链接').click();
  await button(page, '存好了').click();
  await button(page, '管理头像页').click();
  await button(page, '删除这个主页').click();
  await button(page, '确认删除').click();
  await expect(page).toHaveURL(/\/$/);
  const gone = await page.request.get('/api/pages/' + new URL(link).pathname.split('/').pop());
  expect(gone.status()).toBe(404);
});

async function knit(page: Page, word = '好梦') {
  await button(page, '送 TA 一顶').click();
  await page.getByPlaceholder(/写一个词/).fill(word);
  await button(page, '织').click();
}
for (const fault of ['canvas', 'avatar']) {
  test(`A missing ${fault} cannot block opening and sending an AI gift`, async ({ page, request }) => {
    test.setTimeout(45_000);
    const { slug } = await createPageViaApi(request);
    if (fault === 'avatar') {
      await page.route('**/img/a/**', () => { /* stalled indefinitely */ });
    } else {
      await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext; });
    }
    await page.goto('/p/' + slug, { waitUntil: 'domcontentloaded' });
    await knit(page);
    await button(page, '去给 TA 戴上').click();
    await expect(page.getByLabel('署名（可留空）')).toBeVisible();
    await button(page, '送给小满').click();
    await expect(page.getByText('帽子已送给小满！')).toBeVisible();
  });
}

test('reload while knitting resumes only the original job, then direct wear and send', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request);
  let posts = 0;
  page.on('request', r => { if (r.url().endsWith('/api/hats') && r.method() === 'POST') posts++; });
  let started = false;
  await page.route('**/api/jobs/*', route => { started = true; return route.fulfill({ json: { status: 'running' } }); });
  await page.goto('/p/' + slug);
  await knit(page, '雪松');  // A fresh word, so the first two fixtures cannot satisfy it from cache.
  await expect.poll(() => page.evaluate(s => !!sessionStorage.getItem('pending-hat:' + s), slug)).toBe(true);
  await expect.poll(() => started).toBe(true);
  await page.unroute('**/api/jobs/*');
  await page.reload();
  await button(page, '继续上次制作').click();
  await button(page, '去给 TA 戴上').click();
  await button(page, '直接戴上').click();
  await button(page, '送给小满').click();
  await expect(page.getByText('帽子已送给小满！')).toBeVisible();
  expect(posts).toBe(1);
  expect(await page.evaluate(s => sessionStorage.getItem('pending-hat:' + s), slug)).toBeNull();
});

test('first wear save rolls back, then a return under the gallery refreshes after closing', async ({ page, request, baseURL }) => {
  const { slug, ownerToken } = await createPageViaApi(request);
  await page.addInitScript(([s, k]) => localStorage.setItem('owner:' + s, k), [slug, ownerToken]);
  await page.route('**/api/pages/*/display', r => r.fulfill({ status: 503, json: { error: 'internal' } }));
  await page.goto('/p/' + slug);
  await button(page, '展馆').click();
  const toggle = page.locator('.gal-toggle');
  const rejected = page.waitForResponse(r => r.url().endsWith('/display'));
  await toggle.click();
  await rejected;
  await expect(toggle).toHaveText('暂时摘下');
  await friendGiftViaApi(baseURL!, slug, '阿柴');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.locator('.gal-cell')).toHaveCount(1);
  await button(page, '关闭').click();
  await expect(page.getByText('阿柴 刚送来一顶新帽子')).toBeVisible();
  await waitForStage(page, s => s.stack === 1);
});

test('320px screen: keyboard-only preset, direct wear, then anonymous send', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request, 'Charlotte');
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/p/' + slug);
  await expect(button(page, '送 TA 一顶')).toBeEnabled();
  await button(page, '送 TA 一顶').press('Enter');
  const pick = page.getByRole('dialog', { name: '给Charlotte送一顶' });
  await expect(pick).toBeVisible();
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Tab');
    expect(await pick.evaluate(el => el.contains(document.activeElement))).toBe(true);
  }
  await pick.locator('.opts .opt').first().press('Enter');
  await expect(button(page, '直接戴上')).toBeEnabled();
  await button(page, '直接戴上').press('Enter');
  await expect(button(page, '送给Charlotte')).toBeEnabled();
  await expect(button(page, '送给Charlotte')).toBeEnabled();
  await button(page, '送给Charlotte').press('Enter');
  await expect(page.getByText('帽子已送给Charlotte！')).toBeVisible();
});

test('page complaint can be retried after a network error and does not hide the page', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request);
  await page.goto('/p/' + slug);
  await page.route('**/api/report', r => r.abort(), { times: 1 });
  await button(page, '举报此页面').click();
  await button(page, '确认举报').click();
  await expect(button(page, '确认举报')).toBeEnabled();
  await button(page, '确认举报').click();
  await expect(page.getByText('举报已收到，等待站长审核')).toBeVisible();
  await expect(button(page, '送 TA 一顶')).toBeEnabled();
});

test('cold font load does not move the primary action on the sweater', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request);
  let release!: () => void;
  const held = new Promise<void>(r => { release = r; });
  let delayed = false;
  await page.route('**/*.css*', async route => {
    const response = await route.fetch();
    if ((await response.text()).includes('@font-face')) { delayed = true; await held; }
    await route.fulfill({ response });
  });
  await page.goto('/p/' + slug, { waitUntil: 'domcontentloaded' });
  const give = button(page, '送 TA 一顶');
  await expect(give).toBeEnabled({ timeout: 12_000 });
  const before = await give.boundingBox();
  release();
  expect(delayed).toBe(true);
  await expect.poll(() => page.evaluate(async () => { await document.fonts.ready; return document.fonts.size > 0 && document.fonts.check('21px "ZCOOL KuaiLe"', '送 TA 一顶'); })).toBe(true);
  expect(await give.boundingBox()).toEqual(before);
});

test('a lost AI upload response is recoverable without resending the word', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request);
  let uploads = 0;
  await page.route('**/api/hats', async route => {
    uploads++;
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await route.abort('failed');
  });
  await page.goto('/p/' + slug);
  await knit(page, '雪人');
  await button(page, '继续上次制作').click();
  await button(page, '去给 TA 戴上').click();
  await button(page, '直接戴上').click();
  await button(page, '送给小满').click();
  await expect(page.getByText('帽子已送给小满！')).toBeVisible();
  expect(uploads).toBe(1);
});

test('English desktop and a full page prevent a paid make while keeping other actions usable', async ({ browser, baseURL, request }) => {
  const { slug } = await createPageViaApi(request, 'Ada');
  const page = await browser.newPage({ baseURL, locale: 'en-US', viewport: { width: 1280, height: 800 } });
  let attempted = 0;
  page.on('request', r => { if (r.url().includes('/api/hats')) attempted++; });
  await page.goto('/p/' + slug);
  await expect(button(page, 'Send a hat')).toBeEnabled({ timeout: 15_000 });
  await page.route('**/api/pages/' + slug, async route => {
    const current = await route.fetch();
    await route.fulfill({ json: { ...await current.json(), giftCount: 100 } });
  });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(button(page, 'Send a hat')).toHaveCount(0);
  await expect(button(page, 'Report')).toBeEnabled();
  expect(attempted).toBe(0);
  await page.close();
});
