'use client';

import StudioLinks from './StudioLinks';
import { useState } from 'react';
import { useLocale, useT } from './I18n';
import { hatCardCopy } from '@/lib/hatCardCopy';
import { hatTitle, oddsText } from '@/lib/labels';
import { isWeChat } from '@/lib/wechat';
import { isStarter, sampleTier } from '@/shared/display';
import type { PublicGift } from '@/shared/types';
import type { FusionStatus } from '@/shared/fusion';
import styles from './PortraitFinish.module.css';

export function downloadPng(src: string, name = 'santa-hat.png') {
  if (isWeChat()) return;
  const link = document.createElement('a');
  link.href = src;
  link.download = name;
  document.body.append(link); link.click(); link.remove();
}

export function KnitLabel({ gift, details = false }: { gift: PublicGift; details?: boolean }) {
  const t = useT(), locale = useLocale();
  const starter = isStarter(gift), tier = sampleTier(gift);
  const title = hatTitle(gift.hat, t);
  const p = hatCardCopy(gift.hat, null, locale, t);
  const rarity = tier ?? gift.hat.rarity;
  const odds = gift.hat.status === 'ready' && !starter && gift.hat.source !== 'preset' ? oddsText(gift.hat.source, rarity) : '';
  return <div className={styles.label} data-knit-label="">
    <div className={styles.line}>
      {gift.hat.status === 'ready' && (!starter || tier) && <span className={styles.tier} data-tier={rarity}>{tier ? t('rail.sample', { tier }) : rarity}</span>}
      <strong>{title}</strong>
      {odds && <span className={styles.odds}>{locale === 'zh-CN' ? '概率 ' : 'Odds '}{odds}</span>}
    </div>
    {details && <div className={styles.perk}><b>{p.badge}</b> {p.line}</div>}
  </div>;
}

const text = {
  'zh-CN': {
    save: '保存头像', edit: '继续调整', compare: '对比试戴图', see: '看融合图', free: '试戴图',
    postcard: '做张晒帽卡', saving: '生成中…', back: '回到头像', saveCard: '保存晒帽卡', alt: '晒帽卡',
    downloaded: '已开始下载，也可以长按图片保存', saveBlend: '保存融合图', saveTry: '保存试戴图',
    privacy: '扫码可以做自己的头像', pageCode: '扫码可以给你织帽子',
    original: '融合图只留在本机，朋友看到的是试戴图。',
    newStyles: '朋友也可以用照片织帽子。',
    fromCache: '已从本机找回上次的融合图，不扣次数。', local: '融合图仅在本机暂存，喜欢的记得存相册。',
    forget: '移除本机成品', close: '返回', reward: (n: number) => '收到朋友送的第一顶帽子，免费融合再加 ' + n + ' 次。',
    remaining: (n: number) => 'AI 融合还剩 ' + n + ' 次', blend: '融合图',
  },
  en: {
    save: 'Save avatar', edit: 'Keep editing', compare: 'See try-on', see: 'See AI blend', free: 'Try-on',
    postcard: 'Make share card', saving: 'Rendering…', back: 'Back to avatar', saveCard: 'Download card', alt: 'Hat card',
    downloaded: 'Download started. You can also press and hold to save.', saveBlend: 'Save blend', saveTry: 'Save try-on',
    privacy: 'Scan to make your own avatar.', pageCode: 'Scan to knit a hat for my page.',
    original: 'Friends see the try-on. Your AI blend stays on this device.',
    newStyles: 'Friends can also knit from photos.',
    fromCache: 'Reopened from device cache — 0 credits used.', local: 'Cached on this device only — save to Photos to keep.',
    forget: 'Remove local copy', close: 'Back', reward: (n: number) => 'Your first hat from a friend unlocks +' + n + ' free AI ' + (n === 1 ? 'blend.' : 'blends.'),
    remaining: (n: number) => n + (n === 1 ? ' blend left' : ' blends left'), blend: 'AI blend',
  },
};

export function InviteHint({ balance }: { balance?: FusionStatus | null }) {
  const copy = text[useLocale()];
  return <span>{balance?.bonus && !balance.earned ? copy.reward(balance.bonus) : copy.newStyles}</span>;
}

type Props = {
  image: string; gift: PublicGift; original?: string; reused?: boolean; balance?: FusionStatus | null;
  ownerSlug?: string; onEdit(): void; onInvite?(): void; onForget?(): void;
  onPostcardChange?(open: boolean): void;
  apply?: React.ReactNode; publishNote?: string; error?: string;
};

export default function PortraitFinish({ image, original, gift, balance, reused, ownerSlug, onEdit, onInvite, onForget, onPostcardChange, apply, publishNote, error }: Props) {
  const t = useT(), locale = useLocale(), copy = text[locale];
  const [preview, setPreview] = useState(false);
  const [postcard, setPostcard] = useState('');
  const [making, setMaking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);
  const show = preview && original ? original : image;
  const wechat = isWeChat();
  const destination = onInvite ? ownerSlug : undefined;
  const [downloaded, setDownloaded] = useState(!wechat && !original ? image : '');
  function save(src: string, name?: string) {
    downloadPng(src, name);
    setDownloaded(src);
  }

  function updatePostcard(next: string) {
    setPostcard(next);
    onPostcardChange?.(!!next);
  }

  async function createCard() {
    if (making) return;
    setFailed(false); setMaking(true);
    try {
      const { makePortraitPostcard } = await import('@/lib/portraitPostcard');
      updatePostcard(await makePortraitPostcard(show, gift, locale, t, destination));
    } catch { setFailed(true); }
    finally { setMaking(false); }
  }

  return <div className={styles.finish} data-finish="">
    {!postcard && <KnitLabel gift={gift} details />}
    {/* eslint-disable-next-line @next/next/no-img-element -- private PNG or blob, long-press in embedded browsers */}
    <img className={styles.picture} data-postcard={!!postcard} src={postcard || show}
      alt={postcard ? copy.alt : original ? preview ? copy.free : copy.blend : copy.save} />
    {wechat ? <strong>{t('save.longPress')}</strong> : (downloaded === (postcard || show) && <small role="status">{copy.downloaded}</small>)}
    {postcard ? <>
      <small>{destination ? copy.pageCode : copy.privacy}</small>
      <div className={styles.row}>
        {!wechat && <button type="button" className="btn small" onClick={() => save(postcard, 'winter-card.png')}>{copy.saveCard}</button>}
        <button type="button" className="btn small plain" onClick={() => updatePostcard('')}>{copy.back}</button>
      </div>
    </> : <>
      {original && <div className={styles.comparison}>
        <button type="button" className={styles.link} aria-pressed={preview} onClick={() => setPreview(!preview)}>{preview ? copy.see : copy.compare}</button>
        {balance && <strong>{copy.remaining(balance.remaining)}</strong>}
      </div>}
      {publishNote && (!original || ownerSlug) && <small>{publishNote}</small>}
      {(error || failed) && <div role="alert">{error || t('save.failed')}</div>}
      <div className={styles.row}>
        {original && !wechat && <button type="button" className="btn small" onClick={() => save(show)}>{preview ? copy.saveTry : copy.saveBlend}</button>}
        <button type="button" className={original && !wechat ? 'btn small plain' : 'btn small'} disabled={making} onClick={createCard}>
          {making ? copy.saving : copy.postcard}
        </button>
        {(!original || ownerSlug) && apply}
      </div>
      {original && <small>{reused ? copy.fromCache : onInvite ? copy.original : copy.local}</small>}
    </>}
    {onInvite && <div className={styles.invitation}>
      <button type="button" className={styles.inviteBtn} onClick={onInvite} aria-label={t('page.share')}>
        <svg width="35" height="35" viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
          <path fill="#fffdf3" d="M3 13 20 3l17 10v21H3z" />
          <path fill="#ffefcb" d="m3 13 17 12 17-12v21H3z" />
          <path d="m3 34 14-11m6 0 14 11" />
          <path fill="#c93447" stroke="none" d="M20 20c-4-3-7-5-7-8 0-4 5-5 7-2 2-3 7-2 7 2 0 3-3 5-7 8Z" />
        </svg>
        <span><strong>{t('page.share')}</strong>
          <small>{ownerSlug ? (locale === 'zh-CN' ? '邀请朋友来我的主页送帽子' : 'Invite friends to send hats to my page') : t('meta.pageDescriptionEmpty')} <b aria-hidden="true">›</b></small>
        </span>
      </button>
      {!!balance?.bonus && !balance.earned && <small>{copy.reward(balance.bonus)}</small>}
    </div>}
    {!postcard && <>
      <div className={styles.comparison}>
        <button type="button" className={styles.link} onClick={onEdit}>{copy.edit}</button>
        {onForget && <button type="button" className={styles.link} onClick={() => deleting ? onForget() : setDeleting(true)}>
          {deleting ? (locale === 'zh-CN' ? '确认移除这张？' : 'Confirm removal?') : copy.forget}
        </button>}
      </div>
      <StudioLinks />
    </>}
  </div>;
}
