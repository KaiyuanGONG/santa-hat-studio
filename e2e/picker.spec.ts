import { expect, test, type Page } from '@playwright/test';
import { createPageViaApi } from './helpers';

test.use({ hasTouch: true });

async function openAlbum(page: Page) {
  const tile = page.locator('.sheet.pick.open .opt.me');
  const input = tile.locator('input[type="file"]');
  await expect(input).toHaveAccessibleName('用照片织帽子');
  await expect(input).toBeEnabled();
  // Tap the visible tile rather than bypassing the actual hit target with locator.setInputFiles.
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 5000 }),
    tile.tap(),
  ]);
  expect(await chooser.element().evaluate(el => el instanceof HTMLInputElement && el.matches('.opt.me > input[type="file"]'))).toBe(true);
  return chooser;
}

test('a friend can repeatedly cancel the album, recover from a broken photo and select the same photo again', async ({ request, page }) => {
  test.setTimeout(75_000);
  const { slug } = await createPageViaApi(request);
  const give = page.getByRole('button', { name: '送 TA 一顶' });
  const pick = page.locator('.sheet.pick.open');
  const uploads: string[] = [];
  page.on('request', req => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/api/hats') uploads.push(req.url());
  });
  await page.goto('/p/' + slug);
  await give.tap();
  for (let i = 0; i < 5; i++) {
    const chooser = await openAlbum(page);
    // Playwright intercepts the OS dialog. Exercise cancellation with and without a change event.
    if (i % 2) await chooser.element().dispatchEvent('cancel');
    else await chooser.setFiles([]);
    await expect(pick).toBeVisible();
    await expect(pick.locator('input[type="file"]')).toHaveValue('');
  }
  await pick.getByRole('button', { name: '关闭', exact: true }).tap();
  await give.tap();
  const broken = await openAlbum(page);
  await broken.setFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  await expect(page.getByText('这张图读不了，换一张试试')).toBeVisible();
  await give.tap();
  await expect(pick).toContainText('AI 还能试 3 次');
  expect(uploads).toHaveLength(0);

  for (let i = 1; i <= 2; i++) {
    const chooser = await openAlbum(page);
    await chooser.setFiles('e2e/fixtures/avatar.png');
    await expect(page.getByText('新帽子织好啦！')).toBeVisible({ timeout: 20_000 });
    expect(uploads).toHaveLength(i);
    expect(await chooser.element().evaluate(input => (input as HTMLInputElement).value)).toBe('');
    if (i === 1) await page.getByRole('button', { name: /^换一顶/ }).tap();
  }
});
