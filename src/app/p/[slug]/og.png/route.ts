import { errorKind } from '@/server/ai/types';
import { defaultOgImage } from '@/server/ogImage';
import { pagePreview } from '@/server/pagePreview';

export const dynamic = 'force-dynamic';

/** Crawlers fetch the preview when a link is shared; a page's hats change rarely, so an hour is fresh enough. */
const CACHE = 'public, max-age=3600';
/** The last resort when even the default image cannot be made: one teal pixel. */
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWPQnzUFAAJZAV7Ap4x3AAAAAElFTkSuQmCC', 'base64');

const png = (bytes: Uint8Array, cache: boolean) =>
  new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'image/png',
      ...(cache ? { 'Cache-Control': CACHE, 'CDN-Cache-Control': CACHE } : { 'Cache-Control': 'no-store' }),
      'X-Content-Type-Options': 'nosniff',
    },
  });

/** The default image, uncached (a stand-in for a page that could not be drawn just now). */
async function stopgap(): Promise<Response> {
  try {
    return png(await defaultOgImage(), false);
  } catch (e) {
    console.error('default preview failed', { error: errorKind(e) });
    return png(PIXEL, false);
  }
}

/**
 * GET /p/<slug>/og.png: the page's link preview (cached an hour). An unknown or deleted page gets the default image,
 * also cached; a failure or a busy instance gets the default image uncached, so the real preview replaces it soon.
 * A query string is refused (404), as on /img: it would make every request a new cache key and a new render.
 */
export async function GET(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  if (req.url.includes('?')) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const { slug } = await ctx.params;
  try {
    const out = await pagePreview(slug);
    if (out.kind === 'page') return png(out.png, true);
    if (out.kind === 'busy') return stopgap();
    return png(await defaultOgImage(), true);
  } catch (e) {
    console.error('preview image failed', { page: slug, error: errorKind(e) });
    return stopgap();
  }
}
