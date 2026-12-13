import { getRepo } from '@/server/repo';
import { getStorage } from '@/server/storage';

export const dynamic = 'force-dynamic';

const PUBLIC_KEY = /^(a|h)\/[0-9a-f]{16,64}\.webp$/;
/** Hats are content-hashed and not personal by themselves: cached for a year. */
const HAT_CACHE = 'public, max-age=31536000, immutable';
/** Avatars are a person's picture under a per-page key: a deleted page's picture must leave the caches soon. */
const AVATAR_BROWSER_CACHE = 'public, max-age=86400';
const AVATAR_CDN_CACHE = 'public, max-age=3600';

const notFound = () => new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });

export async function GET(req: Request, ctx: { params: Promise<{ key: string[] }> }) {
  // A query string makes a new cache key on every request (a function run and a storage read each): refused.
  if (req.url.includes('?')) return notFound();
  const { key } = await ctx.params;
  const path = key.join('/');
  if (!PUBLIC_KEY.test(path)) return notFound();
  const avatar = path.startsWith('a/');
  // An avatar is served only while a live page has it: a deleted page's picture is refused at once, even before (or
  // if ever without) its file being deleted. A failed check answers 503, uncached.
  const [stored, live] = await Promise.all([
    getStorage().get(path),
    avatar ? getRepo().isLiveAvatar(path).catch(() => null) : Promise.resolve(true),
  ]);
  if (live === null) return new Response('Unavailable', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  if (!stored || !live) return notFound();
  return new Response(new Uint8Array(stored.bytes), {
    headers: {
      'Content-Type': stored.contentType,
      'Cache-Control': avatar ? AVATAR_BROWSER_CACHE : HAT_CACHE,
      'CDN-Cache-Control': avatar ? AVATAR_CDN_CACHE : HAT_CACHE,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
