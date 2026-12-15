import { test, expect, type Page } from '@playwright/test';
import { createPageViaApi, friendGiftViaApi } from './helpers';

test.use({ hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

async function tryMyPhoto(page: Page) {
  await page.goto('/');
  await page.getByLabel('传我的头像试戴').setInputFiles('public/examples/tabby.webp');
  await page.getByRole('button', { name: '就用这张' }).tap();
  await page.getByRole('button', { name: '进入试戴间', exact: true }).tap();
  await expect(page.getByRole('dialog').getByRole('button', { name: /AI 融合/ })).toBeEnabled();
}

test('try-on never posts the portrait, blending asks first, repeat visits use the local result', async ({ page }) => {
  const posts: string[] = [];
  const sentKeys: string[][] = [];
  // Chromium omits large multipart bodies from DevTools. Inspect only field
  // names on the real fetch boundary, and assert the resulting response too.
  await page.exposeFunction('noteFusionFields', (keys: string[]) => { sentKeys.push(keys); });
  await page.addInitScript(() => {
    const send = window.fetch;
    window.fetch = async (input, init) => {
      if (input === '/api/fusion' && init?.body instanceof FormData) {
        const note = (window as unknown as { noteFusionFields(keys: string[]): Promise<void> }).noteFusionFields;
        await note(Array.from(init.body.keys()).sort());
      }
      return send(input, init);
    };
  });
  page.on('request', r => { if (r.method() === 'POST') posts.push(new URL(r.url()).pathname); });
  await tryMyPhoto(page);
  const room = page.getByRole('dialog');
  const button = (name: string | RegExp) => room.getByRole('button', { name });
  await expect(button(/AI 融合/)).toContainText('剩 1 次');
  await button('针织相框').tap();
  await expect(button(/AI 融合/)).toHaveCount(0);
  await expect(room.getByText('切到「原图满版」', { exact: false })).toBeVisible();
  await button('原图满版').tap();
  const brim = room.getByLabel('帽檐宽度');
  await brim.press('ArrowRight');
  const width = await brim.inputValue();
  await button(/AI 融合/).tap();
  await expect(room.getByText(/OpenAI/)).toBeVisible();
  await button('先不融合').tap();
  await expect(brim).toHaveValue(width);
  await button('直接保存').tap();
  await expect(room.getByRole('img')).toBeVisible();
  await button('继续调整').tap();
  await button(/AI 融合/).tap();
  await expect(room.getByText(/OpenAI/)).toBeVisible();
  expect(posts).toEqual([]);

  const ready = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/api/fusion'));
  await button('确认融合 · 用 1 次').evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
  const response = await ready;
  expect(sentKeys).toEqual([['frame', 'guide', 'hat', 'scope']]);
  expect(response.status()).toBe(200);
  expect(response.headers()['x-fusion-remaining']).toBe('0');
  await expect(room.getByText('AI 融合还剩 0 次')).toBeVisible();
  await expect(button('保存融合图')).toBeVisible();
  await button('对比试戴图').tap();
  await expect(button('保存试戴图')).toBeVisible();
  await expect(room.getByRole('img', { name: '试戴图' })).toBeVisible();
  await button('看融合图').tap();
  await button('做张晒帽卡').tap();
  const card = room.locator('img[data-postcard=true]');
  await expect(card).toBeVisible();
  expect(await card.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([1080, 1440]);
  await button('回到头像').tap();
  await button('继续调整').tap();
  await button(/查看成品/).tap();
  await expect(room.getByText(/不扣次数/)).toBeVisible();
  await button('继续调整').tap();
  await brim.press('ArrowUp');
  await button(/查看成品/).tap();
  await expect(room.getByText(/收到朋友送的第一顶帽子/)).toBeVisible();
  await expect(button('确认融合 · 用 1 次')).toHaveCount(0);
  await button('先不融合').tap();
  await button('直接保存').tap();
  await expect(room.getByRole('img')).toBeVisible();
  expect(posts).toEqual(['/api/hats/prepare', '/api/fusion']);
});

test('one gift unlocks the browser bonus once, never a click or self-knit', async ({ page, baseURL }) => {
  const { slug, ownerToken } = await createPageViaApi(page.request);
  const balance = async () => (await page.request.get('/api/fusion')).json();
  await page.addInitScript(([s, k]) => localStorage.setItem('owner:' + s, k), [slug, ownerToken]);
  await page.goto('/p/' + slug);
  await page.getByRole('button', { name: '分享给朋友' }).tap();
  expect(await balance()).toMatchObject({ remaining: 1, earned: false });
  await friendGiftViaApi(baseURL!, slug);
  expect(await balance()).toMatchObject({ remaining: 2, earned: true });
  await friendGiftViaApi(baseURL!, slug, '阿飞');
  expect(await balance()).toMatchObject({ remaining: 2, earned: true });
});

test('a failed blend does not spend the user credit or block a standard export @ai-down', async ({ page }) => {
  await tryMyPhoto(page);
  const room = page.getByRole('dialog');
  await room.getByRole('button', { name: /AI 融合/ }).tap();
  await room.getByRole('button', { name: '确认融合 · 用 1 次' }).tap();
  await expect(room.getByRole('alert')).toBeVisible();
  await room.getByRole('button', { name: '先不融合' }).tap();
  await expect(room.getByRole('button', { name: /AI 融合/ })).toContainText('剩 1 次');
  await room.getByRole('button', { name: '直接保存' }).tap();
  await expect(room.getByRole('img')).toBeVisible();
  expect((await (await page.request.get('/api/fusion')).json()).remaining).toBe(1);
});

test('a missed detection invites one stroke, then changing hats and downloading keep that fit private', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'Worker', { value: undefined });
    Object.defineProperty(window, 'FaceDetector', { value: undefined });
  });
  const posts: string[] = [];
  page.on('request', r => { if (!['GET', 'HEAD'].includes(r.method())) posts.push(new URL(r.url()).pathname); });
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.getByLabel('传我的头像试戴').setInputFiles('public/examples/anime.webp');
  await button('就用这张').tap();
  const target = page.locator('[data-placing]');
  await expect(target).toBeVisible();
  await target.tap();
  await expect(button('直接保存')).toBeEnabled();
  await expect(page.getByRole('button', { name: /AI 融合/ })).toBeEnabled();
  await expect(button('一划戴正')).toHaveAttribute('aria-pressed', 'false');
  await button('关闭试戴间').tap();
  const rect = (await target.boundingBox())!;
  const session = await page.context().newCDPSession(page);
  for (const [type, x, y] of [['touchStart', .76, .27], ['touchMove', .50, .33], ['touchMove', .24, .39], ['touchEnd', 0, 0]] as const) {
    await session.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' ? [] : [{ x: rect.x + rect.width * x, y: rect.y + rect.height * y }],
    });
  }
  await expect(target).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('[data-hat-rail] [data-slot]').last().tap();
  await button('进入试戴间').tap();
  const width = page.getByLabel('帽檐宽度');
  await expect(width).toHaveValue(/5[34]/);
  await expect(page.getByLabel('帽檐倾斜')).toHaveValue(/-1[23]/);
  await width.press('ArrowUp');
  const adjusted = await width.inputValue();
  const download = page.waitForEvent('download');
  await button('直接保存').tap();
  expect((await download).suggestedFilename()).toBe('santa-hat.png');
  await button('关闭试戴间').tap();
  await button('进入试戴间').tap();
  await expect(width).toHaveValue(adjusted);
  expect(posts).toEqual([]);
});

test('the guide explains the odds, keeps private results after a reload and links out without referrers', async ({ page }) => {
  await tryMyPhoto(page);
  const button = (name: string | RegExp) => page.getByRole('button', { name });
  await button(/AI 融合/).tap();
  await button('确认融合 · 用 1 次').tap();
  await expect(page.getByRole('img', { name: '融合图' })).toBeVisible();
  await page.reload();
  await button('看融合效果').tap();
  const guide = page.getByRole('dialog');
  await expect(guide.getByText(/当前浏览器还剩 0 次免费 AI 融合/)).toBeVisible();
  for (const [name, url] of [['GitHub', 'https://github.com/KaiyuanGONG/santa-hat-studio'], ['NoReason', 'https://noreason.fun/']]) {
    const link = guide.getByRole('link', { name: new RegExp(name, 'i') });
    await expect(link).toHaveAttribute('href', url);
    await expect(link).toHaveAttribute('rel', /noreferrer/);
  }
  await button('雪地狗狗').tap();
  await expect(guide.getByRole('img', { name: '雪地狗狗 · 融合实测' })).toBeVisible();
  await expect(guide.getByText(/SSR\s*10%/)).toBeVisible();
  await button('查看本机融合成品').tap();
  await expect(guide.getByRole('img', { name: '本机融合图' })).toBeVisible();
  await button('移除本机成品').tap();
  await button('确认移除这张？').tap();
  await expect(guide.getByText('这里还没有融合成品。')).toBeVisible();
  expect((await (await page.request.get('/api/fusion')).json()).remaining).toBe(0);
});

test.describe('WeChat WebView', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Mobile MicroMessenger/8.0.50' });
  test('the original blend and a reopened one both support holding the picture to save', async ({ page }) => {
    await tryMyPhoto(page);
    const button = (name: string | RegExp) => page.getByRole('button', { name });
    await button(/AI 融合/).tap();
    await button('确认融合 · 用 1 次').tap();
    const before = page.getByRole('img', { name: '融合图' });
    await expect(before).toHaveAttribute('src', /^data:image\/png;base64,/);
    const url = await before.getAttribute('src');
    const tip = page.getByText('长按图片即可存进相册', { exact: true });
    await expect(tip).toBeVisible();
    await expect(button('保存头像')).toHaveCount(0);
    await button('做张晒帽卡').tap();
    await expect(page.getByRole('img', { name: '晒帽卡' })).toHaveAttribute('src', /^data:image\/png;base64,/);
    await expect(tip).toBeVisible();
    await expect(button('保存晒帽卡')).toHaveCount(0);
    await button('回到头像').tap();
    await expect(before).toBeVisible();
    await button('关闭试戴间').tap();
    await button(/怎么玩/).tap();
    await button('查看本机融合成品').tap();
    const after = page.getByRole('img', { name: '本机融合图' });
    await expect(after).toHaveAttribute('src', /^data:image\/png;base64,/);
    expect((await after.getAttribute('src')) === url).toBe(true);
    expect((await (await page.request.get('/api/fusion')).json()).remaining).toBe(0);
  });
});
