import { cookies, headers } from 'next/headers';
import { pickLocale, type Locale } from '@/shared/messages';

/** Server only. The visitor's locale: the `locale` cookie if valid, else Accept-Language (zh* → zh-CN, else en). */
export async function requestLocale(): Promise<Locale> {
  const [h, c] = await Promise.all([headers(), cookies()]);
  return pickLocale(h.get('accept-language'), c.get('locale')?.value);
}
