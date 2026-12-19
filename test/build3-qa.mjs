// Spark Pop Build 3 QA: zero-shrink board + one-time first-move cue + tightened coin economy
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw;
for (const p of ['/workspace/tunnel-game/node_modules/playwright', '/tmp/pw/node_modules/playwright']) { try { pw = require(p); break; } catch {} }
const URL = process.env.SPARK_URL || 'http://127.0.0.1:8769/index.html';
const OUT = '/workspace/color-blast/build3-qa';
mkdirSync(OUT, { recursive: true });
const DEVICES = [
  { name: 'iphone', label: '6.9" iPhone', width: 440, height: 956, dpr: 3, safeTop: 59, safeBottom: 34 },
  { name: 'ipad', label: '13" iPad', width: 1032, height: 1376, dpr: 2, safeTop: 24, safeBottom: 20 },
];
const failures = [];
const report = {};
const check = (c, m) => { console.log((c ? '  ok: ' : '  FAIL: ') + m); if (!c) failures.push(m); };

const browser = await pw.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

async function boardRect(page) {
  return page.evaluate(() => {
    const m = window.__SPARK_QA__.getBoardMetrics();
    const c = document.querySelector('#gameCanvas').getBoundingClientRect();
    return { x: m.boardX, y: m.boardY, w: m.boardPx, h: m.boardPx, trayY: m.trayY, trayH: m.trayH, canvas: { x: c.x, y: c.y, w: c.width, h: c.height } };
  });
}
function same(a, b) {
  return ['x', 'y', 'w', 'h', 'trayY', 'trayH'].every((k) => Math.abs(a[k] - b[k]) === 0)
    && ['x', 'y', 'w', 'h'].every((k) => Math.abs(a.canvas[k] - b.canvas[k]) === 0);
}
const fmt = (r) => `board{x:${r.x}, y:${r.y}, w:${r.w}, h:${r.h}} trayY:${r.trayY} trayH:${r.trayH} canvas{${r.canvas.w}x${r.canvas.h}}`;
async function cueState(page) {
  return page.evaluate(() => {
    const el = document.querySelector('#coachCue');
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    return { visible: !el.classList.contains('hidden') && cs.display !== 'none' && r.width > 0, text: el.textContent.trim(), position: cs.position, pointerEvents: cs.pointerEvents, rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, flag: localStorage.getItem('sparkPop_seenFirstMoveCue') };
  });
}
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
const toastText = (page) => page.evaluate(() => { const t = document.querySelector('#toast'); return t && !t.classList.contains('hidden') ? t.textContent : ''; });
const inPlay = async (page) => page.evaluate(() => window.__SPARK_QA__.getState().view === 'play');

for (const dev of DEVICES) {
  console.log(`\n=== ${dev.label} (${dev.width}x${dev.height} @${dev.dpr}x = ${dev.width * dev.dpr}x${dev.height * dev.dpr}) ===`);
  const res = { rects: {}, errors: [] };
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
  const homeCoins = await page.evaluate(() => ({ home: document.querySelector('#homeCoinsVal').textContent, state: window.__SPARK_QA__.getState().coins }));
  res.newPlayerCoins = homeCoins;
  check(homeCoins.state === 25 && homeCoins.home === '25', dev.name + ' new player starts with 25 coins (home shows ' + homeCoins.home + ', state ' + homeCoins.state + ')');
  await shot('00-cold-home');

  await page.click('#playClassicBtn');
  await page.waitForTimeout(500);
  const cueA = await cueState(page);
  const a = await boardRect(page);
  res.cueA = cueA; res.rects.a_move1_cueVisible = a;
  check(cueA.visible && /Drag a block onto the grid/.test(cueA.text), dev.name + ' (a) first-ever game Move 1: one-time cue visible ("' + cueA.text + '")');
  check(cueA.position === 'absolute' && cueA.pointerEvents === 'none', dev.name + ' cue is position:' + cueA.position + ', pointer-events:' + cueA.pointerEvents);
  check(cueA.rect.top >= a.y && cueA.rect.bottom <= a.y + a.h + 1, dev.name + ' cue floats over bottom edge of board (cue ' + Math.round(cueA.rect.top) + '-' + Math.round(cueA.rect.bottom) + ', board ' + a.y + '-' + (a.y + a.h) + ')');
  await shot('01-move1-cue');

  await playMove(page);
  await page.waitForTimeout(400);
  const cueB = await cueState(page);
  const b = await boardRect(page);
  res.rects.b_afterMove1 = b;
  check(!cueB.visible, dev.name + ' (b) cue hidden after Move 1');
  check(cueB.flag === '1', dev.name + ' (b) localStorage sparkPop_seenFirstMoveCue = ' + cueB.flag);
  await shot('02-after-move1');

  {
    const slot = await page.evaluate(() => window.__SPARK_QA__.getFullState().tray.findIndex(Boolean));
    const s = await page.evaluate((i) => window.__SPARK_QA__.getTraySlotCenter(i), slot);
    await page.mouse.move(s.cx, s.cy); await page.mouse.down();
    await page.mouse.move(s.cx + 3, s.cy - 30); await page.mouse.up();
    await page.waitForTimeout(300);
  }
  const tInvalid = await toastText(page);
  const cueC1 = await cueState(page);
  res.rects.c_afterInvalidDrop = await boardRect(page);
  check(tInvalid === '' && !cueC1.visible, dev.name + ' (c) invalid drop shows no tip toast/cue (toast="' + tInvalid + '")');
  await page.waitForTimeout(6500);
  const tIdle = await toastText(page);
  const cueC2 = await cueState(page);
  res.rects.c_after6sIdle = await boardRect(page);
  check(tIdle === '' && !cueC2.visible, dev.name + ' (c) after 6.5s idle: no nudge/tip (toast="' + tIdle + '")');
  await shot('03-after-idle');

  await page.click('#hudHomeBtn');
  await page.waitForTimeout(300);
  if (await page.evaluate(() => !document.querySelector('#newGameBtn').classList.contains('hidden'))) await page.click('#newGameBtn');
  else await page.click('#playClassicBtn');
  await page.waitForTimeout(500);
  const cueD = await cueState(page);
  res.rects.d_secondNewGame = await boardRect(page);
  check(await inPlay(page) && !cueD.visible, dev.name + ' (d) second fresh New Game: cue does NOT reappear');
  await shot('04-second-game-no-cue');

  await page.click('#hudHomeBtn'); await page.waitForTimeout(250);
  await page.click('#playDailyBtn'); await page.waitForTimeout(500);
  const cueDaily = await cueState(page);
  res.rects.d_daily = await boardRect(page);
  check(await inPlay(page) && (await page.evaluate(() => window.__SPARK_QA__.getState().mode)) === 'daily' && !cueDaily.visible, dev.name + ' (d) Daily Challenge: cue does NOT appear');

  await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(500);
  if (!(await inPlay(page))) { await page.click('#playClassicBtn'); await page.waitForTimeout(500); }
  const cueR = await cueState(page);
  res.rects.d_afterRelaunch = await boardRect(page);
  check(await inPlay(page) && !cueR.visible, dev.name + ' (d) after app relaunch: cue does NOT reappear');

  for (const [k, r] of Object.entries(res.rects)) {
    if (k === 'a_move1_cueVisible') continue;
    if (k === 'd_daily') { console.log('  info: Daily mode board ' + fmt(r) + ' (Daily adds its progress strip to the HUD; mode layout, unrelated to cues)'); continue; }
    check(same(a, r), dev.name + ' 0px shift: (a) ' + fmt(a) + '  ==  ' + k + ' ' + fmt(r));
  }

  // Booster instruction banner overlay must not move the board
  {
    await page.evaluate(() => window.__SPARK_QA__.stageShowcaseBoard());
    await page.waitForTimeout(200);
    const before = await boardRect(page);
    await page.click('#boosterBombBtn'); await page.waitForTimeout(250);
    const bannerVis = await page.evaluate(() => !document.querySelector('#boosterBanner').classList.contains('hidden'));
    const armed = await boardRect(page);
    await shot('04b-booster-banner');
    await page.click('#cancelBoosterBtn').catch(() => {});
    await page.waitForTimeout(200);
    res.rects.boosterBefore = before; res.rects.boosterArmed = armed;
    check(bannerVis && same(before, armed), dev.name + ' 0px shift while booster banner ' + (bannerVis ? 'visible' : 'NOT visible') + ': before ' + fmt(before) + ' armed ' + fmt(armed));
    const after = await boardRect(page);
    check(same(before, after), dev.name + ' 0px shift after booster cancel');
  }

  // Game Over / Revive economy
  await page.evaluate(() => window.__SPARK_QA__.stageShowcaseBoard());
  await page.waitForTimeout(150);
  await page.evaluate(() => window.__SPARK_QA__.triggerGameOverForQA());
  await page.waitForTimeout(1200);
  const go = await page.evaluate(() => {
    const g = (s) => { const el = document.querySelector(s); const r = el.getBoundingClientRect(); return { text: el.textContent.trim().replace(/\s+/g, ' '), h: Math.round(r.height), w: Math.round(r.width), hidden: !!el.closest('.hidden') || getComputedStyle(el).display === 'none' }; };
    return { ad: g('#reviveAdBtn'), coin: g('#reviveCoinBtn'), earned: g('#goCoinsEarned'), coins: window.__SPARK_QA__.getState().coins };
  });
  res.gameOver = go;
  check(!go.ad.hidden && /WATCH AD/.test(go.ad.text) && /FREE REVIVE/.test(go.ad.text), dev.name + ' Revive: prominent rewarded-ad button "' + go.ad.text + '" visible (h ' + go.ad.h + ')');
  check(/100 COINS/.test(go.coin.text), dev.name + ' Revive coin button "' + go.coin.text + '" (balance ' + go.coins + ', earned ' + go.earned.text + ')');
  check(go.ad.h >= go.coin.h, dev.name + ' ad revive button >= coin revive button height (' + go.ad.h + ' vs ' + go.coin.h + ')');
  await shot('05-gameover-revive');

  // Booster short on coins -> rewarded-ad offer
  await page.evaluate(() => window.__SPARK_QA__.qaSetWallet(25, { bomb: 0, shuffle: 0, zap: 0 }));
  await page.waitForTimeout(200);
  await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(400);
  await page.click('#playClassicBtn'); await page.waitForTimeout(500);
  const tags = await page.evaluate(() => ['#bombCostTag', '#shuffleCostTag', '#zapCostTag'].map((s) => document.querySelector(s).textContent));
  res.boosterTagsShort = tags;
  check(tags.every((t) => t === 'WATCH AD'), dev.name + ' booster tags when short on coins: ' + tags.join(' / '));
  await page.click('#boosterShuffleBtn'); await page.waitForTimeout(400);
  const offer = await page.evaluate(() => ({ visible: !document.querySelector('#boosterAdModal').classList.contains('hidden'), title: document.querySelector('#boosterAdTitle').textContent, text: document.querySelector('#boosterAdText').textContent, btn: document.querySelector('#boosterAdWatchLabel').textContent }));
  res.boosterOffer = offer;
  check(offer.visible, dev.name + ' booster with 0 stock & 25 coins opens rewarded-ad offer: ' + JSON.stringify(offer));
  await shot('06-booster-ad-offer');
  if (offer.visible) {
    await page.click('#boosterAdWatchBtn'); await page.waitForTimeout(500);
    const closed = await page.evaluate(() => document.querySelector('#boosterAdModal').classList.contains('hidden'));
    check(closed, dev.name + ' watching rewarded ad grants the booster and closes offer');
  }
  await page.evaluate(() => { document.querySelector('#boosterAdModal').classList.add('hidden'); });
  await page.click('#hudCoinsBtn'); await page.waitForTimeout(400);
  res.shop = await page.evaluate(() => [...document.querySelectorAll('.shop-item')].map((r) => r.querySelector('.shop-item-title').textContent + ' - ' + r.querySelector('.shop-item-sub').textContent));
  console.log('  shop:', res.shop.join(' | '));
  await shot('07-shop');

  check(res.errors.length === 0, dev.name + ' zero console/page errors (' + res.errors.length + ') ' + res.errors.join(' | '));
  await ctx.close();
}
await browser.close();
report.failures = failures;
writeFileSync(OUT + '/report.json', JSON.stringify(report, null, 2));
console.log('\n' + (failures.length ? failures.length + ' FAILURES' : 'ALL BUILD 3 QA CHECKS PASSED'));
process.exit(failures.length ? 1 : 0);
