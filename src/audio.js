// Spark Pop — Procedural WebAudio SFX + Capacitor Haptics Bridge

let ctx = null;
let soundEnabled = true;
let hapticsEnabled = true;
let mutedForAd = false;

function getAudioCtx() {
  if (mutedForAd || !soundEnabled) return null;
  if (!ctx && typeof window !== 'undefined') {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

export function setSoundEnabled(v) { soundEnabled = !!v; }
export function setHapticsEnabled(v) { hapticsEnabled = !!v; }
export function setMutedForAd(v) {
  mutedForAd = !!v;
  if (ctx) {
    if (mutedForAd && ctx.state === 'running') ctx.suspend().catch(() => {});
    else if (!mutedForAd && soundEnabled && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }
}

function getHaptics() {
  if (!hapticsEnabled || typeof window === 'undefined') return null;
  return window.Capacitor?.Plugins?.Haptics || null;
}

export function hapticImpact(style = 'LIGHT') {
  const H = getHaptics();
  if (!H) return;
  try { H.impact({ style }); } catch {}
}

export function hapticSelect() {
  const H = getHaptics();
  if (!H) return;
  try { H.selectionChanged(); } catch {}
}

export function hapticNotify(type = 'SUCCESS') {
  const H = getHaptics();
  if (!H) return;
  try { H.notification({ type }); } catch {}
}

function playTone(freq, dur, type = 'sine', vol = 0.14, delay = 0, slideTo = null) {
  const ac = getAudioCtx();
  if (!ac) return;
  const now = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(vol, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(now);
  osc.stop(now + dur + 0.02);
}

export function sfxPickup() {
  playTone(420, 0.07, 'sine', 0.12, 0, 640);
  hapticSelect();
}

export function sfxDrop() {
  playTone(220, 0.08, 'triangle', 0.16, 0, 140);
  playTone(520, 0.05, 'sine', 0.07, 0.01);
  hapticImpact('LIGHT');
}

export function sfxInvalid() {
  playTone(180, 0.11, 'sawtooth', 0.07, 0, 120);
  hapticNotify('WARNING');
}

export function sfxClear(lines = 1, streak = 1) {
  const base = 440 * Math.pow(1.06, Math.min(streak - 1, 8));
  const notes = [1, 1.25, 1.5, 2];
  const count = Math.min(notes.length, 1 + lines);
  for (let i = 0; i < count; i++) {
    playTone(base * notes[i], 0.22, 'triangle', 0.14, i * 0.055);
    playTone(base * notes[i] * 2, 0.15, 'sine', 0.06, i * 0.055 + 0.01);
  }
  hapticImpact(lines >= 2 ? 'HEAVY' : 'MEDIUM');
}

export function sfxSparkChain() {
  const notes = [587.33, 739.99, 880, 1174.66, 1479.98];
  notes.forEach((n, i) => {
    playTone(n, 0.24, 'sine', 0.12, i * 0.045);
    playTone(n * 1.5, 0.18, 'triangle', 0.05, i * 0.045 + 0.015);
  });
  hapticNotify('SUCCESS');
}

export function sfxFever() {
  const chord = [261.63, 329.63, 392, 523.25, 659.25, 783.99, 1046.5];
  chord.forEach((n, i) => {
    playTone(n, 0.35, 'triangle', 0.11, i * 0.04);
  });
  hapticNotify('SUCCESS');
}

export function sfxBomb() {
  playTone(130, 0.32, 'sawtooth', 0.18, 0, 38);
  playTone(260, 0.22, 'triangle', 0.14, 0.02, 70);
  playTone(880, 0.18, 'sine', 0.09, 0.08, 1320);
  hapticImpact('HEAVY');
}

export function sfxCoin() {
  playTone(1175, 0.09, 'sine', 0.11, 0);
  playTone(1568, 0.14, 'sine', 0.11, 0.055);
}

export function sfxClick() {
  playTone(620, 0.045, 'sine', 0.08, 0, 740);
  hapticSelect();
}

export function sfxGameOver() {
  const notes = [392, 349.23, 311.13, 261.63];
  notes.forEach((n, i) => playTone(n, 0.28, 'triangle', 0.12, i * 0.11));
  hapticNotify('ERROR');
}
