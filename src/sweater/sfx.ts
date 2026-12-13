/**
 * The stage's little synthesiser (WebAudio, no samples). Silent until `unlock()` is called from a user gesture,
 * so no audio context is created before the browser allows sound; `muted` gates every sound.
 */
export function createSfx(muted = false) {
  let ac: AudioContext | null = null, unlocked = false, closed = false;

  function ctx(): AudioContext | null {
    if (!unlocked || closed) return null;
    if (!ac) {
      try {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return null;
        ac = new AC();
      } catch { return null; }
    }
    if (ac.state === 'suspended') ac.resume().catch(() => { });
    return ac;
  }
  function tone(f: number, dur: number, type: OscillatorType = 'sine', vol = 0.2, slide = 0, delay = 0): void {
    if (muted) return; const a = ctx(); if (!a) return;
    const t = a.currentTime + delay, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + 0.03);
  }
  function noise(dur: number, vol = 0.12, hp = 800, delay = 0): void {
    if (muted) return; const a = ctx(); if (!a) return;
    const t = a.currentTime + delay, n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, n, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = buf; f.type = 'highpass'; f.frequency.value = hp; g.gain.value = vol; s.connect(f); f.connect(g); g.connect(a.destination); s.start(t);
  }

  return {
    /** Call from a user gesture: allows sound from now on and creates/resumes the audio context. */
    unlock(): void { unlocked = true; ctx(); },
    pop() { tone(540, 0.12, 'sine', 0.22, 0.5); },
    thock() { tone(170, 0.16, 'triangle', 0.4, 0.45); noise(0.05, 0.1, 1800); },
    tick() { tone(1500 + Math.random() * 300, 0.025, 'square', 0.03); },
    whoosh() { noise(0.28, 0.1, 500); },
    boing() { tone(240, 0.32, 'sine', 0.22, 2.0); },
    miss() { tone(210, 0.22, 'sawtooth', 0.06, 0.55); },
    chime() { [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.55, 'sine', 0.11, 1, i * 0.075)); },
    shimmer() { [1568, 2093, 2637].forEach((f, i) => tone(f, 0.4, 'sine', 0.05, 1, i * 0.05)); },
    note(f: number) { tone(f, 0.45, 'sine', 0.16); tone(f * 2, 0.3, 'sine', 0.04); },
    jingle() { for (let i = 0; i < 6; i++) { tone(2600 + (i % 2) * 500, 0.09, 'triangle', 0.07, 1, i * 0.085); noise(0.05, 0.05, 5200, i * 0.085); } },
    get muted() { return muted; },
    set muted(v: boolean) { muted = v; },
    close(): void { closed = true; if (ac) ac.close().catch(() => { }); ac = null; },
  };
}
export type Sfx = ReturnType<typeof createSfx>;

/** A short vibration on phones that support it. */
export function buzz(ms: number | number[]): void {
  try { if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(ms); } catch { /* not allowed here */ }
}
