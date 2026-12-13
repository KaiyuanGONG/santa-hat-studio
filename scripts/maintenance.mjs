import { createClient } from '@supabase/supabase-js';
import { setTimeout as wait } from 'node:timers/promises';
import { maintain, maintenanceMode, minutes } from '../src/server/maintenance.mjs';

try {
  const args = process.argv.slice(2);
  const watch = args[0] === '--watch';
  if (watch) args.shift();
  maintenanceMode(args, process.env);
  const interval = minutes(process.env.SANTA_MAINTENANCE_INTERVAL_MINUTES, 15);
  minutes(process.env.SANTA_MAINTENANCE_ALERT_MINUTES, 30);
  const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (url, options) => {
        const timeout = AbortSignal.timeout(20_000);
        const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
        return fetch(url, { ...options, signal, redirect: 'error' });
      },
    },
  });
  do {
    try {
      const result = await maintain(client, { args, env: process.env });
      console.log(JSON.stringify({ at: new Date().toISOString(), ...result }));
      if (result.overdue.length) console.warn('Maintenance overdue:', result.overdue.join(', '));
      process.exitCode = result.failed.length ? 1 : result.overdue.length ? 2 : 0;
    } catch {
      console.error('Maintenance failed. Check server credentials, network and migration 0008.');
      process.exitCode = 1;
    }
    // Deliberately serial. Nothing is installed, persisted or started in the background.
    if (watch) await wait(interval * 60_000);
  } while (watch);
} catch {
  console.error('Maintenance stopped. Check mode, target, intervals and server credentials.');
  process.exitCode = 1;
}
