import 'server-only';
import { SOFT_BUDGET_USD_DEFAULT } from '@/shared/limits';

export type Env = {
  repo: 'memory' | 'supabase';
  ai: 'mock' | 'openai';
  openaiKey: string;
  supabaseUrl: string;
  supabaseKey: string;
  deviceSecret: string;
  softBudgetUsd: number;
  mockDelayMs: number;
  mockFail: boolean;
  /**
   * The operator's key (`ADMIN_KEY`), trimmed (a space or newline pasted with it must not lock the operator out);
   * empty when unset. `admin.ts` treats a key under 16 characters as unset.
   */
  adminKey: string;
  /** The site's public origin (`SITE_URL`, e.g. https://hat.example), for absolute links in link previews; empty when unset. */
  siteUrl: string;
};

type Source = Record<string, string | undefined>;

function need(source: Source, name: string, why: string): string {
  const value = source[name];
  if (!value) throw new Error(`${name} is required ${why}`);
  return value;
}

function num(source: Source, name: string, fallback: number): number {
  const raw = source[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
}

/** An http(s) URL reduced to its origin; empty when unset. */
function origin(source: Source, name: string): string {
  const raw = source[name];
  if (!raw) return '';
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name} must be an http(s) URL`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error(`${name} must be an http(s) URL`);
  return url.origin;
}

/** In production the choice must be explicit (a missing variable must never silently mean "memory" or "mock"). */
function choice<T extends string>(source: Source, name: string, options: readonly [T, ...T[]], production: boolean): T {
  const raw = source[name];
  if (production && !raw) throw new Error(`${name} is required in production (${options.join(' or ')})`);
  if (raw && (options as readonly string[]).includes(raw)) return raw as T;
  if (production) throw new Error(`${name} must be ${options.join(' or ')}`);
  return options[0];
}

export function loadEnv(source: Source): Env {
  // Branch previews are disposable. Even inherited production variables must stay unused.
  if (source.VERCEL_ENV === 'preview') {
    source = {
      NODE_ENV: 'production', REPO: 'memory', AI_PROVIDER: 'mock',
      DEVICE_SECRET: crypto.randomUUID(), MOCK_AI_DELAY_MS: source.MOCK_AI_DELAY_MS,
      MOCK_AI_FAIL: source.MOCK_AI_FAIL,
    };
  }
  const production = source.NODE_ENV === 'production';
  const repo = choice(source, 'REPO', ['memory', 'supabase'], production);
  const ai = choice(source, 'AI_PROVIDER', ['mock', 'openai'], production);

  return {
    repo,
    ai,
    openaiKey: ai === 'openai' ? need(source, 'OPENAI_API_KEY', 'when AI_PROVIDER=openai') : '',
    supabaseUrl: repo === 'supabase' ? need(source, 'SUPABASE_URL', 'when REPO=supabase') : '',
    supabaseKey:
      repo === 'supabase' ? need(source, 'SUPABASE_SERVICE_ROLE_KEY', 'when REPO=supabase') : '',
    deviceSecret: production
      ? need(source, 'DEVICE_SECRET', 'in production')
      : source.DEVICE_SECRET || 'dev-device-secret',
    softBudgetUsd: num(source, 'SOFT_BUDGET_USD', SOFT_BUDGET_USD_DEFAULT),
    mockDelayMs: num(source, 'MOCK_AI_DELAY_MS', 0),
    mockFail: source.MOCK_AI_FAIL === '1' || source.MOCK_AI_FAIL === 'true',
    adminKey: (source.ADMIN_KEY ?? '').trim(),
    siteUrl: origin(source, 'SITE_URL'),
  };
}

let cached: Env | undefined;

/** Tests: read the environment again on next access (after `vi.stubEnv`). */
export function resetEnvForTests(): void {
  cached = undefined;
}

/** Evaluated on first property access so `next build` can import this without production secrets. */
export const env: Env = new Proxy({} as Env, {
  get(_target, prop) {
    cached ??= loadEnv(process.env);
    return cached[prop as keyof Env];
  },
});
