'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import AvatarPicker, { type PickedAvatar } from '@/components/AvatarPicker';
import LoadingLine from '@/components/LoadingLine';
import LanguageSwitch from '@/components/LanguageSwitch';
import { useLocale, useT } from '@/components/I18n';
import SweaterStage from '@/components/SweaterStage';
import { useToast } from '@/components/Toast';
import { useSideways } from '@/components/useSideways';
import { ApiError, createPage, saveDisplay } from '@/lib/api';
import { persisted, writeTab } from '@/lib/browserStore';
import styles from './HomeScreen.module.css';
import { createdKey, latestOwnedSlug, manageLink, refFromSearch } from '@/lib/ownership';
import { labelBox } from '@/lib/stageLayout';
import { hatTitle } from '@/lib/labels';
import { recommendHat } from '@/lib/recommend';
import { isStarter, personalGift, starterGift, starterImage } from '@/shared/display';
import { defaultFit } from '@/shared/portrait';
import { NAME_MAX } from '@/shared/limits';
import { t as translate, type MessageKey } from '@/shared/messages';
import { derive, paletteFromPixels } from '@/shared/palette';
import { cleanText, limitGraphemes } from '@/shared/text';
import { examples, exampleFit, localFit, cutFor, transferFit, UNANALYSED, type Example } from '@/lib/demoAvatar';
import type { PublicHat, Starter, PortraitFit } from '@/shared/types';
import type { Stage, StageHat } from '@/sweater/stage';

const KNIT_DEBOUNCE_MS = 600;
/** The loading line goes when the preview is ready, when it could not be made, or this long after hydration. */
const STAGE_WAIT_MS = 8000;
const rack: Starter[] = ['berry', 'night', 'flap', 'oat', 'cat', 'pine', 'deer', 'melon'];
const DEFAULT_PALETTE = derive('#2F9A94', '#F4AD4C');
const OwnerKeySheet = dynamic(() => import('./OwnerKeySheet'), { ssr: false });
const HatRail = dynamic(() => import('./HatRail'), { ssr: false });
const PocketGuide = dynamic(() => import('./PocketGuide'), { ssr: false });
const PersonalSheet = dynamic(() => import('./PersonalSheet'), { ssr: false });
const FittingRoom = dynamic(() => import('./FittingRoom'), { ssr: false });

type WordSegmenter = { segment(s: string): Iterable<{ segment: string }> };
/**
 * `text` with a line-break opportunity (<wbr>) between its words only: Chinese has no spaces, so the words come from
 * Intl.Segmenter, and the CSS (word-break: keep-all) breaks nowhere else. 「回到我的头像」 never wraps as 「回到我的头 / 像」.
 * Plain text where the browser has no segmenter.
 */
function betweenWords(text: string, locale: string): ReactNode {
  const Seg = (Intl as { Segmenter?: new (l: string, o: { granularity: 'word' }) => WordSegmenter }).Segmenter;
  if (typeof Seg !== 'function') return text;
  return [...new Seg(locale, { granularity: 'word' }).segment(text)].flatMap((w, i) => (i ? [<wbr key={i} />, w.segment] : [w.segment]));
}

/** Name limited to NAME_MAX graphemes (never cut while an IME is composing). */
const limitName = (s: string): string => limitGraphemes(s, NAME_MAX);

function subscribeSize(cb: () => void): () => void {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
}
const sizeSnapshot = () => window.innerWidth + 'x' + window.innerHeight;
const noSubscribe = () => () => {};
const onClient = () => true, onServer = () => false;
/** The newest page this browser owns (read after mount; storage may be unavailable). */
function ownedSnapshot(): string | null {
  try { return latestOwnedSlug(localStorage); } catch { return null; }
}

/** The create-page screen: the live sweater fills the window; the form is a paper sheet at the bottom. */
export default function HomeScreen({ allowFusion = false }: { allowFusion?: boolean }) {
  const t = useT(), locale = useLocale(), toast = useToast(), router = useRouter();
  const [name, setName] = useState('');
  const [knitName, setKnitName] = useState('');
  const [avatar, setAvatar] = useState<PickedAvatar | null>(null);
  const [example, setExample] = useState<Example>(examples[0]);
  const [style, setStyle] = useState<Starter>('classic');
  const [personal, setPersonal] = useState<PublicHat | null>(null);
  const [knitting, setKnitting] = useState(false);
  const [guide, setGuide] = useState(false);
  const covered = knitting || guide;
  const chosen = useRef(false);
  const suggested = useMemo(() => avatar ? recommendHat(avatar.pixels, avatar.anchor) : null, [avatar]);
  const [pins, setPins] = useState(rack);
  const [second, setSecond] = useState(false);
  const [before, setBefore] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [invite, setInvite] = useState(false);
  const start = second ? 4 : 0;
  const items = useMemo(() => pins.slice(start, start + 4).map(s =>
    ({ key: s, style: s, gift: starterGift(s) })), [pins, start]);
  function wear(next: Starter, picked = true) {
    chosen.current = picked;
    if (picked) setPlacing(false);
    setBefore(false);
    carryFit(next);
    setPersonal(null);
    if (next === style) return;
    setPins(current => current.map(s => s === next ? style : s));
    setStyle(next);
  }
  function openRoom() {
    setBefore(false);
    setFitting(true);
  }
  const [fitting, setFitting] = useState(false);
  const [fit, setFit] = useState<PortraitFit | null>(null);
  const stage = useRef<Stage | null>(null);
  const gift = useMemo(() => personal ? personalGift(personal) : starterGift(style), [style, personal]);
  const originalPose = useMemo(() => {
    const cut = cutFor(personal, style);
    if (!avatar) return exampleFit(example, cut);
    return avatar.anchor ? localFit(avatar.anchor, cut) : undefined;
  }, [example, personal, style, avatar]);

  function carryFit(cut: Starter) {
    if (!fit || !originalPose) return;
    const next = avatar?.anchor ? localFit(avatar.anchor, cut) : exampleFit(example, cut);
    setFit(transferFit(fit, originalPose, next));
  }
  const showGuide = placing && !invite;
  const hats = useMemo<StageHat[]>(() => before || showGuide ? [] : [{ ...gift.hat, by: '' }], [gift, before, showGuide]);
  useEffect(() => { stage.current?.wear(hats); }, [hats]);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [stageDone, setStageDone] = useState(false);   // the preview failed, or STAGE_WAIT_MS passed: no loading line
  const sideways = useSideways();                        // the rotate layer covers the page: the preview pauses
  useEffect(() => {
    const id = setTimeout(() => setStageDone(true), STAGE_WAIT_MS);
    return () => clearTimeout(id);
  }, []);
  const size = useSyncExternalStore(subscribeSize, sizeSnapshot, () => '');
  const mine = useSyncExternalStore(noSubscribe, ownedSnapshot, () => null);
  /** The form works once the page is hydrated (the server sends it disabled); the live preview may come later. */
  const hydrated = useSyncExternalStore(noSubscribe, onClient, onServer);

  const clean = cleanText(name, NAME_MAX);
  useEffect(() => {
    if (clean === knitName) return;
    const id = setTimeout(() => setKnitName(clean), KNIT_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [clean, knitName]);

  const [w, h] = size ? size.split('x').map(Number) : [390, 844];
  const box = labelBox(w, h, true);
  const shownName = (invite && knitName) || t('home.sampleName');
  const palette = useMemo(() => (avatar ? paletteFromPixels(avatar.pixels) : DEFAULT_PALETTE), [avatar]);
  const page = useMemo(() => {
    return {
      slug: 'home:' + shownName, name: shownName, avatarUrl: avatar?.url ?? '/examples/' + example.id + '.webp',
      anchor: originalPose ? { ...originalPose, corner: false } : UNANALYSED,
      palette, fit: fit ?? originalPose ?? null,
    };
  }, [shownName, avatar, example, originalPose, palette, fit]);

  const [backup, setBackup] = useState<{ slug: string; link: string } | null>(null);
  useEffect(() => () => { if (avatar) URL.revokeObjectURL(avatar.url); }, [avatar]);
  const errorText = (code: string): string => {
    const key = ('error.' + code) as MessageKey;
    return translate(locale, key) ?? t('error.internal');
  };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !avatar || !invite) return;
    if (!clean) { e.currentTarget.querySelector<HTMLInputElement>('.home-name input')?.focus(); return; }
    setBusy(true);
    try {
      const { page: made, ownerToken } = await createPage(clean, avatar.blob, locale, refFromSearch(window.location.search));
      const self = made.gifts.find(isStarter);
      if (personal || (self && (style !== 'classic' || page.fit))) {
        // The page already exists. An interrupted wardrobe save should not create a duplicate page.
        try {
          const selected = personal ? await (await import('@/lib/knitApi')).publishPersonal(made.slug, ownerToken, personal.id) : self;
          if (selected) await saveDisplay(made.slug, ownerToken, { main: selected.id, starter: style, fit: page.fit, featured: [] });
        }
        catch { toast(t('rail.retry')); }
      }
      if (!persisted('owner:' + made.slug, ownerToken)) {
        // The next navigation might reload the document, so show the backup while we still have the key.
        setBackup({ slug: made.slug, link: manageLink(location.origin, made.slug, ownerToken) });
        return;
      }
      writeTab(createdKey(made.slug), '1');
      router.push('/p/' + made.slug);
    } catch (err) {
      toast(errorText(err instanceof ApiError ? err.code : 'internal'));
      setBusy(false);
    }
  }

  const vars = { '--bg': palette.bg, '--bgDeep': palette.bgDeep, '--ink': palette.ink, '--accent': palette.accent, '--xmas': palette.xmas, '--xmasInk': palette.xmasInk } as CSSProperties;

  return (
    <main className="app" style={vars}>
      <p className="rotate" aria-live="polite">{t('rotate.please')}</p>
      <SweaterStage page={page} hats={hats} stageRef={stage} labelBottom={box.bottom} muted paused={sideways || fitting || covered} ariaLabel={t('stage.label')} onReady={() => { setReady(true); stage.current?.wear(hats); }} onFail={() => setStageDone(true)} />
      {hydrated && !fitting && !covered && !backup && !busy && <>
        <LanguageSwitch />
        <button className={'label tagbtn ' + styles.guide} type="button" onClick={() => setGuide(true)}>
          {locale === 'zh-CN' ? '怎么玩' : 'How to play'}<span aria-hidden="true">?</span>
        </button>
      </>}
      {guide && <PocketGuide allowFusion={allowFusion} onClose={() => setGuide(false)} />}
      {ready && !fitting && !covered && !backup && !busy && <HatRail home items={items} worn={before || showGuide ? undefined : gift}
        brim={avatar && !invite && fit?.mode !== 'patch' ? { fit: page.fit ?? defaultFit(page.anchor, 'photo'), prompt: showGuide,
          onPlace: pose => { setFit(pose); setBefore(false); setPlacing(false); },
        } : undefined}
        onChoose={item => { if (item.style) wear(item.style); }} onPortrait={openRoom} />}
      {knitting && <PersonalSheet avatar={avatar ?? undefined} onClose={() => setKnitting(false)} onTry={hat => {
        chosen.current = true;
        carryFit(cutFor(hat, style));
        setPersonal(hat); setKnitting(false); openRoom();
      }} />}
      {fitting && <FittingRoom preview startDrawing={showGuide} allowFusion={allowFusion && !!avatar} initialFit={originalPose}
        onKeepPreview={value => { setFit(value); setPlacing(false); }}
        onInvite={avatar ? value => { setFit(value); setPlacing(false); setFitting(false); setInvite(true); } : undefined} avatarUrl={page.avatarUrl} anchor={page.anchor} gift={gift} fit={page.fit}
        onClose={() => setFitting(false)} onApply={async value => { setFit(value); setPlacing(false); setFitting(false); }} />}
      <div className={'col title-row spread' + (mine ? '' : ' ' + styles.centered)} style={{ top: box.top }}>
        <h1 className={'label ask home-title' + (ready || stageDone ? ' on' : '')}>
          {t(showGuide ? 'home.place' : 'home.title')}
          <small>{t(showGuide ? 'home.trace' : avatar && !invite ? 'home.adjust' : 'home.sub')}</small>
        </h1>
        {/* aria-label: the <wbr>s would otherwise read as gaps between the words */}
        {mine && <Link className="label tagbtn home-back" href={'/p/' + mine} aria-label={t('home.back')}>{betweenWords(t('home.back'), locale)}</Link>}
      </div>
      {!ready && !stageDone && <LoadingLine text={t('loading.thread')} />}
      <form inert={fitting || covered} data-photo={!!avatar || undefined} className={'sheet static home-form ' + styles.home} data-invite={invite || undefined} onSubmit={submit} aria-label={t('home.title')}>
        <fieldset className="home-fields" disabled={!hydrated || busy}>
          {!invite && <div className={styles.switches}>
            <button type="button" aria-pressed={before || showGuide} onClick={() => { if (showGuide) setPlacing(false); else setBefore(b => !b); }}>
              {t(before || showGuide ? 'home.after' : 'home.before')}
            </button>
            <button type="button" className={styles.knit} onClick={() => setKnitting(true)}>{t('knit.mine')}</button>
            <button type="button" onClick={() => setSecond(b => !b)}>
              <span aria-hidden="true">↻ </span>{t(second ? 'home.prevRack' : 'home.nextRack')}
            </button>
          </div>}
          {!avatar && <div className={styles.examples} role="group" aria-label={t('home.examples')}>
            {examples.map(item => (
              <button type="button" key={item.id} aria-label={t(`home.${item.id}`)} aria-pressed={example === item} onClick={() => {
                wear(item.style, false); setExample(item); setFit(null);
              }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- 156px local WebP thumbnails */}
                <img alt="" src={'/examples/' + item.id + '-' + item.style + '.webp'} />
                {t(`home.${item.id}`)}
              </button>
            ))}
          </div>}
          {suggested && !invite && <button className={styles.suggested} type="button" aria-pressed={!personal && suggested === style}
            onClick={() => wear(suggested)}>
            <span aria-hidden="true" className={styles.miniHat}>
              {/* eslint-disable-next-line @next/next/no-img-element -- same local WebP as the selected starter */}
              <img src={starterImage(suggested).url} alt="" />
            </span>{t('home.suggested')} · {hatTitle(starterGift(suggested).hat, t)}
          </button>}
          <div className={avatar ? 'home-row' : styles.upload}>
            <AvatarPicker value={avatar} onPick={value => {
              if (!chosen.current) wear(recommendHat(value.pixels, value.anchor), false);
              setFit(null); setBefore(false); setPlacing(!value.anchor); setAvatar(value);
            }} onError={code => toast(errorText(code))} />
            {avatar && !invite && <button className={'btn snow ' + styles.save} type="button" onClick={openRoom}>
              {t('home.fitSave')}
            </button>}
            {invite && (
              <label className="field home-name">
                {t('home.nameLabel')}
                <input
                  value={name} placeholder={t('home.namePlaceholder')} autoComplete="nickname" enterKeyHint="done"
                  onChange={e => setName((e.nativeEvent as InputEvent).isComposing ? e.target.value : limitName(e.target.value))}
                  onCompositionEnd={e => setName(limitName(e.currentTarget.value))}
                />
              </label>
            )}
          </div>
          {invite ? <>
            <div className="home-go">
              <button type="submit" className="btn snow" aria-busy={busy}>
                {busy ? t('home.creating') : !clean ? t('home.needName') : t('home.create')}
              </button>
            </div>
            <p className="home-privacy">{t('home.privacy')}{personal && ' ' + t('home.withHat')}</p>
            <button type="button" className={styles.link} onClick={() => setInvite(false)}>{t('home.return')}</button>
          </> : <>
            {allowFusion && !avatar ? <div className={styles.examplesLink}>
              <span>{locale === 'zh-CN' ? '试戴在本机，不用登录' : 'No sign-in needed'}</span>
              <button type="button" onClick={() => setGuide(true)}>
                {locale === 'zh-CN' ? '看融合效果' : 'See AI examples'} <span aria-hidden="true">›</span>
              </button>
            </div> : <p className="home-privacy">{t(avatar ? 'home.fitHint' : 'home.local')}</p>}
            {avatar && <button type="button" className={styles.link} onClick={() => setInvite(true)}>
              {t('home.invite')} <span aria-hidden="true">›</span>
            </button>}
          </>}
        </fieldset>
      </form>
      {backup && <OwnerKeySheet link={backup.link} temporary onClose={() => router.push('/p/' + backup.slug)} />}
    </main>
  );
}
