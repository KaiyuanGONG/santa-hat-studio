import { TRIES_PER_PAGE } from '@/shared/limits';
import type { Viewer } from '@/shared/types';
import { triesUsed } from './limits';
import { getRepo } from './repo';
import type { PageRow } from './repo/types';

/** What this device may do on the page: the gift it sent here (if any) and its AI tries left. No device: a stranger. */
export async function viewerFor(page: PageRow, device: string | null, admin: boolean): Promise<Viewer> {
  if (!device) return { gave: null, triesLeft: TRIES_PER_PAGE, admin };
  const [gift, used] = await Promise.all([getRepo().findGiftByDevice(page.id, device), triesUsed(device, page.id)]);
  return { gave: gift?.id ?? null, triesLeft: Math.max(0, TRIES_PER_PAGE - used), admin };
}
