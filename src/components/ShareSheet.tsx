'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/components/I18n';
import Sheet from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import { track } from '@/lib/api';
import { dataUrl } from '@/lib/dataUrl';
import { plainPageUrl } from '@/lib/ownership';
import { copyLink as copyToClipboard, linkText, sendLink } from '@/lib/share';
import { prepareShareCard, shareChoice, type CardTemplate, type ShareCardMaker } from '@/lib/shareCard';
import { isWeChat } from '@/lib/wechat';
import { PAGE_MAX_GIFTS } from '@/shared/limits';
import type { PublicHat, PublicPage } from '@/shared/types';
import styles from './ShareSheet.module.css';

/** The picker's thumbnails are the real card drawn at this scale (216×288), one after another once the big one is up. */
const THUMB_SCALE = 0.2;

/** One full-size card: a data URL for the <img> (WeChat's long press saves only those) and an object URL to download. */
type Card = { src: string; href: string; file: File | null } | 'failed';

/** Some browsers can share links but cannot share an image file. Ask about this exact PNG. */
function shareableFile(blob: Blob): File | null {
  if (!navigator.share || !navigator.canShare || typeof File !== 'function') return null;
  try {
    const file = new File([blob], 'santa-hat-card.png', { type: 'image/png' });
    return navigator.canShare({ files: [file] }) ? file : null;
  } catch { return null; }
}

export interface ShareSheetProps {
  page: PublicPage;
  /** The page URL: the QR code, 「复制链接」 and 「发给朋友」 all use plainPageUrl of it (no fragment, no query). */
  url: string;
  /** The title the system share sheet gets. */
  title: string;
  /** The owner (their own page) or a friend who just gave `hat`. */
  who: 'owner' | 'friend';
  /** The hat the friend gave (their `opened` card). */
  hat?: PublicHat | null;
  onClose(): void;
}

/**
 * 「做一张分享卡」: a tall poster with the hatted avatar, a line of text and a QR code to the page, in one of up to three
 * templates (spec-2 §6), shown in an <img> to long-press and save, with a download link, 「复制链接」 and the system
 * share. Only the chosen template is drawn at full size; the picker's thumbnails follow, one at a time, after it.
 * The page is read once, when the sheet opens. Nothing is created or kept after the sheet goes: a render still running
 * is abandoned, object URLs are revoked, data URLs dropped and the loaded pictures let go. One `card` count per
 * opening, once the first card is there.
 */
export default function ShareSheet({ page, url, title, who, hat, onClose }: ShareSheetProps) {
  const t = useT(), toast = useToast();
  const wechat = isWeChat();   // mounted in the browser only (the sheet is loaded on demand)
  const [input] = useState(() => ({ page, url: plainPageUrl(url), who, hat: hat ?? null }));
  const choice = useMemo(
    () => shareChoice(input.page, input.who === 'friend' && input.hat ? { who: 'friend', hat: input.hat } : { who: 'owner' }),
    [input],
  );
  const [selected, setSelected] = useState<CardTemplate>(choice.initial);
  const [attempt, setAttempt] = useState(0);
  const [maker, setMaker] = useState<ShareCardMaker | 'failed' | null>(null);
  const [cards, setCards] = useState<Partial<Record<CardTemplate, Card>>>({});
  const [thumbs, setThumbs] = useState<Partial<Record<CardTemplate, string>>>({});
  const [tick, setTick] = useState(0);
  const [manual, setManual] = useState<'invite' | 'link' | null>(null);
  const busy = useRef(false);
  /** The current load (one per attempt); a render from a load that has gone (retry, close) is thrown away. */
  const session = useRef({ live: false });
  const urls = useRef<string[]>([]);
  const counted = useRef(false);
  const slug = input.page.slug;

  // Load once per attempt; everything goes with the sheet.
  useEffect(() => {
    const ac = new AbortController(), mine = { live: true };
    session.current = mine;
    let made: ShareCardMaker | null = null;
    prepareShareCard({ page: input.page, url: input.url, hat: choice.hat, t, who: input.who }, ac.signal).then(
      m => { if (ac.signal.aborted) { m.release(); return; } made = m; setMaker(m); },
      () => { if (!ac.signal.aborted) setMaker('failed'); },
    );
    return () => {
      mine.live = false;
      ac.abort();
      made?.release();
      urls.current.forEach(u => URL.revokeObjectURL(u));
      urls.current = [];
      busy.current = false;
      setMaker(null); setCards({}); setThumbs({});
    };
  }, [input, choice, t, attempt]);

  // One render at a time: the chosen card first, then the thumbnails in order.
  useEffect(() => {
    if (!maker || maker === 'failed' || busy.current) return;
    const thumb = choice.templates.find(x => thumbs[x] === undefined);
    const job: { tpl: CardTemplate; full: boolean } | null = !cards[selected] ? { tpl: selected, full: true } : thumb ? { tpl: thumb, full: false } : null;
    if (!job) return;
    busy.current = true;
    const mine = session.current, live = () => mine.live;
    const run = async () => {
      try {
        const blob = await maker.png(job.tpl, job.full ? 1 : THUMB_SCALE);
        if (!live()) return;
        const src = await dataUrl(blob);
        if (!live()) return;
        if (!job.full) { setThumbs(m => ({ ...m, [job.tpl]: src })); return; }
        const href = URL.createObjectURL(blob);   // created only once nothing can abandon it
        urls.current.push(href);
        const file = shareableFile(blob);
        setCards(m => ({ ...m, [job.tpl]: { src, href, file } }));
      } catch {
        if (!live()) return;
        if (job.full) setCards(m => ({ ...m, [job.tpl]: 'failed' }));
        else setThumbs(m => ({ ...m, [job.tpl]: '' }));            // the stand-in stays
      } finally {
        if (live()) { busy.current = false; setTick(n => n + 1); }
      }
    };
    void run();
  }, [maker, choice, selected, cards, thumbs, tick]);

  const card = cards[selected];
  const ready = card && card !== 'failed' ? card : null;
  useEffect(() => {
    if (!ready || counted.current) return;
    counted.current = true;
    track('card', slug);
  }, [ready, slug]);

  function retry(): void {
    if (maker === 'failed') { setMaker(null); setAttempt(n => n + 1); return; }
    setCards(m => { const next = { ...m }; delete next[selected]; return next; });
  }
  // Only the owner of a page that can still receive gifts can ask for one in the first person.
  const invite = input.who === 'owner' && input.page.giftCount < PAGE_MAX_GIFTS ? t('meta.pageDescriptionEmpty') : undefined;
  function copied(text?: string): void {
    setManual(null);
    track('share', slug);
    toast(t(text ? 'shareCard.inviteCopied' : 'share.copied'));
  }
  async function copyLink(text?: string): Promise<void> {
    const ok = await copyToClipboard(input.url, text);
    if (!session.current.live) return;
    if (ok) { copied(text); return; }
    setManual(text ? 'invite' : 'link');
    toast(t('shareCard.copyFailed'));
  }
  /** 「发给朋友」: the system share sheet, else a copy; counted once it went out, not when cancelled; a failure says so. */
  async function send(): Promise<void> {
    const res = await sendLink(input.url, title, invite);
    if (!session.current.live || res === 'cancelled') return;
    if (res === 'failed') { setManual(invite ? 'invite' : 'link'); toast(t('shareCard.shareFailed')); return; }
    if (res === 'copied') copied(invite);
    else track('share', slug);
  }
  async function sendImage(file: File): Promise<void> {
    try {
      await navigator.share({ files: [file] });
      if (session.current.live) track('share', slug);
    } catch (e) {
      if (session.current.live && !(e instanceof DOMException && e.name === 'AbortError')) toast(t('shareCard.imageFailed'));
    }
  }
  const names: Record<CardTemplate, string> = { ask: t('shareCard.ask'), show: t('shareCard.show'), opened: t('shareCard.opened') };
  const failed = maker === 'failed' || card === 'failed';

  return (
    <Sheet open onClose={onClose} onBackdrop={onClose} title={t('shareCard.title')} className="sharecard" closeLabel={t('shareCard.close')}>
      {invite && <strong className={styles.prompt}>{invite}</strong>}
      <div className="actions share-invite">
        {invite && <button type="button" className="btn small" onClick={() => void copyLink(invite)}>{t('shareCard.copyInvite')}</button>}
        <div className={styles.options}>
          <button type="button" className={invite ? styles.secondary : 'btn small'} onClick={() => void copyLink()}>{t(invite ? 'shareCard.copyLink' : 'shareCard.copyPage')}</button>
          {typeof navigator.share === 'function' && <button type="button" className={invite ? styles.secondary : 'btn small plain'} onClick={() => void send()}>{t('share.send')}</button>}
        </div>
      </div>
      {manual && (
        <div className="row share-link">
          {manual === 'invite'
            ? <textarea readOnly rows={3} className={styles.manual} value={linkText(input.url, invite)} aria-label={t('shareCard.copyInvite')} onFocus={e => e.currentTarget.select()} />
            : <input readOnly value={input.url} aria-label={t('share.link')} onFocus={e => e.currentTarget.select()} />}
        </div>
      )}
      {choice.templates.length > 1 && (
        <div className="tpl-row" role="group" aria-label={t('shareCard.pick')}>
          {choice.templates.map(x => (
            <button key={x} type="button" aria-pressed={x === selected} className="tpl" onClick={() => setSelected(x)}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a small data: URL drawn in the browser */}
              {thumbs[x] ? <img className="tpl-pic" src={thumbs[x]} alt="" /> : <span className="tpl-pic stand-in" aria-hidden="true" />}
              <span>{names[x]}</span>
            </button>
          ))}
        </div>
      )}
      {failed ? (
        <div className="share-card wait" role="alert">
          <p>{t('save.failed')}</p>
          <button type="button" className="btn small plain" onClick={retry}>{t('save.retry')}</button>
        </div>
      ) : ready ? (
        // eslint-disable-next-line @next/next/no-img-element -- a data: URL the visitor long-presses to save; next/image would replace it
        <img className="share-card" src={ready.src} alt={t('shareCard.alt', { name: input.page.name })} />
      ) : (
        <div className="share-card wait" role="status">{t('save.knitting')}</div>
      )}
      {/* WeChat's webview does not download blob: links: there the long-press line is the way, and says so first. */}
      {ready && <p className={'save-line' + (wechat ? ' lead' : '')}>{t(invite ? 'shareCard.longPress' : 'shareCard.longPressFull')}</p>}
      {ready && (!wechat || ready.file) && (
        <div className="actions">
          {!wechat && <a className="btn small plain" href={ready.href} download="santa-hat-card.png">{t('shareCard.save')}</a>}
          {ready.file && <button type="button" className="btn small plain" onClick={() => { if (ready.file) void sendImage(ready.file); }}>{t('shareCard.sendImage')}</button>}
        </div>
      )}
    </Sheet>
  );
}
