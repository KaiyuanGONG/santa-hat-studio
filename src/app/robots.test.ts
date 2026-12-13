import { expect, test } from 'vitest';
import robots from './robots';

test('search engines may crawl the home page and preview pictures, not personal pages, the API or stored pictures; preview bots may read pages', () => {
  const rules = [robots().rules].flat();
  expect(rules[0]).toEqual({ userAgent: '*', allow: ['/', '/p/*/og.png'], disallow: ['/p/', '/api/', '/img/'] });
  expect(rules[1]).toMatchObject({ allow: '/', disallow: ['/api/', '/img/'] });
  expect(rules[1]!.userAgent).toEqual(expect.arrayContaining(['Twitterbot', 'facebookexternalhit', 'WhatsApp']));
});
