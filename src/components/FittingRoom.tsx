'use client';

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import Link from 'next/link';
import { useLocale, useT } from '@/components/I18n';
import Sheet from '@/components/Sheet';
import AvatarPicker, { type PickedAvatar } from './AvatarPicker';
import BlendExamples from './BlendExamples';
import LocalFinishes from './LocalFinishes';
import { drawPortrait, EXPORT_SIZE, loadPortrait, type ExportHat } from '@/lib/exportImage';
import { isStarter, sampleTier } from '@/shared/display';
import type { MessageKey } from '@/shared/messages';
import { usePortraitFusion } from './usePortraitFusion';
import PortraitFinish, { downloadPng, InviteHint, KnitLabel } from './PortraitFinish';
import { defaultFit, expandedFit, gestureFit, lineFit, normalizeFit, type Layer, type Point } from '@/shared/portrait';
import type { Anchor, PortraitFit, PublicGift } from '@/shared/types';
import styles from './FittingRoom.module.css';

export interface FittingRoomProps {
  avatarUrl: string;
  anchor: Anchor;
  gift: PublicGift;
  fit: PortraitFit | null;
  onClose(): void;
  onApply(fit: PortraitFit): Promise<void>;
  preview?: boolean;
  initialFit?: PortraitFit;
  /** Only the private home preview keeps a just-exported position on close. */
  onKeepPreview?(fit: PortraitFit): void;
  onChangePhoto?(photo: PickedAvatar): void;
  onInvite?(fit: PortraitFit): void;
  ownerSlug?: string;
  publish?: boolean;
  allowFusion?: boolean;
  onExpand?: () => Promise<string>;
}

const labels = {
  'zh-CN': {
    outcome: '直接保存试戴图，或让 AI 顺着头型和画风重画帽子。',
    ai: 'AI 融合', check: '重查次数', left: (n: number) => '剩 ' + n + ' 次',
    heading: '让 AI 帮你戴得更自然？', confirm: '确认融合 · 用 1 次', decline: '先不融合', preparing: '检查本机记录…',
    blockedTitle: '这次没能融合', changePhoto: '换张照片', changeAtHome: '回首页换照片',
    blocked: '图片未通过安全检查，也可能是误判。这次没扣次数，仍可直接保存试戴图。',
    checkFailed: '安全检查暂时不可用，请稍后再试。',
    unavailable: 'AI 融合服务暂时不可用。这次没扣次数，请稍后再试。',
    blendFailed: 'AI 没能生成头像。这次没扣次数，请稍后再试。',
    disconnected: '连接中断，暂时无法确认融合结果。请先查看剩余次数。',
    mixing: '正在按你的画风重绘…', effect: '大致戴好就行，AI 会按头型微调',
    frame: '切到「原图满版」可用 AI 融合，针织相框支持直接存图。',
    position: '拖到额头，双指缩放或旋转',
    consent: '确认后，裁好的头像、帽图和大致位置会发给 OpenAI。AI 会调整帽型和角度，五官或毛发也可能略变。成品暂存在本机，不替换公开头像。',
    extend: '帽顶超出了画框。为保留特写，融合后可能仍有部分帽顶在画面外。', empty: 'AI 融合次数用完啦，试戴图仍可随时保存。',
    example: '看融合对比示例', album: '本机成品', review: '查看成品', wait: '稍等片刻，完成后可与试戴图一键对比。', publish: '戴到头像页',
    publishNote: '戴到头像页后，朋友也能看到这顶帽子和制帽词。', fallback: '这次用基础针织保底，未抽取稀有度。',
    title: '试戴间', doneTitle: '新头像做好了', cardTitle: '晒帽卡', close: '关闭试戴间', style: '头像样式', patch: '针织相框', photo: '原图满版',
    editing: '调整对象', hat: '调帽子', image: '调照片', reset: '复位',
    moveHat: '拖动帽子，双指可缩放或旋转', moveImage: '双指缩放照片，放大后可拖动取景',
    width: '帽檐宽度', tilt: '帽檐倾斜', zoom: '放大照片',
    square: '方形预览', round: '圆形预览', chat: '小头像预览', keyboard: '也可用方向键微调',
    apply: '更新头像页', preview: '戴好了', again: '再试一顶', saving: '保存中…', failed: '没保存成功，刚才的调整还在，再试一次吧。',
    download: '直接保存', edit: '继续调整', downloadError: '图片生成失败，请重试。',
    expand: 'AI 补出头顶', expanding: '正在扩图…', expanded: '扩图仅供本次下载，不会替换原图。',
    expandError: '没能补出头顶，可以继续微调原图。', original: '回到原图',
  },
  en: {
    outcome: 'Save as is, or let AI redraw the hat to fit your portrait.',
    ai: 'AI blend', check: 'Retry balance', left: (n: number) => n + ' left',
    heading: 'Let AI refine the fit?', confirm: 'Blend · Use 1 credit', decline: 'Back to edit', preparing: 'Checking saved blends…',
    blockedTitle: "Couldn't blend this image", changePhoto: 'Change photo', changeAtHome: 'Try a new photo on Home',
    blocked: "This image didn't pass the safety check. It may be a mistake. No credit used. You can still save your try-on.",
    checkFailed: 'Safety check unavailable. Please try again later.',
    unavailable: 'AI blend is temporarily unavailable. No credit used. Try again later.',
    blendFailed: "AI couldn't finish the blend. No credit used. Try again later.",
    disconnected: 'Connection lost. Check your remaining credits before trying again.',
    mixing: 'Matching your style…', effect: 'Set a rough fit. AI adjusts the rest.',
    frame: 'Switch to Full photo for AI blend, or save this knit frame directly.',
    position: 'Drag to move, or pinch & twist to fine-tune.',
    consent: 'Confirm to send the cropped portrait, hat and rough placement to OpenAI. AI adjusts the shape and angle. Faces or fur may change slightly. Saved on this device only. Your public avatar stays as is.',
    extend: 'The hat extends past the frame. The tip may stay cropped to keep your close-up.', empty: 'Out of AI blends - you can still save your try-on anytime.',
    example: 'See before & after', album: 'Saved blends', review: 'Past blend', wait: "Keep this open - you can compare before & after once it's done.", publish: 'Wear on page',
    publishNote: 'Wearing this on your page shares the hat and prompt word with friends.', fallback: 'Fell back to a classic knit - no rarity tier rolled.',
    title: 'Fitting room', doneTitle: 'Your new avatar', cardTitle: 'Hat card', close: 'Close fitting room', style: 'Portrait style', patch: 'Knit frame', photo: 'Full photo',
    editing: 'Edit layer', hat: 'Hat', image: 'Photo', reset: 'Reset',
    moveHat: 'Drag to move · Pinch or twist with two fingers', moveImage: 'Pinch to zoom in, then drag to frame',
    width: 'Brim width', tilt: 'Tilt', zoom: 'Zoom',
    square: 'Square view', round: 'Circle crop', chat: 'Chat size', keyboard: 'Or nudge with arrow keys',
    apply: 'Update page', preview: 'Looks good', again: 'Try another hat', saving: 'Saving…', failed: "Couldn't save - your adjustments are intact, try again.",
    download: 'Save image', edit: 'Keep editing', downloadError: "Couldn't render image - please try again.",
    expand: 'Extend top with AI', expanding: 'Extending…', expanded: 'Download only - your page keeps the original photo.',
    expandError: "Couldn't extend the top - you can still adjust the original.", original: 'Back to original',
  },
};

type Images = Awaited<ReturnType<typeof loadPortrait>>;
type FitSetter = (next: (previous: PortraitFit) => PortraitFit) => void;
type Stroke = { start: Point; end: Point };
type LineMode = null | 'ready' | 'short' | Stroke;

function useGesture(layer: Layer, update: FitSetter, enabled: boolean, finishLine: (a: Point, b: Point) => boolean) {
  const pointers = useRef(new Map<number, Point>());
  const [line, setLine] = useState<LineMode>(null);
  function changeLine(next: LineMode = null) {
    pointers.current.clear();
    setLine(next);
  }
  function location(e: PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  }
  function release(e: PointerEvent<HTMLCanvasElement>) {
    const start = pointers.current.get(e.pointerId);
    if (!start) return;
    pointers.current.delete(e.pointerId);
    if (!line) return;
    if (e.type !== 'pointerup') changeLine('ready');
    else changeLine(finishLine(start, location(e)) ? null : 'short');
  }
  const gestures = {
    onPointerDown(e: PointerEvent<HTMLCanvasElement>) {
      if (!enabled || e.button !== 0 || pointers.current.size >= (line ? 1 : 2)) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      const start = location(e);
      pointers.current.set(e.pointerId, start);
      if (line) setLine({ start, end: start });
    },
    onPointerMove(e: PointerEvent<HTMLCanvasElement>) {
      const start = pointers.current.get(e.pointerId);
      if (!enabled || !start) return;
      if (line) {
        setLine({ start, end: location(e) });
        return;
      }
      const from = Array.from(pointers.current.values());
      pointers.current.set(e.pointerId, location(e));
      const to = Array.from(pointers.current.values());
      update(p => gestureFit(p, layer, from, to));
    },
    onPointerUp: release, onPointerCancel: release, onLostPointerCapture: release,
    onKeyDown(e: KeyboardEvent<HTMLCanvasElement>) {
      const steps: Record<string, number[]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const step = steps[e.key];
      if (!enabled || line || !step) return;
      e.preventDefault();
      const n = e.shiftKey ? 0.04 : 0.005;
      update(p => gestureFit(p, layer, [{ x: 0, y: 0 }], [{ x: n * step[0], y: n * step[1] }]));
    },
  };
  return { gestures, line, changeLine };
}

/** Separate from the photo canvas so these stitches never enter a saved PNG. */
function BrimGuide({ stroke, valid }: { stroke: Stroke; valid: boolean }) {
  const { start, end } = stroke;
  const points = { x1: start.x * 1000, y1: start.y * 1000, x2: end.x * 1000, y2: end.y * 1000 };
  return (
    <svg className={styles.guide} viewBox="0 0 1000 1000" aria-hidden="true" strokeLinecap="round">
      <line {...points} stroke="#173732" strokeWidth="14" />
      <line {...points} stroke="#ffe585" strokeWidth="8" strokeDasharray="22 25" />
      {[start, end].map((p, index) => (
        <circle key={index} cx={p.x * 1000} cy={p.y * 1000} r="21" stroke="#4b2614" strokeWidth="5"
          fill={valid ? '#ffcd59' : 'white'} />
      ))}
    </svg>
  );
}

export default function FittingRoom({ avatarUrl, anchor, gift, fit, onClose, onApply, preview, onExpand, initialFit, ownerSlug, allowFusion, onInvite, onKeepPreview, onChangePhoto, publish }: FittingRoomProps) {
  const t = useT(), copy = labels[useLocale()];
  const [pose, setPose] = useState(() => fit ? normalizeFit(fit) : defaultFit(anchor));
  const initialPose = useRef(pose);
  const drafts = useRef<Partial<Record<PortraitFit['mode'], PortraitFit>>>({});
  const [layer, setLayer] = useState<Layer>('hat');
  const [round, setRound] = useState(false);
  const [saved, setSaved] = useState('');
  const [pending, setPending] = useState<'expand' | 'apply' | null>(null);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<{ url: string; original: PortraitFit } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const url = expanded?.url ?? avatarUrl;
  const fusion = usePortraitFusion(!!allowFusion, ownerSlug);
  const showing = !!saved || !!fusion.result;
  const confirming = !!fusion.prepared;
  const blocked = confirming && fusion.error === 'blocked';
  const locked = !!pending || !!fusion.busy;
  const canBlend = fusion.enabled && !expanded && pose.mode === 'photo';
  const displayTier = !isStarter(gift) || sampleTier(gift);
  const [history, setHistory] = useState(false);
  const [examples, setExamples] = useState(false);
  const [postcardView, setPostcardView] = useState(false);
  const [unblended, setUnblended] = useState('');
  // Page refreshes can replace the gift object without changing either of its images.
  const hat = JSON.stringify({ spec: gift.hat.spec, image: gift.hat.image });
  const [loaded, setLoaded] = useState<{ url: string; hat: string; attempt: number; images: Images | null }>();
  const images = loaded?.url === url && loaded.hat === hat && loaded.attempt === attempt ? loaded.images : undefined;
  const main = useRef<HTMLCanvasElement>(null), small = useRef<HTMLCanvasElement>(null), mini = useRef<HTMLCanvasElement>(null);
  // Keep the committed pose and both style drafts intact until a valid pointer-up.
  const { gestures, line, changeLine } = useGesture(layer, setPose, !!images && !locked && !showing && !confirming, (a, b) => {
    const next = lineFit(pose, a, b);
    if (!next) return false;
    setPose(next);
    setLayer('hat');
    return true;
  });
  const stroke = line && typeof line === 'object' ? line : null;
  const draft = stroke ? lineFit(pose, stroke.start, stroke.end) : null;
  const drawing = line !== null;
  const lineHint = line === 'short' ? t('fit.lineRetry') : t('fit.lineGuide');
  const hatLayer = layer === 'hat', hint = hatLayer ? copy.moveHat : copy.moveImage;

  useEffect(() => {
    const abort = new AbortController();
    const done = (images: Images | null) => {
      if (!abort.signal.aborted) setLoaded({ url, hat, attempt, images });
    };
    const requested = JSON.parse(hat) as ExportHat;
    // A cached procedural knit is fine for a distant thumbnail, but the
    // full preview, download and AI reference must match the chosen hat.
    loadPortrait(url, [requested], abort.signal).then(
      result => done(requested.image && !result.skins[0]?.img ? null : result), () => done(null),
    );
    return () => abort.abort();
  }, [url, hat, attempt]);

  useLayoutEffect(() => {
    const c = main.current, g = c?.getContext('2d');
    if (!c || !g || !images) return;
    g.imageSmoothingQuality = 'high';
    drawPortrait(g, images.avatar, drawing && !draft ? null : images.skins[0], draft ?? pose, 0, 0, c.width);
    for (const thumb of [small.current, mini.current]) {
      const ctx = thumb?.getContext('2d');
      if (thumb && ctx) {
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(c, 0, 0, thumb.width, thumb.height);
      }
    }
  }, [pose, images, drawing, draft]);

  function resetPose(mode: PortraitFit['mode']) {
    return initialFit?.mode === mode ? initialFit : defaultFit(anchor, mode);
  }

  function switchStyle(mode: PortraitFit['mode']) {
    changeLine();
    if (pose.mode === mode) return;
    drafts.current[pose.mode] = pose;
    setPose(drafts.current[mode] ?? resetPose(mode));
    setError('');
  }

  function reset() {
    changeLine();
    setPose(expanded ? expandedFit(anchor) : resetPose(pose.mode));
    setLayer('hat');
    setError('');
  }

  async function apply() {
    if (locked || expanded || !images || drawing) return;
    setError('');
    setPending('apply');
    try { await onApply(pose); }
    catch { setError(copy.failed); }
    finally { setPending(null); }
  }

  async function expand() {
    if (pending || !onExpand) return;
    setError('');
    setPending('expand');
    try {
      const result = await onExpand();
      if (result) {
        setExpanded({ url: result, original: pose });
        setPose(expandedFit(anchor));
        setLayer('hat');
      }
    } catch { setError(copy.expandError); }
    finally { setPending(null); }
  }

  function download() {
    if (!main.current || !images || drawing) return;
    try {
      // Synchronous so the browser still recognises this as a user-initiated download.
      const src = blocked ? unblended : main.current.toDataURL('image/png');
      if (!src.startsWith('data:image/png')) throw new Error('png');
      if (blocked) fusion.edit();
      setError('');
      setSaved(src);
      downloadPng(src);
    } catch { setError(copy.downloadError); }
  }

  async function prepareBlend() {
    if (!images || !main.current || locked || drawing || !canBlend) return;
    setError('');
    try {
      setUnblended(main.current.toDataURL('image/png'));
      await fusion.prepare(images, pose);
    } catch { setError(copy.downloadError); }
  }
  const exit = () => {
    if (locked) return;
    if (!expanded && (showing || pose !== initialPose.current)) onKeepPreview?.(pose);
    onClose();
  };
  const invite = onInvite ? () => onInvite(pose) : undefined;
  const visible = draft ?? pose;
  const size = Math.round(100 * (hatLayer ? visible.w : visible.zoom)), angle = Math.round(visible.tilt * 180 / Math.PI);
  const applyButton = !expanded && (
    <button type="button" className="btn small plain" disabled={locked || !images || drawing}
      onClick={apply}>{pending === 'apply' ? copy.saving : publish ? copy.publish : preview ? (showing ? copy.again : copy.preview) : copy.apply}</button>
  );
  const status = fusion.balance;
  const blendError = fusion.error === 'moderation_unavailable' ? copy.checkFailed
    : fusion.error === 'fusion_unavailable' ? copy.unavailable
    : fusion.error === 'fusion_failed' ? copy.blendFailed
    : fusion.error === 'network' ? copy.disconnected
    : fusion.error && (t(('error.' + fusion.error) as MessageKey) ?? t('error.internal'));
  const sheetTitle = history ? copy.album : blocked ? copy.blockedTitle : confirming ? (status?.remaining === 0 ? copy.review : copy.heading) : showing ? (postcardView ? copy.cardTitle : copy.doneTitle) : copy.title;
  const editBlend = () => { fusion.edit(); setExamples(false); setError(''); };
  return (
    <Sheet open title={sheetTitle} closeLabel={copy.close} className={styles.room} onClose={exit} onBackdrop={exit}>
      {history && <LocalFinishes back={() => setHistory(false)} />}
      {showing && <PortraitFinish image={fusion.result?.url ?? saved} gift={gift} balance={status}
        original={fusion.result ? unblended : undefined} reused={fusion.result?.reused} ownerSlug={ownerSlug}
        onPostcardChange={setPostcardView}
        onEdit={() => { setPostcardView(false); fusion.edit(); setSaved(''); }} onInvite={invite}
        onForget={fusion.result?.key ? fusion.forget : undefined} apply={applyButton} publishNote={publish ? copy.publishNote : undefined} error={error} />}
      <div className={styles.body} data-confirming={confirming || undefined} hidden={showing || history}>
        {!showing && !confirming && (
          <button type="button" className={styles.lineButton} disabled={!images || locked} aria-pressed={drawing}
            onClick={() => { changeLine(drawing ? null : 'ready'); setError(''); }}>
            <svg width="25" height="16" viewBox="0 0 25 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 12 21 4" strokeDasharray="3 2" />
              <circle cx="4" cy="12" r="3" fill="white" />
              <circle cx="21" cy="4" r="3" fill="white" />
            </svg>
            {t(drawing ? 'fit.lineCancel' : 'fit.line')}
          </button>
        )}
        {!showing && !confirming && (
          <div className={styles.row}>
            {expanded ? (
              <button type="button" className={styles.link} onClick={() => {
                changeLine(); setPose(expanded.original); setExpanded(null); setError(''); setLayer('hat');
              }}>{copy.original}</button>
            ) : (
              <div className={styles.tabs} role="group" aria-label={copy.style}>
                {(['photo', 'patch'] as const).map(mode => (
                  <button type="button" key={mode} disabled={locked} aria-pressed={pose.mode === mode}
                    onClick={() => switchStyle(mode)}>{copy[mode]}</button>
                ))}
              </div>
            )}
            <button type="button" className={styles.link} disabled={locked} aria-pressed={round}
              onClick={() => { changeLine(); setRound(!round); }}>{round ? copy.square : copy.round}</button>
          </div>
        )}
        {displayTier && !confirming && <div className={styles.tag}><KnitLabel gift={gift} /></div>}
        <div className={styles.preview} data-compact={!drawing && !confirming && !!images || undefined}>
          <div className={styles.art} data-round={round && !confirming} data-drawing={drawing}>
            <canvas ref={main} width={EXPORT_SIZE} height={EXPORT_SIZE} className={styles.canvas}
              role="group" tabIndex={images && !confirming ? 0 : -1} aria-label={drawing ? lineHint : hint + ' · ' + copy.keyboard}
              hidden={!images} {...gestures} />
            {stroke && <BrimGuide stroke={stroke} valid={!!draft} />}
            {!images && !saved && (
              <div className={styles.placeholder} role={images === null ? 'alert' : 'status'}>
                {images === null ? <>
                  {t('save.failed')}
                  <button type="button" className="btn small plain" onClick={() => setAttempt(n => n + 1)}>{t('save.retry')}</button>
                </> : t('save.knitting')}
              </div>
            )}
          </div>
          {drawing && <div role="status" className={styles.lineHint}>{lineHint}</div>}
          <div className={styles.sizes} hidden={!images || drawing || confirming}>
            <canvas ref={small} width={96} height={96} aria-hidden="true" />
            <canvas ref={mini} width={64} height={64} aria-hidden="true" />
            <span>{copy.chat}<br />48 / 32 px</span>
            {canBlend && (preview ? (status?.remaining !== 0 && <p className={styles.choice}>{copy.outcome}</p>) : applyButton)}
            {!canBlend && onExpand && !expanded && (
              <button type="button" className={styles.link} disabled={!!pending} onClick={expand}>
                {pending === 'expand' ? copy.expanding : copy.expand}
              </button>
            )}
          </div>
        </div>
        {expanded && <div className={styles.notice} role="status">{copy.expanded}</div>}
        {!showing && !confirming && (
          <fieldset className={styles.controls} disabled={!images || locked}>
            <div className={styles.row}>
              <div className={styles.tabs} role="group" aria-label={copy.editing}>
                <button type="button" aria-pressed={hatLayer} onClick={() => { changeLine(); setLayer('hat'); }}>{copy.hat}</button>
                <button type="button" aria-pressed={!hatLayer} onClick={() => { changeLine(); setLayer('photo'); }}>{copy.image}</button>
              </div>
              <button type="button" className={styles.link} onClick={reset}>{copy.reset}</button>
            </div>
            <div className={styles.hint} aria-hidden={drawing}>{hatLayer && canBlend ? copy.position : hint}</div>
            <label className={styles.slider}>
              {hatLayer ? copy.width : copy.zoom}
              <input type="range" disabled={drawing} min={hatLayer ? 15 : 100} max={hatLayer ? 155 : 400} value={size}
                aria-label={hatLayer ? copy.width : copy.zoom} aria-valuetext={size + '%'}
                onChange={e => setPose(normalizeFit({ ...pose, [hatLayer ? 'w' : 'zoom']: e.currentTarget.valueAsNumber / 100 }))} />
              <span>{size}%</span>
            </label>
            {hatLayer && (
              <label className={styles.slider}>
                {copy.tilt}
                <input type="range" disabled={drawing} min={-74} max={74} value={angle} aria-label={copy.tilt} aria-valuetext={angle + '°'}
                  onChange={e => setPose({ ...pose, tilt: e.currentTarget.valueAsNumber * Math.PI / 180 })} />
                <span>{angle}°</span>
              </label>
            )}
          </fieldset>
        )}
        {confirming ? <section className={styles.consent}>
          {fusion.busy === 'generating' ? <div role="status" className={styles.processing}>
            <strong>{copy.mixing}</strong><p>{copy.wait}</p>
          </div> : blocked ? <>
            <p role="alert" className={styles.blocked}>{copy.blocked}</p>
            {error && <p className={styles.error} role="alert">{error}</p>}
            <div className={styles.actions}>
              {onChangePhoto
                ? <AvatarPicker value={null} actionLabel={copy.changePhoto} onPick={onChangePhoto}
                    onError={code => setError(t(('error.' + code) as MessageKey) ?? t('error.bad_image'))} />
                : <Link className="btn small plain" href="/" prefetch={false}>{copy.changeAtHome}</Link>}
              <button type="button" className="btn small" onClick={download} disabled={!images || locked}>{copy.download}</button>
            </div>
            <button type="button" className={styles.link} onClick={editBlend}>{copy.edit}</button>
          </> : <>
            {status?.remaining !== 0 && <strong>{copy.effect} <span className={styles.balance}>· {status ? copy.left(status.remaining) : '…'}</span></strong>}
            {status?.remaining === 0 ? <p>{copy.empty} <InviteHint balance={status} /></p> : <>
              <p>{copy.consent}</p>
              {fusion.prepared?.extended && <p>{copy.extend}</p>}
              <button className={styles.link} type="button" aria-expanded={examples}
                onClick={() => setExamples(!examples)}>{copy.example} {examples ? '−' : '+'}</button>
              {examples && <BlendExamples />}
            </>}
            {status?.remaining === 0 && <button className={styles.link} type="button" onClick={() => setHistory(true)}>{copy.album} ›</button>}
            {blendError && <p role="alert" className={styles.error}>{blendError}</p>}
            <div className={styles.actions}>
              <button type="button" className="btn small plain" onClick={editBlend}>{copy.decline}</button>
              {!status ? <button type="button" className="btn small" onClick={fusion.retryBalance}>{copy.check}</button>
                : status.remaining === 0 && invite ? <button type="button" className="btn small" onClick={invite}>{t('home.invite')}</button>
                : status.remaining > 0 && <button type="button" className="btn small" disabled={locked} onClick={fusion.confirm}>{copy.confirm}</button>}
            </div>
          </>}
        </section> : <>
          {canBlend && !drawing && (fusion.busy || status?.remaining === 0) && <div className={styles.description}>
            {fusion.busy ? copy.preparing : copy.empty}
          </div>}
          {fusion.enabled && pose.mode === 'patch' && !drawing && <div className={styles.description}>{copy.frame}</div>}
          {!showing && publish && <div className={styles.notice}>{copy.publishNote}</div>}
          {gift.hat.status === 'failed' && <div className={styles.notice}>{copy.fallback}</div>}
          {(error || blendError) && <div role="alert" className={styles.error}>{error || blendError}</div>}
          <div className={styles.actions}>
            <button type="button" className="btn small" disabled={locked || !images || drawing}
              onClick={download}>{copy.download}</button>
            {canBlend ? <button type="button" className={styles.blend} disabled={locked || !images || drawing || status === undefined} onClick={prepareBlend}>
              <span>{status?.remaining === 0 ? copy.review : copy.ai}</span>
              <small>{status ? copy.left(status.remaining) : status === null ? copy.check : '…'}</small>
            </button> : applyButton}
          </div>
        </>}
      </div>
    </Sheet>
  );
}
