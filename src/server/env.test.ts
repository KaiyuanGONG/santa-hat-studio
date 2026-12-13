import { SOFT_BUDGET_USD_DEFAULT } from '@/shared/limits';
import { loadEnv } from './env';

const prod = { NODE_ENV: 'production', DEVICE_SECRET: 's', REPO: 'memory', AI_PROVIDER: 'mock' };

test('defaults are safe for local work', () => {
  const e = loadEnv({});
  expect(e.repo).toBe('memory'); expect(e.ai).toBe('mock'); expect(e.softBudgetUsd).toBe(SOFT_BUDGET_USD_DEFAULT);
});
test('real mode requires its secrets', () => {
  expect(() => loadEnv({ REPO: 'supabase' })).toThrow(/SUPABASE_URL/);
  expect(() => loadEnv({ AI_PROVIDER: 'openai' })).toThrow(/OPENAI_API_KEY/);
});
test('device secret has a dev default only outside production', () => {
  expect(loadEnv({}).deviceSecret.length).toBeGreaterThan(8);
  expect(() => loadEnv({ ...prod, DEVICE_SECRET: undefined })).toThrow(/DEVICE_SECRET/);
});
test('production requires an explicit REPO and AI_PROVIDER', () => {
  expect(loadEnv(prod)).toMatchObject({ repo: 'memory', ai: 'mock' });
  expect(() => loadEnv({ ...prod, REPO: undefined })).toThrow(/REPO is required in production/);
  expect(() => loadEnv({ ...prod, REPO: '' })).toThrow(/REPO is required in production/);
  expect(() => loadEnv({ ...prod, REPO: 'postgres' })).toThrow(/REPO must be memory or supabase/);
  expect(() => loadEnv({ ...prod, AI_PROVIDER: undefined })).toThrow(/AI_PROVIDER is required in production/);
  expect(() => loadEnv({ ...prod, AI_PROVIDER: 'gemini' })).toThrow(/AI_PROVIDER must be mock or openai/);
});
test('the operator key is optional and read trimmed', () => {
  expect(loadEnv({}).adminKey).toBe('');
  expect(loadEnv(prod).adminKey).toBe('');
  expect(loadEnv({ ADMIN_KEY: 'operator-key-0123456789' }).adminKey).toBe('operator-key-0123456789');
  expect(loadEnv({ ADMIN_KEY: ' operator-key-0123456789 \n' }).adminKey).toBe('operator-key-0123456789');   // pasted with a space or newline
  expect(loadEnv({ ADMIN_KEY: '  \n' }).adminKey).toBe('');
});
test('the site URL is optional and kept as an origin', () => {
  expect(loadEnv({}).siteUrl).toBe('');
  expect(loadEnv({ SITE_URL: 'https://hat.example/some/path/' }).siteUrl).toBe('https://hat.example');
  expect(() => loadEnv({ SITE_URL: 'hat.example' })).toThrow(/SITE_URL must be an http\(s\) URL/);
  expect(() => loadEnv({ SITE_URL: 'ftp://hat.example' })).toThrow(/SITE_URL must be an http\(s\) URL/);
});

test('a preview ignores inherited production settings and has a fresh signing secret', () => {
  const source = { ...prod, VERCEL_ENV: 'preview', REPO: 'supabase', AI_PROVIDER: 'openai', SITE_URL: 'https://example.test' };
  const env = loadEnv(source);
  expect(env).toMatchObject({ repo: 'memory', ai: 'mock', siteUrl: '', adminKey: '', openaiKey: '', supabaseKey: '', supabaseUrl: '' });
  expect(env.deviceSecret).not.toBe(source.DEVICE_SECRET);
  expect(env.deviceSecret).not.toBe(loadEnv(source).deviceSecret);
});
