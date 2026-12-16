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
import { persisted, subscribeStore, writeTab } from '@/lib/browserStore';
import styles from './HomeScreen.module.css';
import { createdKey, latestOwnedSlug, manageLink, refFromSearch } from '@/lib/ownership';
import { labelBox } from '@/lib/stageLayout';
import { hatTitle } from '@/lib/labels';
import { recommendHat } from '@/lib/recommend';
import { isStarter, personalGift, starterGift, starterImage } from '@/shared/display';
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
const HomeGallery = dynamic(() => import('./HomeGallery'), { ssr: false });
const ShareStart = dynamic(() => import('./ShareStart'), { ssr: false });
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
  const [example, setExample] = useState<Example>(examples[2]);
  const [prints, setPrints] = useState<Partial<Record<Example['id'], HTMLImageElement>>>({});
  const [style, setStyle] = useState<Starter>(example.style);
  const [personal, setPersonal] = useState<PublicHat | null>(null);
  const [knitting, setKnitting] = useState(false);
  const [guide, setGuide] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [sharing, setSharing] = useState(false);
  const covered = knitting || guide || gallery || sharing;
  const [chosen, setChosen] = useState(false);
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
    setChosen(picked);
    if (picked) setPlacing(false);
    setBefore(false);
    carryFit(next);
    setPersonal(null);
    if (next === style) return;
    setPins(current => current.map(s => s === next ? style : s));
    setStyle(next);
  }
  function tryPersonal(hat: PublicHat) {
    setChosen(true);
    carryFit(cutFor(hat, style));
    setPlacing(false);
    setPersonal(hat);
    setKnitting(false);
    setGallery(false);
    openRoom();
  }
  function pick(value: PickedAvatar, keepHat = false) {
    if (!chosen && !keepHat) wear(recommendHat(value.pixels, value.anchor), false);
    setPrints({});
    setFit(null); setBefore(false); setPlacing(!value.anchor); setAvatar(value);
  }
  function createInvitation() {
    setSharing(false); setFitting(false); setGallery(false); setBefore(false); setInvite(true);
  }
  function openShare() {
    if (avatar && !mine) createInvitation();
    else setSharing(true);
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
    return localFit(avatar.anchor ?? UNANALYSED, cut);
  }, [example, personal, style, avatar]);

  function carryFit(cut: Starter) {
    if (!fit) return;
    const next = avatar ? localFit(avatar.anchor ?? UNANALYSED, cut) : exampleFit(example, cut);
    setFit(transferFit(fit, originalPose, next));
  }
  const showGuide = placing && !invite && !before;
  // Only an untouched sample has a matching finished print. Keep page.avatarUrl
  // as the original for comparisons, manual edits and all exports.
  const print = !avatar && !chosen && !fit && !before && !personal && style === example.style
    ? prints[example.id] : undefined;
  const hats = useMemo<StageHat[]>(() => before ? [] : [{
    ...gift.hat, by: '', ...(print && { id: 'print:' + example.id, print }),
  }], [gift, before, print, example]);
  useEffect(() => { stage.current?.wear(hats); }, [hats]);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (invite) nameRef.current?.focus({ preventScroll: true });
  }, [invite]);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [stageDone, setStageDone] = useState(false);   // the preview failed, or STAGE_WAIT_MS passed: no loading line
  const sideways = useSideways();                        // the rotate layer covers the page: the preview pauses
  useEffect(() => {
    const id = setTimeout(() => setStageDone(true), STAGE_WAIT_MS);
    return () => clearTimeout(id);
  }, []);
  const size = useSyncExternalStore(subscribeSize, sizeSnapshot, () => '');
  const mine = useSyncExternalStore(subscribeStore, ownedSnapshot, () => null);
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
      anchor: { ...originalPose, corner: false },
      palette, fit: fit ?? originalPose,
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
      if (personal || self) {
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
        <div className={styles.tools}>
          <button className="label tagbtn" type="button" onClick={() => setGallery(true)} aria-haspopup="dialog">
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
              <path d="M7.5 5a2.5 2.5 0 1 1 3.8 2.1Q10 7.8 10 9L2 14a1.1 1.1 0 0 0 .6 2h14.8a1.1 1.1 0 0 0 .6-2l-8-5"/>
            </svg>
            {t('home.gallery')}
          </button>
          <button className="label tagbtn" type="button" onClick={() => setGuide(true)}>
            {locale === 'zh-CN' ? '怎么玩' : 'Guide'}<span aria-hidden="true">?</span>
          </button>
        </div>
      </>}
      {guide && <PocketGuide allowFusion={allowFusion} onClose={() => setGuide(false)} />}
      {ready && print && !fitting && !covered && <span className={styles.print}>
        {locale === 'zh-CN' ? 'AI 融合效果' : 'AI blend'}
      </span>}
      {ready && !fitting && !covered && !backup && !busy && <HatRail home items={items} worn={before ? undefined : gift}
        portraitLabel={avatar && !invite ? t('home.adjustHat') : undefined}
        brim={avatar && !invite && fit?.mode !== 'patch' ? { fit: page.fit, prompt: showGuide,
          onPlace: pose => { setFit(pose); setBefore(false); setPlacing(false); },
        } : undefined}
        onChoose={item => { if (item.style) wear(item.style); }} onPortrait={openRoom} />}
      {gallery && <HomeGallery mine={mine} onShare={openShare} onClose={() => setGallery(false)}
        onDesign={() => { setGallery(false); setKnitting(true); }}
        onWear={next => { wear(next); setGallery(false); }} onTry={tryPersonal} />}
      {knitting && <PersonalSheet avatar={avatar ?? undefined} onClose={() => setKnitting(false)} onTry={tryPersonal} />}
      {fitting && <FittingRoom key={page.avatarUrl} preview allowFusion={allowFusion && !!avatar} initialFit={originalPose}
        onChangePhoto={value => pick(value, true)}
        onKeepPreview={value => { setFit(value); setPlacing(false); }}
        onInvite={value => { setFit(value); setPlacing(false); openShare(); }} avatarUrl={page.avatarUrl} anchor={page.anchor} gift={gift} fit={page.fit}
        onClose={() => setFitting(false)} onApply={async value => { setFit(value); setPlacing(false); setFitting(false); }} />}
      {sharing && <ShareStart mine={mine} hasPhoto={!!avatar} onClose={() => setSharing(false)}
        onCreate={value => { if (value) pick(value); createInvitation(); }} onError={code => toast(errorText(code))} />}
      <div className={'col title-row spread' + (mine ? '' : ' ' + styles.centered)} style={{ top: box.top }}>
        <h1 className={'label ask home-title' + (ready || stageDone ? ' on' : '')}>
          {invite ? (locale === 'zh-CN' ? '朋友会看到这张' : 'What friends see') : t(avatar ? 'home.place' : 'home.title')}
          <small>{print && allowFusion ? (locale === 'zh-CN' ? '定制帽子，再用 AI 融合更自然' : 'Try AI blend on a custom hat')
            : invite ? t('card.ask') : t(showGuide ? 'home.trace' : avatar ? 'home.adjust' : 'home.sub')}</small>
        </h1>
        {/* aria-label: the <wbr>s would otherwise read as gaps between the words */}
        {mine && <Link className="label tagbtn home-back" href={'/p/' + mine} aria-label={t('home.back')}>{betweenWords(t('home.back'), locale)}</Link>}
      </div>
      {!ready && !stageDone && <LoadingLine text={t('loading.thread')} />}
      <form inert={fitting || covered} data-photo={!!avatar || undefined} className={'sheet static home-form ' + styles.home} data-invite={invite || undefined} onSubmit={submit} aria-label={t('home.title')}>
        <fieldset className="home-fields" disabled={!hydrated || busy}>
          {avatar && !invite && <div className={styles.steps}>
            <strong>{locale === 'zh-CN' ? '挑帽子' : 'Pick a hat'}</strong>
            <span>{locale === 'zh-CN' ? '调位置' : 'Adjust'}</span>
            <span>{t('save.title')}</span>
          </div>}
          {!invite && <div className={styles.switches}>
            <button type="button" aria-pressed={before} onClick={() => setBefore(b => !b)}>
              {t(before ? 'home.after' : 'home.before')}
            </button>
            <button type="button" className={styles.knit} onClick={() => setKnitting(true)}
              aria-label={t('knit.mine')} aria-describedby="design-hint" aria-haspopup="dialog">
              <strong><span aria-hidden="true">✦ </span>{t('knit.mine')}</strong>
              <small id="design-hint">{locale === 'zh-CN' ? '写几个字，或给一张图' : 'From words or a photo'}</small>
            </button>
            <button type="button" onClick={() => setSecond(b => !b)}>
              <span aria-hidden="true">↻ </span>{t(second ? 'home.prevRack' : 'home.nextRack')}
            </button>
          </div>}
          {!avatar && <div className={styles.examples} role="group" aria-label={t('home.examples')}>
            {examples.map(item => (
              <button type="button" key={item.id} aria-label={t(`home.${item.id}`)} aria-pressed={example === item} onClick={() => {
                if (!personal) wear(item.style, false);
                else if (example === item) return;
                setBefore(false); setExample(item); setFit(null);
              }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- the canvas reuses these local WebP images */}
                <img alt="" src={'/examples/' + item.id + '-' + item.style + '.webp'} ref={image => {
                  if (!image || prints[item.id]) return;
                  const loaded = () => setPrints(current => ({ ...current, [item.id]: image }));
                  if (image.naturalWidth) loaded(); // Already loaded before hydration.
                  else image.addEventListener('load', loaded, { once: true });
                  return () => image.removeEventListener('load', loaded);
                }} />
                {t(`home.${item.id}`)}
              </button>
            ))}
          </div>}
          {suggested && !invite && <button className={styles.suggested} type="button" aria-pressed={!personal && suggested === style}
            onClick={() => wear(suggested, false)}>
            <span aria-hidden="true" className={styles.miniHat}>
              {/* eslint-disable-next-line @next/next/no-img-element -- same local WebP as the selected starter */}
              <img src={starterImage(suggested).url} alt="" />
            </span>{t('home.suggested')} · {hatTitle(starterGift(suggested).hat, t)}
          </button>}
          <div className={avatar ? 'home-row' : styles.upload}>
            <AvatarPicker value={avatar} onPick={pick} onError={code => toast(errorText(code))} />
            {avatar && !invite && <div className={styles.fitEntry}>
              <button className="btn snow" type="button" onClick={openRoom} aria-haspopup="dialog"
                aria-describedby={allowFusion ? 'fit-hint' : undefined}>
                {t('rail.fit')}
                {allowFusion && <span className={styles.blendTag} aria-hidden="true">{t('home.blendTag')}</span>}
              </button>
              {allowFusion && <small id="fit-hint">{t('home.fitHint')}</small>}
            </div>}
            {invite && (
              <label className="field home-name">
                {t('home.nameLabel')}
                <input
                  ref={nameRef}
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
          </> : avatar ? (
            <button type="button" className={styles.inviteLink} onClick={openShare}>
              {t('home.invite')} <span aria-hidden="true">›</span>
            </button>
          ) : (
            <div className={styles.examplesLink}>
              {allowFusion ? <>
                <span>{locale === 'zh-CN' ? '免费保存 · 不用登录' : 'Free · No sign-in'}</span>
                <button type="button" onClick={() => setGuide(true)}>
                  {locale === 'zh-CN' ? '看融合效果' : 'See blend examples'}
                </button>
              </> : <span>{t('home.local')}</span>}
              <button type="button" className={styles.inviteLink} onClick={openShare}>
                {t('home.invite')} <span aria-hidden="true">›</span>
              </button>
            </div>
          )}
        </fieldset>
      </form>
      {backup && <OwnerKeySheet link={backup.link} temporary onClose={() => router.push('/p/' + backup.slug)} />}
    </main>
  );
}
