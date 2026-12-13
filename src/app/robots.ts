import type { MetadataRoute } from 'next';

/** Crawlers that fetch a shared link to draw its preview: they read /p/ (personal pages stay noindex by their meta tag). */
const PREVIEW_BOTS = ['Twitterbot', 'facebookexternalhit', 'Facebot', 'LinkedInBot', 'Slackbot', 'Discordbot', 'TelegramBot', 'WhatsApp'];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // Every crawler may fetch a page's preview picture (it carries no text): image proxies are not on the list below.
      { userAgent: '*', allow: ['/', '/p/*/og.png'], disallow: ['/p/', '/api/', '/img/'] },
      { userAgent: PREVIEW_BOTS, allow: '/', disallow: ['/api/', '/img/'] },
    ],
  };
}
