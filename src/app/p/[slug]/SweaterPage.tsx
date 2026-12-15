'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useMemo, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { ADMIN_ON_EVENT } from '@/components/AdminDoor';
import LoadingLine from '@/components/LoadingLine';
import { useLocale, useT } from '@/components/I18n';
import LanguageSwitch from '@/components/LanguageSwitch';
import type { DeleteState } from '@/components/OwnerMenu';
import SweaterStage from '@/components/SweaterStage';
import { useToast } from '@/components/Toast';
import { useSideways } from '@/components/useSideways';
import { ApiError, deletePage, getPage, removeGift, reportGift, sendGift, saveDisplay, track } from '@/lib/api';
import type { HatSourceInput } from '@/lib/knitApi';
import { persisted, readStore, readTab, removeStore, subscribeStore, writeStore } from '@/lib/browserStore';
import { rememberJob, pendingJob, pendingUntil } from '@/lib/pendingJob';
import { PAGE_MAX_GIFTS } from '@/shared/limits';
import styles from './actions.module.css';
import { christmasLine, isKnittedName } from '@/lib/labels';
import { createdKey, dropHash, plainPageUrl } from '@/lib/ownership';
import { useOwnerAccess } from './useOwnerAccess';
import { useReturnRefresh } from './useReturnRefresh';
import { labelBox } from '@/lib/stageLayout';
import { PRESETS, type PresetId } from '@/shared/hats/kit';
import { t as translate, type MessageKey } from '@/shared/messages';
import type { Rarity } from '@/shared/rarity';
import type { PublicGift, PublicHat, PublicPage, PageDisplay } from '@/shared/types';
import type { HintKey, Stage, StageHat } from '@/sweater/stage';
import { isStarter, personalGift, mainGift, displayOf, changeHat, hangers, type Hanger } from '@/shared/display';
import { reduce, type Flow } from './flow';

import { bestTier, galleryStats, givenGift, hasGift, newerCount, withoutGift, withGift, withSentGift, wornGifts, type TriesCount } from './pageData';

// Everything that is not on screen at first load arrives on demand (and is warmed up a step ahead).
const Guide = dynamic(() => import('@/components/Guide'), { ssr: false });
const HatRail = dynamic(() => import('@/components/HatRail'), { ssr: false });
const PersonalSheet = dynamic(() => import('@/components/PersonalSheet'), { ssr: false });
const FittingRoom = dynamic(() => import('@/components/FittingRoom'), { ssr: false });
const loadKnitApi = () => import('@/lib/knitApi');
const loadPick = () => import('@/components/PickSheet');
const loadSign = () => import('@/components/SignSheet');
const loadCard = () => import('@/components/HatCard');
const loadDone = () => import('@/components/DoneSheet');
const loadPageDialog = () => import('@/components/PageDialog');
const loadSave = () => import('@/components/SaveSheet');
const loadGallery = () => import('@/components/GallerySheet');
const loadOwnerKey = () => import('@/components/OwnerKeySheet');
const loadOwnerMenu = () => import('@/components/OwnerMenu');
const loadShare = () => import('@/components/ShareSheet');
const PickSheet = dynamic(loadPick, { ssr: false });
const SignSheet = dynamic(loadSign, { ssr: false });
const HatCard = dynamic(loadCard, { ssr: false });
const DoneSheet = dynamic(loadDone, { ssr: false });
const PageDialog = dynamic(loadPageDialog, { ssr: false });
const SaveSheet = dynamic(loadSave, { ssr: false, loading: () => <SheetLoading /> });
const GallerySheet = dynamic(loadGallery, { ssr: false });
const OwnerKeySheet = dynamic(loadOwnerKey, { ssr: false });
const OwnerMenu = dynamic(loadOwnerMenu, { ssr: false });
const ShareSheet = dynamic(loadShare, { ssr: false, loading: () => <SheetLoading share /> });

// The preview is already paused while either sheet's code downloads.
function SheetLoading({ share = false }: { share?: boolean }) {
  const t = useT(), title = t(share ? 'shareCard.title' : 'save.title');
  return (
    <>
      <div className="backdrop" aria-hidden="true" />
      <div className={'sheet open ' + (share ? 'sharecard' : 'save')} role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        <div className={share ? 'share-card wait' : 'save-pic wait'} role="status">{t('save.knitting')}</div>
      </div>
    </>
  );
}

/** The stage keeps running this long after a card or the sign sheet comes up, so an in-flight fling and burst finish even at ~30 fps. */
const WARM_MS = 2000;
/** After the lid pops, the burst plays alone for a moment before the card rises over it. */
const CARD_AFTER_POP_MS = 350;
/**
 * The bar turns on when the stage is ready, when it could not be made, or this long after hydration, whichever comes
 * first: a stalled avatar request must never leave every control dead behind the loading line.
 */
const STAGE_WAIT_MS = 8000;
/** If the stage never reports the lid popping (it waits up to 4 s for a picture), the card comes up anyway. */
const CARD_FALLBACK_MS = 7000;
function subscribeSize(cb: () => void): () => void {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
}
const sizeSnapshot = () => window.innerWidth + 'x' + window.innerHeight;
const noSubscribe = () => () => {};

const toStageHat = (g: PublicGift): StageHat => ({ id: g.id, spec: g.hat.spec, image: g.hat.image, by: g.giverName, rarity: g.hat.rarity });
const hatOnStage = (h: PublicHat): StageHat => ({ id: h.id, spec: h.spec, image: h.image, by: '', rarity: h.rarity });
/** The plain page URL: what is shared, copied for friends or put in a line about a hat. Never the manage link. */
const pageUrl = (): string => plainPageUrl(window.location.href);

type Choice = { type: 'preset'; id: PresetId } | { type: 'word'; word: string } | { type: 'avatar'; file: File };
/**
 * The hat being made or held right now: its id on the stage, the server's hat once known (that is what gets sent), and
 * where it is in its life. `asked`: an AI make went to the server; `counted`: the server's tries count for it arrived.
 */
interface Making {
  req: number; ai: boolean; stageId: string; server: PublicHat | null; abort: AbortController; hat: PublicHat | null;
  live: boolean; sent: boolean; sending: boolean; asked: boolean; counted: boolean;
  /** The stage this hat was handed to (offered or revealed), if any: a stage made later has never seen it. */
  onStage: Stage | null;
  /**
   * The hat already landed on the head. A fling in the moment between the lid popping and the card rising lands it
   * while the flow is still in reveal (which ignores `landed`); putOn then goes straight on to signing.
   */
  landed: boolean;
}
/** The reveal card: a gift-shaped view of the hat just opened (not sent yet); `chime` when the stage did not play the opening. */
interface Revealed { gift: PublicGift; chime: boolean }

export default function SweaterPage({ initial, allowExpand = false, allowFusion = false }: { initial: PublicPage; allowExpand?: boolean; allowFusion?: boolean }) {
  const t = useT(), locale = useLocale(), toast = useToast(), router = useRouter();
  const [page, setPage] = useState(initial);
  const [flow, dispatch] = useReducer(reduce, { step: 'view' } as Flow);
  const [ready, setReady] = useState(false);
  const [stageFailed, setStageFailed] = useState(false);   // the stage could not be made: the page works without the sweater
  const [waitedOut, setWaitedOut] = useState(false);       // STAGE_WAIT_MS passed without the stage being ready
  const [stageHint, setStageHint] = useState<HintKey>('');
  const [hintOverride, setHintOverride] = useState<MessageKey | null>(null);
  // AI tries left, with the sequence number of the request it came from: a late answer never replaces a newer count.
  const [tries, setTries] = useState<TriesCount>({ seq: 0, n: initial.viewer.triesLeft });
  const triesLeft = tries.n;
  const [serverReady, setServerReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [viewing, setViewing] = useState<PublicGift | null>(null);
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const [warm, setWarm] = useState(false);   // a card or the sign sheet just came up: the stage keeps running a moment
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);   // the owner's 「保存头像」 sheet is open
  const [gallery, setGallery] = useState(false);   // 展馆 is open
  const [seen, setSeen] = useState({ pick: false, sign: false, done: false });
  const [signKey, setSignKey] = useState(0);
  const [labelHeight, setLabelHeight] = useState(54);
  const [deleting, setDeleting] = useState<DeleteState>('no');   // the owner's "delete this page", asked in place in the owner menu
  const [menu, setMenu] = useState(false);                          // the owner menu (manage link, delete) is open
  /** The share card sheet: the owner's (「分享给朋友」) or a friend's from the done sheet, with the hat they gave. */
  const [sharing, setSharing] = useState<{ who: 'owner' } | { who: 'friend'; hat: PublicHat } | null>(null);
  const [forcedTier, setForcedTier] = useState<Rarity | null>(null);   // the operator's 「指定稀有度」 for AI makes

  const stageRef = useRef<Stage | null>(null);
  const labelRef = useRef<HTMLHeadingElement>(null);
  const making = useRef<Making | null>(null);
  const reqs = useRef(0);
  const triesSeq = useRef(0);          // numbers every request that can answer with a tries count, in the order they were sent
  const pickOpen = useRef(false);      // the pick sheet is open and no choice was made from it yet (a double tap makes one hat)
  const dockRef = useRef<HTMLDivElement>(null);
  const [dockTop, setDockTop] = useState<number | undefined>(undefined);
  const alive = useRef(true);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const readEpoch = useRef(0);          // stale reads must not replace a later edit or response
  const [complaint, setComplaint] = useState(false);
  const giftOf = useRef(new Map<string, string>());                                                   // stage id → gift id, where they differ
  const [knitting, setKnitting] = useState(false);
  const [trying, setTrying] = useState<PublicHat | null>(null);
  const [fitting, setFitting] = useState(false);
  const choices = useRef<{ saved: PageDisplay | null; next: PageDisplay | null; job: Promise<boolean> | null }>({
    saved: initial.display ?? null, next: null, job: null,
  });
  const flowRef = useRef(flow);
  const pageRef = useRef(page);
  useEffect(() => { flowRef.current = flow; pageRef.current = page; });
  useEffect(() => {
    const id = setTimeout(() => setWaitedOut(true), STAGE_WAIT_MS);
    return () => clearTimeout(id);
  }, []);
  const sideways = useSideways();   // the rotate layer covers the page: the stage pauses under it
  useEffect(() => {
    alive.current = true;
    const all = timers.current;
    return () => { alive.current = false; making.current?.abort.abort(); for (const x of all) clearTimeout(x); all.clear(); };
  }, []);

  const slug = page.slug;
  const { owner, keyLink, inviteNext, warnWechat, keyRetry, showKey, retryKey, closeKey } = useOwnerAccess(slug);
  const muted = useSyncExternalStore(subscribeStore, () => readStore('muted') === '1', () => false);
  const size = useSyncExternalStore(subscribeSize, sizeSnapshot, () => '');
  const xmas = useSyncExternalStore(noSubscribe, () => christmasLine(new Date(), t), () => '');
  const [w, h] = size ? size.split('x').map(Number) : [390, 844];
  const box = labelBox(w, h);
  const admin = page.viewer.admin;
  const full = page.giftCount >= PAGE_MAX_GIFTS;
  const pending = useSyncExternalStore(subscribeStore, () => pendingJob(slug), () => null);
  /** The visitor's own gift here: they cannot give again (the operator can). */
  const given = admin ? null : givenGift(page);
  /** Which first-visit guide this visitor gets (none for a friend who already gave), and whether it was dismissed here. */
  const guideWho: 'owner' | 'friend' | null = owner ? 'owner' : given || full || pending ? null : 'friend';
  const guideDone = useSyncExternalStore(subscribeStore, () => guideWho === null || readStore('guide:' + guideWho) !== null, () => true);
  /** The guide goes at the first real action (or a tap on it) and does not come back in this browser. */
  function dismissGuide(): void { if (guideWho && !guideDone) writeStore('guide:' + guideWho, '1'); }

  // The label's real bottom edge goes to the stage, so the hat stack never grows into it.
  useEffect(() => {
    const el = labelRef.current; if (!el) return;
    const measure = () => setLabelHeight(el.offsetTop + el.offsetHeight);
    if (typeof ResizeObserver !== 'function') {               // older in-app browsers: window size changes only
      measure(); window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The dock's top edge goes to the stage too, so the gift box and the hat on the pad always sit above the hint and buttons.
  useEffect(() => {
    const el = dockRef.current; if (!el) return;
    const measure = () => setDockTop(el.offsetTop);
    measure();
    window.addEventListener('resize', measure);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => { window.removeEventListener('resize', measure); ro?.disconnect(); };
  }, []);

  const stagePage = useMemo(() => ({ slug: initial.slug, name: initial.name, avatarUrl: initial.avatarUrl, anchor: initial.anchor, palette: initial.palette, fit: page.display?.fit }), [initial, page.display?.fit]);
  const active = useMemo(() => mainGift(page), [page]);
  const fittingGift = trying ? personalGift(trying) : active;
  const worn = useMemo(() => active ? [active] : [], [active]);
  const stageHats = useMemo(() => worn.map(g => ({ ...toStageHat(g), id: isStarter(g) ? 'sample-' + (page.display?.starter ?? 'classic') : g.id })), [worn, page.display?.starter]);
  const wornHats = useMemo(() => worn.map(g => g.hat), [worn]);

  const errorText = (code: string): string => translate(locale, ('error.' + code) as MessageKey) ?? t('error.internal');
  const codeOf = (e: unknown): string => (e instanceof ApiError ? e.code : 'internal');
  /** For the owner's own actions a 403 means the stored token no longer matches, not a lost hat. */
  const ownerErrorText = (e: unknown): string => (codeOf(e) === 'forbidden' ? t('error.notOwner') : errorText(codeOf(e)));
  const play = (name: 'whoosh' | 'shimmer') => stageRef.current?.play(name);

  function later(fn: () => void, ms: number): ReturnType<typeof setTimeout> {
    const id = setTimeout(() => { timers.current.delete(id); if (alive.current) fn(); }, ms);
    timers.current.add(id);
    return id;
  }
  function forget(id: ReturnType<typeof setTimeout> | null | undefined): void { if (id) { clearTimeout(id); timers.current.delete(id); } }
  const warmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The stage keeps drawing for WARM_MS although a card or sheet now covers it. */
  function keepWarm(): void { forget(warmTimer.current); setWarm(true); warmTimer.current = later(() => setWarm(false), WARM_MS); }

  /** Applies a tries count that the request numbered `seq` answered with, unless a later request already answered. */
  const countTries = (seq: number, n: number) => setTries(c => newerCount(c, seq, n));
  /** A fresh page payload: its viewer (gift given, tries left), gifts and worn list replace ours; the stage keeps its hats. */
  async function refresh(notifyOwner = false): Promise<void> {
    const epoch = ++readEpoch.current;
    const seq = ++triesSeq.current;
    try {
      const fresh = await getPage(slug);
      if (!alive.current || epoch !== readEpoch.current) return;
      if (notifyOwner && owner) {
        const arrived = fresh.gifts.filter(g => !g.self && !hasGift(pageRef.current, g)).at(-1);
        if (arrived) toast(t('page.newGift', { name: arrived.giverName || t('page.unnamed') }));
      }
      const queue = choices.current;
      if (!queue.job) queue.saved = fresh.display ?? null;
      const next = queue.job ? { ...fresh, display: pageRef.current.display } : fresh;
      if (mainGift(next)?.id !== mainGift(pageRef.current)?.id) setFitting(false);
      pageRef.current = next;
      setPage(next);
      const step = flowRef.current.step;
      if (step === 'view' || step === 'pick') wearOnStage(next);
      countTries(seq, fresh.viewer.triesLeft);
    } catch { /* keep what we have */ }
  }

  /* ---------- making a hat ---------- */
  const popWatch = useRef<{ poll: ReturnType<typeof setTimeout> | null; fallback: ReturnType<typeof setTimeout> | null }>({ poll: null, fallback: null });
  function stopPopWatch(): void { forget(popWatch.current.poll); forget(popWatch.current.fallback); popWatch.current = { poll: null, fallback: null }; }
  /** Forget the current hat: late answers for it are ignored (a sent hat stays a gift). */
  function retire(): void {
    const m = making.current;
    if (m) { m.live = false; if (!m.sent) m.abort.abort(); }
    making.current = null; reqs.current++; setServerReady(false);
    stopPopWatch(); setRevealed(null);
  }
  /** Forget the current hat and take it off the stage (unless it was sent: then it is a gift on the head). */
  function dropCurrent(): void {
    const m = making.current; retire();
    const s = stageRef.current;
    if (m && !m.sent && m.stageId) s?.removeHat(m.stageId);
    s?.cancelOffer();
  }
  /** Take the current hat back (out of the box, off the pad or off the head); the flow returns to view. Never while it is being sent. */
  function withdraw(): void {
    if (making.current?.sending) return;
    rememberJob(slug, null);
    dropCurrent();
    dispatch({ type: 'closeSheet' });
    setHintOverride('hint.view');
  }
  /** The opening could not finish: the box goes away, back to view. */
  function openingFailed(m: Making, text: string): void {
    if (making.current !== m) return;
    toast(text);
    dropCurrent();
    dispatch({ type: 'makeFailed' });
    setHintOverride('hint.view');
  }
  /** A refused make. The server's tries count (and, for already_gave, which gift is theirs) arrives with a fresh page read. */
  function makeRefused(m: Making, e: unknown, seq: number): void {
    const code = codeOf(e);
    if (code === 'tries_exhausted') countTries(seq, 0);
    if (m.ai || code === 'already_gave' || code === 'page_full') void refresh();
    if (!m.live || !alive.current) return;
    if (m.ai) openingFailed(m, errorText(code));
    else { toast(errorText(code)); withdraw(); }
  }
  function newMaking(ai: boolean): Making {
    const m: Making = { req: ++reqs.current, ai, stageId: '', server: null, hat: null, abort: new AbortController(), live: true, sent: false, sending: false, asked: false, counted: false, onStage: null, landed: false };
    making.current = m;
    return m;
  }

  /** A ready-made hat: on the pad at once; the server's copy (the one that gets sent) is asked for meanwhile. */
  async function choosePreset(id: PresetId): Promise<void> {
    const m = newMaking(false);
    const local: PublicHat = { id: 'local-' + m.req, spec: PRESETS[id], image: null, status: 'ready', source: 'preset', rarity: 'N' };
    m.stageId = local.id; m.hat = local;
    stageRef.current?.offerHat(hatOnStage(local));
    m.onStage = stageRef.current;
    dispatch({ type: 'chosePreset', hat: local });
    setHintOverride(null);
    if (!stageRef.current) onLanded(hatOnStage(local));   // no sweater to fling at: the hat goes straight to signing
    void loadSign();
    const seq = ++triesSeq.current;
    try {
      const { makeHat } = await loadKnitApi();
      if (!m.live || !alive.current) return;
      const res = await makeHat(slug, { type: 'preset', id });
      if (!alive.current) return;
      countTries(seq, res.triesLeft);
      if (!m.live) return;
      m.server = res.hat; setServerReady(true);
    } catch (e) {
      makeRefused(m, e, seq);
    }
  }

  /** A word or a picture: the box closes and knits; when the hat is ready the box opens on it (the reveal). */
  async function chooseAi(c: Exclude<Choice, { type: 'preset' }>): Promise<void> {
    const m = newMaking(true);
    dispatch({ type: 'choseAi' });
    setHintOverride(null);
    stageRef.current?.startKnitting();
    void loadCard(); void loadSign();
    let input: HatSourceInput;
    if (c.type === 'avatar') {
      try {
        const { downscaleImage } = await import('@/lib/image');
        input = { type: 'avatar', file: await downscaleImage(c.file) };
      } catch (e) {
        if (alive.current && m.live) openingFailed(m, errorText(e instanceof ApiError ? e.code : 'bad_image'));
        return;
      }
      if (!m.live || !alive.current) return;          // 「不织了」 while the picture was read: nothing was asked
    } else {
      input = { type: 'word', word: c.word };
    }

    let receipt: string, api: Awaited<ReturnType<typeof loadKnitApi>>;
    try {
      api = await loadKnitApi();
      if (!m.live || !alive.current) return;
      receipt = await api.prepareJob();
    } catch (e) {
      if (m.live && alive.current) openingFailed(m, errorText(codeOf(e)));
      return;
    }
    if (!m.live || !alive.current) return;
    rememberJob(slug, receipt);
    m.asked = true;
    const seq = ++triesSeq.current;
    let hat: PublicHat, jobId: string | null;
    try {
      const res = await api.makeHat(slug, input, admin && forcedTier ? forcedTier : undefined, receipt);
      if (!alive.current) return;
      m.counted = true; countTries(seq, res.triesLeft);   // the server's count, unless a later request answered first
      hat = res.hat; jobId = res.jobId;
    } catch (e) {
      if (alive.current && m.live) {
        if (e instanceof ApiError && (e.status === 0 || e.status >= 500) && e.code !== 'moderation_unavailable') {
          openingFailed(m, t('pick.waitLater'));
          void refresh();
          return;
        }
        rememberJob(slug, null);
      }
      makeRefused(m, e, seq);
      return;
    }
    if (!m.live) return;
    if (jobId) {
      rememberJob(slug, jobId);
      await followJob(m, jobId);
    } else {
      rememberJob(slug, null);
      reveal(m, hat);
    }
  }

  async function followJob(m: Making, id: string): Promise<void> {
    const api = await loadKnitApi().catch(() => null);
    if (!m.live || !alive.current) return;
    if (!api) { openingFailed(m, t('pick.waitLater')); return; }
    const end = await api.waitForJob(id, { signal: m.abort.signal, pendingUntil: pendingUntil(slug) });
    if (!alive.current || !m.live) return;
    if (!end.settled) {
      if (end.gone) rememberJob(slug, null);
      openingFailed(m, t(end.gone ? 'pick.tooLong' : 'pick.waitLater'));
      return;
    }
    reveal(m, end.hat);
  }

  /** Resume only the existing job. Never POST a second make request. */
  function resume(): void {
    if (!pending || making.current || flow.step !== 'view' || full || given || (owner && !admin)) return;
    const m = newMaking(true);
    m.asked = m.counted = true;
    dispatch({ type: 'openPick' });
    dispatch({ type: 'choseAi' });
    setHintOverride(null);
    stageRef.current?.startKnitting();
    void followJob(m, pending);
  }

  function reveal(m: Making, hat: PublicHat): void {
    m.server = hat; m.stageId = hat.id; setServerReady(true);
    stageRef.current?.reveal(hatOnStage(hat));
    m.onStage = stageRef.current;
    dispatch({ type: 'opened', hat });
    if (hat.status === 'failed') toast(t('hint.aiFailed'));
    watchForPop(m, hat);
  }

  /** The card comes up once the stage has popped the lid (the burst shows first), or after a while regardless. */
  function watchForPop(m: Making, hat: PublicHat): void {
    stopPopWatch();
    const show = (chime: boolean) => {
      stopPopWatch();
      if (making.current !== m || flowRef.current.step !== 'reveal') return;
      // Not signed yet: the card names no giver (reveal mode shows the date only).
      setRevealed({ gift: { id: 'reveal-' + hat.id, hat, giverName: '', message: '', createdAt: new Date().toISOString(), self: false }, chime });
      keepWarm();
    };
    const poll = () => {
      const s = stageRef.current;
      if (!s) { show(true); return; }                 // no sweater: no lid to wait for
      if (!s.debug().knitting) { forget(popWatch.current.fallback); popWatch.current.fallback = null; popWatch.current.poll = later(() => show(false), CARD_AFTER_POP_MS); return; }
      popWatch.current.poll = later(poll, 100);
    };
    popWatch.current = { poll: later(poll, 100), fallback: later(() => show(true), CARD_FALLBACK_MS) };
  }

  function choose(c: Choice): void {
    if (!pickOpen.current || flowRef.current.step !== 'pick' || full || given) return;   // one choice per opening of the sheet (a double tap makes one hat)
    pickOpen.current = false;
    dropCurrent();                                    // a ready-made hat kept on the pad gives way to the new choice
    if (c.type === 'preset') void choosePreset(c.id); else void chooseAi(c);
  }

  /**
   * Open the pick sheet. From aim (「换一顶」, a ready-made hat) the hat stays on the pad until a new choice is made;
   * from view nothing is in hand. Never for a visitor who already gave, nor for the owner (except the operator: 「站长试送」).
   */
  function openPick(): void {
    if ((owner && !admin) || given || full) return;
    dismissGuide();
    void loadPick();
    void loadKnitApi().catch(() => undefined);
    if (flowRef.current.step !== 'aim') dropCurrent();
    pickOpen.current = true;
    setSeen(s => ({ ...s, pick: true }));
    dispatch({ type: 'openPick' });
  }
  /** The pick sheet closes with no choice: a ready-made hat kept from aim goes back to aim, as it was; else back to view. */
  function closePick(): void {
    pickOpen.current = false;
    const m = making.current, kept = m && m.live && !m.ai && !m.sent ? m.hat : null;
    if (kept) dispatch({ type: 'chosePreset', hat: kept }); else dispatch({ type: 'closeSheet' });
  }
  /** 「不织了」: the box goes away. A try already asked for stays spent: it is counted down at once, the server's number follows. */
  function cancelOpening(): void {
    const m = making.current;
    rememberJob(slug, null);
    if (m?.ai && m.asked && !m.counted) setTries(c => newerCount(c, ++triesSeq.current, Math.max(0, c.n - 1)));
    dropCurrent();
    dispatch({ type: 'closeSheet' });
    setHintOverride('hint.view');
  }
  /** The reveal card's 「去给 TA 戴上」: the hat is already on the pad, ready to fling. */
  function putOn(): void {
    setRevealed(null);
    dispatch({ type: 'putOn' });
    setHintOverride(null);
    // The hat goes where it can be flung: the stage it was revealed on already holds it; a stage that appeared while the
    // card was up (a late avatar) has never seen it, so it is offered there (it waits until that sweater is ready); with
    // no stage at all it goes straight to signing. The made hat is never lost.
    const m = making.current, s = stageRef.current;
    if (m?.landed) { dispatch({ type: 'landed' }); keepWarm(); return; }   // flung before the card rose: on to signing
    if (!m?.server || (s && m.onStage === s)) return;
    if (s) { s.offerHat(hatOnStage(m.server)); m.onStage = s; }
    else onLanded(hatOnStage(m.server));
  }
  /** The reveal card's 「换一顶再开」: this hat is not sent; the try it took stays spent. */
  function openAnother(): void {
    rememberJob(slug, null);
    setRevealed(null);
    dropCurrent();
    pickOpen.current = true;
    setSeen(s => ({ ...s, pick: true }));
    dispatch({ type: 'openPick' });
  }

  function directWear(): void {
    if (flow.step !== 'aim' || making.current?.landed) return;
    const stage = stageRef.current;
    if (stage?.landOffer()) return;
    // The avatar may still be loading. Do not leave a queued offer behind the signature sheet.
    stage?.cancelOffer();
    onLanded(hatOnStage(flow.hat));
  }

  /* ---------- stage callbacks ---------- */
  function onLanded(hat: StageHat): void {
    const m = making.current; if (!m || m.landed || hat.id !== m.stageId) return;
    m.landed = true;
    setSeen(s => ({ ...s, sign: true })); setSignKey(m.req);
    dispatch({ type: 'landed' });
    keepWarm();
    void loadDone();
  }
  function onHatTap(hat: StageHat): void {
    const id = giftOf.current.get(hat.id) ?? hat.id;
    const g = id.startsWith('sample-') ? mainGift(page) : page.gifts.find(x => x.id === id);
    if (g) { dismissGuide(); void loadCard(); setViewing(g); }
  }
  function onHint(k: HintKey): void { setStageHint(k); setHintOverride(null); }

  /* ---------- signing, the done sheet ---------- */
  async function send(giverName: string, message: string): Promise<void> {
    const m = making.current; if (!m?.server || m.sending) return;
    m.sending = true; setSending(true);
    try {
      const gift = await sendGift(slug, { hatId: m.server.id, giverName, message });
      if (!alive.current) return;
      m.sending = false;
      rememberJob(slug, null);
      if (hasGift(pageRef.current, gift)) {                 // the server already had this gift: never show it as a new one
        dropCurrent(); dispatch({ type: 'closeSheet' }); setHintOverride('hint.view');
        toast(t('sign.alreadyGiven'));
        return;
      }
      // A send that succeeded is always a gift, whatever happened on the page meanwhile.
      m.sent = true;
      if (m.stageId !== gift.id) giftOf.current.set(m.stageId, gift.id);
      setPage(p => withSentGift(p, gift));
      setSeen(s => ({ ...s, done: true }));
      dispatch({ type: 'sent', gift });
      void refresh();                                        // and then shows what the server actually holds
    } catch (e) {
      if (!alive.current) return;
      const code = codeOf(e);
      toast(errorText(code));
      if (code === 'already_gave' || code === 'page_full') { m.sending = false; withdraw(); void refresh(); }
    } finally {
      m.sending = false;
      if (alive.current) setSending(false);
    }
  }
  /** The done sheet closes: back to the page; the head wears what the page wears (the server's list once it has answered). */
  function again(): void {
    dispatch({ type: 'again' });
    making.current = null;
    setHintOverride(admin ? 'hint.again' : 'hint.view');
    wearOnStage(pageRef.current);
  }
  /** 「告诉 {name}」: a line about the hat, with the page link, copied for the friend to send. */
  async function tell(gift: PublicGift): Promise<void> {
    const text = gift.hat.rarity === 'N'
      ? t('done.tellPlain', { url: pageUrl() })
      : t('done.tellText', { tier: gift.hat.rarity, url: pageUrl() });
    try { await navigator.clipboard.writeText(text); track('share', slug); toast(t('done.tellCopied', { name: page.name })); return; } catch { /* no clipboard: show it */ }
    setShareUrl(text);
  }

  /* ---------- the card of a worn hat ---------- */
  /** The id a gift's hat has on the stage (a hat sent from this tab keeps its hat id there). */
  const stageIdOf = (giftId: string): string => [...giftOf.current].find(([, g]) => g === giftId)?.[0] ?? giftId;
  /** A gift the owner took off leaves the card, the page and the head. */
  function takeOff(giftId: string): void {
    setViewing(null);
    readEpoch.current++;
    const next = withoutGift(pageRef.current, giftId);
    pageRef.current = next;
    choices.current.saved = next.display ?? null;
    setPage(next);
    wearOnStage(next);
  }

  function wearOnStage(p: PublicPage): void {
    const gift = mainGift(p);
    stageRef.current?.wear(gift ? [{ ...toStageHat(gift), id: isStarter(gift) ? 'sample-' + (p.display?.starter ?? 'classic') : stageIdOf(gift.id) }] : []);
  }

  function showDisplay(display: PageDisplay | null): void {
    readEpoch.current++;
    const next = { ...pageRef.current, display };
    // A pending swap can be rejected while its fitting room is open. Do not trap the page
    // behind a missing dialog, or apply a pose to a different gift after the rollback.
    if (!trying && (mainGift(next)?.id !== mainGift(pageRef.current)?.id || display?.starter !== pageRef.current.display?.starter)) {
      setFitting(false);
    }
    pageRef.current = next;
    setPage(p => ({ ...p, display }));
    wearOnStage(next);
  }

  // Tap and drag are optimistic. Only the newest unsent change is needed, and a delayed response
  // must never replace a newer choice. Room Apply awaits this same queue before closing.
  function chooseDisplay(display: PageDisplay): Promise<boolean> {
    const token = readStore('owner:' + slug);
    if (!token || !owner) { toast(t('error.notOwner')); return Promise.resolve(false); }
    const queue = choices.current;
    queue.next = display;
    showDisplay(display);
    async function flush(key: string) {
      try {
        while (queue.next) {
          const sent = queue.next;
          queue.next = null;
          queue.saved = await saveDisplay(slug, key, sent);
        }
        if (alive.current) showDisplay(queue.saved);
        return true;
      } catch (e) {
        queue.next = null;
        if (alive.current) {
          showDisplay(queue.saved);
          toast(ownerErrorText(e));
          void refresh();
        }
        return false;
      } finally { queue.job = null; }
    }
    queue.job ??= flush(token);
    return queue.job;
  }
  function toggleWear(id: string) {
    const p = pageRef.current;
    void chooseDisplay(changeHat(p, mainGift(p)?.id === id ? null : id));
  }
  function pin(id: string) {
    const display = displayOf(pageRef.current), pins = display.featured;
    if (!pins.includes(id) && pins.length >= 4) { toast(t('gallery.full')); return; }
    void chooseDisplay({ ...display, featured: pins.includes(id) ? pins.filter(g => g !== id) : [id, ...pins] });
  }
  function onHanger(item: Hanger) {
    dismissGuide();
    if (owner) void chooseDisplay(changeHat(pageRef.current, item.gift.id, item.style));
    else openCard(item.gift);
  }
  function fitPortrait() {
    dismissGuide();
    if (mainGift(pageRef.current)) setFitting(true);
    else openGallery();
  }

  // The operator just logged in through #admin: re-read the page (viewer.admin and what follows from it).
  const onAdminOn = useRef(() => {});
  useEffect(() => { onAdminOn.current = () => void refresh(); });
  useEffect(() => {
    const on = () => onAdminOn.current();
    window.addEventListener(ADMIN_ON_EVENT, on);
    return () => window.removeEventListener(ADMIN_ON_EVENT, on);
  }, []);

  function openGallery(): void {
    dismissGuide();
    void loadGallery();
    setGallery(true);
  }
  function openCard(g: PublicGift): void { void loadCard(); setViewing(g); }
  async function report(gift: PublicGift): Promise<boolean> {
    try {
      // A report never hides anything (the owner decides what stays on their page): just say thanks.
      await reportGift(gift.id);
      if (alive.current) toast(t('card.reported'));
      return true;
    } catch (e) {
      if (alive.current) toast(errorText(codeOf(e)));
      return false;
    }
  }
  /** The owner takes a hat off their own page, with the token this browser keeps for it. */
  async function remove(gift: PublicGift): Promise<boolean> {
    const token = readStore('owner:' + slug);
    if (!token) { toast(t('error.notOwner')); return false; }
    try {
      await removeGift(slug, gift.id, token);
      if (!alive.current) return false;
      toast(t('card.removed'));
      takeOff(gift.id);
      void refresh();
      return true;
    } catch (e) {
      if (alive.current) toast(ownerErrorText(e));
      return false;
    }
  }
  /** The owner deletes the page: the token is forgotten and they go home. A page already gone counts as deleted. */
  async function deleteOwnPage(): Promise<void> {
    const token = readStore('owner:' + slug);
    if (!token || deleting === 'busy') return;
    setDeleting('busy');
    try {
      await deletePage(slug, token);
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'not_found')) {
        if (alive.current) { toast(ownerErrorText(e)); setDeleting('ask'); }
        return;
      }
    }
    removeStore('owner:' + slug);
    toast(t('page.deleted'));
    router.replace('/');
  }

  /** 「分享给朋友」 (the owner): the share card sheet. */
  function openShare(): void {
    dismissGuide();
    void loadShare();
    setSharing({ who: 'owner' });
  }
  /** Private controls have a separate entry point. */
  function openMenu(): void {
    dismissGuide(); void loadOwnerMenu(); void loadOwnerKey();
    setSharing(null); setDeleting('no'); setMenu(true);
  }
  /* ---------- what is on screen ---------- */
  const knitted = isKnittedName(page.name);
  const stats = galleryStats(page), best = bestTier(page);
  const count = stats.friends === 0 ? t('page.noneYet') : t(stats.friends === 1 ? 'label.statsOne' : 'label.stats', { n: stats.friends, score: stats.score });
  const showTier = best === 'SSR' || best === 'UR' ? best : null;
  let hintKey: MessageKey | '' = hintOverride ?? stageHint;
  if (hintKey === 'hint.view' && owner) hintKey = active ? 'rail.hint' : 'rail.empty';
  else if (hintKey === 'hint.view' && (!page.giftCount || !active)) hintKey = 'hint.visitor';   // the fabric tip once there is a gift
  const step = flow.step, idle = step === 'view' || step === 'pick';
  const cardGift = viewing?.self ? viewing : viewing ? (page.gifts.find(g => g.id === viewing.id) ?? viewing) : null;
  const hint = revealed || cardGift ? ''                                  // no hint showing through a card
    : stageFailed ? t('stage.failed')
    : hintKey && ready ? t(hintKey, { name: page.name }) : '';
  const doneGift = step === 'done' ? flow.gift : null;
  const covered = knitting || !!trying || (fitting && !!active) || step === 'pick' || step === 'sign' || step === 'done' || cardGift !== null || revealed !== null || shareUrl !== null || saving || gallery || menu || complaint || keyLink !== null || sharing !== null;
  const modal = covered;
  const paused = (covered && !warm && keyLink === null) || sideways;   // the manage link sheet on arrival: the sweater knits on behind it
  useReturnRefresh(() => flowRef.current.step === 'view' && !covered && !choices.current.job, () => void refresh(true));
  const p = page.palette;
  const vars = { '--bg': p.bg, '--bgDeep': p.bgDeep, '--bgLift': p.bgLift, '--ink': p.ink, '--accent': p.accent, '--xmas': p.xmas, '--xmasInk': p.xmasInk } as CSSProperties;
  const warmPick = () => void loadPick();
  const warmSave = () => void loadSave();
  const warmShare = () => void loadShare();
  const stageBox = { w, h, labelBottom: box.top + labelHeight };   // the saved picture's hats take the stage's room
  const warmGallery = () => void loadGallery();
  const showGuide = guideWho !== null && (!owner || !!active) && !guideDone && !full && !pending && ready && step === 'view' && !covered;
  const mineHref = '/?from=' + slug;   // 「我也要一顶」: the new page remembers which page it was made from

  // Until the stage is ready (or failed, or STAGE_WAIT_MS passed) the bar's controls are shown disabled (the server
  // already sends them so): nothing looks usable while it is not. Only their look changes when they turn on.
  const live = ready || stageFailed || waitedOut;
  const off = !live;
  // The home shortcut is a one-shot action. A just-created page shows its private link first.
  const openLinkedSheet = useEffectEvent(() => {
    const hash = window.location.hash;
    // Sharing only needs the public page data. Don't wait for the stage assets.
    if (hash !== '#invite' && !(live && hash === '#gallery')) return;
    dropHash();
    // On the first client frame the owner hook can still have its server snapshot.
    const ownsPage = readStore('owner:' + slug) !== null;
    if (covered || step !== 'view' || (ownsPage && readTab(createdKey(slug)))) return;
    if (hash === '#gallery') openGallery();
    else if (ownsPage) openShare();
  });
  useEffect(() => {
    const visit = () => openLinkedSheet();
    const frame = window.requestAnimationFrame(visit);
    window.addEventListener('hashchange', visit);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('hashchange', visit);
    };
  }, [live, slug]);

  /** A link in the bar: inert (aria-disabled, out of the tab order, a tap does nothing) until the bar turns on. */
  const linkOff = off ? { 'aria-disabled': true, tabIndex: -1 } : {};
  /** 「我也要一顶」: counted as a `want` (fire-and-forget, the navigation never waits for it); nothing while the bar is off. */
  const onMine = (e: { preventDefault(): void }) => { if (off) { e.preventDefault(); return; } track('want', slug); };
  const shareLabel = t(full ? 'page.shareFull' : 'page.share');
  const shareAction = owner && <button type="button" className="btn small plain" aria-haspopup="dialog" onClick={openShare}>{shareLabel}</button>;
  let bar: ReactNode = null;
  if (step === 'opening') {
    bar = <button type="button" className="linkbtn cancel" onClick={cancelOpening}>{t('page.cancelKnit')}</button>;
  } else {
    let left: ReactNode = null, main: ReactNode = null;
    if (idle && owner) {
      left = <button type="button" className="label tagbtn" disabled={off} aria-label={t('save.title')} onClick={() => { dismissGuide(); setSaving(true); }} onPointerEnter={warmSave} onFocus={warmSave}>{t('page.save')}</button>;
      main = <button type="button" className={'btn snow ' + styles.shareButton} aria-haspopup="dialog" disabled={off} onClick={openShare} onPointerEnter={warmShare} onFocus={warmShare}>{shareLabel}</button>;
    } else if (idle && given) {
      left = <button type="button" className="label tagbtn" disabled={off} onClick={() => openCard(given)}>{t('page.seeMine')}</button>;
      main = <Link className="btn snow" href={mineHref} {...linkOff} onClick={onMine}>{t('page.mine')}</Link>;   // the primary action once they have given
    } else if (idle && full) {
      main = <Link className="btn snow" href={mineHref} {...linkOff} onClick={onMine}>{t('page.mine')}</Link>;
    } else if (idle && pending) {
      left = <button type="button" className="label tagbtn" disabled={off} onClick={() => rememberJob(slug, null)}>{t('pick.abandon')}</button>;
      main = <button type="button" className="btn snow" disabled={off} onClick={resume}>{t('pick.resume')}</button>;
    } else if (idle) {
      left = <Link className="label tagbtn" href={mineHref} {...linkOff} onClick={onMine}>{t('done.mine')}</Link>;
      main = <button type="button" className="btn snow" disabled={off} onClick={openPick} onPointerEnter={warmPick} onFocus={warmPick}>{t('page.give')}</button>;
    } else if (step === 'aim' && stageHint !== 'hint.landed') {
      main = <button type="button" className="btn snow" onClick={directWear}>{t('page.directWear')}</button>;
      if (flow.hat.source === 'preset') left = <button type="button" className="label tagbtn" onClick={openPick}>{t('page.changeHat')}</button>;
    }
    bar = (
      <div className="bar">
        {left}{main}
        {idle && <button type="button" className="label tagbtn" disabled={off} onClick={openGallery} onPointerEnter={warmGallery} onFocus={warmGallery}>{t('gallery.title')}</button>}
      </div>
    );
  }

  return (
    <main className="app" style={vars}>
      {/* A phone held sideways: one line over the dimmed stage instead of a cramped page (CSS shows it; state is kept). */}
      <p className="rotate" aria-live="polite">{t('rotate.please')}</p>
      <SweaterStage
        page={stagePage} hats={stageHats} labelBottom={box.top + labelHeight} dockTop={dockTop} muted={muted} paused={paused} stageRef={stageRef} ariaLabel={t('stage.label')}
        onHint={onHint} onReady={() => {
          setReady(true);
          if (flowRef.current.step === 'view') wearOnStage(pageRef.current);
        }} onFail={() => setStageFailed(true)} onLanded={onLanded} onHatTap={onHatTap}
      />
      {ready && !covered && step === 'view' && (
        <HatRail items={hangers(page).filter(item => owner || !item.style)} canWear={owner}
          onChoose={onHanger} bare={!active} worn={active} onPortrait={owner ? fitPortrait : undefined} />
      )}
      <div className="col title-row" style={{ top: box.top }} inert={modal}>
        <h1 ref={labelRef} className={'label ask page-title' + (live ? ' on' : '')}>
          {/* The whole label opens the gallery. */}
          <button type="button" className="label-open" disabled={!idle || off} onClick={openGallery} onPointerEnter={warmGallery} onFocus={warmGallery}>
            {knitted ? <><span className="sr">{page.name} </span>{t('page.wantsShort')}</> : t('page.wants', { name: page.name })}
            <small>
              <span className="stats-row">
                <span>{count}{showTier && <span className="rar" data-tier={showTier}>{showTier}</span>}</span>
                {xmas && <span>{xmas}</span>}
              </span>
            </small>
          </button>
        </h1>
        {admin && <span className="label admin-chip">{t('admin.chip')}</span>}
      </div>
      {!modal && live && idle && <LanguageSwitch pageName={page.name} />}
      {!modal && live && idle && (
        <button type="button" className={'label tagbtn ' + styles.pageAction}
          onClick={owner ? openMenu : () => { dismissGuide(); setComplaint(true); }}>
          {t(owner ? 'page.manage' : 'page.report')}
        </button>
      )}
      {!modal && ready && <button type="button" className="label tagbtn sound" aria-label={t('page.sound')} aria-pressed={!muted} onClick={() => writeStore('muted', muted ? '0' : '1')}>♪</button>}
      {!live && <LoadingLine text={t('loading.thread')} />}
      <div ref={dockRef} className="col dock" inert={modal}>
        {keyRetry !== 'no' && (
          <button type="button" className="label tagbtn key-retry" disabled={keyRetry === 'busy'} aria-busy={keyRetry === 'busy'} onClick={retryKey}>{t('owner.retry')}</button>
        )}
        {/* The retry tag takes the guide's place while it is up: both together reached the avatar's frame. */}
        {showGuide && guideWho && keyRetry === 'no' && <Guide who={guideWho} onDismiss={dismissGuide} />}
        <div className="hint" aria-live="polite">{full && idle ? t('page.full') : owner && showGuide && keyRetry === 'no' ? '' : hint}</div>
        {bar}
        {owner && idle && <div className={styles.knitRow}>
          <button type="button" className="linkbtn quiet" disabled={off} onClick={() => { dismissGuide(); setKnitting(true); }}>
            <span aria-hidden="true">✦ </span>{t('knit.mine')}
          </button>
          {admin && !full && <button type="button" className="linkbtn quiet" disabled={off} onClick={openPick} onPointerEnter={warmPick} onFocus={warmPick}>{t('admin.testGift')}</button>}
        </div>}
      </div>

      {seen.pick && (
        <PickSheet name={page.name}
          open={step === 'pick'} onClose={closePick} triesLeft={admin ? null : triesLeft} tier={admin ? { value: forcedTier, set: setForcedTier } : undefined}
          onPreset={id => choose({ type: 'preset', id })} onWord={word => choose({ type: 'word', word })} onAvatar={file => choose({ type: 'avatar', file })}
        />
      )}
      {seen.sign && (
        <SignSheet name={page.name} key={signKey} open={step === 'sign'} canSend={serverReady} sending={sending} onSend={(n, msg) => void send(n, msg)} onDismiss={withdraw} />
      )}
      {seen.done && (
        <DoneSheet
          open={step === 'done'} name={page.name} message={doneGift?.message ?? ''} avatarUrl={page.avatarUrl} anchor={page.anchor}
          hats={doneGift ? [doneGift.hat] : wornHats} fit={page.display?.fit ?? null} stage={stageBox} onAgain={again} canGiveAgain={admin} onTell={() => { if (doneGift) void tell(doneGift); }} mineHref={mineHref} onMine={() => track('want', slug)}
          onShareCard={() => { if (doneGift) { void loadShare(); setSharing({ who: 'friend', hat: doneGift.hat }); } }} onWarmShareCard={warmShare}
        />
      )}
      {revealed && step === 'reveal' && (
        <HatCard
          key={revealed.gift.id} gift={revealed.gift} mode="reveal" play={play} chime={revealed.chime}
          onClose={putOn} onAnother={openAnother} anotherLeft={admin ? null : triesLeft}
        />
      )}
      {gallery && (   /* unmounted when closed: no tile canvases or pictures kept */
        <GallerySheet open={gallery} onClose={() => setGallery(false)} page={page} owner={owner} onOpen={openCard} onToggle={toggleWear} onPin={pin} shareAction={shareAction}
          onStyle={style => {
            const p = pageRef.current, self = p.gifts.find(isStarter);
            if (!self || !owner) return;
            void chooseDisplay(changeHat(p, self.id, style));
            setGallery(false);
          }} />
      )}
      {cardGift && (
        <HatCard
          key={cardGift.id} gift={cardGift} play={play} onClose={() => setViewing(null)}
          onReport={owner || cardGift.id === page.viewer.gave ? undefined : () => report(cardGift)}
          onRemove={owner && !isStarter(cardGift) ? () => remove(cardGift) : undefined}
          onWear={owner ? () => toggleWear(cardGift.id) : undefined} worn={active?.id === cardGift.id}
        />
      )}
      {knitting && owner && <PersonalSheet onClose={() => setKnitting(false)} onTry={hat => {
        setKnitting(false); setTrying(hat); setFitting(true);
      }} />}
      {fitting && owner && fittingGift && (
        <FittingRoom avatarUrl={page.avatarUrl} anchor={page.anchor} gift={fittingGift} fit={page.display?.fit ?? null}
          publish={!!trying} onInvite={!full ? openShare : undefined}
          ownerSlug={owner ? slug : undefined} allowFusion={owner && allowFusion}
          onClose={() => { setFitting(false); setTrying(null); }}
          onApply={async fit => {
            if (trying) {
              const token = readStore('owner:' + slug);
              if (!token || !owner) throw new Error('owner');
              const { publishPersonal } = await loadKnitApi();
              const added = await publishPersonal(slug, token, trying.id);
              if (!alive.current) return;
              readEpoch.current++;
              const next = withGift(pageRef.current, added);
              pageRef.current = next;
              setPage(next);
              if (!await chooseDisplay({ ...changeHat(next, added.id), fit })) throw new Error('display');
            } else if (!await chooseDisplay({ ...displayOf(pageRef.current), fit })) throw new Error('display');
            setTrying(null);
            setFitting(false);
          }}
          onExpand={allowExpand && !trying ? async () => {
            const token = readStore('owner:' + slug);
            if (!token) throw new ApiError('forbidden', 403);
            const [{ dataUrl }, { expandPage }] = await Promise.all([import('@/lib/dataUrl'), loadKnitApi()]);
            return dataUrl(await expandPage(slug, token));
          } : undefined} />
      )}
      {saving && (
        <SaveSheet slug={slug} name={page.name} avatarUrl={page.avatarUrl} anchor={page.anchor} hats={wornHats} fit={page.display?.fit ?? null} funHats={wornGifts(page).map(g => g.hat)} stage={stageBox} onClose={() => setSaving(false)} shareAction={shareAction} />
      )}
      {menu && (
        <OwnerMenu
          onClose={() => setMenu(false)} onKey={() => { setMenu(false); void showKey(); }}
          deleting={deleting} onDeleting={setDeleting} onDelete={() => void deleteOwnPage()}
        />
      )}
      {sharing && (   /* mounted while open: its pictures and URLs go when it closes */
        <div className={styles.shareLayer}>
          <ShareSheet
            page={page} url={pageUrl()} who={sharing.who} hat={sharing.who === 'friend' ? sharing.hat : null}
            title={t(full || sharing.who === 'friend' ? 'meta.galleryTitle' : 'meta.title', { name: page.name })} onClose={() => setSharing(null)}
          />
        </div>
      )}
      {keyLink !== null && <OwnerKeySheet link={keyLink} wechat={warnWechat}
        temporary={!persisted('owner:' + slug, readStore('owner:' + slug) ?? '')}
        onClose={closeKey} onInvite={inviteNext ? () => { closeKey(); openShare(); } : undefined} />}
      {complaint && <PageDialog slug={slug} onClose={() => setComplaint(false)}
        onError={e => toast(errorText(codeOf(e)))} />}
      {shareUrl !== null && <PageDialog text={shareUrl} onClose={() => setShareUrl(null)} />}
    </main>
  );
}
