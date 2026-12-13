import { defineConfig } from '@playwright/test';

const phone = { width: 390, height: 844 };

export default defineConfig({
  testDir: './e2e',
  use: { channel: process.env.PLAYWRIGHT_CHANNEL || undefined, locale: 'zh-CN', viewport: phone, hasTouch: false },
  projects: [
    { name: 'phone', grepInvert: /@ai-down/, use: { baseURL: 'http://localhost:3100' } },
    { name: 'ai-down', grep: /@ai-down/, use: { baseURL: 'http://localhost:3101' } },
  ],
  // One build, two servers (3100 normal, 3101 with MOCK_AI_FAIL=1); see e2e/serve.mjs.
  webServer: {
    command: 'node e2e/serve.mjs',
    url: 'http://localhost:3100/api/health',
    reuseExistingServer: false,
    timeout: 300_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
  },
});
