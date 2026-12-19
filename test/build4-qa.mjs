// Spark Pop Build 4 QA: §16 ad cadence, post-Revive interstitial, 700ms Game Over lockout,
// per-run booster decline memory, 0px board shift — 6.9" iPhone + 13" iPad
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw;
for (const p of ['/workspace/tunnel-game/node_modules/playwright', '/tmp/pw/node_modules/playwright']) { try { pw = require(p); break; } catch {} }
const URL = process.env.SPARK_URL || 'http://127.0.0.1:8769/index.html';
const OUT = '/workspace/color-blast/build4-qa';
mkdirSync(OUT, { recursive: true });
const DEVICES = [
  { name: 'iphone', label: '6.9" iPhone', width: 440, height: 956, dpr: 3, safeTop: 59, safeBottom: 34 },
  { name: 'ipad', label: '13" iPad', width: 1032, height: 1376, dpr: 2, safeTop: 24, safeBottom: 20 },
];
const failures = [];
const report = {};
const check = (c, m) => { console.log((c ? '  ok: ' : '  FAIL: ') + m); if (!c) failures.push(m); };
const browser = await pw.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

const boardRect = (page) => page.evaluate(() => {
  const m = window.__SPARK_QA__.getBoardMetrics();
  const c = document.querySelector('#gameCanvas').getBoundingClientRect();
  return { x: m.boardX, y: m.boardY, w: m.boardPx, h: m.boardPx, trayY: m.trayY, trayH: m.trayH, cx: c.x, cy: c.y, cw: c.width, ch: c.height };
});
const same = (a, b) => Object.keys(a).every((k) => a[k] === b[k]);
const fmt = (r) => JSON.stringify(r);
const hidden = (page, sel) => page.evaluate((s) => document.querySelector(s).classList.contains('hidden'), sel);
const adsMod = (page, fn) => page.evaluate(async (f) => { const m = await import('./ads.js'); return (new Function('m', 'return (' + f + ')(m)'))(m); }, fn);
const cadence = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sparkPop_adCadence') || '{}'));

async function findMove(page) {
  return page.evaluate(() => {
    const st = window.__SPARK_QA__.getFullState(); const N = 8;
    const can = (shape, r, c) => shape.cells.every(([dr, dc]) => r + dr >= 0 && r + dr < N && c + dc >= 0 && c + dc < N && st.board[r + dr][c + dc] === -1);
    for (let i = 0; i < 3; i++) { const p = st.tray[i]; if (!p) continue; for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (can(p.shape, r, c)) return { i, r, c }; }
    return null;
  });
}
async function playMove(page) {
  const mv = await findMove(page); if (!mv) return null;
  const geo = await page.evaluate((i) => ({ m: window.__SPARK_QA__.getBoardMetrics(), slot: window.__SPARK_QA__.getTraySlotCenter(i), tray: window.__SPARK_QA__.getFullState().tray }), mv.i);
  const p = geo.tray[mv.i];
  const rows = Math.max(...p.shape.cells.map((x) => x[0])) + 1, cols = Math.max(...p.shape.cells.map((x) => x[1])) + 1;
  const px = geo.m.boardX + mv.c * geo.m.cellPx + (cols * geo.m.cellPx) / 2;
  const py = geo.m.boardY + mv.r * geo.m.cellPx + (rows * geo.m.cellPx) / 2;
  const sx = geo.slot.cx, sy = geo.slot.cy;
  await page.mouse.move(sx, sy); await page.mouse.down();
  for (let k = 1; k <= 8; k++) await page.mouse.move(sx + (px - sx) * k / 8, sy + (py - sy) * k / 8);
  await page.mouse.up(); await page.waitForTimeout(150);
  return mv;
}
async function center(page, sel) { const b = await page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }, sel); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }

for (const dev of DEVICES) {
  console.log(`\n=== ${dev.label} (${dev.width}x${dev.height} @${dev.dpr}x) ===`);
  const res = { errors: [] };
  report[dev.name] = res;
  const ctx = await browser.newContext({ viewport: { width: dev.width, height: dev.height }, deviceScaleFactor: dev.dpr, isMobile: true, hasTouch: true });
  await ctx.addInitScript(({ t, b }) => {
    const apply = () => { const r = document.documentElement; if (r) { r.style.setProperty('--safe-top', t + 'px'); r.style.setProperty('--safe-bottom', b + 'px'); } };
    if (document.documentElement) apply(); else document.addEventListener('readystatechange', apply);
    document.addEventListener('DOMContentLoaded', apply);
  }, { t: dev.safeTop, b: dev.safeBottom });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') res.errors.push('console: ' + m.text()); });
  page.on('pageerror', (e) => res.errors.push('pageerror: ' + String(e)));
  const shot = (n) => page.screenshot({ path: `${OUT}/${dev.name}-${n}.png` });

  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);

  // ---------- 0px board shift: Move 1 cue & after Move 1 ----------
  await page.click('#playClassicBtn'); await page.waitForTimeout(500);
  const r1 = await boardRect(page);
  const cueVisible = await page.evaluate(() => !document.querySelector('#coachCue').classList.contains('hidden'));
  await playMove(page); await page.waitForTimeout(500);
  const r2 = await boardRect(page);
  await page.waitForTimeout(3000);
  const r3 = await boardRect(page);
  res.rects = { move1: r1, afterMove1: r2, idle: r3 };
  check(same(r1, r2) && same(r2, r3), dev.name + ' 0px board/tray shift Move 1 (cue ' + (cueVisible ? 'visible' : 'hidden') + ') -> after Move 1 -> idle: ' + fmt(r1));

  // ---------- Per-run booster decline memory ----------
  await page.evaluate(() => window.__SPARK_QA__.qaSetWallet(25, { bomb: 0, shuffle: 0, zap: 0 }));
  await page.waitForTimeout(200);
  const rBeforeBooster = await boardRect(page);
  await page.click('#boosterBombBtn'); await page.waitForTimeout(350);
  const open1 = !(await hidden(page, '#boosterAdModal'));
  check(open1, dev.name + ' empty Prism Bomb tap (0 stock, 25 coins) opens the booster ad offer');
  await shot('booster-offer');
  await page.click('#boosterAdCloseBtn'); await page.waitForTimeout(350);
  const closed1 = await hidden(page, '#boosterAdModal');
  const declined = await page.evaluate(() => window.__SPARK_QA__.getDeclinedBoosters());
  check(closed1 && declined.includes('bomb'), dev.name + ' closing offer records decline for this run: ' + JSON.stringify(declined));
  await page.click('#boosterBombBtn'); await page.waitForTimeout(120);
  const reopen = !(await hidden(page, '#boosterAdModal'));
  const wig = await page.evaluate(() => document.querySelector('#bombCountBadge').classList.contains('decline-wiggle') || document.querySelector('#boosterBombBtn').classList.contains('decline-wiggle'));
  check(!reopen && wig, dev.name + ' re-tap declined empty booster: modal reopened=' + reopen + ', badge wiggle=' + wig);
  await shot('booster-declined-wiggle');
  // other booster not declined -> still opens
  await page.click('#boosterZapBtn'); await page.waitForTimeout(350);
  const zapOpen = !(await hidden(page, '#boosterAdModal'));
  check(zapOpen, dev.name + ' a different empty booster (Color Zap) still opens its offer');
  await page.click('#boosterAdShopBtn'); await page.waitForTimeout(350);
  await page.click('[data-close="shopModal"]'); await page.waitForTimeout(350);
  await page.click('#boosterZapBtn'); await page.waitForTimeout(200);
  check(await hidden(page, '#boosterAdModal'), dev.name + ' "Get coins in shop" counts as decline: Color Zap re-tap does not reopen');
  // later enough coins -> normal use works despite decline
  await page.evaluate(() => window.__SPARK_QA__.qaSetWallet(500, {}));
  await page.click('#boosterBombBtn'); await page.waitForTimeout(250);
  const armed = await page.evaluate(() => document.querySelector('#boosterBombBtn').classList.contains('armed'));
  check(armed && (await hidden(page, '#boosterAdModal')), dev.name + ' after earning enough coins, declined booster works normally (armed=' + armed + ')');
  await page.click('#boosterBombBtn'); await page.waitForTimeout(200); // disarm
  const rAfterBooster = await boardRect(page);
  check(same(rBeforeBooster, rAfterBooster), dev.name + ' 0px board shift across booster offer/decline/wiggle');
  // new run resets decline memory
  await page.evaluate(() => window.__SPARK_QA__.qaSetWallet(25, { bomb: 0, shuffle: 0, zap: 0 }));
  await page.click('#hudHomeBtn'); await page.waitForTimeout(400);
  if (!(await hidden(page, '#newGameBtn'))) await page.click('#newGameBtn'); else await page.click('#playClassicBtn');
  await page.waitForTimeout(500);
  const declinedNew = await page.evaluate(() => window.__SPARK_QA__.getDeclinedBoosters());
  await page.click('#boosterBombBtn'); await page.waitForTimeout(350);
  const openNew = !(await hidden(page, '#boosterAdModal'));
  check(declinedNew.length === 0 && openNew, dev.name + ' new run resets decline memory (' + JSON.stringify(declinedNew) + '), empty booster opens offer again=' + openNew);
  await page.click('#boosterAdCloseBtn'); await page.waitForTimeout(300);

  // ---------- Game Over: no interstitial + 700ms lockout ----------
  const logBefore = (await adsMod(page, '(m) => m.getInterstitialDecisionLog()')).length;
  await page.evaluate(() => window.__SPARK_QA__.triggerGameOverForQA());
  const openedAt = Date.now();
  await page.waitForTimeout(150);
  const logAfterGO = (await adsMod(page, '(m) => m.getInterstitialDecisionLog()')).length;
  const runsAtGO = (await cadence(page)).completedRuns || 0;
  check(logAfterGO === logBefore, dev.name + ' triggerGameOver() makes 0 interstitial requests (decisions ' + logBefore + ' -> ' + logAfterGO + ')');
  // early tap on Revive (ad) at ~150ms
  let c = await center(page, '#reviveAdBtn');
  await page.mouse.click(c.x, c.y);
  c = await center(page, '#goPlayAgainBtn');
  await page.mouse.click(c.x, c.y);
  c = await center(page, '#reviveCoinBtn');
  await page.mouse.click(c.x, c.y).catch(() => {});
  await page.waitForTimeout(150);
  const stEarly = await page.evaluate(() => ({ s: window.__SPARK_QA__.getState(), full: window.__SPARK_QA__.getFullState(), locked: window.__SPARK_QA__.isGameOverLocked(), ago: Math.round(window.__SPARK_QA__.getGameOverOpenedAgo()) }));
  const goShownEarly = !(await hidden(page, '#gameOverModal'));
  check(goShownEarly && stEarly.s.runOver && !stEarly.full.revivedThisRun, dev.name + ' taps at ~150-' + stEarly.ago + 'ms on Revive Ad / Play Again / Revive Coins ignored (sheet still open=' + goShownEarly + ', revived=' + stEarly.full.revivedThisRun + ', runOver=' + stEarly.s.runOver + ')');
  // Home early
  c = await center(page, '#goHomeBtn'); await page.mouse.click(c.x, c.y); await page.waitForTimeout(100);
  check(!(await hidden(page, '#gameOverModal')) && (await page.evaluate(() => window.__SPARK_QA__.getState().view)) === 'play', dev.name + ' early Home tap ignored');
  // after 750ms: Revive ad works
  const wait = 800 - (Date.now() - openedAt);
  if (wait > 0) await page.waitForTimeout(wait);
  const lockedNow = await page.evaluate(() => window.__SPARK_QA__.isGameOverLocked());
  c = await center(page, '#reviveAdBtn'); await page.mouse.click(c.x, c.y); await page.waitForTimeout(500);
  const stLate = await page.evaluate(() => ({ s: window.__SPARK_QA__.getState(), full: window.__SPARK_QA__.getFullState() }));
  check(!lockedNow && (await hidden(page, '#gameOverModal')) && !stLate.s.runOver && stLate.full.revivedThisRun, dev.name + ' Revive Ad tap after ~800ms fires (revived=' + stLate.full.revivedThisRun + ', sheet closed=' + (await hidden(page, '#gameOverModal')) + ')');
  const rewardedAt = (await cadence(page)).lastRewardedAt || 0;
  await shot('gameover-revive');
  check(rewardedAt > 0, dev.name + ' rewarded revive records post-rewarded protection timestamp');

  // second game over (after revive) -> Play Again after lockout -> interstitial decision + completedRuns once
  await page.evaluate(() => window.__SPARK_QA__.triggerGameOverForQA());
  await page.waitForTimeout(150);
  c = await center(page, '#goPlayAgainBtn'); await page.mouse.click(c.x, c.y); await page.waitForTimeout(150);
  check(!(await hidden(page, '#gameOverModal')), dev.name + ' early Play Again tap on 2nd Game Over ignored');
  await page.waitForTimeout(700);
  const runsBefore = (await cadence(page)).completedRuns || 0;
  c = await center(page, '#goPlayAgainBtn'); await page.mouse.click(c.x, c.y); await page.waitForTimeout(500);
  const logPA = await adsMod(page, '(m) => m.getInterstitialDecisionLog()');
  const runsAfter = (await cadence(page)).completedRuns || 0;
  const stPA = await page.evaluate(() => window.__SPARK_QA__.getState());
  check(!stPA.runOver && stPA.view === 'play' && (await hidden(page, '#gameOverModal')), dev.name + ' Play Again after lockout starts a new run');
  check(logPA.length === logBefore + 1, dev.name + ' interstitial decision evaluated once, on Play Again after Revive resolved (' + logPA.length + ' total)');
  check(runsAfter === runsBefore + 1 && runsAtGO === runsBefore, dev.name + ' completedRuns increments exactly once per completed run (' + runsBefore + ' -> ' + runsAfter + ')');
  check(logPA.length && logPA[logPA.length - 1].ok === false, dev.name + ' new player interstitial blocked: ' + (logPA.length ? logPA[logPA.length - 1].reason : 'n/a'));

  // Home from Game Over also evaluates after resolution, counts once
  await page.evaluate(() => window.__SPARK_QA__.triggerGameOverForQA());
  await page.waitForTimeout(850);
  c = await center(page, '#goHomeBtn'); await page.mouse.click(c.x, c.y); await page.waitForTimeout(500);
  const logHome = await adsMod(page, '(m) => m.getInterstitialDecisionLog()');
  const runsHome = (await cadence(page)).completedRuns || 0;
  check((await page.evaluate(() => window.__SPARK_QA__.getState().view)) === 'home' && logHome.length === logPA.length + 1 && runsHome === runsAfter + 1, dev.name + ' Home from Game Over: decision evaluated after Revive resolved, completedRuns ' + runsAfter + ' -> ' + runsHome);

  // ---------- Interstitial rules in-page (fake clock) ----------
  const rules = await page.evaluate(async () => {
    const out = [];
    const mk = async (returning, cad) => {
      localStorage.clear();
      if (returning) localStorage.setItem('sparkPop_sessionsStarted', '1');
      if (cad) localStorage.setItem('sparkPop_adCadence', JSON.stringify(cad));
      const m = await import('./ads.js?qa=' + Math.random());
      let now = 5_000_000; m.setAdClock(() => now);
      const play = (ms) => { m.setPlayActive(true); for (let t = 0; t < ms; t += 1000) { now += 1000; m.setPlayActive(true); } };
      return { m, play, adv: (ms) => { now += ms; }, elig: () => m.interstitialEligibility(), show: () => m.__adsQA.simulateInterstitialShownIfEligible(), st: () => m.getAdCadenceState() };
    };
    let a = await mk(false);
    for (let i = 0; i < 4; i++) a.m.noteRunCompleted();
    out.push(['new player 4 runs, <3 min play blocked', a.elig().reason === 'new_player_playtime']);
    a = await mk(false); a.play(190000); a.m.noteRunCompleted(); a.m.noteRunCompleted();
    out.push(['new player >3 min, 2 runs blocked', a.elig().reason === 'new_player_runs']);
    a.m.noteRunCompleted();
    out.push(['new player 3 runs + >=3 min eligible', a.elig().ok]);
    a.show();
    for (let i = 0; i < 3; i++) a.m.noteRunCompleted(); a.adv(119000);
    out.push(['119 s cooldown blocked', a.elig().reason === 'cooldown']);
    a.adv(1000);
    out.push(['120 s cooldown passes', a.elig().ok]);
    a.show(); for (let i = 0; i < 3; i++) a.m.noteRunCompleted(); a.adv(130000);
    a.show(); for (let i = 0; i < 3; i++) a.m.noteRunCompleted(); a.adv(130000);
    out.push(['max 3 per session', a.st().interstitialsThisSession === 3 && a.elig().reason === 'session_cap']);
    a = await mk(false); a.play(190000); for (let i = 0; i < 3; i++) a.m.noteRunCompleted();
    a.m.noteRewardedAdWatched(); a.adv(119000);
    out.push(['119 s after rewarded blocked', a.elig().reason === 'post_rewarded']);
    a.adv(1000);
    out.push(['120 s after rewarded passes', a.elig().ok]);
    a.m.setRemoveAdsOwned(true); out.push(['Remove Ads: no interstitials', a.elig().reason === 'ad_free']); a.m.setRemoveAdsOwned(false);
    a.m.setStarterPackOwned(true); out.push(['Starter Pack: no interstitials', a.elig().reason === 'ad_free']); a.m.setStarterPackOwned(false);
    const b = await mk(true, { completedRuns: 10, totalPlayMs: 900000, firstInterstitialShown: true, runsSinceInterstitial: 3 });
    b.play(74000); out.push(['returning session 74 s grace blocked', b.elig().reason === 'session_grace']);
    b.play(1000); out.push(['returning session 75 s grace passes', b.elig().ok]);
    return out;
  });
  res.interstitialRules = rules;
  for (const [name, okk] of rules) check(okk, dev.name + ' §16 ' + name);
  check((await adsMod(page, '(m) => m.INTERSTITIAL_COOLDOWN_MS')) === 120000, dev.name + ' INTERSTITIAL_COOLDOWN_MS = 120000');

  check(res.errors.length === 0, dev.name + ' 0 console/page errors' + (res.errors.length ? ': ' + res.errors.join(' | ') : ''));
  await ctx.close();
}
await browser.close();
writeFileSync(OUT + '/report.json', JSON.stringify({ report, failures }, null, 2));
console.log(failures.length ? `\n${failures.length} BUILD 4 QA CHECKS FAILED` : '\nALL BUILD 4 QA CHECKS PASSED on 6.9" iPhone + 13" iPad');
process.exit(failures.length ? 1 : 0);
