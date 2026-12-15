'use client';

import Link from 'next/link';
import { useLocale, useT } from '@/components/I18n';
import { AvatarPicture, useAvatarPictures, type StageBox } from '@/components/SaveSheet';
import Sheet from '@/components/Sheet';
import type { Anchor, PortraitFit, PublicHat } from '@/shared/types';

export interface DoneSheetProps {
  open: boolean;
  /** The page owner's name. */
  name: string;
  /** The giver's note, if any. */
  message: string;
  avatarUrl: string;
  anchor: Anchor;
  /** The hats now worn, bottom first (the new one on top). */
  hats: PublicHat[];
  fit?: PortraitFit | null;
  stage?: StageBox;
  /** Closes the sheet (back to the page). */
  onAgain(): void;
  /** The operator only: 「再送一顶」 (everyone else gives one hat per page). */
  canGiveAgain: boolean;
  /** 「告诉 {name}」: hand the owner a line about the hat (the page copies or shares it). */
  onTell(): void;
  /** 「做一张分享卡」: the share sheet, with the hat just given (the opened card first when it is SR or better). */
  onShareCard(): void;
  /** Warm the share sheet's code up (pointer over or focus on its button). */
  onWarmShareCard?(): void;
  /** Where 「我也要一顶」 goes: the home screen, carrying this page as `?from=`. */
  mineHref: string;
  /** 「我也要一顶」 was tapped (counted; the navigation does not wait for it). */
  onMine?(): void;
}

/**
 * "Sent!": the owner's avatar wearing the new hat, as the same picture 「保存头像」 makes (a long press
 * saves it, to send to the owner), 「做一张分享卡」, 「告诉 {name}」, "I want one too", and for the operator "give
 * another". The card was already shown at the reveal (spec-2 §4).
 */
export default function DoneSheet({ open, name, message, avatarUrl, anchor, hats, fit = null, onAgain, canGiveAgain, onTell, onShareCard, onWarmShareCard, mineHref, onMine }: DoneSheetProps) {
  const t = useT(), zh = useLocale() === 'zh-CN';
  const { pictures, retry } = useAvatarPictures({ enabled: open, avatarUrl, anchor, hats: hats.slice(-1), fit, shape: 'square' });

  return (
    <Sheet open={open} onClose={onAgain} title={t('done.title', { name })} className="done" closeLabel={t('done.close')}>
      <p>{t('done.body', { name })}{message ? ' ' + t('done.yourMessage', { message }) : ''}</p>
      <AvatarPicture pictures={pictures} alt={t('save.alt', { name })} onRetry={retry} />
      {pictures.status === 'ready' && <p className="save-line">{t('done.saveHint', { name })}</p>}
      <div className="actions">
        <button type="button" className="btn small" onClick={onTell}>{t('done.tell', { name })}</button>
        <Link className="btn small plain" href={mineHref} onClick={onMine}>{t('done.mine')}</Link>
      </div>
      <button type="button" className="linkbtn" onClick={onShareCard} onPointerEnter={onWarmShareCard} onFocus={onWarmShareCard}>{zh ? '生成晒帽海报' : 'Make gift poster'}</button>
      {canGiveAgain && <button type="button" className="linkbtn" onClick={onAgain}>{t('done.again')}</button>}
    </Sheet>
  );
}
