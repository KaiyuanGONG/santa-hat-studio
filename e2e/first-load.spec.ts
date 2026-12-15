import { expect, test } from '@playwright/test';
import { createPageViaApi, flingUp, waitForStage } from './helpers';

/** What the old-browser check in the root layout's <head> asks the browser to compile. */
const PROBE = 'class A{static{}}';

test('the server sends a shell: knitted page colour, the loading line, and a bar that is visibly off', async ({ request }) => {
  const { slug } = await createPageViaApi(request);
  const page = await (await request.get('/api/pages/' + slug)).json();
  const html = await (await request.get('/p/' + slug, { headers: { 'Accept-Language': 'zh-CN' } })).text();
  expect(html).toContain(`--bg:${page.palette.bg}`);
  expect(html).toMatch(/<p class="loading-line" role="status"><span class="sr">穿针引线中…<\/span>/);
  expect(html).toMatch(/<button type="button" class="btn snow" disabled="">送 TA 一顶<\/button>/);
  expect(html).toMatch(/<a class="label tagbtn" aria-disabled="true" tabindex="-1" href="\/\?from=[^"]+">我也做一个<\/a>/);
  expect(html).toContain(PROBE);                                   // the old-browser check is in the page
});

test('the bar stays off until the stage is ready, then turns on without moving', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request);
  let release!: () => void;
  const held = new Promise<void>(r => { release = r; });
  await page.route('**/img/a/**', async route => { await held; await route.continue(); });   // the avatar keeps the stage waiting
  await page.goto('/p/' + slug, { waitUntil: 'domcontentloaded' });   // the held picture would hold the load event
  const give = page.getByRole('button', { name: '送 TA 一顶' });
  await expect(give).toBeDisabled();
  await expect(page.getByRole('button', { name: '展馆', exact: true })).toBeDisabled();
  await expect(page.getByRole('link', { name: '我也做一个' })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('status').filter({ hasText: '穿针引线中…' })).toBeVisible();
  await expect(page.getByRole('button', { name: '声音开关' })).toHaveCount(0);   // nothing that looks usable
  // The display face arrives after hydration (its stylesheet is not render-blocking) and changes text widths: measure
  // once it is in, so the comparison is about turning on alone.
  await expect.poll(() => page.evaluate(async () => { await document.fonts.ready; return document.fonts.size > 0 && document.fonts.check('21px "ZCOOL KuaiLe"', '送 TA 一顶'); }), { timeout: 10_000 }).toBe(true);
  const before = await give.boundingBox();
  release();
  await waitForStage(page, s => s.fabric === 'ready');
  await expect(give).toBeEnabled();
  await expect(page.getByRole('link', { name: '我也做一个' })).not.toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('穿针引线中…')).toHaveCount(0);
  expect(await give.boundingBox()).toEqual(before);
});

test('a modern browser never sees the old-browser notice', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request);
  for (const path of ['/', '/p/' + slug]) {
    await page.goto(path);
    await waitForStage(page, s => s.fabric === 'ready');
    await expect(page.locator('#old-browser')).toHaveCount(0);
    await expect(page.locator('main.app')).toBeVisible();
  }
});

test('a browser that cannot run the app gets a notice with the plain page link, never the key', async ({ browser, request, baseURL }) => {
  const { slug } = await createPageViaApi(request);
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
  // As on iOS below 16.4: the check's class static block does not compile.
  await context.addInitScript((probe: string) => {
    const F = window.Function;
    const Old = function (this: unknown, ...args: string[]) {
      if (String(args[args.length - 1]).includes(probe)) throw new SyntaxError('Unexpected token "{"');
      return F(...args);
    } as unknown as FunctionConstructor;
    window.Function = Old;
  }, PROBE);
  const page = await context.newPage();
  await page.goto(`/p/${slug}?from=singlemessage#k=abc`);
  const notice = page.locator('#old-browser');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('这个浏览器太旧了');
  await expect(notice).toContainText('This browser is too old');
  await expect(notice.locator('input')).toHaveValue(`${baseURL}/p/${slug}`);   // no query, no fragment
  expect(await page.evaluate(() => location.hash)).toBe('');                  // the key left the address bar too
  await page.waitForLoadState('networkidle');                                 // every script has come and run
  await expect(notice).toBeVisible();                                         // the app did not start over it
  await expect(page.locator('main.app')).toHaveCount(0);
  await context.close();
});

test('a name the fabric cannot knit gets a knitted MERRY XMAS band, and the label carries the name', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request, 'Charlotte');
  await page.goto('/p/' + slug);
  await waitForStage(page, s => s.fabric === 'ready');
  expect(await page.evaluate(() => window.__stage?.().band)).toBe('xmas');
  await expect(page.locator('h1.page-title')).toContainText('Charlotte 想要一顶圣诞帽');

  const short = await createPageViaApi(request, '小满');
  await page.goto('/p/' + short.slug);
  await waitForStage(page, s => s.fabric === 'ready');
  expect(await page.evaluate(() => window.__stage?.().band)).toBe('name');
});

test('a phone held sideways shows one line; turned back, the page is all there', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request);
  await page.goto('/p/' + slug);
  await waitForStage(page, s => s.fabric === 'ready');
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByText('把手机竖过来看')).toBeVisible();
  await waitForStage(page, s => s.paused);                                     // the stage rests under the layer
  await expect(page.getByRole('button', { name: '送 TA 一顶' })).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('把手机竖过来看')).toBeHidden();
  await waitForStage(page, s => !s.paused);
  await expect(page.getByRole('button', { name: '送 TA 一顶' })).toBeEnabled();
});

test('a portrait phone with its keyboard up keeps the sheet; a phone really held sideways still gets the notice', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request);
  await page.goto('/p/' + slug);
  await waitForStage(page, s => s.fabric === 'ready');
  await page.getByRole('button', { name: '送 TA 一顶' }).click();
  const sheet = page.getByRole('dialog', { name: '给小满送一顶' });
  const word = page.getByPlaceholder(/写一个词/);
  await word.focus();
  // The keyboard shrinks the viewport of an Android webview: 360x400, and lower still, 360x320 (wider than tall).
  for (const height of [400, 320]) {
    await page.setViewportSize({ width: 360, height });
    await expect(page.getByText('把手机竖过来看')).toBeHidden();
    await expect(sheet).toBeVisible();
    await expect(word).toBeFocused();
    expect(await sheet.evaluate(el => getComputedStyle(el).visibility)).toBe('visible');
  }
  await word.fill('暴富');                                                     // typing still works
  await expect(word).toHaveValue('暴富');
  await page.setViewportSize({ width: 800, height: 360 });                      // a phone held sideways
  await expect(page.getByText('把手机竖过来看')).toBeVisible();
  await expect(sheet).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('把手机竖过来看')).toBeHidden();
  await expect(sheet).toBeVisible();
  // With no sheet over it, a short portrait viewport is not "sideways" for the stage either (the hook's query).
  await sheet.getByRole('button', { name: '关闭' }).click();
  await expect(sheet).toBeHidden();
  await page.setViewportSize({ width: 360, height: 320 });
  await waitForStage(page, s => !s.paused);
  await expect(page.getByRole('button', { name: '送 TA 一顶' })).toBeVisible();
});

test('a stalled avatar never leaves the bar dead: it turns on within the wait, and a hat can still be given', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request);
  await page.route('**/img/a/**', () => { /* never answered */ });
  await page.goto('/p/' + slug, { waitUntil: 'domcontentloaded' });
  const give = page.getByRole('button', { name: '送 TA 一顶' });
  await expect(give).toBeDisabled();
  await expect(give).toBeEnabled({ timeout: 11_000 });                         // STAGE_WAIT_MS (8 s) from hydration
  await expect(page.getByText('穿针引线中…')).toHaveCount(0);
  await expect(page.getByRole('link', { name: '我也做一个' })).not.toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('button', { name: '展馆', exact: true }).click();
  await expect(page.getByRole('dialog', { name: /展馆/ })).toBeVisible();
  await page.getByRole('dialog', { name: /展馆/ }).getByRole('button', { name: '关闭' }).click();
  // No sweater to fling at yet: a ready-made hat goes straight to signing.
  await give.click();
  await page.getByRole('dialog', { name: '给小满送一顶' }).locator('.opts .opt').first().click();
  await expect(page.getByLabel('署名（可留空）')).toBeVisible();
});

test('a stage that cannot be made: the page says so in one line and still works', async ({ browser, request, baseURL }) => {
  const { slug } = await createPageViaApi(request);
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
  await context.addInitScript(() => {                                          // no 2D context for the stage's canvas
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: Parameters<typeof get>) {
      return this.getAttribute('role') === 'img' ? null : get.apply(this, args);
    } as typeof get;
  });
  const page = await context.newPage();
  await page.goto('/p/' + slug);
  await expect(page.getByText('动态背景没加载出来，照样能送帽子')).toBeVisible({ timeout: 5_000 });   // well before the wait
  const title = page.locator('h1.page-title');                                  // whose page, and its count, still show
  await expect(title).toHaveClass(/\bon\b/);
  await expect(title).toHaveCSS('opacity', '1');
  await expect(title).toContainText('想要一顶圣诞帽');
  await expect(title).toContainText('还没有人送');
  await expect(page.getByRole('button', { name: '送 TA 一顶' })).toBeEnabled();
  await expect(page.getByText('穿针引线中…')).toHaveCount(0);
  await page.getByRole('button', { name: '展馆', exact: true }).click();
  await expect(page.getByRole('dialog', { name: /展馆/ })).toBeVisible();
  await context.close();
});

test('the probe only trusts syntax errors: eval forbidden (as under a strict CSP) still starts the app', async ({ browser, request, baseURL }) => {
  const { slug } = await createPageViaApi(request);
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
  await context.addInitScript(() => {
    const F = window.Function;
    window.Function = function (...args: string[]) {
      if (args.length) throw new EvalError('Refused to evaluate a string as JavaScript');
      return F();
    } as unknown as FunctionConstructor;
  });
  const page = await context.newPage();
  await page.goto('/p/' + slug);
  await waitForStage(page, s => s.fabric === 'ready');
  await expect(page.locator('#old-browser')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '送 TA 一顶' })).toBeEnabled();
  await context.close();
});

test('a normal browser: no console error and no hydration warning on the home page or a sweater page', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request);
  const problems: string[] = [];
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => {
    if (m.type() === 'error' || /hydrat/i.test(m.text())) problems.push(`${m.type()}: ${m.text()}`);
  });
  for (const path of ['/', '/p/' + slug]) {
    await page.goto(path);
    await waitForStage(page, s => s.fabric === 'ready');
    await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe('loaded');
  }
  expect(problems).toEqual([]);
});

test('「我也做头像」 is counted as a want, and the navigation does not wait for it', async ({ page, request }) => {
  const { slug } = await createPageViaApi(request);
  const wants: string[] = [];
  page.on('request', r => { if (r.url().endsWith('/api/track') && r.postDataJSON()?.kind === 'want') wants.push(r.postDataJSON().slug); });
  await page.route('**/api/track', () => { /* never answered: the tap must still navigate */ });
  await page.goto('/p/' + slug);
  await waitForStage(page, s => s.fabric === 'ready');
  await page.getByRole('link', { name: '我也做一个' }).click();
  await expect(page).toHaveURL(new RegExp(`/\\?from=${slug}$`));
  expect(wants).toEqual([slug]);
});

test('a hat made before the stage exists is never lost: a stage that appears while its card is up gets it to fling', async ({ page, request }) => {
  test.setTimeout(60_000);                                                     // the 8 s wait, an AI make, the knit-in
  const { slug } = await createPageViaApi(request);
  let release!: () => void;
  const held = new Promise<void>(r => { release = r; });
  await page.route('**/img/a/**', async route => { await held; await route.continue(); });   // the avatar keeps the stage away
  await page.goto('/p/' + slug, { waitUntil: 'domcontentloaded' });
  const give = page.getByRole('button', { name: '送 TA 一顶' });
  await expect(give).toBeEnabled({ timeout: 11_000 });                         // the wait ran out: no stage yet
  expect(await page.evaluate(() => typeof window.__stage)).toBe('undefined');
  await give.click();
  await page.getByPlaceholder(/写一个词/).fill('暴富');
  await page.getByRole('button', { name: '织', exact: true }).click();
  await expect(page.getByText('新帽子织好啦！')).toBeVisible({ timeout: 20_000 });   // revealed with no stage
  release();                                                                   // the avatar arrives while the card is up
  await page.waitForFunction(() => typeof window.__stage === 'function', undefined, { timeout: 15_000 });
  await page.getByRole('button', { name: '去给 TA 戴上' }).click();
  await waitForStage(page, s => s.flow === 'aim' && !!s.fly && s.fly.onPad, 20_000);   // offered to the late stage
  await flingUp(page);
  await waitForStage(page, s => s.flow === 'landed');
  await expect(page.getByLabel('署名（可留空）')).toBeVisible();
});
