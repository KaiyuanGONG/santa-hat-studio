import Link from 'next/link';
import { requestLocale } from '@/lib/locale';
import { t } from '@/shared/messages';

/** A sweater page that does not exist (HTTP 404): a paper label on knitted fabric and the way home. */
export default async function NotFound() {
  const locale = await requestLocale();
  return (
    <main className="app nf">
      <div className="nf-box">
        <h1 className="label ask">
          {t(locale, 'notFound.title')}
          <small>{t(locale, 'notFound.body')}</small>
        </h1>
        <Link className="btn snow" href="/">{t(locale, 'notFound.home')}</Link>
      </div>
    </main>
  );
}
