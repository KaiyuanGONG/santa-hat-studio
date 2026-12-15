'use client';

import { useRef, useState } from 'react';
import { useLocale, useT } from '@/components/I18n';
import Sheet from '@/components/Sheet';
import { useToast } from '@/components/Toast';

export interface OwnerKeySheetProps {
  /** The manage link: the page URL with the owner token in the fragment (`#k=`). */
  link: string;
  temporary?: boolean;
  onInvite?(): void;
  wechat?: boolean;
  onClose(): void;
}

/** Private backup only. Never pass this link to the system share sheet. */
export default function OwnerKeySheet({ link, temporary, onInvite, wechat, onClose }: OwnerKeySheetProps) {
  const t = useT(), toast = useToast(), en = useLocale() === 'en';
  const field = useRef<HTMLInputElement>(null);
  const [manual, setManual] = useState(false);
  const [copied, setCopied] = useState(false);
  function close(next = onClose) {
    if (temporary && !copied && !manual) { toast(t('owner.saveFirst')); return; }
    next();
  }
  function select(): void {
    const el = field.current; if (!el) return;
    el.focus({ preventScroll: true }); el.select(); el.setSelectionRange(0, el.value.length);
  }
  async function copy(): Promise<void> {
    try { await navigator.clipboard.writeText(link); setCopied(true); toast(t('owner.keyCopied')); }
    catch { setManual(true); select(); toast(t('owner.keySelect')); }   // no clipboard (some in-app browsers): the link is selected to copy by hand
  }
  return (
    <Sheet open onClose={() => close()} title={t('owner.keyTitle')} className="ownerkey">
      {temporary && <p className="key-keep" role="alert">{t('owner.storageWarning')}</p>}
      {wechat && <p role="alert">{t('owner.wechatWarning')}</p>}
      {!temporary && <p className="key-keep">{t('owner.keep')}</p>}
      <p className="key-lose">{t('owner.lose')}</p>
      {manual && <p role="status">{t('owner.manualCopy')}</p>}
      <div className="row">
        <input ref={field} readOnly value={link} aria-label={t('owner.keyLink')} onFocus={e => e.currentTarget.select()} />
      </div>
      {onInvite && copied && <p role="status" className="key-keep">{en
        ? 'Paste this link into a private note before copying the invitation.'
        : '先粘贴到自己的备忘录，再复制给朋友的邀请。'}</p>}
      <div className="actions key-actions">
        <button type="button" className="btn small" onClick={() => void copy()}>{t('owner.copyKey')}</button>
        <button type="button" className="btn small plain" onClick={() => close(onInvite)}>{onInvite ? t('owner.continue') : t('owner.keyDone')}</button>
      </div>
    </Sheet>
  );
}
