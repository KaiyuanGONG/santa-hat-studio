import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Rarity } from '@/shared/rarity';
import type { Analysis, Anchor, HatImage, HatSpec, PageDisplay, Palette } from '@/shared/types';
import { env } from '../env';
import { timedFetch } from '../timedFetch';
import { AlreadyGaveError, DuplicateError, PageFullError, type Check, type EventInput, type GiftRow, type HatRow, type JobRow, type PageRow, type Repo } from './types';

type Db = SupabaseClient;

/** Every database call gives up after this long. */
const DB_TIMEOUT_MS = 8_000;

interface PageDb { id: string; slug: string; owner_token_hash: string; device_id: string; name: string; avatar_key: string; analysis: Analysis; palette: Palette; anchor: Anchor; worn: string[] | null; display?: PageDisplay | null; locale: string; score: number; ref: string | null; created_at: string; deleted_at: string | null }
interface HatDb { id: string; kind: HatRow['kind']; source: HatRow['source']; source_hash: string; device_id: string; spec: HatSpec; image_key: string | null; image: Omit<HatImage, 'url'> | null; status: HatRow['status']; rarity: Rarity; created_at: string }
interface GiftDb { id: string; page_id: string; hat_id: string; giver_name: string; message: string; device_id: string; self: boolean; status: GiftRow['status']; created_at: string }
interface JobDb { id: string; hat_id: string; status: JobRow['status']; attempts: number; provider: string | null; cost_usd: number | string; error: string | null; created_at: string; updated_at: string }

const pageFromRow = (r: PageDb): PageRow => ({
  id: r.id, slug: r.slug, ownerTokenHash: r.owner_token_hash, deviceId: r.device_id, name: r.name,
  avatarKey: r.avatar_key, analysis: r.analysis, palette: r.palette, anchor: r.anchor, worn: r.worn, display: r.display ?? null,
  locale: r.locale, score: r.score, ref: r.ref, createdAt: r.created_at, deletedAt: r.deleted_at,
});
const pageToRow = (p: Omit<PageRow, 'id' | 'createdAt' | 'deletedAt' | 'worn' | 'display' | 'score'>) => ({
  slug: p.slug, owner_token_hash: p.ownerTokenHash, device_id: p.deviceId, name: p.name,
  avatar_key: p.avatarKey, analysis: p.analysis, palette: p.palette, anchor: p.anchor, locale: p.locale, ref: p.ref,
});

const hatFromRow = (r: HatDb): HatRow => ({
  id: r.id, kind: r.kind, source: r.source, sourceHash: r.source_hash, deviceId: r.device_id,
  spec: r.spec, imageKey: r.image_key, image: r.image, status: r.status, rarity: r.rarity, createdAt: r.created_at,
});
const hatToRow = (h: Omit<HatRow, 'id' | 'createdAt'>) => ({
  kind: h.kind, source: h.source, source_hash: h.sourceHash, device_id: h.deviceId, spec: h.spec,
  image_key: h.imageKey, image: h.image, status: h.status, rarity: h.rarity,
});
const hatPatchToRow = (p: Partial<Pick<HatRow, 'kind' | 'status' | 'imageKey' | 'image' | 'rarity' | 'spec'>>) => ({
  ...(p.kind !== undefined && { kind: p.kind }),
  ...(p.spec !== undefined && { spec: p.spec }),
  ...(p.status !== undefined && { status: p.status }),
  ...(p.imageKey !== undefined && { image_key: p.imageKey }),
  ...(p.image !== undefined && { image: p.image }),
  ...(p.rarity !== undefined && { rarity: p.rarity }),
});

const giftFromRow = (r: GiftDb): GiftRow => ({
  id: r.id, pageId: r.page_id, hatId: r.hat_id, giverName: r.giver_name, message: r.message,
  deviceId: r.device_id, self: r.self, status: r.status, createdAt: r.created_at,
});
const giftToRow = (g: Omit<GiftRow, 'id' | 'createdAt' | 'status'>) => ({
  page_id: g.pageId, hat_id: g.hatId, giver_name: g.giverName, message: g.message, device_id: g.deviceId, self: g.self,
});

const jobFromRow = (r: JobDb): JobRow => ({
  id: r.id, hatId: r.hat_id, status: r.status, attempts: r.attempts, provider: r.provider,
  costUsd: Number(r.cost_usd), error: r.error, createdAt: r.created_at, updatedAt: r.updated_at,
});
const jobPatchToRow = (p: Partial<Pick<JobRow, 'status' | 'attempts' | 'provider' | 'costUsd' | 'error'>>) => ({
  ...(p.status !== undefined && { status: p.status }),
  ...(p.attempts !== undefined && { attempts: p.attempts }),
  ...(p.provider !== undefined && { provider: p.provider }),
  ...(p.costUsd !== undefined && { cost_usd: p.costUsd }),
  ...(p.error !== undefined && { error: p.error }),
  updated_at: new Date().toISOString(),
});

function check(error: { message: string; code?: string } | null, what: string): void {
  if (error?.code === '23505') throw new DuplicateError(`supabase ${what}: ${error.message}`);
  if (error) throw new Error(`supabase ${what}: ${error.message}`);
}

const eventToRow = (e: EventInput) => ({
  kind: e.kind, device_id: e.deviceId ?? null, ip_hash: e.ipHash ?? null, page_id: e.pageId ?? null, cost_usd: e.costUsd ?? 0,
});
const checkToRow = (c: Check) => ({
  name: c.name, kind: c.kind, device_id: c.deviceId ?? null, ip_hash: c.ipHash ?? null, page_id: c.pageId ?? null,
  since_ms: c.sinceMs, max: c.max,
});

const sinceIso = (sinceMs: number) => new Date(Date.now() - sinceMs).toISOString();

export function makeSupabaseRepo(): Repo {
  let client: Db | undefined;
  const db = (): Db => {
    client ??= createClient(env.supabaseUrl, env.supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: timedFetch(DB_TIMEOUT_MS) },
    });
    return client;
  };

  return {
    async createPage(p) {
      const { data, error } = await db().from('pages').insert(pageToRow(p)).select().single<PageDb>();
      check(error, 'createPage');
      return pageFromRow(data as PageDb);
    },
    async getPageBySlug(slug) {
      const { data, error } = await db().from('pages').select().eq('slug', slug).is('deleted_at', null).maybeSingle<PageDb>();
      check(error, 'getPageBySlug');
      return data ? pageFromRow(data) : null;
    },
    async isLiveAvatar(avatarKey) {
      const { data, error } = await db().from('pages').select('id').eq('avatar_key', avatarKey).is('deleted_at', null).limit(1).returns<{ id: string }[]>();
      check(error, 'isLiveAvatar');
      return (data ?? []).length > 0;
    },
    async erasePage(id, blankAnalysis) {
      const { data, error } = await db().from('pages')
        .update({ deleted_at: new Date().toISOString(), name: '', analysis: blankAnalysis, worn: null, score: 0, ref: null })
        .eq('id', id).is('deleted_at', null)
        .select().maybeSingle<PageDb>();
      check(error, 'erasePage');
      return data ? pageFromRow(data) : null;
    },
    async deletePageGifts(pageId) {
      // reports.gift_id references gifts with `on delete cascade`: the reports on these gifts go with them.
      const { data, error } = await db().from('gifts').delete().eq('page_id', pageId).select('id');
      check(error, 'deletePageGifts');
      return (data ?? []).length;
    },
    async createHat(h) {
      const { data, error } = await db().from('hats').insert(hatToRow(h)).select().single<HatDb>();
      check(error, 'createHat');
      return hatFromRow(data as HatDb);
    },
    async recentHats(device, limit) {
      const { data, error } = await db().from('hats').select().eq('device_id', device).in('status', ['ready', 'failed'])
        .order('created_at', { ascending: false }).limit(limit).returns<HatDb[]>();
      check(error, 'recentHats');
      return (data ?? []).map(hatFromRow);
    },
    async getHat(id) {
      const { data, error } = await db().from('hats').select().eq('id', id).maybeSingle<HatDb>();
      check(error, 'getHat');
      return data ? hatFromRow(data) : null;
    },
    async getHatsByIds(ids) {
      if (ids.length === 0) return [];
      const { data, error } = await db().from('hats').select().in('id', ids).returns<HatDb[]>();
      check(error, 'getHatsByIds');
      return (data ?? []).map(hatFromRow);
    },
    async updateHat(id, patch) {
      const row = hatPatchToRow(patch);
      if (Object.keys(row).length === 0) return;
      const { error } = await db().from('hats').update(row).eq('id', id);
      check(error, 'updateHat');
    },
    async findReadyHats(sourceHash, deviceId, limit) {
      let q = db().from('hats').select().eq('source_hash', sourceHash).eq('kind', 'ai').eq('status', 'ready');
      if (deviceId !== undefined) q = q.eq('device_id', deviceId);
      if (limit !== undefined) q = q.limit(limit);
      const { data, error } = await q.order('created_at', { ascending: false }).returns<HatDb[]>();
      check(error, 'findReadyHats');
      return (data ?? []).map(hatFromRow);
    },
    async createGift(g, maxVisible, once) {
      // One SQL function: it locks the page, checks the page is live (0006), the device's earlier gift (`once`), counts
      // its visible gifts and inserts (0007 updates the score and worn list in this transaction).
      // It answers null when the page is full or gone and { refused: 'already_gave',
      // gift } for a second gift.
      const { data, error } = await db().rpc('create_gift', { gift: { ...giftToRow(g), once: once === true }, max_visible: maxVisible ?? null });
      check(error, 'createGift');
      if (data === null || data === undefined) throw new PageFullError();
      const out = data as GiftDb | { refused: 'already_gave'; gift: GiftDb };
      if ('refused' in out) throw new AlreadyGaveError(giftFromRow(out.gift));
      return giftFromRow(out);
    },
    async getGift(id) {
      const { data, error } = await db().from('gifts').select().eq('id', id).maybeSingle<GiftDb>();
      check(error, 'getGift');
      return data ? giftFromRow(data) : null;
    },
    async findGift(pageId, hatId) {
      const { data, error } = await db().from('gifts').select().eq('page_id', pageId).eq('hat_id', hatId).maybeSingle<GiftDb>();
      check(error, 'findGift');
      return data ? giftFromRow(data) : null;
    },
    async findGiftByDevice(pageId, deviceId) {
      const { data, error } = await db().from('gifts').select().eq('page_id', pageId).eq('device_id', deviceId)
        .eq('status', 'visible').eq('self', false).order('created_at', { ascending: false }).limit(1).returns<GiftDb[]>();
      check(error, 'findGiftByDevice');
      return data?.[0] ? giftFromRow(data[0]) : null;
    },
    async listGifts(pageId) {
      const { data, error } = await db().from('gifts').select().eq('page_id', pageId).eq('status', 'visible')
        .order('created_at', { ascending: true }).order('id', { ascending: true }).returns<GiftDb[]>();
      check(error, 'listGifts');
      return (data ?? []).map(giftFromRow);
    },
    async countVisibleGifts(pageId) {
      const { count, error } = await db().from('gifts').select('*', { count: 'exact', head: true })
        .eq('page_id', pageId).eq('status', 'visible').eq('self', false);
      check(error, 'countVisibleGifts');
      return count ?? 0;
    },
    async setGiftStatus(id, status) {
      const { error } = await db().from('gifts').update({ status }).eq('id', id);
      check(error, 'setGiftStatus');
    },
    async setWorn(pageId, worn, expected) {
      const { data, error } = await db().rpc('set_page_worn', { pid: pageId, chosen: worn, expected: expected ?? null });
      check(error, 'setWorn');
      return data === true;
    },
    async setDisplay(pageId, display, expected) {
      const { data, error } = await db().rpc('set_page_display', { pid: pageId, chosen: display, expected });
      check(error, 'setDisplay');
      return data === true;
    },
    async refreshPageScore(pageId) {
      const { error } = await db().rpc('sync_page_gifts', { pid: pageId, incoming: null });
      check(error, 'refreshPageScore');
    },
    async setPageScore(pageId, score) {
      const { error } = await db().from('pages').update({ score }).eq('id', pageId).is('deleted_at', null);
      check(error, 'setPageScore');
    },
    async percentile(score) {
      const { data, error } = await db().rpc('page_percentile', { s: score });
      check(error, 'percentile');
      return data === null || data === undefined ? null : Number(data);
    },
    async addReport(giftId, deviceId, ipHash) {
      const up = await db().from('reports')
        .upsert({ gift_id: giftId, device_id: deviceId, ip_hash: ipHash }, { onConflict: 'gift_id,device_id', ignoreDuplicates: true });
      check(up.error, 'addReport');
      // Gift reports are stored once per device and never auto-hide the gift.
      const { data, error } = await db().from('reports').select('device_id, ip_hash').eq('gift_id', giftId)
        .returns<{ device_id: string; ip_hash: string | null }[]>();
      check(error, 'addReport count');
      const rows = data ?? [];
      return { devices: new Set(rows.map((r) => r.device_id)).size, ips: new Set(rows.map((r) => r.ip_hash)).size };
    },
    async addPageReport(pageId, deviceId, ipHash) {
      const { data, error } = await db().rpc('report_page', { pid: pageId, reporter: deviceId, network_hash: ipHash });
      check(error, 'addPageReport');
      return data;
    },
    async createJob(hatId, jobId) {
      const { data, error } = await db().from('jobs').insert({ hat_id: hatId, ...(jobId && { id: jobId }) }).select().single<JobDb>();
      check(error, 'createJob');
      return jobFromRow(data as JobDb);
    },
    async getJob(id) {
      const { data, error } = await db().from('jobs').select().eq('id', id).maybeSingle<JobDb>();
      check(error, 'getJob');
      return data ? jobFromRow(data) : null;
    },
    async updateJob(id, patch) {
      const { error } = await db().from('jobs').update(jobPatchToRow(patch)).eq('id', id);
      check(error, 'updateJob');
    },
    async addEvent(e) {
      const { error } = await db().from('events').insert(eventToRow(e));
      check(error, 'addEvent');
    },
    async admit(o) {
      const { data, error } = await db().rpc('admit_event', {
        checks: o.checks.map(checkToRow),
        budget: o.budget ? { since_ms: o.budget.sinceMs, max_usd: o.budget.maxUsd } : null,
        event: eventToRow(o.event),
      });
      check(error, 'admit');
      return typeof data === 'string' ? data : null;
    },
    async countEvents(q) {
      let query = db().from('events').select('*', { count: 'exact', head: true })
        .eq('kind', q.kind).gte('created_at', sinceIso(q.sinceMs));
      if (q.deviceId !== undefined) query = query.eq('device_id', q.deviceId);
      if (q.ipHash !== undefined) query = query.eq('ip_hash', q.ipHash);
      if (q.pageId !== undefined) query = query.eq('page_id', q.pageId);
      const { count, error } = await query;
      check(error, 'countEvents');
      return count ?? 0;
    },
    async sumCost(sinceMs) {
      const { data, error } = await db().rpc('sum_event_cost', { since: sinceIso(sinceMs) });
      check(error, 'sumCost');
      return Number(data ?? 0);
    },
  };
}
