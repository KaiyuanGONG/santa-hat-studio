import { expect, test } from '@playwright/test';
import { t } from '../src/shared/messages';
import { createPageViaApi, waitForStage } from './helpers';

test('switching the sample greeting leaves the hat on the portrait', async ({ page }) => {
  await page.goto('/');
  await waitForStage(page, state => state.fabric === 'ready' && state.stack === 1);
  await page.getByRole('button', { name: 'Switch to English' }).click();
  await expect(page.getByRole('button', { name: '切换到中文' })).toBeVisible();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await page.evaluate(() => window.__stage?.())).toMatchObject({ fabric: 'ready', stack: 1 });
});

test('changing language keeps the chosen photo and draft, and survives a reload', async ({ page }) => {
  await page.goto('/?from=friend');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'zh-CN');
  const name = page.locator('.home-name input');
  await page.locator('.avatar-tile input').setInputFiles('e2e/fixtures/avatar.png');
  await page.getByRole('button', { name: t('zh-CN', 'home.cropUse') }).click();
  await page.getByRole('button', { name: t('zh-CN', 'home.invite') }).click();
  await name.fill('小满 Sam');
  const photo = page.locator('.avatar-tile img');
  await expect(photo).toHaveAttribute('src', /^blob:/);
  const localUrl = await photo.getAttribute('src');

  await page.getByRole('button', { name: 'Switch to English' }).click();
  await expect(html).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle(t('en', 'meta.homeTitle'));
  await expect(page).toHaveURL('/?from=friend');
  await expect(page.getByRole('button', { name: t('en', 'home.create') })).toBeVisible();
  await expect(name).toHaveValue('小满 Sam');
  await expect(photo).toHaveAttribute('src', localUrl!);
  await expect(photo).toHaveAttribute('alt', t('en', 'home.avatarAlt'));

  await page.reload();
  await expect(html).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name: '切换到中文' })).toBeVisible();
});

test.describe('English browser on a small phone', () => {
  test.use({ locale: 'en-US', viewport: { width: 320, height: 568 } });

  test('a visitor can switch on a friend’s page and keep Chinese on the way home', async ({ page, request }) => {
    const { slug } = await createPageViaApi(request, '小满');
    await page.goto('/p/' + slug);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('button', { name: t('en', 'page.give') })).toBeEnabled();
    const chinese = page.getByRole('button', { name: '切换到中文' });
    const report = page.getByRole('button', { name: t('en', 'page.report'), exact: true });
    await expect(report).toBeVisible();
    const box = (await chinese.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThan((await report.boundingBox())!.x);
    await chinese.click();

    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page).toHaveTitle(t('zh-CN', 'meta.title', { name: '小满' }));
    await expect(page.getByRole('button', { name: t('zh-CN', 'page.give') })).toBeEnabled();
    await page.getByRole('link', { name: t('zh-CN', 'done.mine') }).click();
    await expect(page.getByRole('form', { name: t('zh-CN', 'home.title') })).toBeVisible();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.getByRole('button', { name: 'Switch to English' })).toBeVisible();
  });
});
