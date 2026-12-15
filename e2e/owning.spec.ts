import { expect, test, type Browser, type Page } from '@playwright/test';
import { createPageViaApi, E2E_ADMIN_KEY, flingUp, friendGiftViaApi, waitForStage } from './helpers';
import { qrMatrix } from '../src/lib/qr';
import { qrPanel } from '../src/lib/shareCard';

const PHONE = { width: 390, height: 844 };
const INVITATION = '用一个词形容我，给我织顶帽子。';

/**
 * A fresh browser context (own cookies and storage: another browser) with the system share sheet and the clipboard
 * recorded in `window.__shares` / `window.__copies`, so a test can read what would have left the page.
 */
async function freshBrowser(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const context = await browser.newContext({ baseURL, viewport: PHONE, locale: 'zh-CN' });
  await context.addInitScript(() => {
    const w = window as unknown as { __shares: unknown[]; __copies: string[] };
    w.__shares = []; w.__copies = [];
    // Every URL written to the session history, and whether Next's router had taken the history over by then (it
    // installs its own replaceState on the history object): see keyStaysOut.
    const writes: [string, boolean][] = [];
    (window as unknown as { __writes: [string, boolean][] }).__writes = writes;
    for (const m of ['pushState', 'replaceState'] as const) {
      const orig = History.prototype[m];
      History.prototype[m] = function (this: History, data: unknown, unused: string, url?: string | URL | null) {
        writes.push([String(url ?? ''), Object.prototype.hasOwnProperty.call(history, 'replaceState')]);
        return orig.call(this, data, unused, url);
      };
    }
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (d: unknown) => { w.__shares.push(d); } });
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s: string) => { w.__copies.push(s); } } });
    // The text fields of the create-page request body (Playwright does not see multipart bodies that carry a Blob).
    const f = window.fetch.bind(window);
    window.fetch = (input, init) => {
      // What the page counts, in the order it asks (api.track calls fetch synchronously).
      if (String(input).endsWith('/api/track') && typeof init?.body === 'string') {
        const w2 = window as unknown as { __tracks?: string[] };
        (w2.__tracks ??= []).push((JSON.parse(init.body) as { kind: string }).kind);
      }
      if (String(input).endsWith('/api/pages') && init?.body instanceof FormData) {
        (window as unknown as { __createFields: Record<string, string> }).__createFields =
          Object.fromEntries([...init.body.entries()].filter((e): e is [string, string] => typeof e[1] === 'string'));
      }
      return f(input, init);
    };
  });
  return context.newPage();
}
const shares = (page: Page) => page.evaluate(() => (window as unknown as { __shares: { title?: string; text?: string; url?: string }[] }).__shares);
const createFields = (page: Page) => page.evaluate(() => (window as unknown as { __createFields: Record<string, string> }).__createFields);
const copies = (page: Page) => page.evaluate(() => (window as unknown as { __copies: string[] }).__copies);

/**
 * The manage link's key left the address bar and stays out: once Next's router has taken the history over (and has
 * written to it, so a fragment it still remembered would be back by now), the URL is the plain one and no history write
 * after the first clean one carries a fragment.
 */
async function keyStaysOut(page: Page, plain: string): Promise<void> {
  await page.waitForFunction(() => (window as unknown as { __writes: [string, boolean][] }).__writes.some(([, router]) => router));
  expect(page.url()).toBe(plain);
  const writes = (await page.evaluate(() => (window as unknown as { __writes: [string, boolean][] }).__writes)).map(([url]) => url);
  const clean = writes.findIndex(url => !url.includes('#'));
  expect(clean).toBeGreaterThanOrEqual(0);
  expect(writes.slice(clean).filter(url => url.includes('#'))).toEqual([]);
}

/** Go back or forward in the session history and wait for the page to get there. */
const traverse = (page: Page, delta: -1 | 1) => page.evaluate(d => new Promise<void>(r => {
  addEventListener('popstate', () => r(), { once: true });
  history.go(d);
}), delta);

/** Every request the page makes: URL, body and Referer, to check the token never leaves except in x-owner-token. */
function recordRequests(page: Page): { url: string; body: string; referer: string }[] {
  const seen: { url: string; body: string; referer: string }[] = [];
  page.on('request', r => {
    let body = '';
    try { body = r.postDataBuffer()?.toString('latin1') ?? ''; } catch { /* no body */ }
    seen.push({ url: r.url(), body, referer: r.headers()['referer'] ?? '' });
  });
  return seen;
}

async function createFromHome(page: Page, name: string): Promise<string> {
  await page.locator('input[type="file"]').setInputFiles('docs/ai/av_cat.png');
  await page.getByRole('button', { name: '就用这张' }).click();
  await page.getByRole('button', { name: '分享给朋友' }).click();
  await expect(page.getByRole('button', { name: '填个名字，开收帽子' })).toBeEnabled();
  await page.getByLabel('你的名字').fill(name);
  await page.getByRole('button', { name: '建好主页，去收帽子' }).click();
  await expect(page).toHaveURL(/\/p\/[^/?#]+$/);
  return new URL(page.url()).pathname.split('/').pop()!;
}

test('the manage link restores ownership in a new browser', async ({ browser, baseURL }) => {
  // The owner makes a page on the home screen; the button says what is still missing.
  const owner = await freshBrowser(browser, baseURL);
  const sent = recordRequests(owner);
  await owner.goto('/');
  await expect(owner.getByLabel('传我的头像试戴')).toBeEnabled();
  await owner.locator('input[type="file"]').setInputFiles('docs/ai/av_cat.png');
  await owner.getByRole('button', { name: '就用这张' }).click();
  await expect(owner.getByRole('button', { name: '进入试戴间', exact: true })).toBeEnabled();
  const slug = await createFromHome(owner, '小满');

  // The manage link is shown once, on arrival.
  const keySheet = owner.getByRole('dialog', { name: '存好你的管理链接' });
  await expect(keySheet).toBeVisible();
  await expect(keySheet.getByText(/我的主页.*凭这条链接找回/)).toBeVisible();
  await expect(keySheet.getByText(/请勿转发/)).toBeVisible();
  await expect(keySheet.getByRole('button', { name: '发给自己' })).toHaveCount(0);
  const link = await keySheet.getByRole('textbox', { name: '管理链接' }).inputValue();
  expect(link).toMatch(new RegExp(`^${baseURL}/p/${slug}#k=[A-Za-z0-9_-]{20,}$`));
  const token = link.split('#k=')[1]!;
  expect(owner.url()).not.toContain('#');
  await keySheet.getByRole('button', { name: '复制管理链接' }).click();
  await expect.poll(() => copies(owner)).toEqual([link]);
  await expect(keySheet.getByRole('status')).toContainText('先粘贴到自己的备忘录');
  expect(await shares(owner)).toEqual([]);
  await keySheet.getByRole('button', { name: '去分享给朋友' }).click();
  await expect(keySheet).toHaveCount(0);
  await expect(owner.getByRole('dialog', { name: '邀请与分享卡' })).toBeVisible();

  // A reload does not show it again; the owner menu has it, and the share to friends is the plain URL.
  await owner.reload();
  await waitForStage(owner, s => s.fabric === 'ready');
  await expect(owner.getByRole('button', { name: '分享给朋友' })).toBeVisible();
  await expect(owner.getByRole('dialog', { name: '存好你的管理链接' })).toHaveCount(0);
  await owner.getByRole('button', { name: '分享给朋友' }).click();
  const invite = owner.getByRole('dialog', { name: '邀请与分享卡' });
  await expect(invite.getByRole('textbox', { name: '管理链接' })).toHaveCount(0);
  await expect(invite.getByText(INVITATION, { exact: true })).toBeVisible();
  await invite.getByRole('button', { name: '复制邀请语和链接' }).click();
  await expect.poll(() => copies(owner)).toEqual([`${INVITATION}\n${baseURL}/p/${slug}`]);
  expect((await copies(owner))[0]).not.toContain(token);
  await invite.getByRole('button', { name: '系统分享' }).click();
  await expect.poll(async () => (await shares(owner)).length).toBe(1);   // recorded afresh since the reload
  const friendShare = (await shares(owner))[0]!;
  expect(friendShare.text).toBe(INVITATION);
  expect(friendShare.url).toBe(`${baseURL}/p/${slug}`);
  expect(JSON.stringify(friendShare)).not.toContain('#k=');
  expect(JSON.stringify(friendShare)).not.toContain(token);
  await invite.getByRole('button', { name: '关闭' }).click();
  await owner.getByRole('button', { name: '管理头像页' }).click();
  const menu = owner.getByRole('dialog', { name: '管理头像页' });
  await expect(menu.getByRole('button', { name: '删除这个主页' })).toBeVisible();
  await menu.getByRole('button', { name: '复制管理链接' }).click();
  await expect(owner.getByRole('dialog', { name: '存好你的管理链接' }).getByRole('textbox', { name: '管理链接' })).toHaveValue(link);
  await owner.getByRole('button', { name: '存好了' }).click();
  // Not the operator: none of the operator's things.
  await expect(owner.getByText('站长模式')).toHaveCount(0);
  await expect(owner.getByRole('button', { name: '站长试送' })).toHaveCount(0);
  // The token only ever went out in x-owner-token: never in a URL, a body or a Referer.
  for (const r of sent) {
    expect(r.url).not.toContain(token);
    expect(r.body).not.toContain(token);
    expect(r.referer).not.toContain(token);
  }

  // Another browser opens the manage link: the owner's view, the hash gone, a welcome back.
  const other = await freshBrowser(browser, baseURL);
  const otherSent = recordRequests(other);
  await other.goto(link);
  await expect(other.getByText('已找回你的头像页')).toBeVisible();
  await waitForStage(other, s => s.fabric === 'ready');
  await expect(other.getByRole('button', { name: '分享给朋友' })).toBeVisible();
  await expect(other.getByRole('button', { name: '送 TA 一顶' })).toHaveCount(0);
  await keyStaysOut(other, `${baseURL}/p/${slug}`);                         // and it does not come back
  expect(await other.evaluate(s => localStorage.getItem('owner:' + s), slug)).toBe(token);
  for (const r of otherSent) { expect(r.url).not.toContain(token); expect(r.body).not.toContain(token); expect(r.referer).not.toContain(token); }
  await other.goto('/');
  await expect(other.getByRole('link', { name: '我的主页' })).toHaveAttribute('href', `/p/${slug}`);

  // A wrong key: the visitor's view, a toast, the hash gone, nothing stored.
  const stranger = await freshBrowser(browser, baseURL);
  await stranger.goto(`/p/${slug}#k=not-the-right-key-0123456789`);
  await expect(stranger.getByText('管理链接无效，当前以访客身份浏览')).toBeVisible();
  await waitForStage(stranger, s => s.fabric === 'ready');
  await expect(stranger.getByRole('button', { name: '送 TA 一顶' })).toBeVisible();
  await expect(stranger.getByRole('button', { name: '分享给朋友' })).toHaveCount(0);
  expect(stranger.url()).toBe(`${baseURL}/p/${slug}`);
  expect(await stranger.evaluate(s => localStorage.getItem('owner:' + s), slug)).toBeNull();
});

test('the home share shortcut opens the public page once, only for its owner', async ({ browser, request, baseURL }) => {
  const { slug, ownerToken } = await createPageViaApi(request);
  const plain = `${baseURL}/p/${slug}`;
  const owner = await freshBrowser(browser, baseURL);
  await owner.goto(plain + '#k=' + ownerToken);
  await expect(owner.getByRole('button', { name: '分享给朋友', exact: true })).toBeVisible();
  await owner.goto('/');
  await expect(owner.getByRole('link', { name: '我的主页' })).toHaveAttribute('href', '/p/' + slug);
  await owner.locator('input[type="file"]').setInputFiles('docs/ai/av_cat.png');
  await owner.getByRole('button', { name: '就用这张' }).click();
  await owner.getByRole('button', { name: '分享给朋友', exact: true }).click();
  await expect(owner.getByText(/这次试戴不会自动公开/)).toBeVisible();
  const shortcut = owner.getByRole('link', { name: '分享我的主页' });
  await expect(shortcut).toHaveAttribute('href', `/p/${slug}#invite`);
  await expect(shortcut).toHaveAttribute('target', '_blank');
  await expect(shortcut).toHaveAttribute('rel', /\bnoopener\b/);
  await expect(shortcut).toHaveAttribute('rel', /\bnoreferrer\b/);
  const [tab] = await Promise.all([owner.context().waitForEvent('page'), shortcut.click()]);
  const share = tab.getByRole('dialog', { name: '邀请与分享卡' });
  await expect(share).toBeVisible();
  await expect(tab).toHaveURL(plain);
  await expect(tab.getByRole('textbox', { name: '管理链接' })).toHaveCount(0);
  await share.getByRole('button', { name: '复制邀请语和链接' }).click();
  await expect.poll(() => copies(tab)).toEqual([INVITATION + '\n' + plain]);
  await share.getByRole('button', { name: '系统分享' }).click();
  await expect.poll(() => shares(tab)).toEqual([expect.objectContaining({ url: plain, text: INVITATION })]);
  expect(JSON.stringify(await shares(tab))).not.toContain(ownerToken);
  await tab.reload();
  await expect(tab.getByRole('button', { name: '分享给朋友', exact: true })).toBeEnabled();
  await expect(share).toHaveCount(0);
  await tab.close();

  // Sharing the existing page must not publish the new photo or discard it.
  await owner.getByRole('button', { name: '用这张头像新建主页' }).click();
  await expect(owner.getByLabel('你的名字')).toBeVisible();
  expect(await createFields(owner)).toBeUndefined();
  await owner.context().close();

  const visitor = await freshBrowser(browser, baseURL);
  await visitor.goto(plain + '#invite');
  await expect(visitor).toHaveURL(plain);
  await expect(visitor.getByRole('button', { name: '送 TA 一顶' })).toBeEnabled();
  await expect(visitor.getByRole('dialog', { name: '邀请与分享卡' })).toHaveCount(0);
  await expect(visitor.getByRole('button', { name: '分享给朋友' })).toHaveCount(0);
  await visitor.context().close();
});

test('a manage link pasted into a tab already on the page is handled; a wrong one never replaces the stored key', async ({ browser, request, baseURL }) => {
  const { slug, ownerToken } = await createPageViaApi(request);
  const plain = `${baseURL}/p/${slug}`;
  const tab = await freshBrowser(browser, baseURL);
  const sent = recordRequests(tab);
  await tab.goto('/p/' + slug);
  await waitForStage(tab, s => s.fabric === 'ready');
  await expect(tab.getByRole('button', { name: '送 TA 一顶' })).toBeVisible();

  // The same document, a new fragment (no reload): handled like an arrival.
  await tab.evaluate(k => { location.hash = 'k=' + k; }, ownerToken);
  await expect(tab.getByText('已找回你的头像页')).toBeVisible();
  await expect(tab.getByRole('button', { name: '分享给朋友' })).toBeVisible();
  expect(await tab.evaluate(s => localStorage.getItem('owner:' + s), slug)).toBe(ownerToken);
  await keyStaysOut(tab, plain);
  // The entry the key arrived in was replaced: going back never shows it again.
  await traverse(tab, -1);
  expect(tab.url()).toBe(plain);
  await traverse(tab, 1);
  expect(tab.url()).toBe(plain);

  // A wrong key on a page this browser already owns: a toast, the stored key stays, still the owner's view.
  await tab.evaluate(() => { location.hash = 'k=not-the-right-key-0123456789'; });
  await expect(tab.getByText('管理链接无效，当前以访客身份浏览')).toBeVisible();
  expect(tab.url()).toBe(plain);
  expect(await tab.evaluate(s => localStorage.getItem('owner:' + s), slug)).toBe(ownerToken);
  await expect(tab.getByRole('button', { name: '分享给朋友' })).toBeVisible();
  for (const r of sent) { expect(r.url).not.toContain(ownerToken); expect(r.body).not.toContain(ownerToken); expect(r.referer).not.toContain(ownerToken); }
});

test('a check that cannot be answered is not a bad key: the key is kept for this page view, with a retry', async ({ browser, request, baseURL }) => {
  const { slug, ownerToken } = await createPageViaApi(request);
  const tab = await freshBrowser(browser, baseURL);
  const owner = '**/api/pages/*/owner';
  await tab.route(owner, r => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"internal"}' }));
  await tab.goto(`/p/${slug}#k=${ownerToken}`);
  await expect(tab.getByRole('status').getByText('网络不太好，再试一次')).toBeVisible();
  const retry = tab.getByRole('button', { name: '网络不太好，再试一次' });
  await expect(retry).toBeVisible();
  await expect(tab.getByText('管理链接无效，当前以访客身份浏览')).toHaveCount(0);
  expect(tab.url()).toBe(`${baseURL}/p/${slug}`);
  expect(await tab.evaluate(s => localStorage.getItem('owner:' + s), slug)).toBeNull();

  // Still down: the retry says so again and keeps the key.
  await retry.click();
  await expect(retry).toBeEnabled();
  await tab.unroute(owner);
  await retry.click();
  await expect(tab.getByText('已找回你的头像页')).toBeVisible();
  await expect(retry).toHaveCount(0);
  await expect(tab.getByRole('button', { name: '分享给朋友' })).toBeVisible();
  expect(await tab.evaluate(s => localStorage.getItem('owner:' + s), slug)).toBe(ownerToken);
});

test('a first-time friend sees the one-word prompt and a one-time guide', async ({ browser, request, baseURL }) => {
  const { slug } = await createPageViaApi(request);
  const friend = await freshBrowser(browser, baseURL);
  await friend.goto('/p/' + slug);
  await waitForStage(friend, s => s.fabric === 'ready');
  const guide = friend.locator('.guide');
  await expect(guide).toContainText('挑个最像 TA 的词，织进帽子里');
  await expect(guide).toContainText('往上一甩戴到头上（也能点直接戴上）');
  await expect(guide).toContainText('留句话，送给 TA');
  await expect(friend.getByText('哪个词最像小满？')).toBeVisible();
  await friend.getByRole('button', { name: '送 TA 一顶' }).click();           // the first real action dismisses it
  await expect(friend.getByRole('radiogroup', { name: '指定稀有度' })).toHaveCount(0);   // not the operator
  await friend.getByRole('button', { name: '关闭' }).click();
  await expect(guide).toHaveCount(0);
  await friend.reload();
  await waitForStage(friend, s => s.fabric === 'ready');
  await expect(friend.getByRole('button', { name: '送 TA 一顶' })).toBeVisible();
  await expect(guide).toHaveCount(0);
});

test('a friend sending a classic hat gets a note without a rarity label or referral code', async ({ browser, request, baseURL }) => {
  const { slug } = await createPageViaApi(request);
  const friend = await freshBrowser(browser, baseURL);
  await friend.goto(`/p/${slug}?from=singlemessage`);
  await friend.getByRole('button', { name: '送 TA 一顶' }).click();
  await friend.getByRole('button', { name: /经典红帽/ }).click();
  await friend.getByRole('button', { name: '直接戴上' }).click();
  await friend.getByRole('button', { name: '送给小满' }).click();
  await friend.getByRole('button', { name: '喊小满来看' }).click();
  await expect.poll(() => copies(friend)).toEqual([`给你挑了顶帽子，看看像不像你？${baseURL}/p/${slug}`]);
  await friend.context().close();
});

test('make my own carries the referrer', async ({ browser, request, baseURL }) => {
  const { slug } = await createPageViaApi(request);
  const friend = await freshBrowser(browser, baseURL);
  await friend.goto('/p/' + slug);
  await waitForStage(friend, s => s.fabric === 'ready');
  await friend.getByRole('link', { name: '我也做一个' }).click();
  await expect(friend).toHaveURL(`${baseURL}/?from=${slug}`);
  const mine = await createFromHome(friend, '阿柴');
  expect(await createFields(friend)).toMatchObject({ name: '阿柴', ref: slug });
  expect(mine).not.toBe(slug);

  // A `from` that is not a page (WeChat appends its own) is not sent.
  const other = await freshBrowser(browser, baseURL);
  await other.goto('/?from=singlemessage');
  await createFromHome(other, '阿二');
  const fields = await createFields(other);
  expect(fields.name).toBe('阿二');
  expect(fields).not.toHaveProperty('ref');
});

test('a visitor can open #admin directly on a friend’s public URL, without becoming its owner', async ({ browser, baseURL, request }) => {
  const { slug } = await createPageViaApi(request, '小满');
  const op = await freshBrowser(browser, baseURL);
  await op.goto(`/p/${slug}#admin`);
  const door = op.getByRole('dialog', { name: '站长入口' });
  await door.getByLabel('站长密码').fill(E2E_ADMIN_KEY);
  await door.getByRole('button', { name: '打开站长模式' }).click();
  await expect(op.locator('.admin-chip')).toHaveText('站长模式');
  await expect(op).toHaveURL(`${baseURL}/p/${slug}`);
  await expect(op.getByRole('button', { name: '管理头像页' })).toHaveCount(0);
  await op.getByRole('button', { name: '送 TA 一顶' }).click();
  await expect(op.getByRole('radiogroup', { name: '指定稀有度' })).toBeVisible();
  await op.context().close();
});

test('the operator can force a tier and give to their own page', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const op = await freshBrowser(browser, baseURL);
  const { slug, ownerToken } = await createPageViaApi(op.context().request, '站长');   // this browser's own page
  await op.goto(`/p/${slug}#k=${ownerToken}`);
  await waitForStage(op, s => s.fabric === 'ready');
  await expect(op.getByRole('button', { name: '分享给朋友' })).toBeVisible();
  await expect(op.getByRole('button', { name: '站长试送' })).toHaveCount(0);

  // #admin opens the door; a wrong key and the right one.
  await op.evaluate(() => { location.hash = 'admin'; });
  const door = op.getByRole('dialog', { name: '站长入口' });
  await door.getByLabel('站长密码').fill('not-the-key');
  await door.getByRole('button', { name: '打开站长模式' }).click();
  await expect(door.getByRole('alert')).toContainText('至少需要 16 个字符');
  await door.getByLabel('站长密码').fill('definitely-not-the-operator');
  await door.getByRole('button', { name: '打开站长模式' }).click();
  await expect(door.getByRole('alert')).toContainText('请核对站长密码');
  await door.getByLabel('站长密码').fill('  ' + E2E_ADMIN_KEY + '  ');
  await door.getByRole('button', { name: '打开站长模式' }).click();
  await expect(op.getByRole('status').getByText('站长模式已打开')).toBeVisible();
  await expect(door).toHaveCount(0);
  expect(op.url()).toBe(`${baseURL}/p/${slug}`);
  await expect(op.locator('.admin-chip')).toHaveText('站长模式');

  // Their own page: 「站长试送」, UR forced, the normal gift flow.
  await op.getByRole('button', { name: '站长试送' }).click();
  const pick = op.getByRole('dialog', { name: '给站长送一顶' });
  const tiers = pick.getByRole('radiogroup', { name: '指定稀有度' });
  await expect(tiers.getByRole('radio', { name: '默认' })).toHaveAttribute('aria-checked', 'true');
  await tiers.getByRole('radio', { name: 'UR' }).click();
  await expect(tiers.getByRole('radio', { name: 'UR' })).toHaveAttribute('aria-checked', 'true');
  await pick.getByPlaceholder(/写一个词/).fill('暴富');
  await pick.getByRole('button', { name: '织', exact: true }).click();
  await expect(op.getByText('新帽子织好啦！')).toBeVisible({ timeout: 20_000 });
  expect(await op.locator('.over .slot').getAttribute('data-tier')).toBe('UR');
  const perk = op.getByRole('group', { name: '帽子词条' });
  await expect(perk).toContainText('到账提醒');
  await expect(perk).toContainText('刚才那声叮，真的是钱。');
  await op.getByRole('button', { name: '去给 TA 戴上' }).click();
  await waitForStage(op, s => s.flow === 'aim' && !!s.fly && s.fly.onPad);
  await flingUp(op);
  await waitForStage(op, s => s.flow === 'landed');
  await op.getByLabel('署名（可留空）').fill('站长');
  await op.getByLabel('留言（可留空）').fill('这句留言要完整显示在词条下面不要挤掉署名');
  await op.getByRole('button', { name: '送给站长' }).click();
  await expect(op.getByText('帽子已送给站长！')).toBeVisible();
  await op.getByRole('button', { name: '喊站长来看' }).click();
  await expect.poll(() => copies(op)).toEqual([`给你织了顶 UR 帽子，看看像不像你？${baseURL}/p/${slug}`]);

  // Even an operator who owns this page is speaking as the giver on a gift poster.
  await op.getByRole('button', { name: '生成晒帽海报' }).click();
  const poster = op.getByRole('dialog', { name: '邀请与分享卡' });
  await expect(poster.getByRole('button', { name: '复制主页链接' })).toBeVisible();
  await expect(poster.getByRole('button', { name: '复制邀请语和链接' })).toHaveCount(0);
  await expect(poster.getByRole('button', { name: '求送帽' })).toHaveCount(0);
  await poster.getByRole('button', { name: '系统分享' }).click();
  await expect.poll(() => shares(op)).toEqual([{ title: '站长的圣诞帽展馆', url: `${baseURL}/p/${slug}` }]);

  const after = await (await op.context().request.get('/api/pages/' + slug)).json();
  const gift = after.gifts.find((g: { self: boolean }) => !g.self);
  expect(gift).toMatchObject({ giverName: '站长', hat: { source: 'word', rarity: 'UR' } });
  await op.setViewportSize({ width: 320, height: 568 });
  await op.reload();
  await op.locator('.label-open').click();
  await op.locator('.gal-cell.worn .gal-tile').click();
  await expect(perk).toContainText('到账提醒');
  await expect(op.locator('.over .msg')).toHaveText(gift.message);
  await expect(op.locator('.over .by')).toContainText('站长');
  expect(await op.locator('.over .front').evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
});

test('the owner makes a share card', async ({ browser, baseURL }) => {
  const owner = await freshBrowser(browser, baseURL);
  const { slug, ownerToken } = await createPageViaApi(owner.context().request);
  await friendGiftViaApi(baseURL!, slug);
  await owner.context().addInitScript(([key, token]) => localStorage.setItem(key, token), ['owner:' + slug, ownerToken]);
  const cards: string[] = [];
  const sharesCounted: string[] = [];
  owner.on('request', r => { if (r.url().endsWith('/api/track') && r.postDataJSON()?.kind === 'card') cards.push(r.postDataJSON().slug); });
  owner.on('request', r => { if (r.url().endsWith('/api/track') && r.postDataJSON()?.kind === 'share') sharesCounted.push(r.postDataJSON().slug); });
  await owner.goto(`/p/${slug}?from=singlemessage&isappinstalled=0`);   // as opened from a WeChat share
  await waitForStage(owner, s => s.fabric === 'ready');
  const plain = `${baseURL}/p/${slug}`;

  await owner.getByRole('button', { name: '分享给朋友' }).click();
  const sheet = owner.getByRole('dialog', { name: '邀请与分享卡' });
  const picker = sheet.getByRole('group', { name: '切换海报样式' });
  await expect(picker.getByRole('button')).toHaveCount(3);                       // the owner gets all three templates
  await expect(picker.getByRole('button', { name: '晒头像' })).toHaveAttribute('aria-pressed', 'true');   // a friend has given
  const img = sheet.getByRole('img', { name: '小满 的分享卡' });
  await expect(img).toBeVisible({ timeout: 20_000 });
  const first = await img.getAttribute('src');
  expect(first).toMatch(/^data:image\/png;base64,/);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && [el.naturalWidth, el.naturalHeight])).toEqual([1080, 1440]);
  await expect(sheet.getByText('长按保存分享卡，朋友扫码就能给你送帽子')).toBeVisible();
  await expect(sheet.getByRole('link', { name: '下载分享卡' })).toHaveAttribute('href', /^blob:/);
  await expect(sheet.getByRole('link', { name: '下载分享卡' })).toHaveAttribute('download', 'santa-hat-card.png');
  await expect.poll(() => cards).toEqual([slug]);                               // one count, once the card is there

  // The QR code scans to the plain page URL: every module centre of the code matches qrMatrix(plain), and the quiet
  // zone around it is light.
  const matrix = qrMatrix(plain), panel = qrPanel(matrix.length);
  const sampled = await img.evaluate((el: HTMLImageElement, p) => {
    const c = document.createElement('canvas'); c.width = el.naturalWidth; c.height = el.naturalHeight;
    const g = c.getContext('2d')!; g.drawImage(el, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const lum = (x: number, y: number) => { const i = (Math.floor(y) * c.width + Math.floor(x)) * 4; return 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!; };
    const grid: boolean[][] = [], quiet: number[] = [];
    for (let r = -4; r < p.n + 4; r++) for (let k = -4; k < p.n + 4; k++) {
      const v = lum(p.qx + (k + 0.5) * p.m, p.qy + (r + 0.5) * p.m);
      if (r >= 0 && r < p.n && k >= 0 && k < p.n) (grid[r] ??= [])[k] = v < 128; else quiet.push(v);
    }
    return { grid, quietMin: Math.min(...quiet) };
  }, { n: matrix.length, m: panel.m, qx: panel.qx, qy: panel.qy });
  let differ = 0;
  matrix.forEach((row, r) => row.forEach((dark, k) => { if (sampled.grid[r]![k] !== dark) differ++; }));
  expect(differ).toBe(0);
  expect(sampled.quietMin).toBeGreaterThan(200);

  // Another template: another picture, the same size.
  await picker.getByRole('button', { name: '求送帽' }).click();
  await expect(picker.getByRole('button', { name: '求送帽' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => { const src = await img.getAttribute('src'); return !!src && src !== first && src.startsWith('data:image/png;base64,'); }, { timeout: 20_000 }).toBe(true);
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && [el.naturalWidth, el.naturalHeight])).toEqual([1080, 1440]);

  // The two copy actions differ only by the invitation line. Neither includes WeChat parameters or the manage link.
  await sheet.getByRole('button', { name: '复制邀请语和链接' }).click();
  const message = INVITATION + '\n' + plain;
  await expect.poll(() => copies(owner)).toEqual([message]);
  await expect(owner.getByText('邀请语和链接已复制')).toBeVisible();
  await sheet.getByRole('button', { name: '只复制链接' }).click();
  await expect.poll(() => copies(owner)).toEqual([message, plain]);
  await expect(owner.getByText('主页链接已复制')).toBeVisible();
  expect((await copies(owner)).join()).not.toContain('?');
  expect((await copies(owner)).join()).not.toContain('#k=');
  expect((await copies(owner)).join()).not.toContain(ownerToken);
  expect(cards).toEqual([slug]);                                                // still one count for this opening
  await expect.poll(() => sharesCounted).toEqual([slug, slug]);

  // 「发给朋友」: the system share gets the plain URL and is counted; a cancelled share sheet is not.
  await sheet.getByRole('button', { name: '系统分享' }).click();
  await expect.poll(async () => (await shares(owner)).map(({ text, url }) => ({ text, url }))).toEqual([{ text: INVITATION, url: plain }]);
  await expect.poll(() => sharesCounted).toEqual([slug, slug, slug]);
  await owner.evaluate(() => Object.defineProperty(navigator, 'share', { configurable: true, value: async () => {
    (window as unknown as { __cancelled: boolean }).__cancelled = true;
    throw new DOMException('cancelled', 'AbortError');
  } }));
  await sheet.getByRole('button', { name: '系统分享' }).click();
  await owner.waitForFunction(() => (window as unknown as { __cancelled?: boolean }).__cancelled);
  await owner.evaluate(() => new Promise(r => setTimeout(r, 0)));   // the click's promise chain (microtasks only) has run
  expect(await owner.evaluate(() => (window as unknown as { __tracks: string[] }).__tracks.filter(k => k === 'share'))).toHaveLength(3);
  expect(sharesCounted).toEqual([slug, slug, slug]);
  expect(await copies(owner)).toEqual([message, plain]);

  // A denied clipboard shows the same text for manual copy, without counting an outgoing share.
  await owner.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }));
  await sheet.getByRole('button', { name: '复制邀请语和链接' }).click();
  await expect(sheet.getByRole('textbox', { name: '复制邀请语和链接' })).toHaveValue(message);
  await sheet.getByRole('button', { name: '只复制链接' }).click();
  await expect(sheet.getByRole('textbox', { name: '主页链接' })).toHaveValue(plain);
  expect(await owner.evaluate(() => (window as unknown as { __tracks: string[] }).__tracks.filter(k => k === 'share'))).toHaveLength(3);

  await sheet.getByRole('button', { name: '关闭' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(owner.getByRole('button', { name: '分享给朋友' })).toBeVisible();
});

const WECHAT_UA = 'Mozilla/5.0 (Linux; Android 13; V2241A) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/111.0.5563.116 Mobile Safari/537.36 XWEB/1110017 MicroMessenger/8.0.47.2560(0x28002F30) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN';

test('inside WeChat: a manage link is reloaded at the plain address once its key is stored, with the welcome after; save and share lead with long-press', async ({ browser, request, baseURL }) => {
  const { slug, ownerToken } = await createPageViaApi(request);
  await friendGiftViaApi(baseURL!, slug);
  const context = await browser.newContext({ baseURL, viewport: PHONE, locale: 'zh-CN', userAgent: WECHAT_UA });
  const owner = await context.newPage();
  const loads: string[] = [];
  owner.on('load', () => loads.push(owner.url()));
  await owner.goto(`/p/${slug}#k=${ownerToken}`);
  await expect(owner.getByText('已找回你的头像页')).toBeVisible();
  const plain = `${baseURL}/p/${slug}`;
  await expect.poll(() => loads.length).toBe(2);                              // loaded again: WeChat's menu now holds the plain URL
  expect(loads[1]).toBe(plain);
  expect(owner.url()).toBe(plain);
  expect(await owner.evaluate(s => localStorage.getItem('owner:' + s), slug)).toBe(ownerToken);
  expect(await owner.evaluate(s => sessionStorage.getItem('restored:' + s), slug)).toBeNull();
  await waitForStage(owner, s => s.fabric === 'ready' && s.stack === 1);

  // The same link again (already this browser's key): reloaded plain too, nothing said.
  await owner.goto(`/p/${slug}#k=${ownerToken}`);
  await expect.poll(() => loads.length).toBe(3);
  expect(owner.url()).toBe(plain);

  // WeChat does not download blob: links: the long-press line leads and there is no download button.
  await waitForStage(owner, s => s.fabric === 'ready');
  await owner.getByRole('button', { name: '保存头像' }).click();
  const save = owner.getByRole('dialog', { name: '保存头像' });
  await expect(save.getByRole('img', { name: '小满 戴着帽子的头像' })).toBeVisible({ timeout: 15_000 });
  await expect(save.getByText('长按图片即可存进相册')).toBeVisible();
  await expect(save.getByRole('link', { name: '下载高清头像' })).toHaveCount(0);
  await save.getByRole('button', { name: '分享给朋友' }).click();
  const share = owner.getByRole('dialog', { name: '邀请与分享卡' });
  await expect(share.getByRole('img', { name: '小满 的分享卡' })).toBeVisible({ timeout: 20_000 });
  await expect(share.getByText('长按保存分享卡，朋友扫码就能给你送帽子')).toBeVisible();
  await expect(share.getByRole('link', { name: '下载分享卡' })).toHaveCount(0);
  await share.getByRole('button', { name: '关闭' }).click();
  await expect(save.getByText('长按图片即可存进相册')).toBeVisible();
  await context.close();
});
