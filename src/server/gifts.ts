import { IP_GIFTS_PER_PAGE_PER_DAY, IP_REPORTS_PER_HOUR, MESSAGE_MAX, NAME_MAX, PAGE_MAX_GIFTS } from '@/shared/limits';
import { cleanText } from '@/shared/text';
import type { PublicGift } from '@/shared/types';
import { getAI } from './ai';
import { errorKind } from './ai/types';
import { rewardFriend } from './fusionPolicy';
import { AppError } from './errors';
import { failStaleHat, isStalePending } from './jobs';
import { admitAttempt, DAY_MS, HOUR_MS } from './limits';
import { findPage, ownedPage } from './pages';
import { toPublicGift } from './public';
import { getRepo } from './repo';
import { AlreadyGaveError, DuplicateError, PageFullError } from './repo/types';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Same as `createGift`, plus whether this call created the gift (the route answers 201 or 200).
 * The giver's name may be empty: the page then shows a default name in the viewer's own language.
 *
 * Order: cheap validation → ownership (the hat is this device's, and the device is not the page's owner) → an existing
 * gift is returned as is → one gift per device per page (`already_gave`; a fast read here, enforced atomically by the
 * insert) → the attempt is admitted (`gift_try`, one
 * atomic call against the per-IP-per-page cap) → moderation → the insert, which checks the device's earlier gift and the page cap in the same step.
 * So blocked text and moderation outages count against the cap, and a burst cannot pass it. `admin` (the operator)
 * skips the owner and one-gift rules. The insert updates the score and worn list in the same transaction.
 */
export async function createGiftOnce(o: {
  slug: string;
  hatId: string;
  giverName: string;
  message: string;
  device: string;
  ipHash: string;
  admin?: boolean;
}): Promise<{ gift: PublicGift; created: boolean }> {
  const repo = getRepo();
  const page = await findPage(o.slug);
  if (!page) throw new AppError('not_found', 404);
  let hat = UUID.test(o.hatId) ? await repo.getHat(o.hatId) : null;
  if (!hat) throw new AppError('not_found', 404);
  if (hat.deviceId !== o.device || hat.status === 'blocked') throw new AppError('forbidden', 403);
  if (isStalePending(hat)) hat = await failStaleHat(hat);   // its job was killed: given as the tier-N kit hat it is
  const admin = o.admin === true;
  if (!admin && o.device === page.deviceId) throw new AppError('forbidden', 403);

  async function rewardReceiver(recipient: string) {
    if (admin || o.device === recipient) return;
    try { await rewardFriend(recipient); }
    catch (e) { console.error('friend credit unavailable', { error: errorKind(e) }); }
  }
  const existing = await repo.findGift(page.id, hat.id);
  if (existing) {
    if (!existing.self && existing.status === 'visible') await rewardReceiver(page.deviceId);
    return { gift: toPublicGift(existing, hat), created: false };
  }
  // Fast path only (no attempt taken, no moderation): the insert below enforces the rule atomically.
  if (!admin && (await repo.findGiftByDevice(page.id, o.device))) throw new AppError('already_gave', 409);

  const giverName = cleanText(o.giverName, NAME_MAX);
  const message = cleanText(o.message, MESSAGE_MAX);
  // A full page is refused before an attempt is taken (a read; the insert below checks again, atomically).
  if ((await repo.countVisibleGifts(page.id)) >= PAGE_MAX_GIFTS) throw new AppError('page_full', 409);
  await admitAttempt({ rule: 'ip_gifts', kind: 'gift_try', max: IP_GIFTS_PER_PAGE_PER_DAY, sinceMs: DAY_MS, ipHash: o.ipHash, device: o.device, pageId: page.id });
  // Nothing written by the giver, nothing to check: a preset gift without text survives a moderation outage.
  const text = [giverName, message].filter(Boolean).join('\n');
  if (text && !(await getAI().moderator.check({ text })).ok) throw new AppError('blocked', 422);

  let row;
  let created = true;
  try {
    row = await repo.createGift({ pageId: page.id, hatId: hat.id, giverName, message, deviceId: o.device, self: false }, PAGE_MAX_GIFTS, !admin);
  } catch (e) {
    if (e instanceof PageFullError) throw new AppError('page_full', 409);
    if (e instanceof AlreadyGaveError) {
      // A parallel send of this same hat won: the idempotent repeat. Any other hat: one gift per device per page.
      if (e.existing.hatId === hat.id) return { gift: toPublicGift(e.existing, hat), created: false };
      throw new AppError('already_gave', 409);
    }
    if (!(e instanceof DuplicateError)) throw e;
    const winner = await repo.findGift(page.id, hat.id);
    if (!winner) throw e;
    row = winner;
    created = false;
  }
  if (created) {
    await rewardReceiver(page.deviceId);
    // Statistics only (the cap counts `gift_try`): best-effort.
    try {
      await repo.addEvent({ kind: 'gift', deviceId: o.device, ipHash: o.ipHash, pageId: page.id });
    } catch (e) {
      console.error('gift event failed', { error: errorKind(e) });
    }
  }
  return { gift: toPublicGift(row, hat), created };
}

export async function createGift(o: Parameters<typeof createGiftOnce>[0]): Promise<PublicGift> {
  return (await createGiftOnce(o)).gift;
}

type Reporter = { device: string; ipHash: string };

// Both targets share one IP allowance. Lookup follows admission, so unknown targets count too.
function admitReport(o: Reporter) {
  return admitAttempt({ rule: 'ip_reports', kind: 'report', max: IP_REPORTS_PER_HOUR, sinceMs: HOUR_MS, ipHash: o.ipHash, device: o.device });
}

/** Page content (name or avatar) may be reported even when there are no friend gifts. */
export async function reportPage(o: Reporter & { slug: string }): Promise<{ hidden: false }> {
  await admitReport(o);
  const page = await findPage(o.slug);
  if (!page) throw new AppError('not_found', 404);
  const counts = await getRepo().addPageReport(page.id, o.device, o.ipHash);
  if (!counts) throw new AppError('not_found', 404);
  console.warn('page reported', { page: page.id, devices: counts.devices, ips: counts.ips });
  return { hidden: false };
}

/**
 * A visitor reports a gift. Nothing is hidden automatically: without accounts no rule for that is grief-proof, and the
 * page owner can take any hat off their own page. The report is recorded and logged for the operator (ids and distinct
 * counts, never text). Every attempt counts toward the IP's hourly report limit, unknown gifts included.
 */
export async function reportGift(o: Reporter & { giftId: string }): Promise<{ hidden: false }> {
  await admitReport(o);
  const repo = getRepo();
  const gift = UUID.test(o.giftId) ? await repo.getGift(o.giftId) : null;
  if (!gift) throw new AppError('not_found', 404);
  const { devices, ips } = await repo.addReport(gift.id, o.device, o.ipHash);
  console.warn('gift reported', { gift: gift.id, page: gift.pageId, devices, ips });
  return { hidden: false };
}

/** The page owner takes a hat off their page: hidden at once. The token is checked before the gift is looked up. */
export async function removeGift(o: { slug: string; giftId: string; ownerToken: string }): Promise<void> {
  const page = await ownedPage(o.slug, o.ownerToken);
  const repo = getRepo();
  const gift = UUID.test(o.giftId) ? await repo.getGift(o.giftId) : null;
  if (!gift || gift.pageId !== page.id) throw new AppError('not_found', 404);
  if (gift.status !== 'hidden') await repo.setGiftStatus(gift.id, 'hidden');
}
