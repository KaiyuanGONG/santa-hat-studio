import { expect, test, type Page } from '@playwright/test';
import { t, type Locale } from '../src/shared/messages';

test.use({ hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

const responses = { blocked: 422, moderation_unavailable: 503, fusion_unavailable: 503, fusion_failed: 502 };
type Failure = keyof typeof responses | 'network';

// Keep real balance reads, photo preparation and downloads. Only intercept the edit itself.
async function openBlend(page: Page, locale: Locale, failures: Failure[]) {
  const posts: string[] = [];
  let attempts = 0;
  page.on('request', request => {
    if (request.method() === 'POST') posts.push(new URL(request.url()).pathname);
  });
  await page.route('**/api/fusion', route => {
    if (route.request().method() !== 'POST') return route.continue();
    const error = failures[attempts++];
    if (!error || error === 'network') return route.abort('connectionreset');
    return route.fulfill({ status: responses[error], json: { error } });
  });
  await page.goto('/');
  await page.getByLabel(t(locale, 'home.try')).setInputFiles('public/examples/tabby.webp');
  await page.getByRole('button', { name: t(locale, 'home.cropUse') }).tap();
  await page.getByRole('button', { name: t(locale, 'rail.fit'), exact: true }).tap();
  const room = page.getByRole('dialog');
  const button = (name: string | RegExp) => room.getByRole('button', { name, exact: typeof name === 'string' });
  const blend = button(locale === 'en' ? /^AI blend/ : /^AI 融合/);
  const confirm = button(locale === 'en' ? 'Blend · Use 1 credit' : '确认融合 · 用 1 次');
  await blend.tap();
  await expect(confirm).toBeEnabled();
  expect(posts).toEqual([]);
  return { room, button, blend, confirm, alert: room.getByRole('alert'), posts };
}

for (const locale of ['zh-CN', 'en'] as const) {
  const en = locale === 'en';
  test.describe('Blend recovery in ' + locale, () => {
    test.use({ locale: en ? 'en-US' : locale, viewport: { width: 320, height: 568 } });

    test('a block explains the unused credit and allows saving the same try-on without resubmitting', async ({ page }) => {
      const { room, button, blend, confirm, alert, posts } = await openBlend(page, locale, ['blocked']);
      await confirm.tap();
      const reason = en ? /safety check.*mistake.*No credit used/i : /安全检查.*误判.*没扣次数/;
      await expect(alert).toContainText(reason);
      await expect(room).not.toContainText(/换个词|another word/i);
      await expect(confirm).toHaveCount(0);
      await expect(room.getByLabel(en ? 'Change photo' : '换张照片', { exact: true })).toBeEnabled();
      expect(await room.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

      await button(en ? 'Keep editing' : '继续调整').tap();
      await expect(blend).toContainText(en ? '1 left' : '剩 1 次');
      await blend.tap();
      await expect(alert).toContainText(reason);
      await expect(confirm).toHaveCount(0);
      const download = page.waitForEvent('download');
      await button(en ? 'Save image' : '直接保存').tap();
      expect((await download).suggestedFilename()).toBe('santa-hat.png');
      const result = room.getByRole('img', { name: en ? 'Save avatar' : '保存头像' });
      await expect(result).toHaveJSProperty('naturalWidth', 1024);
      await expect(result).toHaveJSProperty('naturalHeight', 1024);
      expect(posts).toEqual(['/api/hats/prepare', '/api/fusion']);
    });
  });
}

test('cancelling the album or crop keeps the try-on, picking a different photo requires fresh consent', async ({ page }) => {
  const { room, blend, confirm, alert, posts } = await openBlend(page, 'zh-CN', ['blocked']);
  const avatar = page.locator('.home-row .avatar-tile img');
  const before = await avatar.getAttribute('src');
  await confirm.tap();
  await expect(alert).toContainText('安全检查');
  const change = async () => {
    const chooser = page.waitForEvent('filechooser');
    await room.getByLabel('换张照片', { exact: true }).tap();
    return chooser;
  };
  await (await change()).setFiles([]);
  await expect(alert).toContainText('安全检查');
  await (await change()).setFiles('public/examples/anime.webp');
  const crop = page.getByRole('dialog', { name: '把头像放正' });
  await expect(crop).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(crop).toHaveCount(0);
  await expect(alert).toContainText('安全检查');
  await expect(avatar).toHaveAttribute('src', before!);
  await (await change()).setFiles('public/examples/anime.webp');
  await crop.getByRole('button', { name: '就用这张' }).tap();
  await expect(blend).toBeEnabled();
  await expect(avatar).not.toHaveAttribute('src', before!);
  await blend.tap();
  await expect(confirm).toBeEnabled();
  expect(posts).toEqual(['/api/hats/prepare', '/api/fusion']);
});

test('service and generation failures allow manual retries, a lost response makes no promise about the credit', async ({ page }) => {
  const { confirm, alert, posts } = await openBlend(page, 'zh-CN', [
    'moderation_unavailable', 'fusion_unavailable', 'fusion_failed', 'network',
  ]);
  for (const reason of ['安全检查暂时不可用', 'AI 融合服务暂时不可用', 'AI 没能生成头像', '连接中断']) {
    await confirm.tap();
    await expect(alert).toContainText(reason);
    await expect(confirm).toBeEnabled();
  }
  await expect(alert).toContainText('剩余次数');
  await expect(alert).not.toContainText(/没扣|未扣|不扣|退还/);
  expect(posts.filter(path => path === '/api/fusion')).toHaveLength(4);
});
