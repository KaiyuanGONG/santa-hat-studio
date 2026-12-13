export const TRIES_PER_PAGE = 3;
export const MAX_WORN = 3;
export const PAGE_MAX_GIFTS = 100;
export const DEVICE_HATS_PER_DAY = 20;
export const IP_GENERATIONS_PER_HOUR = 60;
/** AI generations one IP hash may start per 24 hours (loose on purpose: carrier addresses are shared). */
export const IP_GENERATIONS_PER_DAY = 200;
export const NAME_MAX = 12;
export const MESSAGE_MAX = 20;
export const WORD_MAX = 8;
export const UPLOAD_MAX_BYTES = 8_000_000;
/** Analysis and moderation each get at most two short attempts, run concurrently. */
export const AI_CHECK_TIMEOUT_MS = 6_000;
export const AI_TIMEOUT_MS = 45_000;
/** The 60 s route also covers parsing, uploads, finalisation and cleanup in after(). */
export const HAT_ROUTE_MS = 60_000;
export const HAT_FINALIZE_MS = 10_000;
export const JOB_STALE_MS = HAT_ROUTE_MS + 5_000;
export const JOB_WAIT_MS = JOB_STALE_MS + 7_000;
/** Daily soft AI budget in USD when SOFT_BUDGET_USD is not set. */
export const SOFT_BUDGET_USD_DEFAULT = 30;
export const COST_AVATAR_HAT = 0.042;
export const COST_WORD_HAT = 0.025;
export const COST_ANALYSIS = 0.001;
/** Conservative ledger reservation for a single short bilingual card, not a quoted price. */
export const COST_HAT_COPY = 0.005;
/** Page-creation attempts (`page_try` events) one IP hash may make per hour. */
export const IP_PAGES_PER_HOUR = 120;
/** `try` events (hat requests) one IP hash may make per hour, across all pages and devices. */
export const IP_TRIES_PER_HOUR = 300;
/** Reports one IP hash may send per hour. */
export const IP_REPORTS_PER_HOUR = 10;
/** Gifts one IP hash may give to one page per 24 hours. */
export const IP_GIFTS_PER_PAGE_PER_DAY = 30;
/** Raw length (UTF-16 units) accepted for any short text field at the API, before cleaning. */
export const TEXT_INPUT_MAX_CHARS = 200;
/** Combining marks kept per grapheme when text is cleaned (the rest are dropped). */
export const MARKS_PER_GRAPHEME = 4;
/** Track events of one kind (share, save, card or want) one IP hash may record per hour: at most 600 an hour across the four. */
export const IP_TRACK_PER_HOUR = 150;
export const ADMIN_KEY_MIN_LENGTH = 16;
/** Operator-key login attempts one IP hash may make per hour, right or wrong. */
export const IP_ADMIN_TRIES_PER_HOUR = 10;
/** Owner-token checks one IP hash may make per hour, right or wrong. */
export const IP_OWNER_TRIES_PER_HOUR = 30;
/** The link preview image's size in px (Open Graph's 1.91:1). */
export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
