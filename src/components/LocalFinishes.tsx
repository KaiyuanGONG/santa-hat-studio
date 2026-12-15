'use client';

import { useEffect, useState } from 'react';
import { forgetFusion, savedFinishes, type LocalFinish } from '@/lib/fusionCache';
import { dataUrl } from '@/lib/dataUrl';
import { isWeChat } from '@/lib/wechat';
import { useLocale } from './I18n';
import styles from './LocalFinishes.module.css';

type Finish = LocalFinish & { url: string };

export default function LocalFinishes({ back }: { back(): void }) {
  const zh = useLocale() === 'zh-CN';
  const [results, setResults] = useState<Finish[]>();
  const [chosen, setChosen] = useState(0);
  const [removing, setRemoving] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = results?.[chosen];
  const [inline, setInline] = useState<{ key: string; url: string }>();
  useEffect(() => {
    if (!current || !isWeChat()) return;
    let alive = true;
    dataUrl(current.image).then(url => {
      if (alive) setInline({ key: current.key, url });
    }, () => undefined);
    return () => { alive = false; };
  }, [current]);
  useEffect(() => {
    let list: Finish[] = [], active = true;
    savedFinishes().then(items => {
      if (!active) return;
      list = items.map(item => ({ ...item, url: URL.createObjectURL(item.image) }));
      setResults(list);
    }, () => { if (active) setResults([]); });
    return () => { active = false; list.forEach(item => URL.revokeObjectURL(item.url)); };
  }, []);
  async function remove() {
    if (!current) return;
    if (!removing) { setRemoving(true); return; }
    await forgetFusion(current.key);
    const fresh = await savedFinishes();
    if (fresh.some(item => item.key === current.key)) { setFailed(true); return; }
    setChosen(0); setRemoving(false); setFailed(false);
    setResults(items => items?.filter(item => item !== current));
  }
  return <div className={styles.album}>
    <p>{zh ? '本机最多暂存最近 7 天的 6 张融合图。喜欢的请长按或下载存进相册，清缓存会丢失。'
      : 'Up to 6 blends from the past 7 days are cached in this browser. Save favorites to Photos — clearing browser data erases them.'}</p>
    {current ? <>
      {/* eslint-disable-next-line @next/next/no-img-element -- private, local, long-pressable photo */}
      <img src={inline?.key === current.key ? inline.url : current.url} alt={zh ? '本机融合图' : 'Saved blend'} className={styles.photo} />
      {results && results.length > 1 && <div className={styles.strip}>
        {results.map((item, i) => <button key={item.key} aria-pressed={i === chosen} type="button" aria-label={(zh ? '成品 ' : 'Blend ') + (i + 1)}
          onClick={() => { setChosen(i); setRemoving(false); setFailed(false); }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- local blob */}
          <img alt="" src={item.url} width={46} height={46} />
        </button>)}
      </div>}
      {!isWeChat() && <a className="btn small" href={current.url} download="winter.png">{zh ? '保存头像' : 'Save avatar'}</a>}
      {failed && <p role="alert">{zh ? '未能移除本机成品，请重试。' : 'Could not remove. Please try again.'}</p>}
      <button type="button" className={styles.link} onClick={remove}>
        {removing ? (zh ? '确认移除这张？' : 'Confirm removal?') : (zh ? '移除本机成品' : 'Remove local copy')}
      </button>
    </> : results ? <strong>{zh ? '这里还没有融合成品。' : 'No blends saved yet.'}</strong> : <strong>…</strong>}
    <button className={styles.link} type="button" onClick={back}>{zh ? '返回' : 'Back'}</button>
  </div>;
}
