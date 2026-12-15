import { defineConfig } from '@playwright/test';

// Windows may reserve the default pair for virtualization.
const port = Number(process.env.E2E_PORT ?? 3100);
if (!Number.isInteger(port) || port < 1024 || port > 65534) throw new Error('Invalid E2E_PORT');
const baseURL = `http://localhost:${port}`;
const phone = { width: 390, height: 844 };

export default defineConfig({
  testDir: './e2e',
  use: { channel: process.env.PLAYWRIGHT_CHANNEL || undefined, locale: 'zh-CN', viewport: phone, hasTouch: false },
  projects: [
    { name: 'phone', grepInvert: /@ai-down/, use: { baseURL } },
    { name: 'ai-down', grep: /@ai-down/, use: { baseURL: `http://localhost:${port + 1}` } },
  ],
  // One build, two servers (3100 normal, 3101 with MOCK_AI_FAIL=1); see e2e/serve.mjs.
  webServer: {
    command: `node e2e/serve.mjs ${port}`,
    url: baseURL + '/api/health',
    reuseExistingServer: false,
    timeout: 300_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
  },
});
