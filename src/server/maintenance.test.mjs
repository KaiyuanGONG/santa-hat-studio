import { describe, expect, test, vi } from 'vitest';
import { maintain, maintenanceMode, minutes } from './maintenance.mjs';

const env = { SUPABASE_URL: 'http://127.0.0.1:54321' };
const confirmed = { ...env, SANTA_MAINTENANCE_TARGET: '127.0.0.1:54321' };
const apply = { env: confirmed, args: ['--apply'] };
const id = '00000000-0000-4000-8000-000000000001';
const tmp = `tmp/${id}.png`;
const avatar = `a/${'b'.repeat(64)}.webp`;
const row = (kind, target = id, age = 6) => ({ kind, target, total: 1, age_seconds: age * 60 });
const rows = [row('hat'), row('job'), row('gift'), row('tmp', tmp, 65), row('avatar', avatar, 65)];
const db = scan => {
  const remove = vi.fn(async keys => ({ data: keys.map(name => ({ name })) }));
  const rpc = vi.fn(async name => name === 'maintenance_candidates'
    ? { data: scan() }
    : { data: { job: 1, hat: 1, gift: 1 } });
  return { rpc, remove, storage: { from: vi.fn(() => ({ remove })) } };
};

describe('operator maintenance', () => {
  test('dry run is the default even when the target is preconfigured, with counts only', async () => {
    const client = db(() => rows);
    const summary = await maintain(client, { env: confirmed });
    expect(summary.mode).toBe('dry-run');
    expect(summary.totals).toEqual({ job: 1, gift: 1, hat: 1, tmp: 1, avatar: 1 });
    expect(Object.values(summary.changed)).toEqual([0, 0, 0, 0, 0]);
    expect(client.rpc).toHaveBeenCalledExactlyOnceWith('maintenance_candidates');
    expect(client.storage.from).not.toHaveBeenCalled();
    expect(JSON.stringify(summary)).not.toContain(id);
    expect(JSON.stringify(summary)).not.toContain(avatar);
  });

  test('mutations require two independent switches and an exact target', () => {
    expect(maintenanceMode(['--dry-run'], confirmed)).toBe(false);
    expect(maintenanceMode(['--apply'], confirmed)).toBe(true);
    expect(() => maintenanceMode(['--apply'], env)).toThrow();
    expect(() => maintenanceMode(['--apply'], { ...confirmed, SANTA_MAINTENANCE_TARGET: '127.0.0.1' })).toThrow();
    expect(() => maintenanceMode(['--apply', '--dry-run'], confirmed)).toThrow();
    expect(() => maintenanceMode(['--force'], confirmed)).toThrow();
    expect(() => maintenanceMode([], { SUPABASE_URL: 'http://example.test' })).toThrow();
    expect(() => minutes('0', 15)).toThrow();
    expect(minutes(undefined, 15)).toBe(15);
  });

  test('writes only previously selected, still eligible objects and counts acknowledged changes', async () => {
    const scan = vi.fn().mockReturnValueOnce(rows).mockReturnValue(rows.filter(r => r.kind !== 'avatar'));
    const client = db(scan);
    const summary = await maintain(client, apply);
    expect(client.rpc).toHaveBeenCalledWith('maintenance_repair', { job_ids: [id], gift_ids: [id], hat_ids: [id] });
    expect(client.storage.from).toHaveBeenCalledExactlyOnceWith('santa');
    expect(client.remove).toHaveBeenCalledExactlyOnceWith([tmp]);
    expect(summary.changed).toEqual({ job: 1, gift: 1, hat: 1, tmp: 1, avatar: 0 });
    expect(summary.failed).toEqual([]);
  });

  test.each([
    row('avatar', 'h/' + 'a'.repeat(64) + '.webp', 75),
    row('tmp', 'tmp/../other.png', 75),
    row('tmp', tmp, 1),
    { ...row('job'), total: 2 },
    row('other'),
  ])('invalid or incomplete scan aborts before any write %#', async invalid => {
    const client = db(() => [invalid]);
    await expect(maintain(client, apply)).rejects.toThrow();
    expect(client.rpc).toHaveBeenCalledOnce();
    expect(client.storage.from).not.toHaveBeenCalled();
  });

  test('a partial storage failure stays visible, does not hide other outcomes, and is retried on the next run', async () => {
    let remaining = rows.slice(3);
    const client = db(() => remaining);
    client.remove.mockResolvedValueOnce({ data: [], error: new Error('private storage message') });
    const first = await maintain(client, apply);
    expect(first.failed).toEqual(['tmp']);
    expect(first.changed.avatar).toBe(1);
    expect(first.changed.tmp).toBe(0);
    expect(JSON.stringify(first)).not.toContain('private');
    remaining = [row('tmp', tmp, 75)];
    expect((await maintain(client, apply)).changed.tmp).toBe(1);
    remaining = [];
    expect((await maintain(client, apply)).changed.tmp).toBe(0);
    expect(client.remove).toHaveBeenCalledTimes(3);
  });

  test('overdue alerts respect the grace period, configured extra delay and successful repairs', async () => {
    const overdue = [row('tmp', tmp, 90)];
    const client = db(() => overdue);
    expect((await maintain(client, { env })).overdue).toEqual(['tmp']);
    expect((await maintain(client, { env: { ...env, SANTA_MAINTENANCE_ALERT_MINUTES: '31' } })).overdue).toEqual([]);
    client.remove.mockImplementationOnce(async () => { overdue.length = 0; return { data: [{ name: tmp }] }; });
    expect((await maintain(client, apply)).overdue).toEqual([]);
  });
});
