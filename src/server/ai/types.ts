import type { FusionGuide } from '@/shared/fusion';
import type { Analysis, HatCopy, HatSpec } from '@/shared/types';

export interface Analyzer {
  analyze(png512: Uint8Array, signal?: AbortSignal): Promise<Analysis>;
}

/** Only structured visual cues cross the image-provider boundary. */
export type HatDesign = Pick<HatSpec, 'shape' | 'body' | 'brim' | 'accent' | 'pattern' | 'topper'> & { fixedYarn?: boolean };

export interface HatMaker {
  name: string;
  fromAvatar(png512: Uint8Array, signal: AbortSignal, design?: HatDesign): Promise<Uint8Array>;
  fromWord(word: string, signal: AbortSignal, design?: HatDesign): Promise<Uint8Array>;
}

export interface Moderator {
  /** Throws AppError('moderation_unavailable', 503) when the service cannot be reached after one retry. */
  check(input: { text?: string; png?: Uint8Array }, signal?: AbortSignal): Promise<{ ok: boolean; reason?: string }>;
}

export type Outpainter = (canvas: Uint8Array, mask: Uint8Array, signal: AbortSignal) => Promise<Uint8Array>;

export type CardTheme = { word: string } | Pick<HatSpec, 'pattern' | 'topper' | 'body' | 'brim'>;
export type CardWriter = (theme: CardTheme, signal: AbortSignal) => Promise<HatCopy>;

/** A separate, validated hat cutout and the approximate brim placement. */
export type FusionReference = { hat: Uint8Array; guide: FusionGuide };

export interface AI {
  writeCard?: CardWriter;
  analyzer: Analyzer;
  makers: HatMaker[];
  moderator: Moderator;
  outpaint?: Outpainter;
  fuse?(frame: Uint8Array, signal: AbortSignal, reference?: FusionReference): Promise<Uint8Array>;
}

/** A provider answered with an HTTP error: `status` tells a definite refusal (most 4xx) from a failure that may be billed. */
export class ProviderError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

// Keep only known public labels. A provider response can echo private data
// even in a field intended for diagnostics.
const PUBLIC_LABELS = [
  'harassment', 'hate', 'illicit', 'self-harm', 'sexual', 'violence',
] as const;

export class FusionBlocked extends ProviderError {
  readonly stage: 'input' | 'output' | 'unknown';
  readonly categories: string[];

  constructor(status: number, stage?: unknown, categories?: unknown) {
    super('Portrait blend blocked', status);
    this.stage = stage === 'input' || stage === 'output' ? stage : 'unknown';
    this.categories = Array.isArray(categories) ? PUBLIC_LABELS.filter(label => categories.includes(label)) : [];
  }
}

/** A rejected output or an unspecified moderation stage may still have used an edit. */
export function isDefiniteRefusal(e: unknown): boolean {
  if (e instanceof FusionBlocked && e.stage !== 'input') return false;
  return e instanceof ProviderError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;
}

/** Persist/log a bounded category only. A provider can echo user data even in an error name. */
const KNOWN_ERRORS = new Set(['AbortError', 'TimeoutError', 'AppError', 'TypeError', 'SyntaxError', 'ZodError']);

export function errorKind(e: unknown): string | number {
  if (e instanceof ProviderError && Number.isInteger(e.status) && e.status >= 100 && e.status <= 599) return e.status;
  return e instanceof Error && KNOWN_ERRORS.has(e.name) ? e.name : 'Error';
}
