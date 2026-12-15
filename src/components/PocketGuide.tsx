'use client';

import { useEffect, useState } from 'react';
import { useLocale } from './I18n';
import Sheet from './Sheet';
import StudioLinks from './StudioLinks';
import { oddsLine } from '@/lib/labels';
import { readBalance } from '@/lib/fuse';
import type { FusionStatus } from '@/shared/fusion';
import styles from './PocketGuide.module.css';
import BlendExamples from './BlendExamples';
import LocalFinishes from './LocalFinishes';

export default function PocketGuide({ onClose, allowFusion }: { onClose(): void; allowFusion: boolean }) {
  const zh = useLocale() === 'zh-CN';
  const [balance, setBalance] = useState<FusionStatus>();
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!allowFusion) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    readBalance(controller.signal).then(setBalance, () => undefined).finally(() => clearTimeout(timeout));
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [allowFusion]);

  const steps = zh ? [
    ['1', '挑顶帽子', '上传头像，点两边的帽子换款。想自己织？写几个字，或给一张灵感图。'],
    ['2', '调到刚刚好', '点头像进试戴间。拖动帽子，双指缩放、旋转，也可以沿额头划一下。'],
    ['3', '存下头像', allowFusion
      ? '喜欢就直接保存。也可以选 AI 融合，确认后才把裁好的头像、帽图和大致位置发给 OpenAI。'
      : '直接保存不加水印，随时都能换一顶再存。'],
  ] : [
    ['1', 'Pick a hat', 'Add your photo and tap a hat to try it on. Or knit your own from words or a picture.'],
    ['2', 'Adjust the fit', 'Tap the portrait. Drag, pinch or rotate the hat, or draw a line across the forehead.'],
    ['3', 'Save your avatar', allowFusion
      ? 'Save as is, or try AI blend. Only on confirmation will OpenAI receive the cropped portrait, hat and rough placement.'
      : 'Save a clean avatar with no watermark. Try as many hats as you like.'],
  ];

  return <Sheet open onClose={onClose} onBackdrop={onClose} closeLabel={zh ? '关闭玩法' : 'Close guide'}
    title={saved ? (zh ? '本机成品' : 'Saved blends') : (zh ? '给头像过个冬' : 'Winter Hat Studio')} className={styles.sheet}>
    {saved ? <LocalFinishes back={() => setSaved(false)} /> : <>
      {allowFusion && <BlendExamples />}
      <ol className={styles.steps}>
        {steps.map(([num, title, desc]) => (
          <li key={num}>
            <span className={styles.num} aria-hidden="true">{num}</span>
            <div><b>{title}</b><p>{desc}</p></div>
          </li>
        ))}
      </ol>
      <p className={styles.ask}>{zh ? '存好以后，问问朋友「用一个词形容我，你会织顶什么帽子？」' : 'Then ask a friend to describe you in one word and knit it into a hat.'}</p>
      {allowFusion && balance?.enabled && (
        <strong className={styles.quota}>
          {zh ? `当前浏览器还剩 ${balance.remaining} 次免费 AI 融合。` : `Free AI blends left in this browser: ${balance.remaining}.`}
          {!!balance.bonus && !balance.earned && (zh ? `收到朋友送的第一顶帽子，再加 ${balance.bonus} 次。`
            : ` First hat from a friend unlocks +${balance.bonus} more.`)}
        </strong>
      )}
      <div className={styles.odds}>
        <div><b>{zh ? '照片织帽' : 'Photo'}</b> {oddsLine('avatar')}</div>
        <div><b>{zh ? '写词织帽' : 'Word'}</b> {oddsLine('word')}</div>
      </div>
      {allowFusion && <div className={styles.footerRow}>
        <button className={styles.history} type="button" onClick={() => setSaved(true)}>
          {zh ? '查看本机融合成品' : 'My saved blends'} <span aria-hidden="true">›</span>
        </button>
        <small>{zh ? '同内容稀有度固定 · 头像本身不带水印二维码' : 'Clean avatar exports · Separate QR share cards'}</small>
      </div>}
      <StudioLinks />
      <small className={styles.byline}>Created by Kyberagerie.</small>
    </>}
  </Sheet>;
}
