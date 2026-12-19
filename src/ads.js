// Spark Pop — AdMob (@capacitor-community/admob ^9.1.0) Integration
// Defaults to Google's official iOS test unit IDs during development.
// NEVER renders HTML placeholder ads on native iOS (if not ready, skip cleanly).
//
// Build 4 — Studio KB §16 interstitial cadence:
//   * first-ever interstitial only after >= 3 completed runs AND >= 3 min cumulative play
//   * returning sessions: >= 75 s of session play before any interstitial
//   * >= 120 s between interstitials, <= 1 per 3 completed runs, <= 3 per session
//   * no interstitial for >= 120 s after any rewarded ad
//   * Remove Ads / Starter Pack owners: zero interstitials
//   * interstitials only fire from the post-Revive exit (Play Again / Home), never on Game Over itself

import { setMutedForAd } from './audio.js';

const USE_LIVE_ADS = true;

const TEST_UNITS = {
  interstitial: 'ca-app-pub-3940256099942544/4411468910',
  rewarded: 'ca-app-pub-3940256099942544/1712485313',
};

const LIVE_UNITS = {
  // Live Spark Pop iOS AdMob unit IDs (pub-8642308061772821)
  interstitial: 'ca-app-pub-8642308061772821/7091576701',
  rewarded: 'ca-app-pub-8642308061772821/9554088511',
};

const UNITS = USE_LIVE_ADS ? LIVE_UNITS : TEST_UNITS;

export const INTERSTITIAL_MIN_RUNS = 3;
export const INTERSTITIAL_RUNS_BETWEEN = 3;
export const INTERSTITIAL_COOLDOWN_MS = 120000;
export const NEW_PLAYER_MIN_PLAY_MS = 180000;
export const RETURNING_SESSION_GRACE_MS = 75000;
export const MAX_INTERSTITIALS_PER_SESSION = 3;
export const POST_REWARDED_PROTECTION_MS = 120000;

const CADENCE_KEY = 'sparkPop_adCadence';
const SESSION_KEY = 'sparkPop_sessionsStarted';

// Injectable clock (QA can drive time deterministically)
let nowFn = () => Date.now();
export function setAdClock(fn) { nowFn = typeof fn === 'function' ? fn : () => Date.now(); }

let initialized = false;
let interstitialReady = false;
let rewardedReady = false;
let removeAdsOwned = false;
let starterPackOwned = false;

function readJSON(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v && typeof v === 'object' ? v : fallback; } catch { return fallback; }
}
function writeJSON(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} }

// Persisted across launches: completed runs, cumulative play ms, whether any interstitial ever showed
let persisted = { completedRuns: 0, totalPlayMs: 0, firstInterstitialShown: false, runsSinceInterstitial: 0, lastInterstitialAt: 0, lastRewardedAt: 0 };
{
  const p = readJSON(CADENCE_KEY, {});
  persisted = { ...persisted, ...p };
}
function persistCadence() { writeJSON(CADENCE_KEY, persisted); }

// Session state (reset every launch)
let returningSession = false;
let sessionPlayMs = 0;
let interstitialsThisSession = 0;
let lastTickAt = 0;
let playActive = false;
{
  let n = 0;
  try { n = Number(localStorage.getItem(SESSION_KEY) || 0) || 0; } catch {}
  returningSession = n > 0;
  try { localStorage.setItem(SESSION_KEY, String(n + 1)); } catch {}
}

function isAdFree() { return removeAdsOwned || starterPackOwned; }

function getAdMob() {
  if (typeof window === 'undefined') return null;
  if (!window.Capacitor?.isNativePlatform?.()) return null;
  return window.Capacitor?.Plugins?.AdMob || null;
}

export function setRemoveAdsOwned(v) {
  removeAdsOwned = !!v;
}
export function setStarterPackOwned(v) {
  starterPackOwned = !!v;
}

// ---- Play-time tracking (call setPlayActive(true) while a run is on screen and being played) ----
function tickPlayTime() {
  const t = nowFn();
  if (playActive && lastTickAt) {
    const dt = Math.max(0, Math.min(5000, t - lastTickAt)); // clamp gaps (backgrounded app)
    sessionPlayMs += dt;
    persisted.totalPlayMs += dt;
  }
  lastTickAt = t;
}
export function setPlayActive(v) {
  tickPlayTime();
  playActive = !!v;
}
if (typeof window !== 'undefined') {
  setInterval(() => { if (playActive) { tickPlayTime(); persistCadence(); } }, 1000);
  globalThis.document?.addEventListener?.('visibilitychange', () => {
    tickPlayTime();
    if (document.visibilityState === 'hidden') { playActive = false; persistCadence(); }
  });
}

// ---- Completed runs (once per finished run, when the player leaves the Game Over sheet) ----
export function noteRunCompleted() {
  persisted.completedRuns += 1;
  persisted.runsSinceInterstitial += 1;
  persistCadence();
  return persisted.completedRuns;
}

export function noteRewardedAdWatched() {
  persisted.lastRewardedAt = nowFn();
  persistCadence();
}

/**
 * Pure eligibility check for §16. Returns { ok, reason }.
 */
export function interstitialEligibility() {
  tickPlayTime();
  const now = nowFn();
  if (isAdFree()) return { ok: false, reason: 'ad_free' };
  if (interstitialsThisSession >= MAX_INTERSTITIALS_PER_SESSION) return { ok: false, reason: 'session_cap' };
  if (!persisted.firstInterstitialShown) {
    if (persisted.completedRuns < INTERSTITIAL_MIN_RUNS) return { ok: false, reason: 'new_player_runs' };
    if (persisted.totalPlayMs < NEW_PLAYER_MIN_PLAY_MS) return { ok: false, reason: 'new_player_playtime' };
  }
  if (returningSession && sessionPlayMs < RETURNING_SESSION_GRACE_MS) return { ok: false, reason: 'session_grace' };
  if (persisted.runsSinceInterstitial < INTERSTITIAL_RUNS_BETWEEN && persisted.firstInterstitialShown) return { ok: false, reason: 'runs_between' };
  if (persisted.lastInterstitialAt && now - persisted.lastInterstitialAt < INTERSTITIAL_COOLDOWN_MS) return { ok: false, reason: 'cooldown' };
  if (persisted.lastRewardedAt && now - persisted.lastRewardedAt < POST_REWARDED_PROTECTION_MS) return { ok: false, reason: 'post_rewarded' };
  return { ok: true, reason: 'eligible' };
}

export function getAdCadenceState() {
  tickPlayTime();
  return {
    ...persisted,
    returningSession,
    sessionPlayMs,
    interstitialsThisSession,
    removeAdsOwned,
    starterPackOwned,
    eligibility: interstitialEligibility(),
  };
}

export async function initAds() {
  if (initialized) return;
  initialized = true;
  const AdMob = getAdMob();
  if (!AdMob) return;

  try {
    // 1. Google UMP Consent
    if (typeof AdMob.requestConsentInfo === 'function') {
      const info = await AdMob.requestConsentInfo({});
      if (info?.isConsentFormAvailable && info?.status === 'REQUIRED') {
        await AdMob.showConsentForm();
      }
    }
    // 2. Apple App Tracking Transparency
    if (typeof AdMob.requestTrackingAuthorization === 'function') {
      await AdMob.requestTrackingAuthorization();
    }
    // 3. Initialize AdMob with ParentalGuidance rating
    await AdMob.initialize({
      initializeForTesting: !USE_LIVE_ADS,
      maxAdContentRating: 'ParentalGuidance',
      tagForChildDirectedTreatment: false,
      tagForUnderAgeOfConsent: false,
    });

    AdMob.addListener?.('interstitialAdLoaded', () => { interstitialReady = true; });
    AdMob.addListener?.('interstitialAdDismissed', () => {
      interstitialReady = false;
      setMutedForAd(false);
      preloadInterstitial();
    });
    AdMob.addListener?.('interstitialAdFailedToLoad', () => { interstitialReady = false; });

    AdMob.addListener?.('rewardedVideoAdLoaded', () => { rewardedReady = true; });
    AdMob.addListener?.('rewardedVideoAdDismissed', () => {
      rewardedReady = false;
      setMutedForAd(false);
      preloadRewarded();
    });
    AdMob.addListener?.('rewardedVideoAdFailedToLoad', () => { rewardedReady = false; });

    preloadInterstitial();
    preloadRewarded();
  } catch {
    // Graceful no-op if native plugin unavailable
  }
}

export async function preloadInterstitial() {
  const AdMob = getAdMob();
  if (!AdMob || isAdFree()) return;
  try {
    await AdMob.prepareInterstitial({ adId: UNITS.interstitial, isTesting: !USE_LIVE_ADS });
    interstitialReady = true;
  } catch {
    interstitialReady = false;
  }
}

export async function preloadRewarded() {
  const AdMob = getAdMob();
  if (!AdMob) return;
  try {
    await AdMob.prepareRewardVideoAd({ adId: UNITS.rewarded, isTesting: !USE_LIVE_ADS });
    rewardedReady = true;
  } catch {
    rewardedReady = false;
  }
}

function markInterstitialShown() {
  interstitialsThisSession += 1;
  persisted.firstInterstitialShown = true;
  persisted.runsSinceInterstitial = 0;
  persisted.lastInterstitialAt = nowFn();
  persistCadence();
}

/**
 * Called ONLY after the player has resolved the Revive choice and taps Play Again / Home.
 * Never called from triggerGameOver().
 */
export async function maybeShowInterstitialOnRunEnd() {
  const elig = interstitialEligibility();
  logDecision(elig);
  if (!elig.ok) return false;
  const AdMob = getAdMob();
  if (!AdMob) return false; // Never show HTML fake ads
  if (!interstitialReady) {
    preloadInterstitial();
    return false;
  }
  try {
    setMutedForAd(true);
    await AdMob.showInterstitial();
    markInterstitialShown();
    return true;
  } catch {
    setMutedForAd(false);
    return false;
  }
}

// QA log of every interstitial decision with timestamps (§16.6 cadence gate)
const decisionLog = [];
function logDecision(elig) {
  decisionLog.push({ at: nowFn(), ...elig, completedRuns: persisted.completedRuns, totalPlayMs: Math.round(persisted.totalPlayMs), sessionPlayMs: Math.round(sessionPlayMs), interstitialsThisSession });
}
export function getInterstitialDecisionLog() { return decisionLog.slice(); }

export async function showRewardedAd() {
  const AdMob = getAdMob();
  if (!AdMob) {
    // On non-native web preview only: allow testing rewarded revive cleanly
    if (typeof window !== 'undefined' && !window.Capacitor?.isNativePlatform?.()) {
      noteRewardedAdWatched();
      return { rewarded: true, webPreview: true };
    }
    return { rewarded: false };
  }
  if (!rewardedReady) {
    preloadRewarded();
    return { rewarded: false };
  }
  try {
    setMutedForAd(true);
    const res = await AdMob.showRewardVideoAd();
    setMutedForAd(false);
    noteRewardedAdWatched(); // >= 120 s interstitial protection after any rewarded ad
    return { rewarded: Boolean(res?.amount || res?.type || true) };
  } catch {
    setMutedForAd(false);
    return { rewarded: false };
  }
}

export function isRewardedAvailable() {
  const AdMob = getAdMob();
  if (!AdMob) return !(typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.());
  return rewardedReady;
}

// QA hooks: simulate a native interstitial being shown / inspect state without a device.
export const __adsQA = {
  simulateInterstitialShownIfEligible() {
    const elig = interstitialEligibility();
    logDecision(elig);
    if (elig.ok) markInterstitialShown();
    return elig;
  },
};
