import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { pageStackRoom, tallLayout } from '../src/lib/exportImage';
import { defaultFit } from '../src/shared/portrait';
import type { PageDisplay, PublicPage } from '../src/shared/types';
import { createPageViaApi, E2E_ADMIN_KEY, flick, flingUp, friendGiftViaApi, waitForStage } from './helpers';

const FIRST_LOAD_BUDGET = 200 * 1024; // gzipped bytes of the scripts a page loads up front

/** A fresh browser context (own cookies, so a different "device") with the phone settings of the config. */
async function newPhonePage(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
  return context.newPage();
}

async function openGallery(page: Page) {
  await page.getByRole('button', { name: '展馆', exact: true }).click();
  const gallery = page.getByRole('dialog', { name: /展馆/ });
  await expect(gallery).toBeVisible();
  return gallery;
}

async function openGiftCard(page: Page, giver: string) {
  const gallery = await openGallery(page);
  await gallery.locator('.gal-cell', { has: page.getByText(giver, { exact: true }) }).locator('.gal-tile').click();
  await expect(page.getByText('送帽人：' + giver)).toBeVisible();
}

const WORD_TIERS = ['N', 'R', 'SR'];
const HEADLINE = '新帽子织好啦！';

/** Open the pick sheet, write a word and knit it: the sheet closes and the box starts knitting. */
async function knitWord(page: Page, word: string): Promise<void> {
  await page.getByRole('button', { name: '送 TA 一顶' }).click();
  await page.getByPlaceholder(/写一个词/).fill(word);
  await page.getByRole('button', { name: '织', exact: true }).click();
}
const onPad = (s: { flow: string; fly: { onPad: boolean } | null }) => s.flow === 'aim' && !!s.fly && s.fly.onPad;

/** Knit a word, watch the box open on the hat's card, and put the hat on the pad. Returns the tier the card shows. */
async function openWord(page: Page, word: string, failed = false): Promise<string> {
  await knitWord(page, word);
  await expect(page.getByRole('dialog', { name: '给小满送一顶' })).toHaveCount(0);   // the sheet closed at once
  await expect(page.getByText(HEADLINE)).toBeVisible({ timeout: 20_000 });
  if (failed) await expect(page.getByRole('status').getByText('AI 线团打结了，替你换上一顶经典款')).toBeVisible();   // the toast
  await expect(page.getByRole('group', { name: '帽子词条' })).toBeVisible();
  const tier = (await page.locator('.over .slot').getAttribute('data-tier'))!;
  await page.getByRole('button', { name: '去给 TA 戴上' }).click();
  await waitForStage(page, onPad);
  return tier;
}

/** Fling the hat on the pad, sign it and send it: the done sheet comes up. */
async function flingAndSign(page: Page, name: string): Promise<void> {
  await flingUp(page);
  await waitForStage(page, s => s.flow === 'landed');
  await page.getByLabel('署名（可留空）').fill(name);
  await page.getByRole('button', { name: '送给小满' }).click();
  await expect(page.getByText('帽子已送给小满！')).toBeVisible();
}

/** The whole loop: a friend opens a word hat on an owner's page, puts it on, signs it, and the owner then sees it worn. */
async function giveHatAndCheck(browser: Browser, request: Parameters<typeof createPageViaApi>[0], baseURL: string | undefined, hatStatus: 'ready' | 'failed') {
  const owner = await createPageViaApi(request);
  const before = await (await request.get('/api/pages/' + owner.slug)).json();
  const self = before.gifts[0];
  expect(before.gifts).toHaveLength(1);
  expect(self).toMatchObject({ self: true });
  expect(before.worn).toEqual([self.id]);

  const friend = await newPhonePage(browser, baseURL);
  await friend.goto('/p/' + owner.slug);
  await waitForStage(friend, s => s.fabric === 'ready' && s.stack === 1);    // the owner's own hat is worn from the start
  const tier = await openWord(friend, '暴富', hatStatus === 'failed');
  if (hatStatus === 'failed') expect(tier).toBe('N'); else expect(WORD_TIERS).toContain(tier);
  await flingAndSign(friend, '阿柴');
  // The done sheet shows the owner's avatar with the new hat on top as a real picture (long-press saves an <img>).
  const done = friend.getByRole('dialog', { name: '帽子已送给小满！' });
  const picture = done.getByRole('img', { name: '小满 戴着帽子的头像' });
  await expect(picture).toBeVisible({ timeout: 15_000 });
  expect(await picture.evaluate(el => el.tagName)).toBe('IMG');
  expect(await picture.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
  await expect(done.getByText('长按保存这张图，发给小满看看')).toBeVisible();

  const after = await (await request.get('/api/pages/' + owner.slug)).json();
  expect(after.giftCount).toBe(1);
  expect(after.gifts).toHaveLength(2);
  expect(after.gifts.find((g: { id: string }) => g.id === self.id)).toEqual(self);    // the owner's hat is untouched
  const mine = after.gifts.find((g: { self: boolean }) => !g.self);
  expect(mine).toMatchObject({ giverName: '阿柴', hat: { status: hatStatus, source: 'word', rarity: tier } });
  expect(after.worn).toEqual([self.id, mine.id]);
  expect(after.display).toBeNull(); // automatic, newest gift only

  const ownerTab = await newPhonePage(browser, baseURL);
  await ownerTab.context().addInitScript(([key, token]) => localStorage.setItem(key, token), ['owner:' + owner.slug, owner.ownerToken]);
  await ownerTab.goto('/p/' + owner.slug);
  await waitForStage(ownerTab, s => s.fabric === 'ready' && s.stack === 1);
  const current = (await openGallery(ownerTab)).locator('.gal-cell.worn');
  await expect(current.locator('.gal-by')).toHaveText('阿柴');
  await expect(current.locator('.gal-word')).toHaveText('暴富');
  await current.locator('.gal-tile').click();
  await expect(ownerTab.getByRole('group', { name: '帽子词条' })).toContainText('到账提醒');
  await expect(ownerTab.locator('.mat')).toContainText('暴富的决心');
  return mine;
}

test('a friend opens a word hat, puts it on, signs it, and the owner sees it', async ({ browser, request, baseURL }) => {
  await giveHatAndCheck(browser, request, baseURL, 'ready');
});

test('a friend who already gave sees their hat and cannot give again', async ({ browser, request, baseURL }) => {
  const { slug } = await createPageViaApi(request);
  const friend = await newPhonePage(browser, baseURL);
  await friend.goto('/p/' + slug);
  await waitForStage(friend, s => s.fabric === 'ready');
  await friend.getByRole('button', { name: '送 TA 一顶' }).click();
  await expect(friend.getByText('AI 还能试 3 次')).toBeVisible();
  await friend.getByRole('button', { name: /经典红帽/ }).click();            // a ready-made hat: on the pad at once
  await waitForStage(friend, onPad);
  await flingAndSign(friend, '阿柴');
  await friend.getByRole('button', { name: '关闭' }).click();
  await expect(friend.getByRole('button', { name: '我送的帽' })).toBeVisible();
  await expect(friend.getByRole('button', { name: '送 TA 一顶' })).toHaveCount(0);

  await friend.reload();
  await waitForStage(friend, s => s.fabric === 'ready' && s.stack === 1);
  await expect(friend.getByRole('button', { name: '送 TA 一顶' })).toHaveCount(0);
  // 「我也做一个」 is now the primary (snow) button; 「我送的帽」 is the small tag beside it.
  await expect(friend.getByRole('link', { name: '我也做一个' })).toHaveClass(/(^|\s)btn snow(\s|$)/);
  await expect(friend.getByRole('button', { name: '我送的帽' })).toHaveClass(/(^|\s)tagbtn(\s|$)/);
  await expect(friend.getByRole('button', { name: '我送的帽' })).not.toHaveClass(/(^|\s)snow(\s|$)/);
  await friend.getByRole('button', { name: '我送的帽' }).click();
  await expect(friend.getByText('送帽人：阿柴')).toBeVisible();
  await expect(friend.getByRole('button', { name: '举报这顶帽子' })).toHaveCount(0);
  await friend.getByRole('button', { name: '收起' }).click();

  // The server says the same: making or sending again on this page is refused.
  const again = await friend.context().request.post('/api/hats', { multipart: { slug, type: 'preset', preset: 'shiba' } });
  expect(again.status()).toBe(409);
  expect((await again.json()).error).toBe('already_gave');
  expect((await (await request.get('/api/pages/' + slug)).json()).giftCount).toBe(1);
});

test('the operator has no try or gift limit: no tries line, and they can give again', async ({ browser, request, baseURL }) => {
  const { slug } = await createPageViaApi(request);
  const op = await newPhonePage(browser, baseURL);
  expect((await op.context().request.post('/api/admin', { data: { key: E2E_ADMIN_KEY } })).status()).toBe(204);
  await op.goto('/p/' + slug);
  await waitForStage(op, s => s.fabric === 'ready');
  for (const [i, hat] of [/经典红帽/, /柴犬帽/].entries()) {
    await op.getByRole('button', { name: '送 TA 一顶' }).click();
    await expect(op.getByText(/AI 还能试/)).toHaveCount(0);
    await op.getByRole('button', { name: hat }).click();
    await waitForStage(op, onPad);
    await flingAndSign(op, '运营' + i);
    await op.getByRole('button', { name: '再送一顶' }).click();
  }
  expect((await (await request.get('/api/pages/' + slug)).json()).giftCount).toBe(2);
});

test('open another: the reveal card lets the hat go, the try stays spent, and a ready-made hat goes through', async ({ browser, request, baseURL }) => {
  const { slug } = await createPageViaApi(request);
  const friend = await newPhonePage(browser, baseURL);
  await friend.goto('/p/' + slug);
  await waitForStage(friend, s => s.fabric === 'ready');
  await knitWord(friend, '上岸');
  await expect(friend.getByText(HEADLINE)).toBeVisible({ timeout: 20_000 });
  await friend.getByRole('button', { name: '重织一顶（AI 还可试 2 次）' }).click();
  await expect(friend.getByRole('dialog', { name: '给小满送一顶' })).toBeVisible();
  await expect(friend.getByText('AI 还能试 2 次')).toBeVisible();
  await waitForStage(friend, s => !s.knitting && !s.fly);                   // the opened hat is gone from the pad
  await friend.getByRole('button', { name: /柴犬帽/ }).click();
  await waitForStage(friend, onPad);
  await flingAndSign(friend, '阿柴');
  const after = await (await request.get('/api/pages/' + slug)).json();
  const mine = after.gifts.find((g: { self: boolean }) => !g.self);
  expect(mine.hat).toMatchObject({ source: 'preset', rarity: 'N' });
  expect(after.giftCount).toBe(1);
});

test('a fling the instant the lid pops lands the hat; the card then leads straight to signing and the AI hat is given', async ({ browser, request, baseURL }) => {
  const { slug } = await createPageViaApi(request);
  const friend = await newPhonePage(browser, baseURL);
  await friend.goto('/p/' + slug);
  await waitForStage(friend, s => s.fabric === 'ready');
  await knitWord(friend, '发财');
  await waitForStage(friend, s => !s.knitting && s.flow === 'aim' && !!s.fly && s.fly.onPad, 20_000);         // the lid popped: the hat is on the pad, no card yet
  await flingUp(friend);
  await waitForStage(friend, s => s.flow === 'landed');                      // it landed while the page was still revealing
  await expect(friend.getByText(HEADLINE)).toBeVisible();
  await friend.waitForTimeout(1600);                                         // the stage reports the landing 1.2 s later: under the card
  await friend.getByRole('button', { name: '去给 TA 戴上' }).click();
  await expect(friend.getByLabel('署名（可留空）')).toBeVisible();                 // on to signing, not an empty pad
  await friend.getByLabel('署名（可留空）').fill('阿柴');
  await friend.getByRole('button', { name: '送给小满' }).click();
  await expect(friend.getByText('帽子已送给小满！')).toBeVisible();
  const after = await (await request.get('/api/pages/' + slug)).json();
  const mine = after.gifts.find((g: { self: boolean }) => !g.self);
  expect(mine.hat).toMatchObject({ source: 'word', word: '发财' });
});

test('「换一顶」 keeps the ready-made hat on the pad until another is chosen; closing the sheet returns to it', async ({ browser, request, baseURL }) => {
  const { slug } = await createPageViaApi(request);
  const friend = await newPhonePage(browser, baseURL);
  await friend.goto('/p/' + slug);
  await waitForStage(friend, s => s.fabric === 'ready');
  await friend.getByRole('button', { name: '送 TA 一顶' }).click();
  await friend.getByRole('button', { name: /经典红帽/ }).click();
  await waitForStage(friend, onPad);
  await friend.getByRole('button', { name: '换一顶' }).click();
  await expect(friend.getByRole('dialog', { name: '给小满送一顶' })).toBeVisible();
  expect(await friend.evaluate(() => window.__stage!().fly)).not.toBeNull();   // still on the pad under the sheet
  await friend.getByRole('button', { name: '关闭' }).click();
  await expect(friend.getByRole('dialog', { name: '给小满送一顶' })).toHaveCount(0);
  await waitForStage(friend, onPad);
  await expect(friend.getByRole('button', { name: '换一顶' })).toBeVisible();
  await flingAndSign(friend, '阿柴');
  const after = await (await request.get('/api/pages/' + slug)).json();
  expect(after.gifts.find((g: { self: boolean }) => !g.self).hat.spec.id).toBe('classic');
});

test('unknown page shows the not-found screen', async ({ page }) => {
  const r = await page.goto('/p/zzzzzzz');
  expect(r!.status()).toBe(404);
  await expect(page.getByText('这个页面不存在')).toBeVisible();
});

test('an owner creates a page from the home screen', async ({ page, request }) => {
  await page.goto('/');
  await page.locator('input[type="file"]').setInputFiles('docs/ai/av_cat.png');
  await page.getByRole('button', { name: '就用这张' }).click();
  await page.getByRole('button', { name: '分享给朋友' }).click();
  await page.getByLabel('你的名字').fill('小满');
  await page.getByRole('button', { name: '建好主页，去收帽子' }).click();
  await expect(page).toHaveURL(/\/p\/[^/]+$/);
  const slug = new URL(page.url()).pathname.split('/').pop()!;
  // The manage link is offered at once; once it is put away, the page wears the owner's own first hat.
  const keySheet = page.getByRole('dialog', { name: '存好你的管理链接' });
  await expect(keySheet).toBeVisible();
  await keySheet.getByRole('button', { name: '去分享给朋友' }).click();
  await page.getByRole('dialog', { name: '邀请与分享卡' }).getByRole('button', { name: '关闭' }).click();
  await expect(keySheet).toHaveCount(0);
  await waitForStage(page, s => s.fabric === 'ready' && s.stack === 1);
  await expect(page.getByRole('button', { name: '分享给朋友' })).toBeVisible();
  await expect(page.getByRole('button', { name: '送 TA 一顶' })).toHaveCount(0);
  const res = await request.get('/api/pages/' + slug);
  expect(res.status()).toBe(200);
  const created = await res.json();
  expect(created.name).toBe('小满');
  expect(created.gifts).toHaveLength(1);
  expect(created.gifts[0]).toMatchObject({ self: true, hat: { source: 'preset', rarity: 'N', spec: { id: 'classic' } } });
  expect(created.worn).toEqual([created.gifts[0].id]);
  expect(created.giftCount).toBe(0);
});

test('a blocked word is refused and the page recovers', async ({ browser, request, baseURL }) => {
  const owner = await createPageViaApi(request);
  const friend = await newPhonePage(browser, baseURL);
  await friend.goto('/p/' + owner.slug);
  await waitForStage(friend, s => s.fabric === 'ready');
  await knitWord(friend, 'BLOCKME');
  await expect(friend.getByText('这个内容织不了，换个词或换张图试试')).toBeVisible();
  await waitForStage(friend, s => s.flow === 'view' && !s.knitting);
  await friend.getByRole('button', { name: '送 TA 一顶' }).click();
  await expect(friend.getByText('AI 还能试 2 次')).toBeVisible();   // the refused word took a try
  await friend.getByRole('button', { name: '关闭' }).click();
  await openWord(friend, '暴富');
});

test('「取消制作」 puts the box away and the try stays spent', async ({ browser, request, baseURL }) => {
  const owner = await createPageViaApi(request);
  const friend = await newPhonePage(browser, baseURL);
  await friend.goto('/p/' + owner.slug);
  await waitForStage(friend, s => s.fabric === 'ready');
  const sent = friend.waitForRequest(r => r.url().endsWith('/api/hats'));
  await knitWord(friend, '不加班');
  await sent; // cancellation before upload (preparing the cookie) spends nothing
  await waitForStage(friend, s => s.knitting);
  await friend.getByRole('button', { name: '取消制作' }).click();
  await waitForStage(friend, s => s.flow === 'view' && !s.knitting && !s.fly);
  await friend.getByRole('button', { name: '送 TA 一顶' }).click();
  await expect(friend.getByText('AI 还能试 2 次')).toBeVisible();
});

test('the owner takes a hat off their own page, and a reload shows it gone', async ({ browser, request, baseURL }) => {
  const { slug, ownerToken } = await createPageViaApi(request);
  const gift = await friendGiftViaApi(baseURL!, slug);

  const owner = await newPhonePage(browser, baseURL);
  await owner.context().addInitScript(([key, token]) => localStorage.setItem(key, token), ['owner:' + slug, ownerToken]);
  await owner.goto('/p/' + slug);
  await waitForStage(owner, s => s.fabric === 'ready' && s.stack === 1);
  // The portrait now edits the fit. The gallery opens the same gift's card.
  await owner.getByRole('button', { name: '进入试戴间' }).click();
  const room = owner.getByRole('dialog', { name: '试戴间', exact: true });
  await expect(room.getByRole('slider', { name: '帽檐宽度' })).toBeEnabled();
  await room.getByRole('button', { name: '关闭试戴间' }).click();
  await openGiftCard(owner, '阿柴');
  await expect(owner.getByRole('button', { name: '举报这顶帽子' })).toHaveCount(0);
  await owner.getByRole('button', { name: '从展馆移除' }).click();
  await owner.getByRole('button', { name: '确认移除', exact: true }).click();
  await expect(owner.getByText('已从展馆移除')).toBeVisible();
  const gallery = owner.getByRole('dialog', { name: /展馆/ });
  await expect(gallery.locator('.gal-cell.worn .gal-by')).toHaveText('自选款');
  await gallery.getByRole('button', { name: '分享给朋友' }).click();
  const share = owner.getByRole('dialog', { name: '邀请与分享卡' });
  await share.getByRole('button', { name: '关闭' }).click();
  await expect(gallery.locator('.gal-cell.worn .gal-by')).toHaveText('自选款');
  await gallery.getByRole('button', { name: '关闭' }).click();
  await waitForStage(owner, s => !s.paused && s.stack === 1);

  await owner.reload();
  await waitForStage(owner, s => s.fabric === 'ready' && s.stack === 1);   // the owner's own hat only
  const after = await (await request.get('/api/pages/' + slug)).json();
  expect(after.worn).toEqual([after.gifts[0].id]);                         // nothing else is worn that could still drop in
  expect(after.gifts.map((g: { id: string }) => g.id)).not.toContain(gift.id);
  expect(after.gifts).toHaveLength(1);
  expect(after.gifts[0].self).toBe(true);
  expect(after.giftCount).toBe(0);
});

test('the owner back on the tab sees a hat given meanwhile; coming back again at once does not re-read', async ({ browser, request, baseURL }) => {
  const { slug, ownerToken } = await createPageViaApi(request);
  const owner = await newPhonePage(browser, baseURL);
  await owner.context().addInitScript(([key, token]) => localStorage.setItem(key, token), ['owner:' + slug, ownerToken]);
  await owner.goto('/p/' + slug);
  await waitForStage(owner, s => s.fabric === 'ready' && s.stack === 1);       // the owner's own hat
  const reads: string[] = [];
  owner.on('request', r => { if (r.method() === 'GET' && new URL(r.url()).pathname === '/api/pages/' + slug) reads.push(r.url()); });
  await friendGiftViaApi(baseURL!, slug, '阿一');                               // given while the owner was in the chat
  const back = () => owner.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await back();
  await expect(owner.getByText(/收到 1 顶/)).toBeVisible();
  await waitForStage(owner, s => s.stack === 1);
  expect(reads).toHaveLength(1);
  await back();                                                                // within ten seconds: no second read
  await owner.waitForTimeout(800);
  expect(reads).toHaveLength(1);
  await expect((await openGallery(owner)).locator('.gal-cell.worn .gal-by')).toHaveText('阿一');
});

test('one owner-selected hat, optional side pins and the legacy stack persist independently', async ({ browser, request, baseURL }) => {
  test.setTimeout(60_000);
  const { slug, ownerToken } = await createPageViaApi(request);
  const give = async (giver: string) => (await friendGiftViaApi(baseURL!, slug, giver)).id;
  const first = await give('阿一'), second = await give('阿二'), third = await give('阿三');
  const path = '/api/pages/' + slug;
  const read = async (): Promise<PublicPage> => (await request.get(path)).json();
  const original = await read(), self = original.gifts[0]!;
  expect(self.self).toBe(true);
  expect(original.display).toBeNull();
  expect(original.worn).toEqual([first, second, third]);

  const owner = await newPhonePage(browser, baseURL);
  await owner.context().addInitScript(([key, token]) => localStorage.setItem(key, token), ['owner:' + slug, ownerToken]);
  await owner.goto('/p/' + slug);
  await waitForStage(owner, s => s.fabric === 'ready' && s.stack === 1);
  await expect(owner.getByText('收到 3 顶 · 3 分')).toBeVisible();

  const gallery = await openGallery(owner);
  const cell = (giver: string) => gallery.locator('.gal-cell', { has: owner.getByText(giver, { exact: true }) });
  const close = () => gallery.getByRole('button', { name: '关闭' }).click();
  const change = async (action: Locator, expected: PageDisplay) => {
    const [saved] = await Promise.all([
      owner.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === path + '/display'),
      action.click(),
    ]);
    expect(saved.status()).toBe(200);
    expect(await saved.json()).toEqual({ display: expected });
    const current = await read();
    expect(current.display).toEqual(expected);
    expect(current.worn).toEqual(original.worn);
  };
  await expect(gallery.locator('.gal-cell')).toHaveCount(4);
  await expect(gallery.locator('.gal-cell').last()).toContainText('自选款');
  await expect(gallery.locator('.gal-cell.worn .gal-by')).toHaveText('阿三');
  await expect(cell('阿三').getByRole('button', { name: '暂时摘下阿三 送的帽子' })).toBeVisible();
  await expect(cell('阿一').getByRole('button', { name: '戴上 阿一 送的帽子' })).toBeVisible();
  const bare = { main: null, featured: [third, second, first], fit: null };
  await change(cell('阿三').getByRole('button', { name: /^暂时摘下/ }), bare);
  await change(cell('自选款').getByRole('button', { name: /^戴上/ }), { ...bare, main: self.id });
  await expect(gallery.locator('.gal-cell.worn .gal-by')).toHaveText('自选款');
  await close();
  await waitForStage(owner, s => !s.paused && s.stack === 1);

  // The explicitly bare portrait must stay bare after the automatic drop animation would have finished.
  await openGallery(owner);
  await change(cell('自选款').getByRole('button', { name: /^暂时摘下/ }), bare);
  await close();
  await waitForStage(owner, s => !s.paused && s.stack === 0);
  await owner.reload();
  await waitForStage(owner, s => s.fabric === 'ready');
  const drawn = await owner.evaluate(() => window.__stage!().draws);
  await owner.waitForFunction(n => window.__stage!().draws > n, drawn + 45, { timeout: 10_000 });
  expect(await owner.evaluate(() => window.__stage!().stack)).toBe(0);

  // Switching swaps the two hats. Removing and replacing a pin never changes the hat on the portrait.
  await openGallery(owner);
  await change(cell('阿二').getByRole('button', { name: /^戴上/ }), { main: second, featured: [third, first], fit: null });
  await change(cell('阿三').getByRole('button', { name: /^戴上/ }), { main: third, featured: [second, first], fit: null });
  await change(cell('阿一').getByRole('button', { name: '从旁边取下' }), { main: third, featured: [second], fit: null });
  const pinned = { main: third, featured: [first, second], fit: null };
  await change(cell('阿一').getByRole('button', { name: '挂到旁边' }), pinned);
  await close();
  await waitForStage(owner, s => !s.paused && s.stack === 1);
  await owner.reload();
  await waitForStage(owner, s => s.fabric === 'ready' && s.stack === 1);
  await expect(owner.locator('[data-hat-rail] [data-slot="0"]')).toHaveAccessibleName(/^试戴.*阿一$/);
  await openGallery(owner);
  await expect(gallery.locator('.gal-worn')).toHaveCount(1);
  await expect(gallery.locator('.gal-cell.worn .gal-by')).toHaveText('阿三');
  await expect(cell('阿一').locator('.gal-pin')).toHaveAttribute('aria-pressed', 'true');

  const visitor = await newPhonePage(browser, baseURL);
  await visitor.goto('/p/' + slug);
  await waitForStage(visitor, s => s.fabric === 'ready' && s.stack === 1);
  await expect(visitor.locator('[data-hat-rail] [data-slot="0"]')).toHaveAccessibleName(/^查看.*阿一$/);
  await expect(visitor.getByRole('button', { name: '进入试戴间' })).toHaveCount(0);
  const seen = await openGallery(visitor);
  await expect(seen.locator('.gal-cell')).toHaveCount(4);
  await expect(seen.locator('.gal-cell.worn .gal-by')).toHaveText('阿三');
  await expect(seen.getByRole('button', { name: /^(戴上|暂时摘下|挂到旁边|从旁边取下)/ })).toHaveCount(0);
  await expect(seen.locator('.gal-toggle, .gal-pin')).toHaveCount(0);
  expect((await visitor.request.post(path + '/display', { data: bare })).status()).toBe(403);
  expect((await read()).display).toEqual(pinned);

  const chosen = { main: first, featured: [third, second], fit: null };
  await change(cell('阿一').getByRole('button', { name: /^戴上/ }), chosen);
  const newest = await give('阿四');
  const fresh = await read();
  expect(fresh.display).toEqual(chosen);
  expect(fresh.worn).toEqual([second, third, newest]);
  await owner.reload();
  await waitForStage(owner, s => s.fabric === 'ready' && s.stack === 1);
  await openGallery(owner);
  await expect(gallery.locator('.gal-cell')).toHaveCount(5);
  await expect(gallery.locator('.gal-cell.worn .gal-by')).toHaveText('阿一');
  await expect(cell('阿四').locator('.gal-pin')).toHaveAttribute('aria-pressed', 'false');
});

/**
 * Compare the square to the mock cat's original photo in a 9×9 patch around (x, y).
 * This fixture needs no crop or zoom, so changes at the forehead are the brim itself.
 */
async function differsFromAvatar(img: Locator, avatarUrl: string, x: number, y: number): Promise<number> {
  return img.evaluate(async (el: HTMLImageElement, a) => {
    const av = new Image(); av.src = a.avatarUrl; await av.decode();
    const draw = (src: CanvasImageSource, dy: number, w: number, h: number, sx = 0, sy = 0, sw = w, sh = h) => {
      const c = document.createElement('canvas'); c.width = el.naturalWidth; c.height = el.naturalHeight;
      const g = c.getContext('2d')!; g.drawImage(src, sx, sy, sw, sh, 0, dy, w, h);
      return g.getImageData(Math.round(a.x) - 4, Math.round(a.y) - 4, 9, 9).data;
    };
    const side = Math.min(av.naturalWidth, av.naturalHeight);
    const shown = draw(el, 0, el.naturalWidth, el.naturalHeight);
    const bare = draw(av, 0, el.naturalWidth, el.naturalWidth, (av.naturalWidth - side) / 2, (av.naturalHeight - side) / 2, side, side);
    let d = 0;
    for (let i = 0; i < shown.length; i += 4) d += Math.abs(shown[i]! - bare[i]!) + Math.abs(shown[i + 1]! - bare[i + 1]!) + Math.abs(shown[i + 2]! - bare[i + 2]!);
    return d / (shown.length / 4);
  }, { avatarUrl, x, y });
}

test('the owner can save the hatted avatar', async ({ browser, request, baseURL }) => {
  const { slug, ownerToken } = await createPageViaApi(request);
  await friendGiftViaApi(baseURL!, slug);
  const { anchor, avatarUrl } = await (await request.get('/api/pages/' + slug)).json();
  const owner = await newPhonePage(browser, baseURL);
  await owner.context().addInitScript(([key, token]) => localStorage.setItem(key, token), ['owner:' + slug, ownerToken]);
  const saves: string[] = [];
  owner.on('request', r => { if (r.url().endsWith('/api/track') && r.postDataJSON()?.kind === 'save') saves.push(r.postDataJSON().slug); });
  await owner.goto('/p/' + slug);
  await waitForStage(owner, s => s.fabric === 'ready' && s.stack === 1);

  await owner.getByRole('button', { name: '保存头像' }).click();
  const sheet = owner.getByRole('dialog', { name: '保存头像' });
  const img = sheet.getByRole('img', { name: '小满 戴着帽子的头像' });
  await expect(img).toBeVisible({ timeout: 15_000 });
  expect(await img.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
  await expect(sheet.getByText('长按图片即可存进相册')).toBeVisible();
  const link = sheet.getByRole('link', { name: '下载高清头像' });
  await expect(link).toHaveAttribute('download', 'santa-hat.png');
  expect(await link.getAttribute('href')).toMatch(/^blob:/);
  await expect.poll(() => saves).toEqual([slug]);                           // counted once, after the picture was there

  const square = sheet.getByRole('button', { name: '方形头像' });
  const tall = sheet.getByRole('button', { name: '叠帽长图' });
  const dimensions = () => img.evaluate((el: HTMLImageElement) => el.complete && [el.naturalWidth, el.naturalHeight]);
  await expect(square).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(dimensions).toEqual([1024, 1024]);
  const first = await img.getAttribute('src');
  expect(await sheet.locator('.save-round img').getAttribute('src') === first).toBe(true);
  const fit = defaultFit(anchor);
  expect(fit).toMatchObject({ mode: 'photo', zoom: 1 });
  // Sample both sides as well as the centre to catch the original postage-stamp-sized hat.
  for (const offset of [-0.24, 0, 0.24]) {
    expect(await differsFromAvatar(img, avatarUrl, (fit.x + offset * fit.w) * 1024, fit.y * 1024 - 20)).toBeGreaterThan(30);
  }

  // The group souvenir still stacks both gifts. Its inset and background are specific to this format.
  await tall.click();
  await expect(tall).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.locator('.save-round')).toHaveCount(0);
  const stage = await owner.evaluate(() => {
    const label = document.querySelector('h1.page-title') as HTMLElement, col = label.parentElement as HTMLElement;
    return { w: innerWidth, h: innerHeight, labelBottom: col.offsetTop + label.offsetTop + label.offsetHeight };
  });
  const layout = tallLayout({ size: 1024, anchor, count: 2, room: pageStackRoom({ ...stage, anchorY: anchor.y }) });
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth === 1024 && el.naturalHeight > 1024), { timeout: 15_000 }).toBe(true);
  const head = (await img.evaluate((el: HTMLImageElement) => el.naturalHeight)) - 1024;
  const top = layout.slots[1]!;
  const x = 1024 * 0.045 + 0.91 * (top.x + Math.sin(top.a) * top.w * 0.25);
  const y = head + 1024 * 0.045 + 0.91 * (top.y - layout.head - Math.cos(top.a) * top.w * 0.25);
  const colours = await img.evaluate((el: HTMLImageElement, o) => {
    const c = document.createElement('canvas'); c.width = el.naturalWidth; c.height = el.naturalHeight;
    const g = c.getContext('2d')!; g.drawImage(el, 0, 0);
    const region = g.getImageData(o.x - 45, o.y - 30, 90, 60).data;
    let red = 0;
    for (let i = 0; i < region.length; i += 4) {
      if (region[i]! > region[i + 1]! + 40 && region[i]! > region[i + 2]! + 40) red++;
    }
    const cloth = g.getImageData(45, 50, 90, 40).data;
    const green = cloth.filter((_, i) => i % 4 === 1);
    return { topHat: red / (region.length / 4), texture: Math.max(...green) - Math.min(...green) };
  }, { x, y });
  expect(colours.topHat).toBeGreaterThan(0.1);
  expect(colours.texture).toBeGreaterThan(12); // no flat strip above the photo

  await square.click();
  await expect.poll(dimensions, { timeout: 15_000 }).toEqual([1024, 1024]);
  expect(await img.getAttribute('src') === first).toBe(true);
  await expect(sheet.getByRole('link', { name: '下载高清头像' })).toHaveAttribute('href', /^blob:/);
  await tall.click();
  await expect.poll(dimensions, { timeout: 15_000 }).toEqual([1024, 1024 + head]);
  // Sharing the public page should leave the active preview and its object URL intact.
  const download = await link.getAttribute('href');
  await sheet.getByRole('button', { name: '分享给朋友' }).click();
  const share = owner.getByRole('dialog', { name: '邀请与分享卡' });
  await share.getByRole('button', { name: '关闭' }).click();
  await expect(tall).toHaveAttribute('aria-pressed', 'true');
  await expect(link).toHaveAttribute('href', download!);
  expect(saves).toEqual([slug]);                                           // still one count for this opening

  await sheet.getByRole('button', { name: '关闭' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(owner.getByRole('button', { name: '分享给朋友' })).toBeVisible();
});

test('a friend holding the hat still is never interrupted by a second finger; the fling then lands', async ({ browser, request, baseURL }) => {
  const owner = await createPageViaApi(request);
  const friend = await newPhonePage(browser, baseURL);
  await friend.goto('/p/' + owner.slug);
  await waitForStage(friend, s => s.fabric === 'ready');
  await openWord(friend, '暴富');
  const { x, y } = (await friend.evaluate(() => window.__stage!().fly))!;
  await friend.evaluate(() => document.querySelector('canvas')!.addEventListener('pointerdown', e => {
    (window as unknown as { __down: { id: number; at: number } }).__down = { id: e.pointerId, at: performance.now() };
  }, { once: true }));
  await friend.mouse.move(x, y);
  await friend.mouse.down();
  const down = (await (await friend.waitForFunction(() => (window as unknown as { __down?: { id: number; at: number } }).__down)).jsonValue())!;
  // Hold still for longer than the stage's stale-pointer window (1.5 s): the hold itself is what is tested here.
  await friend.waitForFunction(since => performance.now() - since > 1_800, down.at, { timeout: 10_000 });
  // A second finger lands elsewhere on the canvas and lifts again.
  await friend.evaluate(([px, py]) => {
    const canvas = document.querySelector('canvas')!;
    const at = { clientX: px, clientY: py, pointerId: 2, pointerType: 'touch', isPrimary: false, bubbles: true };
    canvas.dispatchEvent(new PointerEvent('pointerdown', at));
    canvas.dispatchEvent(new PointerEvent('pointerup', at));
  }, [x - 120, y - 300]);
  // The first finger, still down, flicks up and lets go (see flick: one burst, so the speed is the gesture's).
  await flick(friend, x, y, { pointerId: down.id, pointerType: 'mouse', down: false });
  await friend.mouse.up();
  await waitForStage(friend, s => s.flow === 'landed' && s.stack === 2);
});

test('a real mouse drag carries the hat onto the head, over real frames, and it lands', async ({ browser, request, baseURL }) => {
  // The browser's own input pipeline, unthrottled: press, ten moves one frame apart, release on the head. A drop on the
  // head lands whatever the speed (spec §13), so this stays deterministic while still timing every sample for real.
  const owner = await createPageViaApi(request);
  const friend = await newPhonePage(browser, baseURL);
  await friend.goto('/p/' + owner.slug);
  await waitForStage(friend, s => s.fabric === 'ready');
  await friend.getByRole('button', { name: '送 TA 一顶' }).click();
  await friend.getByRole('button', { name: /柴犬帽/ }).click();
  await waitForStage(friend, onPad);
  const { fly, target } = await friend.evaluate(() => window.__stage!());
  const lift = fly!.size * 0.3;                       // the press point sits this far above the hat's cuff
  const to = { x: target!.x, y: target!.y - lift };
  await friend.mouse.move(fly!.x, fly!.y);
  await friend.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await friend.mouse.move(fly!.x + (to.x - fly!.x) * i / 10, fly!.y + (to.y - fly!.y) * i / 10);
    await friend.evaluate(() => new Promise<void>(r => requestAnimationFrame(() => r())));
  }
  await friend.mouse.up();
  await waitForStage(friend, s => s.flow === 'landed' && s.stack === 2);
});

test('a visitor reports a hat: thanks, and the hat stays on the page (only the owner takes hats off)', async ({ browser, request, baseURL }) => {
  const { slug } = await createPageViaApi(request);
  await friendGiftViaApi(baseURL!, slug);

  const visitor = await newPhonePage(browser, baseURL);
  await visitor.goto('/p/' + slug);
  await waitForStage(visitor, s => s.fabric === 'ready' && s.stack === 1);
  await openGiftCard(visitor, '阿柴');
  await expect(visitor.getByRole('button', { name: '从展馆移除' })).toHaveCount(0);
  await visitor.getByRole('button', { name: '举报这顶帽子' }).click();
  await visitor.getByRole('button', { name: '举报', exact: true }).click();
  await expect(visitor.getByText('收到反馈，谢谢提醒')).toBeVisible();
  expect(await visitor.evaluate(() => window.__stage!().stack)).toBe(1);
  expect((await (await request.get('/api/pages/' + slug)).json()).giftCount).toBe(1);
});

test('another website cannot make a visitor\'s browser act on this one', async ({ page, request, baseURL }) => {
  const { slug } = await createPageViaApi(request);
  const target = new URL(baseURL!);                       // http://localhost:3100
  const evil = new URL(baseURL!); evil.hostname = '127.0.0.1';   // another site, same server
  await page.goto(evil.origin + '/');
  /** Submits a plain HTML form from the other site (into a hidden frame) and returns the status the browser got. */
  const submit = async (path: string, enctype: string, fields: Record<string, string>) => {
    const answered = page.waitForResponse(r => r.url() === target.origin + path && r.request().method() === 'POST');
    await page.evaluate(([action, type, entries]) => {
      const sink = document.createElement('iframe');
      sink.name = 'sink-' + Math.random().toString(36).slice(2);
      sink.style.display = 'none';
      document.body.append(sink);
      const form = document.createElement('form');
      form.method = 'POST'; form.action = action; form.enctype = type; form.target = sink.name;
      for (const [k, v] of Object.entries(entries)) { const i = document.createElement('input'); i.name = k; i.value = v; form.append(i); }
      document.body.append(form);
      form.submit();
    }, [target.origin + path, enctype, fields] as const);
    return (await answered).status();
  };
  expect(await submit('/api/hats', 'application/x-www-form-urlencoded', { slug, type: 'word', word: 'csrf' })).toBe(403);
  expect(await submit('/api/hats', 'multipart/form-data', { slug, type: 'word', word: 'csrf' })).toBe(403);
  expect(await submit('/api/report', 'text/plain', { '{"giftId":"x","pad":"': '"}' })).toBe(403);
  expect(await submit('/api/pages/' + slug + '/display', 'text/plain', { main: '', featured: '[]' })).toBe(403);
});

test('with the image model failing, the box opens on a tier-N hat and the gift still goes through @ai-down', async ({ browser, request, baseURL }) => {
  const mine = await giveHatAndCheck(browser, request, baseURL, 'failed');
  expect(mine.hat).toMatchObject({ rarity: 'N', image: null });
});

/** Every non-`nomodule` script the HTML of `path` references: its source, text and gzipped size. */
async function firstLoadScripts(request: Parameters<typeof createPageViaApi>[0], path: string) {
  const html = await (await request.get(path)).text();
  const srcs = [...html.matchAll(/<script\b[^>]*>/gi)]
    .map(m => m[0])
    .filter(tag => !/\bnomodule\b/i.test(tag))
    .map(tag => /\bsrc="([^"]+)"/i.exec(tag)?.[1])
    .filter((s): s is string => !!s);
  const files = [];
  for (const src of [...new Set(srcs)]) {
    const body = await (await request.get(src)).body();
    files.push({ src, text: body.toString('utf8'), gzip: gzipSync(body).length });
  }
  return files;
}

/** Every script of the build the e2e servers run (.next/static), first-load or not. */
function builtScripts(dir = '.next/static'): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter(f => f.endsWith('.js'))
    .map(f => readFileSync(join(dir, f), 'utf8'));
}

/**
 * Code that only some visitors need, loaded when they ask for it, never with the page: each with a string literal that
 * survives minification and appears nowhere else.
 */
const LAZY: Record<string, string> = {
  'the gallery (GallerySheet)': 'gal-plaque',
  'the share sheet (ShareSheet)': 'santa-hat-card.png',
  'the save sheet (SaveSheet)': '"santa-hat.png"',
  'the QR code (qrcode-generator)': 'bad maskPattern',
  'the picture export (exportImage)': 'no canvas',
};

for (const kind of ['page', 'home'] as const) {
  test(`first-load JS stays within budget: ${kind}`, async ({ request }) => {
    const path = kind === 'page' ? '/p/' + (await createPageViaApi(request)).slug : '/';
    const files = await firstLoadScripts(request, path);
    const total = files.reduce((n, f) => n + f.gzip, 0);
    const top = [...files].sort((a, b) => b.gzip - a.gzip).slice(0, 3).map(f => `${f.src} ${(f.gzip / 1024).toFixed(1)} KB`);
    console.log(`first-load JS ${path === '/' ? '/' : '/p/[slug]'}: ${(total / 1024).toFixed(1)} KB gzip over ${files.length} scripts; largest: ${top.join(' | ')}`);
    expect(files.length).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(FIRST_LOAD_BUDGET);

    const built = builtScripts();
    for (const [what, marker] of Object.entries(LAZY)) {
      expect(built.some(js => js.includes(marker)), `${what} is in the build`).toBe(true);
      expect(files.filter(f => f.text.includes(marker)).map(f => f.src), `${what} is not loaded up front`).toEqual([]);
    }
  });
}
