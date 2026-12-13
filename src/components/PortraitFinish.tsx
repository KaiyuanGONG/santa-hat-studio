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
    save: '保存头像', edit: '继续调整', compare: '看试戴图', see: '看融合图', free: '试戴图',
    postcard: '做张晒帽卡', saving: '制作中…', back: '回到头像', saveCard: '保存晒帽卡', alt: '晒帽卡',
    privacy: '卡上有头像、帽名和二维码，保存后由你决定发给谁。',
    invite: '让朋友给我织一顶', share: '邀请朋友送新款', original: '好友看到的是头像页，融合图只留在你这里。',
    newStyles: '朋友用一张图、几个字，就能送来新款，还有机会开到稀有帽。',
    fromCache: '这是上次保存的搭配，没用新次数。', local: '融合图只在本机暂存。',
    forget: '移除本机成品', close: '返回', reward: (n: number) => '朋友送来第一顶新帽，再得 ' + n + ' 次免费融合。',
    remaining: (n: number) => '融合还剩 ' + n + ' 次', blend: '融合图',
  },
  en: {
    save: 'Save avatar', edit: 'Keep editing', compare: 'See try-on', see: 'See blend', free: 'Try-on',
    postcard: 'Make a hat card', saving: 'Making…', back: 'Back to avatar', saveCard: 'Save hat card', alt: 'Hat card',
    privacy: 'Includes this portrait, hat name and QR code. You decide who sees it.',
    invite: 'Ask a friend for a hat', share: 'Invite friends to knit', original: 'Friends see your page. The blended image stays with you.',
    newStyles: 'Friends can knit from a picture or a few words. They might turn up a rare hat.',
    fromCache: 'Reopened on this device. No extra credit used.', local: 'Cached only on this device.',
    forget: 'Remove local copy', close: 'Back', reward: (n: number) => 'The first hat from a friend unlocks ' + n + ' more free ' + (n === 1 ? 'blend.' : 'blends.'),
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
  apply?: React.ReactNode; publishNote?: string; error?: string;
};

export default function PortraitFinish({ image, original, gift, balance, reused, ownerSlug, onEdit, onInvite, onForget, apply, publishNote, error }: Props) {
  const t = useT(), locale = useLocale(), copy = text[locale];
  const [preview, setPreview] = useState(false);
  const [postcard, setPostcard] = useState('');
  const [making, setMaking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);
  const show = preview && original ? original : image;
  const wechat = isWeChat();

  async function createCard() {
    if (making) return;
    setFailed(false); setMaking(true);
    try {
      const { makePortraitPostcard } = await import('@/lib/portraitPostcard');
      setPostcard(await makePortraitPostcard(show, gift, locale, t, ownerSlug));
    } catch { setFailed(true); }
    finally { setMaking(false); }
  }

  return <div className={styles.finish}>
    {!postcard && <KnitLabel gift={gift} details />}
    {/* eslint-disable-next-line @next/next/no-img-element -- private PNG or blob, long-press in embedded browsers */}
    <img className={styles.picture} data-postcard={!!postcard} src={postcard || show}
      alt={postcard ? copy.alt : original ? preview ? copy.free : copy.blend : copy.save} />
    {(wechat || (!postcard && !original)) && <strong>{t('save.longPress')}</strong>}
    {postcard ? <>
      <small>{copy.privacy}</small>
      <div className={styles.row}>
        {!wechat && <button type="button" className="btn small" onClick={() => downloadPng(postcard, 'winter-card.png')}>{copy.saveCard}</button>}
        <button type="button" className="btn small plain" onClick={() => setPostcard('')}>{copy.back}</button>
      </div>
    </> : <>
      {original && <div className={styles.comparison}>
        <button type="button" className={styles.link} aria-pressed={preview} onClick={() => setPreview(!preview)}>{preview ? copy.see : copy.compare}</button>
        {balance && <strong>{copy.remaining(balance.remaining)}</strong>}
      </div>}
      {publishNote && !original && <small>{publishNote}</small>}
      {(error || failed) && <div role="alert">{error || t('save.failed')}</div>}
      <div className={styles.row}>
        {original && !wechat && <button type="button" className="btn small" onClick={() => downloadPng(show)}>{copy.save}</button>}
        <button type="button" className={original && !wechat ? 'btn small plain' : 'btn small'} disabled={making} onClick={createCard}>
          {making ? copy.saving : copy.postcard}
        </button>
        {!original && apply}
      </div>
      {(onInvite || original) && <div className={styles.invitation}>
        {onInvite && <>
          <button type="button" className={styles.link} onClick={onInvite}>{ownerSlug ? copy.share : copy.invite} <span aria-hidden="true">›</span></button>
          <small><InviteHint balance={balance} /></small>
        </>}
        {original && <small>{reused ? copy.fromCache : onInvite ? copy.original : copy.local}</small>}
      </div>}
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
