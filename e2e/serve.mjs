// Builds the app once, then serves that one build on two ports:
//   3100  normal mock AI
//   3101  mock AI that always fails (MOCK_AI_FAIL=1), for the "ai-down" project
// Exits (and stops both servers) when Playwright terminates it.
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';

const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
const env = {
  ...process.env,
  VERCEL_ENV: '', NEXT_TELEMETRY_DISABLED: '1', SITE_URL: '',
  SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '', OPENAI_API_KEY: '',
  MOCK_AI_FAIL: '0', SOFT_BUDGET_USD: '30',
  REPO: 'memory',
  AI_PROVIDER: 'mock',
  SANTA_ENABLE_FUSION: '1', SANTA_FUSION_BASE: '1', SANTA_FUSION_BONUS: '1',
  NEXT_PUBLIC_E2E: '1', // read at build time
  DEVICE_SECRET: 'e2e-secret',
  MOCK_AI_DELAY_MS: '300',
  ADMIN_KEY: 'e2e-operator-key-0123456789', // E2E_ADMIN_KEY in helpers.ts: the operator test logs in with it
};

// Local reruns may reuse the most recent instrumented build. CI always builds from scratch.
if (process.env.E2E_REUSE_BUILD !== '1' || process.env.CI) {
  const built = spawnSync(process.execPath, [next, 'build'], { env, stdio: 'inherit' });
  if (built.status !== 0) process.exit(built.status ?? 1);
}

const children = [];
const stopAll = (code) => {
  for (const c of children) if (c.exitCode === null) c.kill('SIGTERM');
  process.exit(code);
};
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => stopAll(0));

function serve(port, extra, quietMockFailures = false) {
  const out = quietMockFailures ? 'pipe' : 'inherit';
  const c = spawn(process.execPath, [next, 'start', '-H', '127.0.0.1', '-p', String(port)], { env: { ...env, ...extra }, stdio: ['ignore', out, out] });
  c.on('exit', (code) => stopAll(code ?? 1));
  children.push(c);
  if (quietMockFailures) { dropMockFailures(c.stdout, process.stdout); dropMockFailures(c.stderr, process.stderr); }
}

/**
 * The failing server's expected log: the `hat job failed { … provider: 'mock' … }` block its mock writes for every AI
 * hat. Only that exact block is dropped (it is what MOCK_AI_FAIL=1 is for); every other line goes through as is.
 */
function dropMockFailures(stream, to) {
  let block = null;
  createInterface({ input: stream }).on('line', (line) => {
    if (block === null && line.startsWith('hat job failed {')) { block = [line]; return; }
    if (block === null) { to.write(line + '\n'); return; }
    block.push(line);
    if (line !== '}') return;
    // util.inspect colours the values when the stream looks like a terminal: compare without the colour codes.
    if (!block.some((l) => l.replace(/\x1b\[[0-9;]*m/g, '').trim() === "provider: 'mock',")) to.write(block.join('\n') + '\n');
    block = null;
  });
}

async function healthy(port) {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`http://localhost:${port}/api/health`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`port ${port} did not become healthy`);
}

// Bring up the failing server first. Playwright waits for the normal health URL.
const port = Number(process.argv[2] ?? 3100);
serve(port + 1, { MOCK_AI_FAIL: '1' }, true);
await healthy(port + 1);
serve(port, {});
