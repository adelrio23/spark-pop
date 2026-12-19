// Spark Pop Build 4 — §16 interstitial cadence unit checks (deterministic fake clock)
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() };
let now = 1_000_000;
let ads;
let n = 0, fails = 0;
const ok = (c, m) => { n++; console.log((c ? 'PASS: ' : 'FAIL: ') + m); if (!c) fails++; };
async function fresh(returning, cadence) {
  store.clear();
  if (returning) store.set('sparkPop_sessionsStarted', '1');
  if (cadence) store.set('sparkPop_adCadence', JSON.stringify(cadence));
  ads = await import('../src/ads.js?u=' + Math.random());
  ads.setAdClock(() => now);
}
const elig = () => ads.interstitialEligibility();
const show = () => ads.__adsQA.simulateInterstitialShownIfEligible();
const play = (ms) => { ads.setPlayActive(true); const step = 1000; for (let t = 0; t < ms; t += step) { now += step; ads.setPlayActive(true); } };

// New player, first session
await fresh(false);
ok(ads.getAdCadenceState().returningSession === false, 'first launch is not a returning session');
for (let i = 0; i < 5; i++) ads.noteRunCompleted();
ok(elig().reason === 'new_player_playtime', 'new player with 5 runs but < 3 min play: blocked (' + elig().reason + ')');
await fresh(false);
play(200000);
ads.noteRunCompleted(); ads.noteRunCompleted();
ok(elig().reason === 'new_player_runs', 'new player with >3 min but only 2 runs: blocked (' + elig().reason + ')');
ads.noteRunCompleted();
ok(elig().ok, 'new player with 3 runs AND >=3 min play: first interstitial eligible');
ok(show().ok && ads.getAdCadenceState().interstitialsThisSession === 1, 'first interstitial shown');
ads.noteRunCompleted(); ads.noteRunCompleted(); now += 130000;
ok(elig().reason === 'runs_between', 'only 2 runs since last interstitial: blocked (' + elig().reason + ')');
ads.noteRunCompleted();
ok(elig().ok, '3 runs since last interstitial + >120s: eligible');
show();
const tShown = now;
for (let i = 0; i < 3; i++) ads.noteRunCompleted();
now = tShown + 119000;
ok(elig().reason === 'cooldown', '119 s after interstitial: blocked by 120 s cooldown (' + elig().reason + ')');
now = tShown + 120000;
ok(elig().ok, '120 s after interstitial: eligible');
show();
for (let i = 0; i < 3; i++) ads.noteRunCompleted(); now += 200000;
ok(elig().reason === 'session_cap', 'max 3 interstitials per session (' + elig().reason + ')');

// Rewarded protection
await fresh(false);
play(200000); for (let i = 0; i < 3; i++) ads.noteRunCompleted();
ads.noteRewardedAdWatched();
now += 119000;
ok(elig().reason === 'post_rewarded', '119 s after rewarded ad: blocked (' + elig().reason + ')');
now += 1000;
ok(elig().ok, '120 s after rewarded ad: eligible');
globalThis.window = globalThis; await ads.showRewardedAd(); // web preview rewarded path
ok(elig().reason === 'post_rewarded', 'showRewardedAd() starts the 120 s protection');

// Returning session grace (75 s of session play)
const retCadence = { completedRuns: 10, totalPlayMs: 900000, firstInterstitialShown: true, runsSinceInterstitial: 3, lastInterstitialAt: 0, lastRewardedAt: 0 };
await fresh(true, retCadence);
ok(ads.getAdCadenceState().returningSession === true, 'second launch is a returning session');
play(74000);
ok(elig().reason === 'session_grace', 'returning session at 74 s play: blocked (' + elig().reason + ')');
play(1000);
ok(elig().ok, 'returning session at 75 s play: eligible');

// Ad-free owners
await fresh(false);
play(200000); for (let i = 0; i < 3; i++) ads.noteRunCompleted();
ads.setRemoveAdsOwned(true);
ok(elig().reason === 'ad_free', 'Remove Ads owner: no interstitials');
ads.setRemoveAdsOwned(false); ads.setStarterPackOwned(true);
ok(elig().reason === 'ad_free', 'Starter Pack owner: no interstitials');
ads.setStarterPackOwned(false);
ok(elig().ok, 'no purchase: eligible again');
ok(ads.INTERSTITIAL_COOLDOWN_MS === 120000, 'INTERSTITIAL_COOLDOWN_MS is 120000');

console.log(fails ? `\n${fails}/${n} CADENCE CHECKS FAILED` : `\nALL ${n} §16 CADENCE CHECKS PASSED!`);
process.exit(fails ? 1 : 0);
