import { en } from './en';
import { zhCN } from './zh-CN';

export type Locale = 'zh-CN' | 'en';
export type MessageKey = keyof typeof zhCN;
export const LOCALES: readonly Locale[] = ['zh-CN', 'en'];

const MESSAGES: Record<Locale, Record<MessageKey, string>> = { 'zh-CN': zhCN, en };

const isLocale = (v: unknown): v is Locale => v === 'zh-CN' || v === 'en';

/** A valid `locale` cookie wins; otherwise the first language in Accept-Language decides: any zh* → zh-CN, else en. */
export function pickLocale(acceptLanguage: string | null, cookie?: string): Locale {
  if (isLocale(cookie)) return cookie;
  const first = (acceptLanguage ?? '').split(',')[0]?.trim().toLowerCase() ?? '';
  return first.startsWith('zh') ? 'zh-CN' : 'en';
}

/** Match count placeholders in the English template before inserting any user text. */
const singularUnits: Record<string, string> = {
  friends: 'friend', days: 'day', pts: 'pt', hats: 'hat', gifts: 'gift', 'starter hats': 'starter hat', 'AI tries': 'AI try',
};

/** The message for `key`, with `{var}` placeholders filled; a placeholder without a value is left as it is. */
export function t(locale: Locale, key: MessageKey, vars?: Record<string, string | number>): string {
  let s = MESSAGES[locale][key];
  if (!vars) return s;
  if (locale === 'en') s = s.replace(/\{(days|score|n)\} (friends|days|pts|hats|gifts|starter hats|AI tries)\b/g,
    (match, k: string, unit: string) => Object.hasOwn(vars, k) && Number(vars[k]) === 1 ? `{${k}} ${singularUnits[unit]}` : match);
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m));
}
