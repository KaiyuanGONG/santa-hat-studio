import { test, expect } from '@playwright/test';
import { createPageViaApi, friendGiftViaApi, waitForStage } from './helpers';

test('side hats swap on drop, cancel outside, and keep the fitting after a reload', async ({ page, request, baseURL }) => {
  const { slug, ownerToken } = await createPageViaApi(request);
  await page.addInitScript(([s, k]) => localStorage.setItem('owner:' + s, k), [slug, ownerToken]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/p/' + slug);
  await waitForStage(page, state => state.fabric === 'ready');
  const hats = page.locator('[data-hat-rail] [data-slot]');
  await expect(hats).toHaveCount(4);
  const target = page.getByRole('button', { name: '进入试戴间' });
  const drag = async (away: boolean) => {
    const source = (await hats.first().boundingBox())!, dest = (await target.boundingBox())!;
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(away ? 8 : dest.x + dest.width / 2, away ? 8 : dest.y + dest.height / 2, { steps: 6 });
    await expect(page.locator('[data-dragging]')).toHaveCount(1);
    await page.mouse.up();
  };
  const display = async () => (await (await request.get('/api/pages/' + slug)).json()).display;
  await drag(true);
  expect(await display()).toBeNull();
  await drag(false);
  await expect.poll(async () => (await display())?.starter).toBe('cat');
  await target.click();
  const room = page.getByRole('dialog', { name: /试戴间/ });
  await room.getByRole('button', { name: '针织相框' }).click();
  await room.getByRole('button', { name: '圆形预览' }).click();
  await room.getByRole('button', { name: '调照片' }).click();
  const zoom = room.getByRole('slider', { name: '放大照片' });
  const start = Number(await zoom.inputValue());
  await zoom.press('ArrowRight');
  await expect(zoom).toHaveValue(String(start + 1));
  await room.getByRole('button', { name: '原图满版' }).click();
  await room.getByRole('button', { name: '针织相框' }).click();
  await expect(zoom).toHaveValue(String(start + 1));
  await room.getByRole('button', { name: '更新头像页' }).click();
  await expect(room).toHaveCount(0);
  const d = await display();
  expect(d.fit.mode).toBe('patch');
  expect(d.fit.zoom).toBeGreaterThan(1);
  await friendGiftViaApi(baseURL!, slug);
  await page.reload();
  await expect(hats).toHaveCount(4);
  expect(await display()).toEqual(d);
  await target.click();
  await expect(room.getByRole('button', { name: '针织相框' })).toHaveAttribute('aria-pressed', 'true');
  await expect(room.getByText('AI 补出头顶')).toHaveCount(0);
  await room.getByRole('button', { name: '直接保存' }).click();
  const image = page.getByRole('dialog', { name: '新头像做好了' }).locator('img');
  await expect(image).toBeVisible();
  expect(await image.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight])).toEqual([1024, 1024]);
});

test('a rejected swap rolls back an open fitting room without trapping the owner', async ({ page, request }) => {
  const { slug, ownerToken } = await createPageViaApi(request);
  await page.addInitScript(([s, k]) => localStorage.setItem('owner:' + s, k), [slug, ownerToken]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/p/' + slug);
  await waitForStage(page, state => state.fabric === 'ready');
  const gallery = page.getByRole('button', { name: '展馆', exact: true });
  await gallery.click();
  const saved = page.waitForResponse(r => r.url().endsWith('/display') && r.ok());
  await page.locator('.gal-toggle').click();
  await saved;
  await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click();
  await waitForStage(page, state => !state.paused && state.stack === 0);
  let reject!: () => void;
  const release = new Promise<void>(resolve => { reject = resolve; });
  await page.route('**/api/pages/*/display', async route => {
    await release;
    await route.fulfill({ status: 503, json: { error: 'internal' } });
  });
  const hats = page.locator('[data-hat-rail] [data-slot]');
  await hats.first().click();
  const room = page.getByRole('dialog', { name: /试戴间/ });
  try {
    await page.getByRole('button', { name: '进入试戴间' }).click();
    await expect(room).toBeVisible();
  } finally { reject(); }
  await expect(room).toHaveCount(0);
  await expect(hats).toHaveCount(4);
  await waitForStage(page, state => !state.paused && state.stack === 0);
  await gallery.click();
  await expect(page.locator('.gal-toggle')).toHaveText('戴上');
});

test('an unavailable starter picture offers retry instead of exporting the wrong hat', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/knits/night.webp', route => route.abort());
  await page.goto('/');
  const rail = page.locator('[data-hat-rail]');
  await expect(rail.getByText('SSR 试戴', { exact: true })).toBeVisible();
  await expect(rail.getByText('SR 试戴', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '试戴星夜毛线帽' }).click();
  await page.getByRole('button', { name: '进入试戴间' }).click();
  const room = page.getByRole('dialog', { name: /试戴间/ });
  await expect(room.getByRole('alert')).toBeVisible();
  await expect(room.getByRole('button', { name: '戴好了' })).toBeDisabled();
  await page.unroute('**/knits/night.webp');
  await room.getByRole('alert').getByRole('button').click();
  await expect(room.getByRole('button', { name: '戴好了' })).toBeEnabled();
});
