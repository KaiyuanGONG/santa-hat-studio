'use client';

import { useEffect } from 'react';
import { useLocale, useSetLocale, useT } from './I18n';
import styles from './LanguageSwitch.module.css';

/** The target is written in its own language, even if the visitor cannot read the rest of the page. */
export default function LanguageSwitch({ pageName }: { pageName?: string }) {
  const locale = useLocale(), setLocale = useSetLocale(), t = useT();
  const next = locale === 'zh-CN' ? 'en' : 'zh-CN';
  // Keep the tab title in sync even when navigating back to a prefetched screen.
  useEffect(() => {
    document.title = pageName === undefined ? t('meta.homeTitle') : t('meta.title', { name: pageName });
  }, [pageName, t]);

  return (
    <button className={'label tagbtn ' + styles.language} type="button" lang={next}
      aria-label={next === 'en' ? 'Switch to English' : '切换到中文'} onClick={() => setLocale(next)}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="9.5" />
        <ellipse cx="12" cy="12" rx="4" ry="9.5" />
        <path d="M2.5 12h19" />
      </svg>
      {next === 'en' ? 'English' : '中文'}
    </button>
  );
}
