// A production build and server for local review. No credentials or external providers needed.
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
const port = Number(process.env.SANTA_PREVIEW_PORT ?? 3000);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid SANTA_PREVIEW_PORT');
const env = {
  ...process.env,
  NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_E2E: '',
  REPO: 'memory', AI_PROVIDER: 'mock', DEVICE_SECRET: randomBytes(32).toString('hex'),
  SITE_URL: '', VERCEL_ENV: '', OPENAI_API_KEY: '', ADMIN_KEY: '',
  SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '', MOCK_AI_FAIL: '0',
  MOCK_AI_DELAY_MS: '500', SOFT_BUDGET_USD: '30',
  SANTA_ENABLE_FUSION: '1', SANTA_FUSION_BASE: '1', SANTA_FUSION_BONUS: '1',
  SANTA_ENABLE_OUTPAINT: '0',
};

function nextCommand(args) {
  const child = spawnSync(process.execPath, [next, ...args], { env, stdio: 'inherit', windowsHide: true });
  if (child.error) throw child.error;
  if (child.status !== 0) process.exit(child.status ?? 1);
}
nextCommand(['build']);
console.log(`Local preview at http://127.0.0.1:${port} (mock AI and in-memory data)`);
nextCommand(['start', '-H', '127.0.0.1', '-p', String(port)]);
