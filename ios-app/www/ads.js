// Spark Pop — AdMob (@capacitor-community/admob ^9.1.0) Integration
// Defaults to Google's official iOS test unit IDs during development.
// NEVER renders HTML placeholder ads on native iOS (if not ready, skip cleanly).

import { setMutedForAd } from './audio.js';

const USE_LIVE_ADS = false;

const TEST_UNITS = {
  interstitial: 'ca-app-pub-3940256099942544/4411468910',
  rewarded: 'ca-app-pub-3940256099942544/1712485313',
};

const LIVE_UNITS = {
  // TODO: Replace with live Spark Pop iOS AdMob unit IDs before App Store release
  interstitial: 'ca-app-pub-3940256099942544/4411468910',
  rewarded: 'ca-app-pub-3940256099942544/1712485313',
};

const UNITS = USE_LIVE_ADS ? LIVE_UNITS : TEST_UNITS;

const INTERSTITIAL_MIN_RUNS = 3;
const INTERSTITIAL_COOLDOWN_MS = 45000;

let initialized = false;
let interstitialReady = false;
let rewardedReady = false;
let removeAdsOwned = false;
let completedRunsSinceAd = 0;
let lastAdShownAt = 0;

function getAdMob() {
  if (typeof window === 'undefined') return null;
  if (!window.Capacitor?.isNativePlatform?.()) return null;
  return window.Capacitor?.Plugins?.AdMob || null;
}

export function setRemoveAdsOwned(v) {
  removeAdsOwned = !!v;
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
  if (!AdMob || removeAdsOwned) return;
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

export async function maybeShowInterstitialOnRunEnd() {
  completedRunsSinceAd += 1;
  if (removeAdsOwned) return false;
  const AdMob = getAdMob();
  if (!AdMob) return false; // Never show HTML fake ads
  const now = Date.now();
  if (completedRunsSinceAd < INTERSTITIAL_MIN_RUNS) return false;
  if (now - lastAdShownAt < INTERSTITIAL_COOLDOWN_MS) return false;
  if (!interstitialReady) {
    preloadInterstitial();
    return false;
  }
  try {
    setMutedForAd(true);
    await AdMob.showInterstitial();
    completedRunsSinceAd = 0;
    lastAdShownAt = Date.now();
    return true;
  } catch {
    setMutedForAd(false);
    return false;
  }
}

export async function showRewardedAd() {
  const AdMob = getAdMob();
  if (!AdMob) {
    // On non-native web preview only: allow testing rewarded revive cleanly
    if (typeof window !== 'undefined' && !window.Capacitor?.isNativePlatform?.()) {
      lastAdShownAt = Date.now();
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
    lastAdShownAt = Date.now(); // Reset interstitial cooldown on rewarded ad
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
