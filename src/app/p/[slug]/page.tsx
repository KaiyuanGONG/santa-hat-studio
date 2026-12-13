import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { metaLocale, previewTags, siteOrigin } from '@/lib/linkPreview';
import { t } from '@/shared/messages';
import { ADMIN_COOKIE, isAdminCookie } from '@/server/admin';
import { DEVICE_COOKIE, deviceIdFromCookie } from '@/server/device';
import { getPublicPage } from '@/server/pages';
import { mainGift } from '@/shared/display';
import { fusionPolicy } from '@/server/fusionPolicy';
import { outpaintEnabled } from '@/server/outpaint';
import SweaterPage from './SweaterPage';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ slug: string }> };

/** One read per request, shared by the metadata and the page. The device and operator cookies are only read (never set) here. */
const loadPage = cache(async (slug: string) => {
  const jar = await cookies();
  const device = deviceIdFromCookie(jar.get(DEVICE_COOKIE)?.value);
  return getPublicPage(slug, { device, admin: isAdminCookie(jar.get(ADMIN_COOKIE)?.value) });
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  // One language for every tag: a link-preview crawler (no Accept-Language) gets zh-CN title and description.
  const [page, locale, origin] = await Promise.all([loadPage(slug), metaLocale(), siteOrigin()]);
  const robots = { index: false, follow: false };                // personal pages stay out of search engines
  if (!page) return { title: t(locale, 'notFound.title'), robots };
  const title = t(locale, 'meta.title', { name: page.name });
  // giftCount counts friends' hats only (the owner's own hat is not a gift from a friend).
  const description = page.giftCount > 0 ? t(locale, 'meta.pageDescription', { n: page.giftCount }) : t(locale, 'meta.pageDescriptionEmpty');
  const path = `/p/${page.slug}`;
  return {
    title,
    description,
    robots,
    ...previewTags({ url: origin ? `${origin}${path}` : undefined, title, description, image: `${origin ?? ''}${path}/og.png` }),
  };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const page = await loadPage(slug);
  if (!page) notFound();
  // The pictures the stage draws first start loading with the HTML: the avatar, then the AI pictures of the hats it wears.
  // Same URLs and request mode (no crossorigin) as the stage's own `new Image()`, so the browser uses these responses.
  // React sends them as the response's Link header (rel=preload; as=image), or as <link>s in <head> past its header budget.
  const image = mainGift(page)?.hat.image;
  return (
    <>
      <link rel="preload" as="image" href={page.avatarUrl} fetchPriority="high" />
      {image && <link rel="preload" as="image" href={image.url} />}
      <SweaterPage key={page.slug} initial={page} allowExpand={outpaintEnabled()} allowFusion={fusionPolicy().enabled} />
    </>
  );
}
