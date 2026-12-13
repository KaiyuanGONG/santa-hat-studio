import type { Rarity } from '@/shared/rarity';

export type Subject = 'person'|'animal'|'cartoon'|'object'|'scenery'|'text'|'other';
export interface Analysis { v: 1; subject: Subject; hasHead: boolean; eyeLineY: number; headLeftX: number; headRightX: number; tiltDeg: number; traits: string; flagged: boolean; flagReason: string }
export interface Anchor { x: number; y: number; w: number; tilt: number; corner: boolean }   // fractions of the avatar square; tilt in radians
export interface Palette { bg: string; bgDeep: string; bgLift: string; soft: string; ink: string; cream: string; accent: string; accentDeep: string; hue: number; hue2: number; xmas: string; xmasInk: string }
export type HatShape = 'beanie'|'tall'|'pointy'|'fisherman'|'beret'|'earflap';
export type HatPattern = 'plain'|'stripes'|'melon'|'dots'|'stars'|'fair'|'face'|'hearts';
export type HatTopper = 'pom'|'dog'|'cat'|'antler'|'star'|'none';
export type HatCopy = Record<'zh-CN' | 'en', readonly [badge: string, line: string, recipe: string]>;
export interface HatSpec { card?: HatCopy; id: string; name: string; from: string; shape: HatShape; body: string; brim: string; accent?: string; accent2?: string; pattern: HatPattern; topper: HatTopper; pom?: string; star?: string; ear?: string; earIn?: string; brimStyle?: 'rib'|'fur'; seed: number }
// w/h/ax/ay/bw are layout units (cuff = 300 units); the file at `url` may hold up to 2x as many pixels.
export interface HatImage { url: string; w: number; h: number; ax: number; ay: number; bw: number }
// source: what the hat was made from; word: the (normalised) word, for word hats only. The UI names hats from these, never from spec.name.
export interface PublicHat { id: string; spec: HatSpec; image: HatImage | null; status: 'pending'|'ready'|'failed'; source: 'avatar'|'word'|'preset'; word?: string; rarity: Rarity }
export interface PublicGift { id: string; hat: PublicHat; giverName: string; message: string; createdAt: string; self: boolean }
/** What this device may do on a page: `gave` is the id of the gift it sent here, if any. */
export interface Viewer { gave: string | null; triesLeft: number; admin: boolean }
export interface PortraitFit { mode: 'photo' | 'patch'; x: number; y: number; w: number; tilt: number; zoom: number; dx: number; dy: number }
export const STARTERS = ['classic', 'cat', 'night', 'deer', 'melon', 'oat', 'berry', 'flap', 'pine'] as const;
export type Starter = (typeof STARTERS)[number];
export interface PageDisplay { starter?: Starter; main: string | null; featured: string[]; fit: PortraitFit | null }
export interface PublicPage { display?: PageDisplay | null; slug: string; name: string; avatarUrl: string; anchor: Anchor; palette: Palette; gifts: PublicGift[]; worn: string[]; giftCount: number; score: number; percentile: number | null; viewer: Viewer }
export interface MakeHatResult { hat: PublicHat; jobId: string | null; triesLeft: number }
