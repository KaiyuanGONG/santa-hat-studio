import type { Rarity } from '@/shared/rarity';
import type { Analysis, Anchor, HatImage, HatSpec, PageDisplay, Palette } from '@/shared/types';

export interface PageRow { id: string; slug: string; ownerTokenHash: string; deviceId: string; name: string; avatarKey: string; analysis: Analysis; palette: Palette; anchor: Anchor; worn: string[] | null; display?: PageDisplay | null; locale: string; score: number; ref: string | null; createdAt: string; deletedAt: string | null }
export interface HatRow { id: string; kind: 'ai'|'kit'; source: 'avatar'|'word'|'preset'; sourceHash: string; deviceId: string; spec: HatSpec; imageKey: string | null; image: Omit<HatImage,'url'> | null; status: 'pending'|'ready'|'failed'|'blocked'; rarity: Rarity; createdAt: string }
export interface GiftRow { id: string; pageId: string; hatId: string; giverName: string; message: string; deviceId: string; self: boolean; status: 'visible'|'hidden'; createdAt: string }
export interface JobRow { id: string; hatId: string; status: 'queued'|'running'|'done'|'failed'; attempts: number; provider: string | null; costUsd: number; error: string | null; createdAt: string; updatedAt: string }

/** One row of the append-only event log. */
export interface EventInput { kind: string; deviceId?: string; ipHash?: string; pageId?: string; costUsd?: number }
/** A cap on the events of `kind` matching every given id inside the window: refused when `max` already exist. */
export interface Check { name: string; kind: string; deviceId?: string; ipHash?: string; pageId?: string; sinceMs: number; max: number }
export interface WornSnapshot { worn: string[] | null; visible: string[] }
export interface ReportCounts { devices: number; ips: number }

/** `sinceMs` is a window length in milliseconds counted back from now. */
export interface Repo {
  createPage(p: Omit<PageRow,'id'|'createdAt'|'deletedAt'|'worn'|'display'|'score'>): Promise<PageRow>;
  getPageBySlug(slug: string): Promise<PageRow | null>;          // null when soft-deleted
  /** Whether a live (not deleted) page has this avatar key: a deleted page's picture is never served. */
  isLiveAvatar(avatarKey: string): Promise<boolean>;
  /**
   * Deletes a page as far as its owner can: marks it deleted and blanks what it said about its owner (name '', the
   * given neutral analysis, worn null, score 0, ref null). Only a live page is changed: the row as stored afterwards
   * comes back, or null for an unknown or already deleted page (a second call is a no-op).
   */
  erasePage(id: string, blankAnalysis: Analysis): Promise<PageRow | null>;
  /** Deletes every gift row of the page (any status, the owner's own included) and the reports on them; how many went. */
  deletePageGifts(pageId: string): Promise<number>;
  createHat(h: Omit<HatRow,'id'|'createdAt'>): Promise<HatRow>;
  recentHats(device: string, limit: number): Promise<HatRow[]>;
  getHat(id: string): Promise<HatRow | null>;
  getHatsByIds(ids: string[]): Promise<HatRow[]>;                // one query, any order, unknown ids are absent
  updateHat(id: string, patch: Partial<Pick<HatRow,'kind'|'status'|'imageKey'|'image'|'rarity'|'spec'>>): Promise<void>;
  findReadyHats(sourceHash: string, deviceId?: string, limit?: number): Promise<HatRow[]>;   // kind 'ai', status 'ready', newest first
  /**
   * Inserts the gift in one atomic step (the page is locked). A deleted page (in Supabase also an unknown one) takes no
   * gift: PageFullError, nothing inserted (checked first, under the lock, so a gift never lands during a deletion).
   * With `once`, AlreadyGaveError (carrying that gift) when
   * the device already has a visible friend gift on the page, checked first. With `maxVisible`, the visible friend gifts
   * (not `self`) of the page are counted: PageFullError at the cap. DuplicateError for a second gift of one (page, hat).
   * The same transaction refreshes the score and puts a new friend gift on top of any explicit worn list.
   */
  createGift(g: Omit<GiftRow,'id'|'createdAt'|'status'>, maxVisible?: number, once?: boolean): Promise<GiftRow>;
  getGift(id: string): Promise<GiftRow | null>;                  // any status
  findGift(pageId: string, hatId: string): Promise<GiftRow | null>;
  /** The newest visible, non-self gift this device gave to the page; hidden and self gifts are ignored. */
  findGiftByDevice(pageId: string, deviceId: string): Promise<GiftRow | null>;
  listGifts(pageId: string): Promise<GiftRow[]>;                 // visible only, oldest first
  countVisibleGifts(pageId: string): Promise<number>;            // visible friend gifts only: hidden and self gifts are not counted (the page cap and the public count)
  setGiftStatus(id: string, status: GiftRow['status']): Promise<void>;
  /** Null selects the newest hats. Refuse deleted pages, invalid choices and changes since the owner's validation. */
  setWorn(pageId: string, worn: string[] | null, expected?: WornSnapshot): Promise<boolean>;
  /** Compare the owner's prior selection and recheck all references under the page's gift lock. */
  setDisplay(pageId: string, display: PageDisplay, expected: PageDisplay | null): Promise<boolean>;
  /** Recalculate under the page lock. A public read must never write back a stale snapshot. */
  refreshPageScore(pageId: string): Promise<void>;
  /** Explicit override for fixtures. Use refreshPageScore for read repair. */
  setPageScore(pageId: string, score: number): Promise<void>;
  /** Share (0..1) of non-deleted pages with a score above 0 that score strictly below `score`; null when no page has one. */
  percentile(score: number): Promise<number | null>;
  /** Records one report per (gift, device); a repeat keeps the first IP. Distinct counts after this call (a null IP is one bucket). */
  addReport(giftId: string, deviceId: string, ipHash: string | null): Promise<ReportCounts>;
  /** A separate report target for page content. A page deleted before the write returns null. */
  addPageReport(pageId: string, deviceId: string, ipHash: string | null): Promise<ReportCounts | null>;
  createJob(hatId: string, jobId?: string): Promise<JobRow>;
  getJob(id: string): Promise<JobRow | null>;
  updateJob(id: string, patch: Partial<Pick<JobRow,'status'|'attempts'|'provider'|'costUsd'|'error'>>): Promise<void>;
  addEvent(e: EventInput): Promise<void>;
  /**
   * Every guard in one atomic step (no other admission runs between the counts and the insert). Checks run in order:
   * the `name` of the first whose count is already `>= max` comes back, or `'budget'` when the window's summed cost
   * plus `event.costUsd` would exceed `maxUsd`, and nothing is written. Otherwise the event is inserted and null comes back.
   */
  admit(o: { checks: Check[]; budget?: { sinceMs: number; maxUsd: number }; event: EventInput }): Promise<string | null>;
  countEvents(q: { kind: string; deviceId?: string; ipHash?: string; pageId?: string; sinceMs: number }): Promise<number>;
  sumCost(sinceMs: number): Promise<number>;
}

/** Thrown by `createGift` when the page already holds `maxVisible` visible gifts. */
export class PageFullError extends Error {
  constructor(message = 'page full') {
    super(message);
    this.name = 'PageFullError';
  }
}

/** Thrown by `createGift` with `once` when the device already gave this page a (visible, friend) gift: `existing`. */
export class AlreadyGaveError extends Error {
  constructor(public existing: GiftRow) {
    super('already gave');
    this.name = 'AlreadyGaveError';
  }
}

/** Thrown by `createPage` / `createGift` when a unique constraint is violated. */
export class DuplicateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DuplicateError';
  }
}
