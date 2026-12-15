'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useLocale, useT } from './I18n';
import Sheet from './Sheet';
import TileArt from './TileArt';
import { ApiError } from '@/lib/api';
import { makeHat, personalHats, prepareJob, waitForJob, type HatSourceInput } from '@/lib/knitApi';
import { subscribeStore } from '@/lib/browserStore';
import { downscaleImage, takePhoto } from '@/lib/image';
import { rememberJob, pendingJob, pendingUntil } from '@/lib/pendingJob';
import { hatTitle } from '@/lib/labels';
import { starterImage } from '@/shared/display';
import { knitIdea } from '@/shared/hats/ideas';
import { sampleArt, samples } from '@/shared/hats/samples';
import { SHAPES, type CustomDesign } from '@/shared/hats/custom';
import { WORD_MAX } from '@/shared/limits';
import type { MessageKey } from '@/shared/messages';
import { limitGraphemes, normalizeWord } from '@/shared/text';
import type { PublicHat, Starter } from '@/shared/types';
import picker from './PhotoPicker.module.css';
import styles from './PersonalSheet.module.css';

const copy = {
  'zh-CN': {
    close: '关闭定制', theme: '写几个字', inspiration: '用一张图', word: '写个词，或挑一顶喜欢的',
    ideas: ['橘猫开会', '草莓牛奶', '今天不上班'], photo: '选张灵感图', change: '换张图', same: '用我的头像',
    style: '选帽型', auto: '自动搭配', pointy: '圣诞', beanie: '毛球', fisherman: '短帽', beret: '贝雷', earflap: '护耳',
    action: '织好试戴', waiting: '现织中…', resume: '查看刚才那顶', previous: '最近织过（重戴不扣次数）', again: '放弃等待',
    left: (n: number) => `24 小时内还可试织 ${n} 次`,
    none: '今天 3 次织满啦，先挑现成款或重戴下面织好的吧。',
    note: '确认试织才交给 AI 处理。发布前仅自己可见。',
    sample: '按上面的样款织，也可以换个帽型。', remake: '换了帽型，AI 会用同一主题重新设计图案。', colors: '颜色和花纹跟着你的文字或图片走',
    retry: '这顶还在收尾，稍后再看即可，不用重织。', empty: '没找到刚才的记录，去下面最近织过的篮子里翻翻看。',
    offline: '暂时没加载出最近织的帽子。', load: '重试', busy: '可以先关掉去逛逛，织好回来还在。', history: '试戴',
  },
  en: {
    close: 'Close knit studio', theme: 'From words', inspiration: 'From a photo', word: 'What should we knit in?',
    ideas: ['Cat nap', 'Berries', 'Off duty'], photo: 'Pick a photo', change: 'Change', same: 'Use my avatar',
    style: 'Choose a shape', auto: 'Auto pick', pointy: 'Santa', beanie: 'Pom', fisherman: 'Cuff', beret: 'Beret', earflap: 'Flaps',
    action: 'Knit & try on', waiting: 'Knitting…', resume: 'Check my hat', previous: 'Recent knits (free to rewear)', again: 'Stop waiting',
    left: (n: number) => `${n} ${n === 1 ? 'knit' : 'knits'} left today`,
    none: 'All knitted out for today — try a preset or rewear your recent hats below.',
    note: 'Tapping Knit sends your idea to AI. Only you can see the hat until you wear it on your page.',
    sample: 'Get the design above or try another shape.', remake: 'AI will adapt the design to this shape.', colors: 'Your words or photo inspire the colors and pattern.',
    retry: 'Still finishing up — check back shortly without spending another try.', empty: 'Receipt expired — check your recent knits below.',
    offline: "Couldn't load your recent knits.", load: 'Retry', busy: 'Feel free to close this and check back shortly.', history: 'Try',
  },
};

const patterns = ['wCats', 'wBerries', 'wRest'] as const;
const silhouettes = ['classic', 'night', 'oat', 'berry', 'flap'] as const satisfies readonly Starter[];
const receiptKey = '_personal';
type Picture = { blob: Blob; url: string };
type Props = { avatar?: Picture; onClose(): void; onTry(hat: PublicHat): void };

export default function PersonalSheet({ avatar, onTry, onClose }: Props) {
  const t = useT(), words = copy[useLocale()];
  const [mode, setMode] = useState<'word' | 'avatar'>('word');
  const [word, setWord] = useState('');
  const [photo, setPhoto] = useState<Picture>();
  const [design, setDesign] = useState<CustomDesign>({});
  const [history, setHistory] = useState<Awaited<ReturnType<typeof personalHats>> | null>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState<'reading' | 'making' | null>(null);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const receipt = useSyncExternalStore(subscribeStore, () => pendingJob(receiptKey), () => null);
  const text = normalizeWord(word);
  const idea = useMemo(() => mode === 'word' ? knitIdea(text) : undefined, [text, mode]);
  const sample = idea && sampleArt(idea.id);
  const selected = design.shape ?? idea?.shape;
  useEffect(() => {
    let ignore = false;
    personalHats().then(data => { if (!ignore) setHistory(data); }, () => { if (!ignore) setHistory(null); });
    return () => { ignore = true; };
  }, [attempt]);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => () => { if (photo && photo.url !== avatar?.url) URL.revokeObjectURL(photo.url); }, [photo, avatar?.url]);

  async function pick(input: HTMLInputElement) {
    const file = takePhoto(input);
    if (!file || active.current) return;
    const work = new AbortController();
    active.current = work;
    setError(''); setBusy('reading');
    try {
      const blob = await downscaleImage(file);
      if (!work.signal.aborted) setPhoto({ blob, url: URL.createObjectURL(blob) });
    } catch { if (!work.signal.aborted) setError(t('error.bad_image')); }
    finally { active.current = null; setBusy(null); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (active.current) return;
    const source: HatSourceInput | null = mode === 'word'
      ? text ? { type: 'word', word: text } : null
      : photo ? { type: 'avatar', file: photo.blob } : null;
    if (!receipt && (!source || history?.triesLeft === 0)) return;
    const work = new AbortController();
    active.current = work;
    setBusy('making'); setError('');
    try {
      const id = receipt ?? await prepareJob();
      if (work.signal.aborted) return;
      if (!receipt && source) {
        rememberJob(receiptKey, id);
        try {
          const start = await makeHat('', source, undefined, id, design);
          if (!start.jobId) {
            rememberJob(receiptKey, null);
            if (!work.signal.aborted) onTry(start.hat);
            return;
          }
        } catch (e) {
          // A lost response may have created a job. Poll the signed receipt, never post again.
          if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
            rememberJob(receiptKey, null);
            throw e;
          }
        }
      }
      if (work.signal.aborted) return;
      const end = await waitForJob(id, { signal: work.signal, pendingUntil: pendingUntil(receiptKey) });
      if (work.signal.aborted) return;
      if (end.settled || end.gone) rememberJob(receiptKey, null);
      if (end.settled) onTry(end.hat);
      else setError(end.gone ? words.empty : words.retry);
    } catch (e) {
      if (!work.signal.aborted) setError(e instanceof ApiError && e.code === 'tries_exhausted' ? words.none
        : t(('error.' + (e instanceof ApiError ? e.code : 'internal')) as MessageKey) ?? t('error.internal'));
    } finally {
      active.current = null;
      if (!work.signal.aborted) { setBusy(null); setAttempt(n => n + 1); }
    }
  }

  const exhausted = history?.triesLeft === 0;
  return <Sheet open title={t('knit.mine')} closeLabel={words.close} className={styles.sheet} onClose={onClose} onBackdrop={onClose}>
    <form className={styles.form} onSubmit={submit}>
      {!receipt && !exhausted && <fieldset className={styles.design} disabled={!!busy}>
        <div className={styles.tabs}>
          <button type="button" aria-pressed={mode === 'word'} onClick={() => { setError(''); setMode('word'); }}>{words.theme}</button>
          <button type="button" aria-pressed={mode === 'avatar'} onClick={() => { setError(''); setMode('avatar'); }}>{words.inspiration}</button>
        </div>
        {mode === 'word' ? <>
          <input autoComplete="off" className={styles.word} aria-label={words.word} placeholder={words.word} value={word}
            onChange={e => setWord((e.nativeEvent as InputEvent).isComposing ? e.target.value : limitGraphemes(e.target.value, WORD_MAX))}
            onCompositionEnd={e => setWord(limitGraphemes(e.currentTarget.value, WORD_MAX))} />
          <div className={styles.ideas}>
            {patterns.map((id, i) => <button type="button" key={id} aria-label={words.ideas[i]} aria-pressed={idea?.id === id}
              onClick={() => { setWord(words.ideas[i]!); setDesign({}); setError(''); }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- same local cutout used for the finished design */}
              <img src={'/knits/' + samples[id] + '.webp'} alt="" />
              <span>{words.ideas[i]}</span>
            </button>)}
          </div>
        </> : <div className={styles.photo}>
          <label className={picker.picker} aria-busy={busy === 'reading'}>
            <input type="file" accept="image/*" aria-label={photo ? words.change : words.photo} onChange={e => void pick(e.currentTarget)} />
            {/* eslint-disable-next-line @next/next/no-img-element -- ephemeral input thumbnail */}
            {photo && <img alt="" src={photo.url} />}{photo ? words.change : words.photo}
          </label>
          {avatar && <button type="button" onClick={() => setPhoto(avatar)}>{words.same}</button>}
        </div>}
        <div className={styles.heading}>
          <b>{words.style}</b>
          <button type="button" aria-pressed={!design.shape} onClick={() => setDesign({})}>{words.auto}</button>
        </div>
        <div className={styles.options} role="group" aria-label={words.style}>
          {SHAPES.map((key, i) => <button type="button" key={key} aria-pressed={key === selected}
            onClick={() => setDesign({ shape: key })}>
            {/* eslint-disable-next-line @next/next/no-img-element -- cached rack photos, one per silhouette */}
            <img src={sample && key === idea.shape ? '/knits/' + sample + '.webp' : starterImage(silhouettes[i]!).url} alt="" />
            {words[key]}</button>)}
        </div>
        <small aria-live="polite">{sample ? (selected === idea.shape ? words.sample : words.remake) : words.colors}</small>
      </fieldset>}
      {busy === 'making' && <p role="status">{words.busy}</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {exhausted && !receipt ? <p>{words.none}</p> : <>
        <button className="btn small" type="submit" disabled={!!busy || (!receipt && !(mode === 'word' ? text : photo))} aria-busy={busy === 'making'}>
          {busy === 'making' ? words.waiting : receipt ? words.resume : words.action}
        </button>
        {receipt ? !busy && <button type="button" className={styles.link} onClick={() => {
          rememberJob(receiptKey, null); setError(''); setAttempt(n => n + 1);
        }}>{words.again}</button> : <small>{words.note}</small>}
      </>}
      {history && !receipt && !exhausted && <strong>{words.left(history.triesLeft)}</strong>}
    </form>
    {history === null && <p>{words.offline} <button type="button" className={styles.link} onClick={() => setAttempt(n => n + 1)}>{words.load}</button></p>}
    {!!history?.hats.length && <div className={styles.basket}>
      <strong>{words.previous}</strong>
      <div>{history.hats.map(hat => <button type="button" disabled={!!busy} key={hat.id}
        aria-label={words.history + ' ' + hatTitle(hat, t) + ' · ' + (hat.status === 'ready' ? hat.rarity : t('card.basic'))} onClick={() => onTry(hat)}>
        <TileArt hat={hat} /><span data-tier={hat.rarity}>{hat.status === 'ready' ? hat.rarity : t('card.basic')}</span>
      </button>)}</div>
    </div>}
  </Sheet>;
}
