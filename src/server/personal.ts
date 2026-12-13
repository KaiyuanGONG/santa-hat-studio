import { TRIES_PER_PAGE } from '@/shared/limits';
import { AppError } from './errors';
import { admitAttempt, DAY_MS, triesUsed } from './limits';
import { ownedPage } from './pages';
import { PERSONAL_SCOPE, personalDevice } from './personalScope';
import { toPublicGift, toPublicHat } from './public';
import { getRepo } from './repo';
import { DuplicateError, PageFullError } from './repo/types';

export async function sewingBasket(device: string | null) {
  if (!device) return { hats: [], triesLeft: TRIES_PER_PAGE };
  const [recent, used] = await Promise.all([
    getRepo().recentHats(personalDevice(device), 12), triesUsed(device, PERSONAL_SCOPE),
  ]);
  return { hats: recent.map(toPublicHat), triesLeft: Math.max(0, TRIES_PER_PAGE - used) };
}

export async function personalHat(device: string, id: string) {
  const hat = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id) ? await getRepo().getHat(id) : null;
  if (!hat || hat.deviceId !== personalDevice(device) || (hat.status !== 'ready' && hat.status !== 'failed')) {
    throw new AppError('not_found', 404);
  }
  return hat;
}

/** Attaching a finished hat is a separate, explicit owner action. It never
 * creates a friend receipt, uses their slot or advances the score. */
export async function attachPersonalHat(o: { slug: string; token: string; device: string; ipHash: string; id: string }) {
  const page = await ownedPage(o.slug, o.token);
  const repo = getRepo(), hat = await personalHat(o.device, o.id);
  const find = () => repo.findGift(page.id, hat.id);
  let row = await find();
  if (!row) {
    await admitAttempt({ rule: 'personal_attach', kind: 'personal_attach', max: 30, sinceMs: DAY_MS,
      device: o.device, ipHash: o.ipHash, pageId: page.id });
    try {
      row = await repo.createGift({ pageId: page.id, deviceId: o.device, hatId: hat.id,
        giverName: '', message: '', self: true });
    } catch (e) {
      if (e instanceof PageFullError) throw new AppError('not_found', 404);
      if (!(e instanceof DuplicateError)) throw e;
      row = await find();
    }
  }
  // Never republish a removed or moderated entry by retrying an old request.
  if (!row?.self || row.status !== 'visible') throw new AppError('not_found', 404);
  return toPublicGift(row, hat);
}
