'use client';

import Link from 'next/link';
import { useT } from '@/components/I18n';

/**
 * Something threw while a page rendered (a server outage, or a browser missing something we use): the paper label on
 * knitted fabric, as on the not-found screen, with "try again" and the way home. Inside the root layout, so in the
 * visitor's language.
 */
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  const t = useT();
  return (
    <main className="app nf">
      <div className="nf-box">
        <h1 className="label ask">
          {t('errorPage.title')}
          <small>{t('errorPage.body')}</small>
        </h1>
        <div className="actions">
          <button type="button" className="btn snow" onClick={() => retry()}>{t('errorPage.retry')}</button>
          <Link className="btn small plain" href="/">{t('errorPage.home')}</Link>
        </div>
      </div>
    </main>
  );
}
