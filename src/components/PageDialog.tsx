'use client';

import { useState } from 'react';
import { reportPage } from '@/lib/api';
import { useT } from './I18n';
import Sheet from './Sheet';
import { useToast } from './Toast';

type Props = { onClose(): void } & ({ text: string } | { slug: string; onError(error: unknown): void });

/** Two rare, mutually exclusive dialogs. Clipboard fallback contains only
 * the public invitation. A report remains open if the request fails. */
export default function PageDialog(props: Props) {
  const t = useT(), toast = useToast(), [busy, setBusy] = useState(false);
  const close = props.onClose;
  if ('text' in props) return (
    <Sheet open onClose={close} onBackdrop={close} title={t('share.title')} className="share">
      <p>{t('share.body')}</p>
      <div className="row">
        <input readOnly value={props.text} aria-label={t('share.link')} onFocus={e => e.currentTarget.select()} />
      </div>
      <div className="actions" style={{ marginTop: 14 }}>
        <button type="button" className="btn small" onClick={close}>{t('share.done')}</button>
      </div>
    </Sheet>
  );
  const report = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await reportPage(props.slug);
      close();
      toast(t('page.reported'));
    } catch (e) {
      setBusy(false);
      props.onError(e);
    }
  };
  return <Sheet open title={t('page.report')} onClose={() => { if (!busy) close(); }}>
    <p>{t('page.reportConfirm')}</p>
    <div className="actions">
      <button type="button" className="btn small plain" disabled={busy} onClick={close}>{t('page.cancel')}</button>
      <button type="button" className="btn small" disabled={busy} onClick={report}>{t('page.reportSubmit')}</button>
    </div>
  </Sheet>;
}
