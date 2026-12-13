'use client';

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { t, type Locale, type MessageKey } from '@/shared/messages';

const LocaleContext = createContext<Locale>('zh-CN');
const SetLocaleContext = createContext<(next: Locale) => void>(() => {});

/** Use the request locale on first paint. Switching in place keeps local photos, drafts and private links intact. */
export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [selected, setSelected] = useState<Locale | null>(null);
  const change = useCallback((next: Locale) => {
    try {
      const secure = location.protocol === 'https:' ? '; Secure' : '';
      document.cookie = `locale=${next}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    } catch { /* The current tab still works when cookies are blocked. */ }
    document.documentElement.lang = next;
    setSelected(next);
  }, []);
  return (
    <SetLocaleContext.Provider value={change}>
      <LocaleContext.Provider value={selected ?? locale}>{children}</LocaleContext.Provider>
    </SetLocaleContext.Provider>
  );
}

export const useLocale = (): Locale => useContext(LocaleContext);
export const useSetLocale = () => useContext(SetLocaleContext);

export type BoundT = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** `t` bound to the current locale. */
export function useT(): BoundT {
  const locale = useLocale();
  return useCallback((key, vars) => t(locale, key, vars), [locale]);
}
