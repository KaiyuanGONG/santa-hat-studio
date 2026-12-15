import { expect, test, type Locator, type Page } from '@playwright/test';
import { t, type Locale } from '../src/shared/messages';

test.use({ hasTouch: true, isMobile: true });

async function openRoom(page: Page, locale: Locale) {
  await page.goto('/');
  await page.getByRole('button', { name: t(locale, 'rail.fit'), exact: true }).tap();
  const room = page.getByRole('dialog');
  const canvas = room.locator('canvas[role="group"]');
  const button = (name: string) => room.getByRole('button', { name, exact: true });
  const draw = button(t(locale, 'fit.line')), cancel = button(t(locale, 'fit.lineCancel'));
  await expect(draw).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  return { room, canvas, draw, cancel, button };
}

// Keep the pixels in the browser. The canvas is static between gestures.
const fingerprint = (canvas: Locator) => canvas.evaluate(async (el: HTMLCanvasElement) => {
  const { data } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data.buffer)));
});

test('drawing right to left previews the fit, commits on release and leaves normal dragging available', async ({ page }) => {
  const { room, canvas, draw, cancel, button } = await openRoom(page, 'zh-CN');
  const save = button('直接保存');
  await button('原图满版').tap();
  const before = await fingerprint(canvas);
  await draw.tap();
  await expect(cancel).toHaveAttribute('aria-pressed', 'true');
  await expect(save).toBeDisabled();
  await expect.poll(() => fingerprint(canvas)).not.toEqual(before);
  const box = (await canvas.boundingBox())!;
  const session = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', x = 0, y = 0) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel'
      ? [] : [{ x: box.x + x * box.width, y: box.y + y * box.height, id: 1 }] });
  await touch('touchStart', 0.66, 0.32);
  await touch('touchMove', 0.34, 0.56);
  await expect(room.locator('svg circle[stroke]')).toHaveCount(2);
  await expect(room.getByLabel('帽檐宽度')).toHaveValue('40');
  await touch('touchEnd');
  await expect(draw).toHaveAttribute('aria-pressed', 'false');
  await expect(room.getByLabel('帽檐倾斜')).toHaveValue('-37');
  await expect(save).toBeEnabled();
  const committed = await fingerprint(canvas);
  // Wait for each rendered state when switching between Playwright and CDP input.
  await draw.click();
  await expect(cancel).toHaveAttribute('aria-pressed', 'true');
  await touch('touchStart', 0.2, 0.33);
  await touch('touchMove', 0.7, 0.33);
  await expect(room.locator('svg circle[stroke]')).toHaveCount(2);
  await touch('touchCancel');
  await expect(room.locator('svg circle[stroke]')).toHaveCount(0);
  await cancel.click();
  await expect.poll(() => fingerprint(canvas)).toEqual(committed);
  await touch('touchStart', 0.5, 0.4);
  await touch('touchMove', 0.6, 0.55);
  await touch('touchEnd');
  await expect.poll(() => fingerprint(canvas)).not.toEqual(committed);
  await session.detach();
});

test.describe('compact English fitting room', () => {
  test.use({ locale: 'en-US', viewport: { width: 320, height: 568 } });

  test('a tap and a style change preserve the knit frame and do not crowd the header', async ({ page }) => {
    const { room, canvas, draw, cancel, button } = await openRoom(page, 'en');
    await button('Knit frame').tap();
    const before = await fingerprint(canvas);
    await draw.tap();
    await canvas.tap();
    await expect(room.getByRole('status')).toHaveText(t('en', 'fit.lineRetry'));
    await expect(cancel).toBeInViewport();
    const titleEnd = await room.locator('h2').evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect().right;
    });
    const box = (await cancel.boundingBox())!;
    expect(titleEnd).toBeLessThan(box.x);
    expect(box.x + box.width).toBeLessThan((await button('Close fitting room').boundingBox())!.x);
    expect(await room.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await button('Full photo').tap();
    await expect(draw).toHaveAttribute('aria-pressed', 'false');
    await button('Knit frame').tap();
    await expect.poll(() => fingerprint(canvas)).toEqual(before);
    await expect(button('Save image')).toBeEnabled();
  });
});
