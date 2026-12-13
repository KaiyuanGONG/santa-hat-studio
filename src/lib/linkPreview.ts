import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { env } from '@/server/env';
import { OG_HEIGHT, OG_WIDTH } from '@/shared/limits';
import { LOCALES, pickLocale, t, type Locale } from '@/shared/messages';

const first = (v: string | null): string => (v ?? '').split(',')[0]!.trim().toLowerCase();
/** A DNS name (labels of letters, digits and inner hyphens) with an optional port. */
const HOST = /^(?=.{1,253}(?::|$))[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::\d{1,5})?$/;
const LOCAL = /^(localhost|127\.0\.0\.1)(:|$)/;

/**
 * The origin for a request's host headers (`x-forwarded-host` when a proxy sets it, else `host`): https for every
 * host but localhost and 127.0.0.1 (a proxy's `x-forwarded-proto` is not trusted); null for a host that is not a
 * valid hostname[:port].
 */
export function originFromHeaders(h: { get(name: string): string | null }): string | null {
  const forwarded = first(h.get('x-forwarded-host'));
  const host = forwarded || first(h.get('host'));
  if (!HOST.test(host)) return null;
  return `${LOCAL.test(host) ? 'http' : 'https'}://${host}`;
}

/** Server only. The site's public origin for absolute links: `SITE_URL` when set, else the request's (null if unusable). */
export async function siteOrigin(): Promise<string | null> {
  return env.siteUrl || originFromHeaders(await headers());
}

/**
 * Server only. The language of a page's tags (title, description, preview): the visitor's, except that a client
 * sending no Accept-Language and no locale cookie (a link-preview crawler) gets zh-CN, the language people share in.
 */
export async function metaLocale(): Promise<Locale> {
  const [h, c] = await Promise.all([headers(), cookies()]);
  return metaLocaleFrom(h.get('accept-language'), c.get('locale')?.value);
}

/** metaLocale's rule, from the Accept-Language header and the locale cookie. */
export function metaLocaleFrom(accept: string | null, cookie: string | undefined): Locale {
  if (accept) return pickLocale(accept, cookie);
  return LOCALES.find((l) => l === cookie) ?? 'zh-CN';
}

/**
 * Open Graph and Twitter tags: a large picture (1200×630), title and description; `url` (og:url) only when known.
 * `image` is absolute when the origin is known, else a path.
 */
export function previewTags(o: { url?: string; title: string; description: string; image: string }): Pick<Metadata, 'openGraph' | 'twitter'> {
  const images = [{ url: o.image, width: OG_WIDTH, height: OG_HEIGHT }];
  return {
    openGraph: { type: 'website', ...(o.url ? { url: o.url } : {}), title: o.title, description: o.description, images },
    twitter: { card: 'summary_large_image', title: o.title, description: o.description, images: [o.image] },
  };
}

/** The home page's tags (the default preview image); `withUrl` adds og:url (the home page itself, not the layout). */
export function homeTags(locale: Locale, origin: string | null, withUrl: boolean): Metadata {
  const title = t(locale, 'meta.homeTitle');
  return {
    title,
    description: t(locale, 'meta.description'),
    ...previewTags({
      url: withUrl && origin ? `${origin}/` : undefined,
      title,
      description: t(locale, 'meta.homeDescription'),
      image: `${origin ?? ''}/og-default.png`,
    }),
  };
}
