import { isDeepStrictEqual } from 'node:util';
import { MAX_WORN } from '@/shared/limits';
import { pageScore } from '@/shared/score';
import { wearOnTop } from '@/shared/worn';
import { allVisible, displaySchema, visibleDisplay } from './display';
import { AlreadyGaveError, DuplicateError, PageFullError, type EventInput, type GiftRow, type HatRow, type JobRow, type PageRow, type Repo } from './types';

interface EventRow { kind: string; deviceId?: string; ipHash?: string; pageId?: string; costUsd: number; at: number }

function now(): string {
  return new Date().toISOString();
}

export function makeMemoryRepo(): Repo {
  const pages = new Map<string, PageRow>();
  const hats = new Map<string, HatRow>();
  const gifts = new Map<string, GiftRow>();
  const jobs = new Map<string, JobRow>();
  const reports = new Map<string, Map<string, string | null>>();   // gift id → device id → first IP hash
  const pageReports = new Map<string, Map<string, string | null>>();
  const events: EventRow[] = [];

  /** Synchronous on purpose: `admit` counts and inserts with no `await` in between. */
  const count = (q: { kind: string; deviceId?: string; ipHash?: string; pageId?: string; sinceMs: number }): number => {
    const from = Date.now() - q.sinceMs;
    return events.filter(
      (e) =>
        e.kind === q.kind &&
        e.at >= from &&
        (q.deviceId === undefined || e.deviceId === q.deviceId) &&
        (q.ipHash === undefined || e.ipHash === q.ipHash) &&
        (q.pageId === undefined || e.pageId === q.pageId),
    ).length;
  };
  const spent = (sinceMs: number): number => {
    const from = Date.now() - sinceMs;
    return events.filter((e) => e.at >= from && e.costUsd !== 0).reduce((sum, e) => sum + e.costUsd, 0);
  };
  const push = (e: EventInput): void => { events.push({ ...e, costUsd: e.costUsd ?? 0, at: Date.now() }); };
  const visibleGifts = (pageId: string): number =>
    [...gifts.values()].filter((g) => g.pageId === pageId && g.status === 'visible' && !g.self).length;
  const visibleRows = (pageId: string) => [...gifts.values()].filter((g) => g.pageId === pageId && g.status === 'visible');

  // No await between a gift mutation and its page updates. Mirrors sync_page_gifts in 0007.
  const syncPage = (pageId: string, incoming?: string): void => {
    const page = pages.get(pageId);
    if (!page || page.deletedAt !== null) return;
    const rows = visibleRows(pageId);
    page.score = pageScore(rows.flatMap(({ self, hatId }) => {
      const hat = hats.get(hatId);
      return hat ? [{ self, hat }] : [];
    }));
    const visible = new Set(rows.map(g => g.id));
    page.display = visibleDisplay(page.display, visible);
    if (page.worn === null) return;
    const worn = page.worn.filter(id => visible.has(id));
    page.worn = incoming ? wearOnTop(worn, incoming) : worn;
  };
  const record = (table: typeof reports, id: string, deviceId: string, ipHash: string | null) => {
    const byDevice = table.get(id) ?? new Map<string, string | null>();
    if (!byDevice.has(deviceId)) byDevice.set(deviceId, ipHash);
    table.set(id, byDevice);
    return { devices: byDevice.size, ips: new Set(byDevice.values()).size };
  };

  const byCreated = <T extends { createdAt: string }>(a: T, b: T, dir: 1 | -1) =>
    dir * (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0);

  return {
    async createPage(p) {
      for (const existing of pages.values()) {
        if (existing.slug === p.slug) throw new DuplicateError(`duplicate slug: ${p.slug}`);
      }
      const row: PageRow = { ...p, id: crypto.randomUUID(), worn: null, display: null, score: 0, createdAt: now(), deletedAt: null };
      pages.set(row.id, row);
      return { ...row };
    },
    async getPageBySlug(slug) {
      for (const page of pages.values()) {
        if (page.slug === slug && page.deletedAt === null) return { ...page, worn: page.worn?.slice() ?? null, display: structuredClone(page.display) };
      }
      return null;
    },
    async isLiveAvatar(avatarKey) {
      for (const page of pages.values()) {
        if (page.avatarKey === avatarKey && page.deletedAt === null) return true;
      }
      return false;
    },
    async erasePage(id, blankAnalysis) {
      const page = pages.get(id);
      if (!page || page.deletedAt !== null) return null;
      Object.assign(page, { deletedAt: now(), name: '', analysis: { ...blankAnalysis }, worn: null, display: null, score: 0, ref: null });
      pageReports.delete(id);
      return { ...page };
    },
    async deletePageGifts(pageId) {
      let n = 0;
      for (const g of [...gifts.values()]) {
        if (g.pageId !== pageId) continue;
        gifts.delete(g.id); reports.delete(g.id); n++;
      }
      syncPage(pageId);
      return n;
    },
    async createHat(h) {
      const row: HatRow = { ...h, id: crypto.randomUUID(), createdAt: now() };
      hats.set(row.id, row);
      return { ...row };
    },
    async recentHats(device, limit) {
      return [...hats.values()].reverse()
        .filter(h => h.deviceId === device && (h.status === 'ready' || h.status === 'failed'))
        .slice(0, limit).map(h => ({ ...h }));
    },
    async getHat(id) {
      const hat = hats.get(id);
      return hat ? { ...hat } : null;
    },
    async getHatsByIds(ids) {
      return ids.flatMap((id) => { const h = hats.get(id); return h ? [{ ...h }] : []; });
    },
    async updateHat(id, patch) {
      const hat = hats.get(id);
      if (!hat) return;
      const old = hat.rarity;
      Object.assign(hat, patch);
      if (old !== hat.rarity) {
        for (const g of gifts.values()) {
          if (g.hatId === id && !g.self && g.status === 'visible') syncPage(g.pageId);
        }
      }
    },
    async findReadyHats(sourceHash, deviceId, limit) {
      return [...hats.values()]
        .filter(
          (h) =>
            h.kind === 'ai' &&
            h.status === 'ready' &&
            h.sourceHash === sourceHash &&
            (deviceId === undefined || h.deviceId === deviceId),
        )
        .sort((a, b) => byCreated(a, b, -1))
        .slice(0, limit)
        .map((h) => ({ ...h }));
    },
    async createGift(g, maxVisible, once) {
      // As create_gift (0006): a deleted page takes no gift. Memory accepts unknown page ids (no foreign keys).
      if (pages.get(g.pageId)?.deletedAt) throw new PageFullError();
      if (once) {
        const prior = [...gifts.values()]
          .filter((x) => x.pageId === g.pageId && x.deviceId === g.deviceId && x.status === 'visible' && !x.self)
          .sort((a, b) => byCreated(a, b, -1))[0];
        if (prior) throw new AlreadyGaveError({ ...prior });
      }
      if (maxVisible !== undefined && visibleGifts(g.pageId) >= maxVisible) throw new PageFullError();
      for (const existing of gifts.values()) {
        if (existing.pageId === g.pageId && existing.hatId === g.hatId) {
          throw new DuplicateError('duplicate gift for (page, hat)');
        }
      }
      const row: GiftRow = { ...g, id: crypto.randomUUID(), status: 'visible', createdAt: now() };
      gifts.set(row.id, row);
      syncPage(row.pageId, row.self ? undefined : row.id);
      return { ...row };
    },
    async getGift(id) {
      const gift = gifts.get(id);
      return gift ? { ...gift } : null;
    },
    async findGift(pageId, hatId) {
      for (const gift of gifts.values()) {
        if (gift.pageId === pageId && gift.hatId === hatId) return { ...gift };
      }
      return null;
    },
    async findGiftByDevice(pageId, deviceId) {
      const mine = [...gifts.values()]
        .filter((g) => g.pageId === pageId && g.deviceId === deviceId && g.status === 'visible' && !g.self)
        .sort((a, b) => byCreated(a, b, -1));
      return mine[0] ? { ...mine[0] } : null;
    },
    async listGifts(pageId) {
      return visibleRows(pageId)
        .sort((a, b) => byCreated(a, b, 1))
        .map((g) => ({ ...g }));
    },
    async countVisibleGifts(pageId) {
      return visibleGifts(pageId);
    },
    async setGiftStatus(id, status) {
      const gift = gifts.get(id);
      if (!gift || gift.status === status) return;
      gift.status = status;
      syncPage(gift.pageId);
    },
    async setWorn(pageId, worn, expected) {
      const page = pages.get(pageId);
      if (!page || page.deletedAt !== null) return false;
      const visible = new Set(visibleRows(pageId).map(g => g.id));
      if (expected && (JSON.stringify(page.worn) !== JSON.stringify(expected.worn) ||
        visible.size !== expected.visible.length || !expected.visible.every(id => visible.has(id)))) return false;
      if (worn && (worn.length > MAX_WORN || new Set(worn).size !== worn.length || !worn.every(id => visible.has(id)))) return false;
      page.worn = worn ? [...worn] : null;
      return true;
    },
    async setDisplay(pageId, display, expected) {
      const page = pages.get(pageId);
      if (!page || page.deletedAt !== null || !isDeepStrictEqual(page.display ?? null, expected)) return false;
      const chosen = displaySchema.safeParse(display);
      if (!chosen.success || !allVisible(chosen.data, new Set(visibleRows(pageId).map(g => g.id)))) return false;
      page.display = chosen.data;
      return true;
    },
    async refreshPageScore(pageId) {
      syncPage(pageId);
    },
    async setPageScore(pageId, score) {
      const page = pages.get(pageId);
      if (page && page.deletedAt === null) page.score = score;
    },
    async percentile(score) {
      const scored = [...pages.values()].filter((p) => p.deletedAt === null && p.score > 0);
      return scored.length === 0 ? null : scored.filter((p) => p.score < score).length / scored.length;
    },
    async addReport(giftId, deviceId, ipHash) {
      return record(reports, giftId, deviceId, ipHash);
    },
    async addPageReport(pageId, deviceId, ipHash) {
      if (pages.get(pageId)?.deletedAt !== null) return null;
      return record(pageReports, pageId, deviceId, ipHash);
    },
    async createJob(hatId, jobId) {
      if (jobId && jobs.has(jobId)) throw new DuplicateError('duplicate job');
      const stamp = now();
      const row: JobRow = {
        id: jobId ?? crypto.randomUUID(), hatId, status: 'queued', attempts: 0, provider: null,
        costUsd: 0, error: null, createdAt: stamp, updatedAt: stamp,
      };
      jobs.set(row.id, row);
      return { ...row };
    },
    async getJob(id) {
      const job = jobs.get(id);
      return job ? { ...job } : null;
    },
    async updateJob(id, patch) {
      const job = jobs.get(id);
      if (job) Object.assign(job, patch, { updatedAt: now() });
    },
    async addEvent(e) {
      push(e);
    },
    async admit(o) {
      // Malformed input fails closed, at the same point the SQL function would notice it.
      for (const c of o.checks) {
        if (c.kind == null || c.sinceMs == null || c.max == null) throw new Error('admit: a check needs kind, sinceMs and max');
        if (count(c) >= c.max) return c.name;
      }
      if (o.budget && (o.budget.sinceMs == null || o.budget.maxUsd == null)) throw new Error('admit: the budget needs sinceMs and maxUsd');
      // A hair of slack: a float sum must not refuse a cost that fits exactly.
      if (o.budget && spent(o.budget.sinceMs) + (o.event.costUsd ?? 0) > o.budget.maxUsd + 1e-9) return 'budget';
      push(o.event);
      return null;
    },
    async countEvents(q) {
      return count(q);
    },
    async sumCost(sinceMs) {
      return spent(sinceMs);
    },
  };
}
