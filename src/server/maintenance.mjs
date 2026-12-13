// The CLI runs directly in Node, outside Next. Keep this module independent of app env loading.
const UUID = '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const id = new RegExp('^' + UUID + '$');
const patterns = {
  job: id, hat: id, gift: id,
  tmp: new RegExp('^tmp/' + UUID + '[.]png$'),
  avatar: /^a\/[0-9a-f]{64}[.]webp$/,
};
const kinds = Object.keys(patterns);
const emptyCounts = () => Object.fromEntries(kinds.map(kind => [kind, 0]));
const graceMinutes = { job: 5, hat: 5, gift: 5, tmp: 60, avatar: 60 };

export function minutes(value, fallback) {
  const parsed = Number(value ?? fallback);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 10_080) throw new Error('Invalid minutes');
  return parsed;
}

export function maintenanceMode(args, env) {
  if (args.length > 1 || (args.length && !['--apply', '--dry-run'].includes(args[0]))) throw new Error('Invalid mode');
  const url = new URL(env.SUPABASE_URL);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error('Invalid endpoint');
  const apply = args[0] === '--apply';
  if (apply && env.SANTA_MAINTENANCE_TARGET !== url.host) throw new Error('Target not confirmed');
  return apply;
}

async function candidates(client) {
  const { data, error } = await client.rpc('maintenance_candidates');
  if (error || !Array.isArray(data)) throw new Error('Scan failed');
  const totals = emptyCounts();
  const oldestMinutes = emptyCounts();
  const batch = Object.fromEntries(kinds.map(kind => [kind, new Set()]));
  for (const { kind, target, total, age_seconds: age } of data) {
    if (!kinds.includes(kind) || typeof target !== 'string' || !patterns[kind].test(target) ||
        !Number.isSafeInteger(total) || total < 1 || batch[kind].has(target) ||
        !Number.isSafeInteger(age) || age < graceMinutes[kind] * 60 ||
        (totals[kind] && totals[kind] !== total)) throw new Error('Invalid candidate');
    totals[kind] = total;
    oldestMinutes[kind] = Math.max(oldestMinutes[kind], Math.floor(age / 60));
    batch[kind].add(target);
  }
  for (const kind of kinds) {
    if (batch[kind].size !== Math.min(totals[kind], 25)) throw new Error('Incomplete scan');
  }
  return { totals, oldestMinutes, batch };
}

/** Counts only, including failures. Do not log paths, identifiers, connection details or provider errors. */
export async function maintain(client, { args = [], env = {} } = {}) {
  const apply = maintenanceMode(args, env);
  const alertAfter = minutes(env.SANTA_MAINTENANCE_ALERT_MINUTES, 30);
  const { totals, batch, oldestMinutes } = await candidates(client);
  const changed = emptyCounts();
  const overdue = kinds.filter(kind => oldestMinutes[kind] >= graceMinutes[kind] + alertAfter);
  const summary = { mode: apply ? 'apply' : 'dry-run', totals, oldestMinutes, changed, failed: [], overdue };
  if (!apply) return summary;

  if (batch.job.size || batch.hat.size || batch.gift.size) {
    try {
      const { data, error } = await client.rpc('maintenance_repair', {
        job_ids: [...batch.job], hat_ids: [...batch.hat], gift_ids: [...batch.gift],
      });
      if (error || !['job', 'hat', 'gift'].every(kind =>
        Number.isSafeInteger(data?.[kind]) && data[kind] >= 0 && data[kind] <= batch[kind].size)) {
        throw new Error('Repair not confirmed');
      }
      for (const kind of ['job', 'hat', 'gift']) changed[kind] = data[kind];
    } catch {
      summary.failed.push('database');
    }
  }

  for (const kind of ['tmp', 'avatar']) {
    if (!batch[kind].size) continue;
    try {
      // Check age and references again right before removal. Never act on newly discovered objects.
      const fresh = await candidates(client);
      const keys = [...batch[kind]].filter(key => fresh.batch[kind].has(key));
      if (!keys.length) continue;
      const { data, error } = await client.storage.from('santa').remove(keys);
      if (error || !Array.isArray(data)) throw new Error('Removal not confirmed');
      const removed = new Set(data.map(row => row.name));
      changed[kind] = keys.filter(key => removed.has(key)).length;
      if (changed[kind] !== keys.length) summary.failed.push(kind);
    } catch {
      summary.failed.push(kind);
    }
  }
  // Alert only on backlogs still present after the batch. A stale record may have been repaired.
  if (overdue.length) {
    try {
      const after = await candidates(client);
      summary.overdue = overdue.filter(kind => after.oldestMinutes[kind] >= graceMinutes[kind] + alertAfter);
    } catch {
      summary.failed.push('verification');
    }
  }
  return summary;
}
