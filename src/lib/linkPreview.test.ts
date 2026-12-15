import { expect, test } from 'vitest';
import { t } from '@/shared/messages';
import { homeTags, metaLocaleFrom, originFromHeaders, previewTags } from './linkPreview';

const h = (o: Record<string, string>) => new Headers(o);

test('the origin: https for every host but localhost, whatever x-forwarded-proto says', () => {
  expect(originFromHeaders(h({ host: 'internal:3000', 'x-forwarded-host': 'hat.example', 'x-forwarded-proto': 'https' }))).toBe('https://hat.example');
  expect(originFromHeaders(h({ host: 'hat.example', 'x-forwarded-proto': 'http' }))).toBe('https://hat.example');
  expect(originFromHeaders(h({ host: 'Hat.Example:8443' }))).toBe('https://hat.example:8443');
  expect(originFromHeaders(h({ host: 'localhost:3000', 'x-forwarded-proto': 'https' }))).toBe('http://localhost:3000');
  expect(originFromHeaders(h({ host: '127.0.0.1:3123' }))).toBe('http://127.0.0.1:3123');
});

test('the origin: a host that is not a valid hostname[:port] gives none', () => {
  for (const bad of ['evil.example/"><x', 'a b', '-bad.example', 'bad-.example', 'x..example', 'hat.example:port', '[::1]:3000', '']) {
    expect(originFromHeaders(h(bad ? { host: bad } : {})), bad).toBeNull();
  }
  expect(originFromHeaders(h({ host: 'hat.example', 'x-forwarded-host': 'evil/"><x' }))).toBeNull();
});

test('preview tags: a large 1200×630 picture, the same title and description for Open Graph and Twitter', () => {
  const tags = previewTags({ url: 'https://hat.example/p/abc', title: 'T', description: 'D', image: 'https://hat.example/p/abc/og.png' });
  expect(tags.openGraph).toMatchObject({ url: 'https://hat.example/p/abc', title: 'T', description: 'D', images: [{ url: 'https://hat.example/p/abc/og.png', width: 1200, height: 630 }] });
  expect(tags.twitter).toMatchObject({ card: 'summary_large_image', title: 'T', description: 'D', images: ['https://hat.example/p/abc/og.png'] });
  expect(previewTags({ title: 'T', description: 'D', image: '/x.png' }).openGraph).not.toHaveProperty('url');
});

test('the first invitation reads the same in chat and in both link previews', () => {
  for (const [locale, invitation] of [
    ['zh-CN', '用一个词形容我，给我织顶帽子。'],
    ['en', 'Describe me in one word, then knit it into a hat.'],
  ] as const) {
    const tags = previewTags({
      url: 'https://hat.example/p/demo', image: '/og.png',
      title: t(locale, 'meta.title', { name: 'Sam' }), description: t(locale, 'meta.pageDescriptionEmpty'),
    });
    expect(tags.openGraph?.description).toBe(invitation);
    expect(tags.twitter?.description).toBe(invitation);
  }
});

test('home tags: og:url only on the home page itself (not handed down by the layout), one language throughout', () => {
  const home = homeTags('zh-CN', 'https://hat.example', true);
  expect(home.openGraph).toMatchObject({ url: 'https://hat.example/', title: '圣诞帽工坊 · 给头像戴顶圣诞帽', images: [{ url: 'https://hat.example/og-default.png' }] });
  expect(home.openGraph?.description).toMatch(/圣诞帽/);
  expect(homeTags('zh-CN', 'https://hat.example', false).openGraph).not.toHaveProperty('url');
  expect(homeTags('en', null, true).openGraph).toMatchObject({ images: [{ url: '/og-default.png' }] });
  expect(homeTags('en', null, true).openGraph).not.toHaveProperty('url');
});

test('the tags language: a client with no Accept-Language and no locale cookie (a crawler) gets zh-CN', () => {
  expect(metaLocaleFrom(null, undefined)).toBe('zh-CN');
  expect(metaLocaleFrom('', 'bogus')).toBe('zh-CN');
  expect(metaLocaleFrom(null, 'en')).toBe('en');
  expect(metaLocaleFrom('en-US,en;q=0.9', undefined)).toBe('en');
  expect(metaLocaleFrom('zh-TW', undefined)).toBe('zh-CN');
});
