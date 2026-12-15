'use client';

import { useState } from 'react';
import { useLocale, useT } from './I18n';
import AvatarPicker, { type PickedAvatar } from './AvatarPicker';
import Sheet from './Sheet';
import { copyLink } from '@/lib/share';
import styles from './ShareStart.module.css';

interface Props {
  mine: string | null;
  hasPhoto: boolean;
  onCreate(value?: PickedAvatar): void;
  onError(code: string): void;
  onClose(): void;
}

/** Start with a public invitation, or just pass along the studio. Never copy a private page URL here. */
export default function ShareStart({ mine, hasPhoto, onCreate, onError, onClose }: Props) {
  const t = useT(), en = useLocale() === 'en';
  const [copied, setCopied] = useState<boolean | undefined>();
  const studio = window.location.origin + '/';
  return <Sheet open className={styles.sheet} title={t('home.invite')}
    closeLabel={t('shareCard.close')} onClose={onClose} onBackdrop={onClose}>
    <div className={styles.invitation}>
      <strong>{t('meta.pageDescriptionEmpty')}</strong>
      {mine ? <>
        <p>{en ? 'Invite friends to your existing page. This try-on stays private.' : '邀请朋友来你的主页送帽子。这次试戴不会自动公开。'}</p>
        <a className="btn small" href={'/p/' + mine + '#invite'} target="_blank" rel="noopener noreferrer">
          {en ? 'Share my page' : '分享我的主页'}
        </a>
        {hasPhoto && <button type="button" className={styles.link} onClick={() => onCreate()}>
          {en ? 'Create a new page with this photo' : '用这张头像新建主页'}
        </button>}
      </> : <>
        <p>{en ? 'Pick a photo and a nickname to make a page where friends can send you hats.' : '选张自己的头像，填个昵称，就能邀请朋友来送帽子。'}</p>
        <AvatarPicker value={null} onPick={onCreate} onError={onError} />
      </>}
    </div>
    <div className={styles.site}>
      <span>{en ? 'Let friends try it too' : '想让朋友也做个头像？'}</span>
      <button type="button" className={styles.link} aria-live="polite" onClick={async () => setCopied(await copyLink(studio))}>
        {copied ? (en ? 'Link copied' : '已复制网站链接') : (en ? 'Copy site link' : '复制网站链接')}
      </button>
    </div>
    {copied === false && <input readOnly value={studio} aria-label={en ? 'Site link' : '网站链接'} onFocus={e => e.currentTarget.select()} />}
  </Sheet>;
}
