'use client';

import { useState, type ChangeEvent, type CompositionEvent, type FormEvent } from 'react';
import { useT } from '@/components/I18n';
import Sheet from '@/components/Sheet';
import { MESSAGE_MAX, NAME_MAX } from '@/shared/limits';
import { cleanText, limitGraphemes } from '@/shared/text';

const NAME_KEY = 'giver:name';

function storedName(): string {
  try { return limitGraphemes(localStorage.getItem(NAME_KEY) ?? '', NAME_MAX); } catch { return ''; }
}

export interface SignSheetProps {
  open: boolean;
  name: string;
  /** The server's hat is known: 「送出」 can work. Until then it stays busy. */
  canSend: boolean;
  /** A send is in flight. */
  sending: boolean;
  /** An empty name is sent as '': whoever views the card sees the default name in their own language. */
  onSend(giverName: string, message: string): void;
  /** Not sending after all: the hat comes off the head. */
  onDismiss(): void;
}

/** "Got it! Sign it": the giver's name (remembered on this device), an optional note, 「送出」; or "not now" with a one-line confirm. */
export default function SignSheet({ open, name: recipient, canSend, sending, onSend, onDismiss }: SignSheetProps) {
  const t = useT();
  const [name, setName] = useState(storedName);
  const [message, setMessage] = useState('');
  const [confirming, setConfirming] = useState(false);
  const busy = sending || !canSend;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const typed = cleanText(name, NAME_MAX);
    try {
      if (typed) localStorage.setItem(NAME_KEY, typed);
      else localStorage.removeItem(NAME_KEY);
    } catch { /* storage unavailable */ }
    onSend(typed, cleanText(message, MESSAGE_MAX));
  }
  /** "Not now?" — never while the gift is being sent: a send in flight always finishes as a gift. */
  const askDismiss = () => { if (!sending) setConfirming(true); };
  const field = (value: string, set: (v: string) => void, max: number) => ({
    value,
    onChange: (e: ChangeEvent<HTMLInputElement>) => set((e.nativeEvent as InputEvent).isComposing ? e.target.value : limitGraphemes(e.target.value, max)),
    onCompositionEnd: (e: CompositionEvent<HTMLInputElement>) => set(limitGraphemes(e.currentTarget.value, max)),
  });

  return (
    <Sheet open={open} onClose={askDismiss} onBackdrop={askDismiss} title={t('sign.title')} className="sign">
      <form className="sign-form" onSubmit={submit}>
        <label className="field">
          {t('sign.name')}
          <input {...field(name, setName, NAME_MAX)} placeholder={t('sign.nameDefault')} autoComplete="nickname" enterKeyHint="next" />
        </label>
        <label className="field">
          {t('sign.message')}
          <input {...field(message, setMessage, MESSAGE_MAX)} placeholder={t('sign.messagePlaceholder')} autoComplete="off" enterKeyHint="send" />
        </label>
        <p className="sign-public">{t('sign.public')}</p>
        {!canSend && <p className="sign-wait" role="status">{t('sign.waiting')}</p>}
        <div className="actions">
          <button type="submit" className="btn small" disabled={busy} aria-busy={busy}>{t('sign.send', { name: recipient })}</button>
        </div>
      </form>
      {confirming ? (
        <div className="sign-confirm" role="group" aria-label={t('sign.cancel')}>
          <p>{t('sign.cancelConfirm')}</p>
          <div className="actions">
            <button type="button" className="btn small plain" onClick={() => setConfirming(false)}>{t('sign.cancelNo')}</button>
            <button type="button" className="btn small plain" disabled={sending} onClick={() => { if (sending) return; setConfirming(false); onDismiss(); }}>{t('sign.cancelYes')}</button>
          </div>
        </div>
      ) : (
        <button type="button" className="linkbtn" onClick={askDismiss} disabled={sending}>{t('sign.cancel')}</button>
      )}
    </Sheet>
  );
}
