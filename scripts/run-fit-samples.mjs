// Offline only. Never invoke a paid provider or read a project's data when validating fixtures.
import { resolve } from 'node:path';
import { runnerImport } from 'vite';

process.env.AI_PROVIDER = 'mock';
process.env.REPO = 'memory';
process.env.MOCK_AI_DELAY_MS = '1';
const { module: samples } = await runnerImport(resolve('scripts/fit-samples.ts'), {
  configFile: false, envDir: false,
  resolve: { alias: { '@': resolve('src'), 'server-only': resolve('node_modules/server-only/empty.js') } },
});
await samples.checkSamples();
