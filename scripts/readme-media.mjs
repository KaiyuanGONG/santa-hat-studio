// npm run media [-- --no-build] captures the production UI with local fixtures.
// --no-build reuses the ordinary .next build. No test hooks, live data or ffmpeg.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';
import sharp from 'sharp';

const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
const env = {
  ...process.env,
  NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_E2E: '',
  REPO: 'memory', AI_PROVIDER: 'mock', MOCK_AI_FAIL: '0', MOCK_AI_DELAY_MS: '100',
  DEVICE_SECRET: randomBytes(32).toString('hex'), ADMIN_KEY: randomBytes(32).toString('hex'),
  SITE_URL: '', VERCEL_ENV: '', OPENAI_API_KEY: '', SUPABASE_URL: '',
  SANTA_ENABLE_FUSION: '1', SANTA_FUSION_BASE: '1', SANTA_FUSION_BONUS: '1',
  SUPABASE_SERVICE_ROLE_KEY: '', SOFT_BUDGET_USD: '30',
};
const viewport = { width: 390, height: 844 };
const output = new Map();

async function localPort() {
  const socket = createServer();
  await new Promise((resolve, reject) => {
    socket.once('error', reject).listen(0, '127.0.0.1', resolve);
  });
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return port;
}

if (!process.argv.includes('--no-build')) {
  const build = spawnSync(process.execPath, [next, 'build'], { env, stdio: 'inherit', windowsHide: true });
  if (build.error) throw build.error;
  if (build.status !== 0) process.exit(build.status ?? 1);
}
const port = await localPort();
const baseURL = 'http://localhost:' + port;
const server = spawn(process.execPath, [next, 'start', '-H', '127.0.0.1', '-p', String(port)], {
  env, stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true,
});
const stop = () => { if (server.exitCode === null && !server.killed) server.kill(); };
process.on('exit', stop);

async function waitForServer() {
  for (let i = 0; i < 120 && server.exitCode === null; i++) {
    try {
      if ((await fetch(baseURL + '/api/health', { redirect: 'error' })).ok) return;
    } catch { /* Still starting. */ }
    await wait(250);
  }
  throw new Error('Local production server did not start');
}

function checked(response, action) {
  if (!response.ok()) throw new Error(action + ' failed (' + response.status() + ')');
  return response;
}

// Only the in-memory operator can choose tiers. The screenshots use a separate
// visitor context, so no management links or account data enter the pictures.
async function fixtures(browser, locale) {
  const en = locale === 'en';
  const owner = await browser.newContext({ baseURL });
  const operator = await browser.newContext({ baseURL });
  const avatar = { name: 'cat.png', mimeType: 'image/png', buffer: readFileSync('docs/ai/av_cat.png') };
  const creation = checked(await owner.request.post('/api/pages', {
    multipart: { name: en ? 'Mia' : '小满', locale, avatar },
  }), 'Create sample page');
  const { page: { slug } } = await creation.json();
  checked(await operator.request.post('/api/admin', { data: { key: env.ADMIN_KEY } }), 'Local login');
  const gifts = [
    [{ type: 'preset', preset: 'deer' }, '阿鹿', 'Rudy'],
    [{ type: 'word', word: en ? 'Cookie' : '热可可', rarity: 'R' }, '可可', 'Coco'],
    [{ type: 'preset', preset: 'cat' }, '团子', 'Bean'],
    [{ type: 'word', word: en ? 'lucky' : '好运', rarity: 'UR' }, '小锦', 'Jin'],
    [{ type: 'preset', preset: 'melon' }, '瓜瓜', 'Pip'],
    [{ type: 'word', word: en ? 'Stars' : '星夜', rarity: 'SR' }, '星星', 'Nova'],
    [{ type: 'preset', preset: 'night' }, '十五', 'Luna'],
    [{ type: 'word', word: en ? 'Off work' : '不加班', rarity: 'SSR' }, '阿柴', 'Sam',
      en ? 'Downstairs at six!' : '六点楼下见！'],
  ];
  for (const [source, zhName, enName, message = ''] of gifts) {
    const made = checked(await operator.request.post('/api/hats', {
      multipart: { slug, ...source },
    }), 'Knit sample hat');
    const { hat, jobId } = await made.json();
    if (jobId) {
      for (let i = 0; ; i++) {
        const poll = checked(await operator.request.get('/api/jobs/' + jobId), 'Check sample hat');
        const { status } = await poll.json();
        if (status === 'done') break;
        if (status === 'failed' || i >= 60) throw new Error('Mock hat did not finish');
        await wait(200);
      }
    }
    checked(await operator.request.post('/api/pages/' + slug + '/gifts', {
      data: { hatId: hat.id, giverName: en ? enName : zhName, message },
    }), 'Deliver sample hat');
  }
  await owner.close();
  await operator.close();
  return slug;
}

async function phone(browser, locale, scale = 2) {
  const context = await browser.newContext({
    baseURL, locale, viewport, isMobile: true, hasTouch: true, deviceScaleFactor: scale,
    serviceWorkers: 'block', reducedMotion: 'reduce',
  });
  await context.route('**/*', route =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  await page.goto('/');
  await page.locator('.home-title.on').waitFor();
  await page.locator('[data-hat-rail] [data-tier="SSR"]').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await wait(1200); // The rail and the canvas load their knitted art separately.
  return page;
}

async function still(page, file) {
  const buffer = await sharp(await page.screenshot())
    .png({ palette: true, colours: 256, dither: 0, compressionLevel: 9, effort: 5 }).toBuffer();
  output.set(file + '.png', buffer);
}

async function screenshots(browser, locale) {
  const en = locale === 'en';
  const suffix = en ? '-en' : '';
  const slug = await fixtures(browser, locale);
  const page = await phone(browser, locale);
  await still(page, 'hero' + suffix);
  await page.getByLabel(en ? 'Try my photo for free' : '用我的照片免费试戴').setInputFiles('public/examples/tabby.webp');
  const tap = (zh, english) => page.getByRole('button', { name: en ? english : zh, exact: true }).tap();
  await tap('就用这张', 'Use this');
  await page.getByRole('button', { name: en ? 'Adjust & save for free' : '调整并免费保存' }).waitFor();
  await page.locator('[data-slot="2"]').tap();
  await wait(900);
  await page.getByRole('button', { name: en ? 'Open fitting room' : '进入试戴间', exact: true }).tap();
  await page.locator('[role="dialog"] canvas[role="group"]').waitFor();
  await wait(800);
  await still(page, 'fitting' + suffix);
  await page.goto('/');
  await page.locator('.home-title.on').waitFor();
  await tap('给自己织', 'Knit my own');
  await tap('橘猫开会', 'Cat nap');
  await tap('贝雷', 'Beret');
  await tap('蔓越莓', 'Berry');
  await page.evaluate(() => document.fonts.ready);
  await wait(600);
  await still(page, 'knit' + suffix);
  await page.goto('/p/' + slug);
  await page.locator('.label-open').tap();
  await page.locator('.gal-tile').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await wait(1000);
  await still(page, 'gallery' + suffix);
  await page.emulateMedia({ reducedMotion: 'no-preference' }); // Show the card's moving foil.
  await page.locator('.gal-tile[data-tier="SSR"]').tap();
  await page.locator('.hat-perk').waitFor();
  await page.locator('.msg').filter({ hasText: en ? 'Downstairs at six!' : '六点楼下见！' }).waitFor();
  await wait(1100);
  await still(page, 'cards' + suffix);
  await page.context().close();
}

// Keep the real pointer drag. Reduced motion skips the extra confetti and drop
// animations, so the two resting frames can hold without duplicating pixels.
async function opening(browser) {
  const page = await phone(browser, 'zh-CN', 1);
  const portrait = await page.getByRole('button', { name: '进入试戴间' }).boundingBox();
  const clip = { x: 0, y: Math.round(portrait.y - 50), width: viewport.width, height: 305 };
  const frames = [], delay = [];
  async function frame(ms) {
    const screenshot = await page.screenshot({ clip });
    frames.push(await sharp(screenshot).removeAlpha().raw().toBuffer());
    delay.push(ms);
  }
  await frame(1000);
  for (const name of ['试戴红莓贝雷帽', '试戴经典红帽']) {
    const start = await page.getByRole('button', { name }).boundingBox();
    const x = start.x + start.width / 2, y = start.y + start.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      const t = (1 - Math.cos(Math.PI * i / 12)) / 2;
      await page.mouse.move(x + (portrait.x + portrait.width / 2 - x) * t,
        y + (portrait.y + portrait.height / 3 - y) * t - Math.sin(Math.PI * t) * 24);
      await frame(70);
    }
    await page.mouse.up();
    await page.getByRole('button', { name }).waitFor({ state: 'hidden' });
    await wait(700);
    await frame(name === '试戴经典红帽' ? 350 : 1250);
  }
  await page.context().close();
  const raw = { width: clip.width, height: clip.height * frames.length, channels: 3, pageHeight: clip.height };
  const gif = await sharp(Buffer.concat(frames), { raw })
    .gif({ loop: 0, delay, colours: 192, dither: 0, effort: 6, interFrameMaxError: 8, interPaletteMaxError: 20 })
    .toBuffer();
  output.set('opening.gif', gif);
}

let browser;
try {
  await waitForServer();
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined, headless: true });
  for (const locale of ['zh-CN', 'en']) {
    console.log('Capturing ' + locale);
    await screenshots(browser, locale);
  }
  console.log('Recording hat changes');
  await opening(browser);
  mkdirSync('docs/media', { recursive: true });
  for (const [file, data] of output) {
    writeFileSync('docs/media/' + file, data);
    console.log(file, Math.round(data.length / 1024) + ' KiB');
  }
} finally {
  await browser?.close();
  stop();
}
