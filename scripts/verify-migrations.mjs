// Offline, in-process PostgreSQL. No project URL, credentials or other environment variables.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const row = async (sql, args) => (await db.query(sql, args)).rows[0];
const migrations = new URL('../supabase/migrations/', import.meta.url);

async function applyMigrations() {
  // Stand in for Supabase roles and the two Storage catalog tables touched by 0002 and 0008.
  await db.exec([
    'create role anon',
    'create role authenticated',
    'create role service_role bypassrls',
    'alter default privileges in schema public grant all on tables to service_role',
    'create schema storage',
    'create table storage.buckets(id text primary key, name text, public boolean)',
    'create table storage.objects(bucket_id text, name text, created_at timestamptz, updated_at timestamptz)',
    'grant usage on schema storage to service_role',
    'grant select on storage.objects to service_role',
  ].join(';\n'));
  const files = (await readdir(migrations)).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort();
  assert.deepEqual(files.slice(0, 10).map(f => f.slice(0, 4)), ['0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009', '0010']);
  for (const file of files) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'));
    if (file.startsWith('0006_')) {
      // A page and a gift from the previous release must still work after the upgrade.
      const id = await makePage('abc2378', 'a');
      await send(id, 'owner', 'SSR', true);
    }
  }
  assert.equal((await row("select public from storage.buckets where id='santa'")).public, false);
  console.log('Applied %d migrations to a fresh in-memory database.', files.length);
}

async function makePage(slug, hex) {
  const avatar = 'a/' + hex.repeat(64) + '.webp';
  return (await row("insert into pages(slug,owner_token_hash,device_id,name,avatar_key,analysis,palette,anchor,locale) " +
    "values($1,'fixture','owner','Demo',$2,'{}','{}','{}','en') returning id", [slug, avatar])).id;
}

async function send(pid, device, rarity, self = false, limit = 10) {
  const h = await row("insert into hats(kind,source,source_hash,device_id,spec,status,rarity) " +
    "values ('ai','word','example',$1,'{}','pending',$2) returning id", [device, rarity]);
  const gift = { page_id: pid, hat_id: h.id, giver_name: '', message: '', device_id: device, self, once: !self };
  return (await row('select create_gift($1::jsonb,$2) as g', [JSON.stringify(gift), limit])).g;
}

async function verifyGifts() {
  const { pid, own } = await row("select page_id as pid, id as own from gifts where self");
  assert.equal((await row('select display from pages where id=$1', [pid])).display, null);
  const page = () => row('select score,worn from pages where id=$1', [pid]);
  const wear = async (ids, expected = null) => (await row('select set_page_worn($1,$2::jsonb,$3::jsonb) as ok',
    [pid, ids ? JSON.stringify(ids) : null, expected ? JSON.stringify(expected) : null])).ok;
  const report = async (device, ip) => (await row('select report_page($1,$2,$3) as c', [pid, device, ip])).c;

  assert.deepEqual(await page(), { score: 0, worn: null });
  assert.ok(await wear([own], { worn: null, visible: [own] }));
  const b = await send(pid, 'b', 'SR');
  const c = await send(pid, 'c', 'R');
  assert.deepEqual(await page(), { score: 13, worn: [own, b.id, c.id] });
  assert.equal(await wear([], { worn: [own], visible: [own] }), false);
  assert.equal((await send(pid, 'b', 'N')).refused, 'already_gave');
  assert.equal(await send(pid, 'other', 'N', false, 2), null);
  const d = await send(pid, 'd', 'UR');
  assert.deepEqual(await page(), { score: 213, worn: [b.id, c.id, d.id] });
  await row("update gifts set status='hidden' where id=$1", [b.id]);
  assert.deepEqual(await page(), { score: 203, worn: [c.id, d.id] });
  assert.equal(await wear([b.id]), false);
  assert.equal(await wear([c.id, c.id]), false);
  await row("update hats set rarity='N' where id=$1", [d.hat_id]);
  assert.deepEqual(await page(), { score: 4, worn: [c.id, d.id] });
  const expected = { worn: [c.id, d.id], visible: [c.id, own, d.id] };
  assert.ok(await wear([], expected));
  assert.equal(await wear([own], expected), false);
  const e = await send(pid, 'e', 'SSR');
  assert.deepEqual(await page(), { score: 44, worn: [e.id] });
  assert.ok(await wear(null));
  assert.deepEqual(await page(), { score: 44, worn: null });
  assert.deepEqual(await report('u', 'ip-1'), { devices: 1, ips: 1 });
  assert.deepEqual(await report('u', 'ip-2'), { devices: 1, ips: 1 });
  assert.deepEqual(await report('v', 'ip-1'), { devices: 2, ips: 1 });
  assert.deepEqual(await report('w', null), { devices: 3, ips: 2 });
  await row('update pages set deleted_at=now(),score=0,worn=null where id=$1', [pid]);
  assert.equal((await row('select count(*)::int as n from page_reports')).n, 0);
  assert.equal(await report('u', 'ip-2'), null);
  assert.equal(await send(pid, 'late', 'SSR'), null);
  assert.equal(await wear([]), false);
  await row("update gifts set status='hidden' where id=$1", [e.id]);
  await row('select sync_page_gifts($1,null)', [pid]);
  assert.deepEqual(await page(), { score: 0, worn: null });
  await row('delete from gifts where page_id=$1', [pid]);
  console.log('Verified old gift calls, score, wear conflicts, page reports and late writes after deletion.');
}

async function verifyMaintenance() {
  const live = await makePage('abc2378234', 'b');
  const deleted = await makePage('abc2378235', 'c');
  const gift = await send(live, 'live', 'N');
  const gone = await send(deleted, 'gone', 'N');
  await row("update pages set deleted_at=now()-interval '1 hour',score=0,worn=null where id=$1", [deleted]);
  await db.exec('reset role');
  const objects = async (key, age = '2 hours') =>
    row("insert into storage.objects values ('santa',$1,now()-$2::interval,now()-$2::interval)", [key, age]);
  for (const hex of ['b', 'c', 'd']) await objects('a/' + hex.repeat(64) + '.webp');
  await objects('a/' + 'e'.repeat(64) + '.webp', '1 minute');
  await objects('h/' + 'f'.repeat(64) + '.webp');
  for (const state of ['running', 'stale', 'no-job', 'ready']) {
    const ready = state === 'ready';
    const { id } = await row('insert into hats(kind,source,source_hash,device_id,spec,status,created_at) ' +
      "values ($1,'avatar','hash',$2,'{}',$3,now()-interval '1 hour') returning id",
    [ready ? 'ai' : 'kit', state, ready ? 'ready' : 'pending']);
    if (state !== 'no-job') {
      await row("insert into jobs(hat_id,status,updated_at) values ($1,'running',now()-$2::interval)",
        [id, state === 'running' ? '1 minute' : '10 minutes']);
    }
    await objects('tmp/' + id + '.png');
  }
  await db.exec('set role service_role');
  const { rows } = await db.query('select kind, total::int as total, target from maintenance_candidates()');
  assert.deepEqual(Object.fromEntries(rows.map(r => [r.kind, r.total])), { hat: 2, job: 2, gift: 1, tmp: 3, avatar: 2 });
  assert.equal(rows.find(r => r.kind === 'gift').target, gone.id);
  assert.deepEqual(rows.filter(r => r.kind === 'avatar').map(r => r.target).sort(),
    ['c', 'd'].map(hex => 'a/' + hex.repeat(64) + '.webp'));
  const repair = async () => (await row('select maintenance_repair(array(select id from hats), ' +
    'array(select id from jobs), array(select id from gifts)) as counts')).counts;
  assert.deepEqual(await repair(), { job: 2, hat: 2, gift: 1 });
  assert.deepEqual(await repair(), { job: 0, hat: 0, gift: 0 });
  assert.deepEqual((await db.query('select status from jobs order by status')).rows.map(j => j.status), ['done', 'failed', 'running']);
  assert.deepEqual((await db.query('select id from gifts')).rows, [{ id: gift.id }]);
  console.log('Verified dry-run candidates, protected assets and repeatable repair on fixtures only.');
}

async function verifyDisplay() {
  const pid = await makePage('abc2378236', '8');
  const page = async () => (await row('select display from pages where id=$1', [pid])).display;
  const save = async (choice, previous = null) => (await row('select set_page_display($1,$2::jsonb,$3::jsonb) as ok',
    [pid, JSON.stringify(choice), previous && JSON.stringify(previous)])).ok;
  const own = (await send(pid, 'own', 'N', true)).id;
  const friend = (await send(pid, 'friend', 'SR')).id;
  const foreign = (await send(await makePage('abc2378237', '9'), 'other', 'N')).id;
  const fit = { mode: 'photo', x: 0, y: 1, w: 1.55, tilt: -1.3, zoom: 4, dx: -1.5, dy: 1.5 };
  const chosen = { main: friend, featured: [own, friend], fit };
  const none = { main: null, featured: [], fit: null };
  for (const bad of [null, [], {}, { main: null, featured: [] }, { ...none, other: 1 }, { ...none, main: foreign },
    { ...none, starter: null }, { ...none, starter: 'fake' },
    { ...none, featured: [foreign] }, { ...none, featured: [own, own] }, { ...none, featured: [null] },
    { ...none, featured: 'wrong' }, { ...none, fit: [] }, { ...none, fit: { ...fit, mode: null } },
    { ...none, fit: { ...fit, debug: true } }, { ...none, fit: { ...fit, x: '0' } },
    { ...none, fit: { ...fit, w: 1.56 } }, { ...none, fit: { ...fit, tilt: undefined } }]) {
    assert.equal(await save(bad), false);
  }
  for (const starter of ['oat', 'berry', 'flap', 'pine']) {
    const wardrobe = { ...none, main: own, starter };
    assert.ok(await save(wardrobe, await page()));
    assert.deepEqual(await page(), wardrobe);
  }
  assert.ok(await save(chosen, await page()));
  assert.equal(await save(none), false);
  const a = (await send(pid, 'a', 'SR')).id;
  const b = (await send(pid, 'b', 'R')).id;
  const c = (await send(pid, 'c', 'N')).id;
  assert.ok((await row("select set_page_worn($1,'[]',null) as ok", [pid])).ok);
  assert.deepEqual(await page(), chosen);
  const four = { ...chosen, starter: 'deer', featured: [own, a, b, friend], fit: { ...fit, mode: 'patch' } };
  assert.equal(await save({ ...chosen, featured: [...four.featured, c] }, chosen), false);
  assert.ok(await save(four, chosen));
  await row("update gifts set status='hidden' where id=$1", [a]);
  const trimmed = { ...four, featured: [own, b, friend] };
  assert.deepEqual(await page(), trimmed);
  assert.equal(await save(four, trimmed), false);
  await row("update gifts set status='visible' where id=$1", [a]);
  assert.deepEqual(await page(), trimmed);
  await row("update gifts set status='hidden' where id=$1", [friend]);
  assert.equal(await page(), null);
  assert.equal(await save(chosen), false);
  await row("update gifts set status='visible' where id=$1", [friend]);
  assert.equal(await page(), null);
  assert.ok(await save(chosen));
  await row('delete from gifts where id=$1', [own]);
  assert.deepEqual(await page(), { ...chosen, featured: [friend] });
  await row('delete from gifts where id=$1', [friend]);
  assert.equal(await page(), null);
  assert.ok(await save(none));
  await send(pid, 'later', 'SR');
  assert.deepEqual(await page(), none);
  await row('update pages set deleted_at=now() where id=$1', [pid]);
  assert.equal(await page(), null);
  assert.equal(await save(none), false);
  console.log('Verified portrait validation, independent owner choices, conflicts, hides, deletes and legacy rows.');
}

// Match the JSON payload sent by the Supabase adapter. Quota scopes are
// opaque text (including "personal" and "fusion:0"), not page UUIDs.
async function verifyStudio() {
  const pid = await makePage('abc2378238', '7');
  const hat = await row("insert into hats(kind,source,source_hash,device_id,spec,status,rarity) " +
    "values('ai','word','example','personal:owner','{}','ready','SSR') returning id");
  const gift = { page_id: pid, hat_id: hat.id, giver_name: '', message: '', device_id: 'owner', self: true, once: false };
  const attached = (await row('select create_gift($1::jsonb,null) as g', [JSON.stringify(gift)])).g;
  assert.ok(attached?.self);
  assert.equal((await row('select score from pages where id=$1', [pid])).score, 0);
  assert.ok((await send(pid, 'friend', 'SR', false, 1))?.id);
  assert.equal((await row('select score from pages where id=$1', [pid])).score, 10);

  const day = 86_400_000;
  const admit = async (checks, event, budget = null) =>
    (await row('select admit_event($1::jsonb,$2::jsonb,$3::jsonb) as reason',
      [JSON.stringify(checks), budget && JSON.stringify(budget), JSON.stringify({ device_id: 'owner', ...event })])).reason;
  const once = (kind, name) => ({ name, kind, device_id: 'owner', since_ms: 400 * day, max: 1 });
  const own = { ...once('try', 'tries'), page_id: 'personal', since_ms: day, max: 3 };
  for (let i = 0; i < 3; i++) assert.equal(await admit([own], { kind: 'try', page_id: 'personal' }), null);
  assert.equal(await admit([own], { kind: 'try', page_id: 'personal' }), 'tries');
  assert.equal(await admit([{ ...own, page_id: pid }], { kind: 'try', page_id: pid }), null);

  const reward = () => admit([once('fusion_friend', 'already_received')], { kind: 'fusion_friend' });
  assert.equal(await reward(), null);
  assert.equal(await reward(), 'already_received');
  for (const n of [0, 1]) {
    const page_id = 'fusion:' + n;
    const spent = { ...once('fusion_done', 'spent'), max: n + 1 };
    const busy = { ...once('gen', 'busy'), page_id, since_ms: 70_000 };
    const reserve = () => admit([spent, busy], { kind: 'gen', page_id, cost_usd: 0.04 }, { since_ms: day, max_usd: 0.08 });
    assert.equal(await reserve(), null);
    assert.equal(await reserve(), 'busy');
    assert.equal(await admit([spent], { kind: 'fusion_done', page_id }), null);
    assert.equal(await reserve(), 'spent');
  }
  assert.equal(await admit([], { kind: 'gen', device_id: 'other', cost_usd: 0.04 },
    { since_ms: day, max_usd: 0.08 }), 'budget');
  assert.equal((await row("select count(*)::int as n from events where kind='fusion_done'")).n, 2);
  console.log('Verified unscored self-knits, scoped tries, 400-day bonuses, blend locks and the shared budget.');
}

async function verifyRoles() {
  for (const role of ['anon', 'authenticated']) {
    await db.exec('set role ' + role);
    for (const query of [
      'select admit_event(null,null,null)', 'select report_page(null,null,null)', 'select * from page_reports',
      'select sync_page_gifts(null,null)', 'select set_page_worn(null,null,null)',
      'select set_page_display(null,null,null)', 'select trim_page_display()', 'select erase_page_display()',
      'select * from maintenance_candidates()', 'select maintenance_repair(null,null,null)',
    ]) {
      await assert.rejects(row(query), error => error.code === '42501');
    }
  }
  console.log('Verified service-only access for new functions and the page report table.');
}

try {
  await applyMigrations();
  await db.exec('set role service_role');
  await verifyGifts();
  await verifyMaintenance();
  const metrics = await db.exec(await readFile(new URL('../docs/metrics.sql', import.meta.url), 'utf8'));
  assert.equal(metrics.length, 3);
  assert.ok(metrics.every(result => result.rows.length === 1));
  console.log('Verified three read-only aggregate reports.');
  await verifyDisplay();
  await verifyStudio();
  await verifyRoles();
} finally {
  await db.close();
}
