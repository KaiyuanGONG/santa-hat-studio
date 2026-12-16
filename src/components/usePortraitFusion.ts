import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import { release, toPng, type loadPortrait } from '@/lib/exportImage';
import { dataUrl } from '@/lib/dataUrl';
import { isWeChat } from '@/lib/wechat';
import { readBalance, submitFusion } from '@/lib/fuse';
import { fusionFrame } from '@/lib/fusionFrame';
import { compositionKey, forgetFusion, recalled, rememberFusion } from '@/lib/fusionCache';
import { FUSION_MAX_BYTES, type FusionGuide, type FusionStatus } from '@/shared/fusion';
import type { PortraitFit } from '@/shared/types';

type Images = Awaited<ReturnType<typeof loadPortrait>>;
type Prepared = { key: string | null; attemptKey: string; frame: Blob; hat: Blob; guide: FusionGuide; extended: boolean };
type Result = { key: string | null; url: string; reused: boolean };

export function usePortraitFusion(enabled: boolean, ownerSlug?: string) {
  const [balance, setBalance] = useState<FusionStatus | null>();
  const [prepared, setPrepared] = useState<Prepared>();
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState<'preparing' | 'generating' | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const lock = useRef(false), alive = useRef(false);
  // Never persist refusals. Each room opens on one photo and one hat, so
  // pose alone also works in WebViews without crypto.subtle.
  const blocked = useRef(new Set<string>());
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const stop = new AbortController();
    const timeout = setTimeout(() => stop.abort(), 9000);
    let stale = false;
    readBalance(stop.signal).then(status => { if (!stale) setBalance(status); },
      () => { if (!stale) setBalance(null); }).finally(() => clearTimeout(timeout));
    return () => { stale = true; clearTimeout(timeout); stop.abort(); };
  }, [enabled, attempt]);
  useEffect(() => () => { if (result?.url.startsWith('blob:')) URL.revokeObjectURL(result.url); }, [result]);

  async function finish(image: Blob, key: string | null, reused: boolean) {
    // Embedded WeChat browsers cannot long-press a blob: URL to save it.
    const inline = isWeChat() ? await dataUrl(image).catch(() => '') : '';
    if (alive.current) {
      setPrepared(undefined);
      setResult({ key, url: inline || URL.createObjectURL(image), reused });
    }
  }

  // This step does not send anything. Even with zero credits, a previous
  // composition can be opened locally without requesting another edit.
  async function prepare(images: Images, pose: PortraitFit) {
    if (lock.current || !enabled || pose.mode !== 'photo' || !images.skins[0]) return;
    if (!balance?.enabled) { setAttempt(n => n + 1); return; }
    lock.current = true;
    setBusy('preparing'); setError('');
    try {
      const { c, hat: art, guide, extended } = fusionFrame(images.avatar, images.skins[0], pose);
      const [frame, hat] = await Promise.all([
        toPng(c).finally(() => release(c)),
        toPng(art).finally(() => release(art)),
      ]);
      if (frame.size + hat.size > FUSION_MAX_BYTES) throw new Error('Image too large');
      const key = await compositionKey(frame, hat, guide);
      const cached = key ? await recalled(key) : undefined;
      if (cached) await finish(cached, key, true);
      else if (alive.current) {
        const attemptKey = key ?? JSON.stringify(pose);
        setPrepared({ key, attemptKey, frame, hat, guide, extended });
        if (blocked.current.has(attemptKey)) setError('blocked');
        else setAttempt(n => n + 1);
      }
    } catch { setError('bad_image'); }
    finally { lock.current = false; setBusy(null); }
  }

  async function confirm() {
    if (lock.current || !enabled || !prepared || !balance?.remaining || !balance.enabled || blocked.current.has(prepared.attemptKey)) return;
    lock.current = true;
    setBusy('generating'); setError('');
    try {
      const { image, remaining } = await submitFusion(prepared, ownerSlug);
      if (prepared.key) void rememberFusion(prepared.key, image);
      await finish(image, prepared.key, false);
      setBalance({ ...balance, remaining });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'internal';
      if (code === 'blocked') blocked.current.add(prepared.attemptKey);
      if (code === 'network' || code === 'internal') setBalance(undefined);
      setError(code);
      setAttempt(n => n + 1);
    } finally { lock.current = false; setBusy(null); }
  }

  function edit() {
    if (lock.current) return;
    setError(''); setPrepared(undefined); setResult(undefined);
  }
  async function forget() {
    if (result?.key) await forgetFusion(result.key);
    edit();
  }

  return { enabled: enabled && balance?.enabled !== false, balance, prepared, result, busy, error, prepare, confirm, edit, forget, retryBalance: () => setAttempt(n => n + 1) };
}
