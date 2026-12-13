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
  return <Sheet open onClose={onClose} onBackdrop={onClose} closeLabel={zh ? '关闭玩法' : 'Close guide'}
    title={saved ? (zh ? '本机成品' : 'Saved on this device') : (zh ? '给头像过个冬' : 'A winter hat for your avatar')} className={styles.sheet}>
    {saved ? <LocalFinishes back={() => setSaved(false)} /> : <>
      {allowFusion && <BlendExamples />}
      <section>
        <h3>{zh ? '先挑顶顺眼的' : 'Try a hat'}</h3>
        <p>{zh ? '点一下或拖动帽子就能换款。选好照片，沿额头划一下定帽檐，点头像还能调整大小和角度。'
          : 'Tap a hat or drag it onto the portrait. Draw across your forehead to place the brim, then tap your photo to fine-tune the fit.'}</p>
      </section>
      <section>
        <h3>{zh ? '直接保存，想换几次都行' : 'Save as often as you like'}</h3>
        <p>{zh ? '试戴和直接保存都在本机完成。可以单独做张晒帽卡，平常用的头像不会带上标签或二维码。'
          : 'Try on and save on this device. Your avatar stays clean. Make a separate hat card for the tag and QR code.'}</p>
        {allowFusion && <>
          <p>{zh ? '想让毛线融进原图的画风？先调好大小和位置，再选「免费融合」。只有确认后，才会把戴帽预览图发给 OpenAI。'
            : 'Want matching light and texture? Adjust the hat first. Free AI blend sends a hatted preview to OpenAI only after confirmation.'}</p>
          {balance?.enabled && <strong>{zh ? '这个浏览器还可以免费融合 ' + balance.remaining + ' 次。' : 'Free blends left in this browser · ' + balance.remaining + '.'}
            {!!balance.bonus && !balance.earned && (zh ? '第一位朋友送来帽子，再得 ' + balance.bonus + ' 次。'
              : ' The first hat from a friend adds ' + balance.bonus + ' more.')}</strong>}
        </>}
        <button className={styles.history} type="button" onClick={() => setSaved(true)}>{zh ? '查看本机融合成品' : 'My saved blends'} ›</button>
      </section>
      <section>
        <h3>{zh ? '猜猜朋友会织什么？' : 'What will a friend knit?'}</h3>
        <p>{zh ? '给自己织一顶，或者发邀请让朋友来织。图片和文字都能出稀有款。收到的帽子会进展馆，喜欢哪顶就换上。'
          : 'Knit your own or invite friends to send new styles. Pictures and words can both turn up rare hats. Wear gifts again from your gallery.'}</p>
        <div className={styles.odds}>
          <div><b>{zh ? '图片' : 'Photo'}</b> {oddsLine('avatar')}</div>
          <div><b>{zh ? '文字' : 'Text'}</b> {oddsLine('word')}</div>
        </div>
        <small>{zh ? '同一浏览器用相同内容再织，稀有度不变。标着「试戴」的是展示款。' : 'Same input in the same browser keeps the same rarity. Demo tags are examples.'}</small>
      </section>
      <StudioLinks />
      <small className={styles.byline}>Created by Kyberagerie.</small>
    </>}
  </Sheet>;
}
