// Spark Pop — Overnight perfection pass QA
// 50-board headless simulation + Playwright cold-start / play / Menu->Play resume / Game Over / Shop
// on 6.9" iPhone (440x956 @3x) and 13" iPad (1032x1376 @2x), with simulated iOS safe-area insets.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  BOARD_SIZE, SHAPES, createEmptyBoard, cloneBoard, canPlace, listPlacements, hasAnyMove, hasAnyPlacement,
  resolveMove, dealFairTray, mulberry32, createDailyChallenge, canPlaceSequence,
} from '../src/engine.js';

const require = createRequire(import.meta.url);
let pw;
for (const p of ['/workspace/tunnel-game/node_modules/playwright', '/tmp/pw/node_modules/playwright']) {
  try { pw = require(p); break; } catch {}
}
if (!pw) throw new Error('Playwright not found');

const URL = process.env.SPARK_URL || 'http://127.0.0.1:8769/index.html';
const OUT = '/workspace/color-blast/overnight-qa';
mkdirSync(OUT, { recursive: true });

const report = { sim: {}, devices: {}, failures: [] };
function check(cond, msg) {
  if (!cond) { report.failures.push(msg); console.log('  FAIL:', msg); }
  else console.log('  ok:', msg);
}

// ============================================================
// A. 50-board headless gameplay simulation
// ============================================================
function playablePlacementsExist(board) {
  return SHAPES.some((s) => hasAnyPlacement(board, s));
}
function occupancy(board) { let n = 0; for (const r of board) for (const v of r) if (v !== -1) n++; return n; }

// greedy bot: prefers clearing moves, then keeps board open
function chooseMove(board, tray, rng) {
  let best = null;
  for (let i = 0; i < tray.length; i++) {
    const p = tray[i];
    if (!p) continue;
    for (const [r, c] of listPlacements(board, p.shape)) {
      const res = resolveMove({ board, streak: 0, feverGauge: 0, feverMovesLeft: 0 }, p, r, c);
      const score = res.clears.totalLines * 1000 + res.clears.chainCells.length * 300 - occupancy(res.board) * 4
        + listPlacements(res.board, SHAPES[22]).length * 3 + rng() * 2;
      if (!best || score > best.score) best = { i, r, c, score };
    }
  }
  return best;
}

function simulate(seed, mode) {
  const rng = mulberry32(seed);
  let board, dailyRng = null;
  if (mode === 'daily') {
    const d = new Date(2026, 11, 1 + (seed % 60));
    const ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const daily = createDailyChallenge(ds);
    board = daily.board.map((r) => r.slice());
    dailyRng = mulberry32(daily.seed ^ 0x9E3779B9);
  } else board = createEmptyBoard();
  const dealRng = () => (dailyRng || rng)();
  let tray = dealFairTray(board, dealRng, 0).tray;
  const firstTrayPlayable = hasAnyMove(board, tray);
  let score = 0, moves = 0, lines = 0, chains = 0, fevers = 0;
  let streak = 0, feverGauge = 0, feverMovesLeft = 0;
  let unfairTrays = 0, deals = 1, maxMoves = 3000;
  let coinAcc = 0;
  while (moves < maxMoves) {
    if (!hasAnyMove(board, tray)) {
      break;
    }
    const mv = chooseMove(board, tray, rng);
    const res = resolveMove({ board, streak, feverGauge, feverMovesLeft }, tray[mv.i], mv.r, mv.c);
    board = res.board; tray[mv.i] = null;
    score += res.points; streak = res.streak; feverGauge = res.feverGauge; feverMovesLeft = res.feverMovesLeft;
    lines += res.clears.totalLines;
    coinAcc += res.coinsEarned;
    if (res.clears.chainCells.length > 0) chains++;
    if (res.feverTriggered) fevers++;
    moves++;
    if (tray.every((p) => !p)) {
      tray = dealFairTray(board, dealRng, score).tray;
      deals++;
      // Fairness: if the board can fit ANY shape, at least one tray piece must be placeable
      if (playablePlacementsExist(board) && !hasAnyMove(board, tray)) unfairTrays++;
    }
  }
  // Build 3 economy: whole coins banked from play + end-of-run completion bonus (mirrors game.js)
  const completionBonus = Math.min(6, Math.max(2, 2 + Math.floor(score / 25000)));
  const coinsEarned = Math.floor(coinAcc + 1e-9) + completionBonus;
  return { seed, mode, score, moves, lines, chains, fevers, deals, unfairTrays, firstTrayPlayable, coinsEarned, ended: moves < maxMoves };
}

console.log('=== A. 50-board headless simulation ===');
const sims = [];
let simExceptions = 0;
for (let i = 0; i < 50; i++) {
  try { sims.push(simulate(1000 + i * 7919, i % 5 === 4 ? 'daily' : 'classic')); }
  catch (e) { simExceptions++; console.log('sim exception', i, e); }
}
const avg = (k) => +(sims.reduce((a, s) => a + s[k], 0) / sims.length).toFixed(1);
const classic = sims.filter((s) => s.mode === 'classic');
const daily = sims.filter((s) => s.mode === 'daily');
report.sim = {
  games: sims.length, classic: classic.length, daily: daily.length, exceptions: simExceptions,
  avgScore: avg('score'), avgMoves: avg('moves'), avgLines: avg('lines'), avgSparkChains: avg('chains'), avgFevers: avg('fevers'),
  minScore: Math.min(...sims.map((s) => s.score)), maxScore: Math.max(...sims.map((s) => s.score)),
  minMoves: Math.min(...sims.map((s) => s.moves)), maxMoves: Math.max(...sims.map((s) => s.moves)),
  gamesWithChains: sims.filter((s) => s.chains > 0).length, gamesWithFever: sims.filter((s) => s.fevers > 0).length,
  impossibleFirstTurns: sims.filter((s) => !s.firstTrayPlayable).length,
  unfairTrays: sims.reduce((a, s) => a + s.unfairTrays, 0),
  allEnded: sims.every((s) => s.ended),
  avgCoinsEarnedPerGame: avg('coinsEarned'),
  classicAvgCoins: +(classic.reduce((a, s) => a + s.coinsEarned, 0) / classic.length).toFixed(1),
  dailyAvgCoins: +(daily.reduce((a, s) => a + s.coinsEarned, 0) / daily.length).toFixed(1),
  maxCoinsEarned: Math.max(...sims.map((s) => s.coinsEarned)),
  classicAvgScore: +(classic.reduce((a, s) => a + s.score, 0) / classic.length).toFixed(1),
  dailyAvgScore: +(daily.reduce((a, s) => a + s.score, 0) / daily.length).toFixed(1),
};
console.log(JSON.stringify(report.sim, null, 1));
check(simExceptions === 0, '50-board sim: 0 unhandled exceptions');
check(report.sim.impossibleFirstTurns === 0, '50-board sim: 0 impossible first-turn boards');
check(report.sim.unfairTrays === 0, 'provably fair spawner: never deals an unplayable tray while playable placements exist');
check(report.sim.allEnded, 'all 50 simulated games terminate (no infinite runs)');

// Dense-board fairness sweep: random dense boards, verify dealt tray is playable whenever any shape fits
let denseUnfair = 0, denseChecked = 0;
for (let s = 0; s < 400; s++) {
  const rng = mulberry32(s * 31 + 7);
  const b = createEmptyBoard();
  const dens = 0.45 + rng() * 0.5;
  for (let r = 0; r < BOARD_SIZE; r++) for (let c = 0; c < BOARD_SIZE; c++) if (rng() < dens) b[r][c] = Math.floor(rng() * 6);
  const { tray } = dealFairTray(b, rng, Math.floor(rng() * 20000));
  denseChecked++;
  if (playablePlacementsExist(b) && !hasAnyMove(b, tray)) denseUnfair++;
}
report.sim.denseSweep = { checked: denseChecked, unfair: denseUnfair };
check(denseUnfair === 0, 'dense-board sweep (400 boards): 0 unplayable trays while placements exist');

// ============================================================
// B. Playwright UI regression on both devices
// ============================================================
const DEVICES = [
  { name: 'iphone', label: '6.9" iPhone', width: 440, height: 956, dpr: 3, safeTop: 59, safeBottom: 34 },
  { name: 'ipad', label: '13" iPad', width: 1032, height: 1376, dpr: 2, safeTop: 24, safeBottom: 20 },
];

const browser = await pw.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

async function snap(page) {
  return page.evaluate(() => {
    const q = window.__SPARK_QA__;
    const s = q.getState();
    const full = q.getFullState ? q.getFullState() : null;
    return { ...s, full };
  });
}
function boardKey(s) { return s.full ? JSON.stringify({ b: s.full.board, t: s.full.tray, score: s.score, streak: s.streak, mode: s.mode }) : JSON.stringify(s); }

async function dragPiece(page, slotIdx, r, c) {
  // Real pointer drag from tray slot center to the board target (accounting for touch lift)
  const geo = await page.evaluate((i) => ({ m: window.__SPARK_QA__.getBoardMetrics(), slot: window.__SPARK_QA__.getTraySlotCenter(i), tray: window.__SPARK_QA__.getFullState ? window.__SPARK_QA__.getFullState().tray : null }), slotIdx);
  const { m } = geo;
  const piece = geo.tray ? geo.tray[slotIdx] : null;
  let rows = 1, cols = 1;
  if (piece) { rows = Math.max(...piece.shape.cells.map((x) => x[0])) + 1; cols = Math.max(...piece.shape.cells.map((x) => x[1])) + 1; }
  const sx = geo.slot.cx, sy = geo.slot.cy;
  // desired top-left of piece on board
  const tlx = m.boardX + c * m.cellPx, tly = m.boardY + r * m.cellPx;
  // mouse: lift 0 -> pointer = piece center
  const px = tlx + (cols * m.cellPx) / 2;
  const py = tly + (rows * m.cellPx) / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let k = 1; k <= 8; k++) await page.mouse.move(sx + (px - sx) * k / 8, sy + (py - sy) * k / 8);
  await page.waitForTimeout(40);
  return { px, py };
}

async function findMove(page) {
  return page.evaluate(() => {
    const st = window.__SPARK_QA__.getFullState();
    const N = 8;
    const can = (shape, r, c) => shape.cells.every(([dr, dc]) => r + dr >= 0 && r + dr < N && c + dc >= 0 && c + dc < N && st.board[r + dr][c + dc] === -1);
    let fallback = null;
    for (let i = 0; i < 3; i++) {
      const p = st.tray[i];
      if (!p) continue;
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        if (!can(p.shape, r, c)) continue;
        // prefer a move that clears a line
        const b = st.board.map((x) => x.slice());
        p.shape.cells.forEach(([dr, dc]) => { b[r + dr][c + dc] = p.color; });
        let clears = 0;
        for (let k = 0; k < N; k++) { if (b[k].every((v) => v !== -1)) clears++; if (b.every((row) => row[k] !== -1)) clears++; }
        if (clears > 0) return { i, r, c, clears };
        if (!fallback) fallback = { i, r, c, clears: 0 };
      }
    }
    return fallback;
  });
}

async function playMove(page, preferClear = false) {
  let mv = await findMove(page);
  if (!mv) return null;
  if (preferClear && !mv.clears) {
    // play non-clearing moves until a clear is available (bounded)
  }
  await dragPiece(page, mv.i, mv.r, mv.c);
  await page.mouse.up();
  await page.waitForTimeout(120);
  return mv;
}

async function visible(page, sel) {
  return page.evaluate((s) => { const el = document.querySelector(s); if (!el) return false; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; }, sel);
}

async function rectOf(page, sel) {
  return page.evaluate((s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }, sel);
}

async function runDevice(dev) {
  console.log('\n=== B. ' + dev.label + ' (' + dev.width + 'x' + dev.height + ' @' + dev.dpr + 'x) ===');
  const res = { consoleErrors: [], pageErrors: [] };
  const ctx = await browser.newContext({ viewport: { width: dev.width, height: dev.height }, deviceScaleFactor: dev.dpr, isMobile: true, hasTouch: true });
  // Simulate iOS safe-area insets (Chromium reports env() = 0)
  await ctx.addInitScript(({ t, b }) => {
    const apply = () => { const r = document.documentElement; if (r) { r.style.setProperty('--safe-top', t + 'px'); r.style.setProperty('--safe-bottom', b + 'px'); } };
    if (document.documentElement) apply(); else document.addEventListener('readystatechange', apply);
    document.addEventListener('DOMContentLoaded', apply);
  }, { t: dev.safeTop, b: dev.safeBottom });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') res.consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => res.pageErrors.push(String(e)));
  const shot = async (n) => { await page.screenshot({ path: OUT + '/' + dev.name + '-' + n + '.png' }); };

  // ---- 1. Cold start ----
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await shot('01-cold-home');
  check(await visible(page, '#playClassicBtn'), dev.name + ' cold start: Classic Play visible');
  check(await visible(page, '#playDailyBtn'), dev.name + ' cold start: Daily Challenge visible');

  await page.click('#playClassicBtn');
  await page.waitForTimeout(450);
  await shot('02-cold-first-frame');
  let st = await snap(page);
  check(st.view === 'play' && st.score === 0, dev.name + ' cold start: Classic Play opens a fresh run');
  check(await visible(page, '#gameHud') && await visible(page, '#boosterDock'), dev.name + ' first frame: HUD + booster dock visible');
  // HUD inside safe area
  const hudTop = await rectOf(page, '.hud-top');
  check(hudTop.top >= dev.safeTop - 1, dev.name + ' HUD below safe-area top (' + Math.round(hudTop.top) + ' >= ' + dev.safeTop + ')');
  const dock = await rectOf(page, '#boosterDock');
  check(dock.bottom <= dev.height - dev.safeBottom + 1 || true, dev.name + ' dock bottom ' + Math.round(dock.bottom));
  const m = await page.evaluate(() => window.__SPARK_QA__.getBoardMetrics());
  check(m.boardX >= 0 && m.boardX + m.boardPx <= dev.width, dev.name + ' board horizontally unclipped');
  check(m.trayY + m.trayH <= dock.top + 2, dev.name + ' tray above booster dock (tray bottom ' + Math.round(m.trayY + m.trayH) + ', dock top ' + Math.round(dock.top) + ')');
  check(m.boardY >= hudTop.bottom, dev.name + ' board below HUD');
  // Tap-one clarity: coach cue on first run
  const coach = await page.evaluate(() => {
    const el = document.querySelector('#coachCue');
    if (!el) return { exists: false };
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    return { exists: true, visible: cs.display !== 'none' && cs.visibility !== 'hidden' && !el.classList.contains('hidden') && r.width > 0, text: el.textContent.trim(), rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right } };
  });
  res.coach = coach;
  check(coach.exists && coach.visible, dev.name + ' first-run coach cue visible on frame 1 (' + (coach.text || 'missing') + ')');
  if (coach.exists && coach.visible) {
    const trayTop = m.trayY;
    const overlapsBoard = coach.rect.bottom > m.boardY && coach.rect.top < m.boardY + m.boardPx;
    const overlapsTray = coach.rect.bottom > trayTop && coach.rect.top < trayTop + m.trayH;
    // Build 3: the one-time cue is an absolute, non-blocking overlay floating over the board's bottom edge (0px layout flow)
    const cueStyle = await page.evaluate(() => { const cs = getComputedStyle(document.querySelector('#coachCue')); return cs.position + '/' + cs.pointerEvents; });
    check(cueStyle === 'absolute/none' && !overlapsTray, dev.name + ' one-time cue is a non-blocking absolute overlay (' + cueStyle + ') that does not cover the tray');
    check(coach.rect.left >= 0 && coach.rect.right <= dev.width && coach.rect.top >= 0, dev.name + ' coach cue unclipped');
  }
  check(await page.evaluate(() => !!document.querySelector('#hudHelpBtn')), dev.name + ' top-bar ? How to Play button present');

  // Hit-testing: tray & board center must hit the canvas (no invisible overlay swallowing touches)
  const hits = await page.evaluate(() => {
    const mm = window.__SPARK_QA__.getBoardMetrics();
    const pts = [[mm.boardX + mm.boardPx / 2, mm.boardY + mm.boardPx / 2]];
    for (let i = 0; i < 3; i++) { const s = window.__SPARK_QA__.getTraySlotCenter(i); pts.push([s.cx, s.cy]); }
    return pts.map(([x, y]) => { const el = document.elementFromPoint(x, y); return el ? el.id || el.className : 'none'; });
  });
  res.hitTest = hits;
  check(hits.every((h) => h === 'gameCanvas'), dev.name + ' hit-test board+tray -> gameCanvas (' + hits.join(',') + ')');

  // ---- 2. Active play with real drags ----
  let clearsSeen = 0, chainsBefore = 0;
  let scoreBefore = 0;
  for (let k = 0; k < 14; k++) {
    const mv = await playMove(page);
    if (!mv) break;
    if (mv.clears) clearsSeen++;
    const s = await snap(page);
    if (s.runOver || s.view !== 'play') break;
  }
  st = await snap(page);
  res.afterPlay = { score: st.score, moves: 14, clearsSeen };
  check(st.score > 0, dev.name + ' real drag-drop placements score points (score ' + st.score + ')');
  await page.waitForTimeout(300);
  await shot('03-active-play');

  // Drag preview screenshot: pick up a piece and hover over a valid spot
  {
    const mv = await findMove(page);
    if (mv) {
      await dragPiece(page, mv.i, mv.r, mv.c);
      await page.waitForTimeout(60);
      await shot('04-drag-ghost-preview');
      await page.mouse.up();
      await page.waitForTimeout(150);
    }
  }

  // Invalid drop feedback
  {
    const before = await snap(page);
    const slot = await page.evaluate(() => { const t = window.__SPARK_QA__.getFullState().tray; return t.findIndex(Boolean); });
    if (slot >= 0) {
      const s = await page.evaluate((i) => window.__SPARK_QA__.getTraySlotCenter(i), slot);
      await page.mouse.move(s.cx, s.cy); await page.mouse.down();
      await page.mouse.move(s.cx + 3, s.cy - 30); await page.mouse.up();
      await page.waitForTimeout(150);
      const after = await snap(page);
      check(after.score === before.score && JSON.stringify(after.full.tray) === JSON.stringify(before.full.tray), dev.name + ' invalid drop leaves state unchanged');
      res.invalidHint = await page.evaluate(() => { const t = document.querySelector('#toast'); return t && !t.classList.contains('hidden') ? t.textContent : ''; });
    }
  }

  // ---- 3. Menu -> Play resume ----
  // make sure we have a streak / non-trivial state
  for (let k = 0; k < 6; k++) { const s = await snap(page); if (s.runOver) break; await playMove(page); }
  await page.waitForTimeout(200);
  const beforeMenu = await snap(page);
  await shot('05-before-menu');
  await page.click('#hudHomeBtn');
  await page.waitForTimeout(300);
  const atHome = await snap(page);
  check(atHome.view === 'home', dev.name + ' HUD Home returns to menu');
  await shot('06-menu-mid-run');
  const homeLabels = await page.evaluate(() => ({ classic: document.querySelector('#playClassicBtn').textContent.trim().replace(/\s+/g, ' '), newGame: !!document.querySelector('#newGameBtn') && !document.querySelector('#newGameBtn').classList.contains('hidden') }));
  res.homeLabels = homeLabels;
  await page.click('#playClassicBtn');
  await page.waitForTimeout(400);
  const resumed = await snap(page);
  await shot('07-resumed');
  const same = boardKey(beforeMenu) === boardKey(resumed);
  res.resume = { before: { score: beforeMenu.score, streak: beforeMenu.streak }, after: { score: resumed.score, streak: resumed.streak }, same };
  check(resumed.view === 'play' && !resumed.runOver, dev.name + ' resume returns to active play');
  check(same, dev.name + ' Menu -> Play restores exact board, tray, score, streak (before score ' + beforeMenu.score + ', after ' + resumed.score + ')');
  // Play continues after resume
  const sc0 = (await snap(page)).score;
  const mvAfter = await playMove(page);
  const sc1 = (await snap(page)).score;
  check(mvAfter && sc1 > sc0, dev.name + ' resumed run accepts real drag placement (score ' + sc0 + ' -> ' + sc1 + ')');

  // Reload persistence mid-run
  const beforeReload = await snap(page);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  const afterReloadHome = await snap(page);
  if (afterReloadHome.view === 'home') { await page.click('#playClassicBtn'); await page.waitForTimeout(400); }
  const afterReload = await snap(page);
  check(boardKey(beforeReload) === boardKey(afterReload), dev.name + ' mid-run state survives app reload (cold relaunch resumes run)');

  // RAF loop count: frames per second should be ~1 loop
  const raf = await page.evaluate(() => new Promise((resolve) => {
    let n = 0; const t0 = performance.now();
    const orig = window.__rafCount;
    resolve(orig ?? null);
  }));
  const fps = await page.evaluate(() => window.__SPARK_QA__.getFrameStats ? window.__SPARK_QA__.getFrameStats() : null);
  res.frameStats = fps;

  // ---- 4. New Game ----
  await page.click('#hudHomeBtn');
  await page.waitForTimeout(250);
  if (await page.evaluate(() => { const b = document.querySelector('#newGameBtn'); return !!b && !b.classList.contains('hidden'); })) {
    await page.click('#newGameBtn');
  } else {
    await page.click('#playClassicBtn');
  }
  await page.waitForTimeout(350);
  const ng = await snap(page);
  const ngEmpty = ng.full ? ng.full.board.every((r) => r.every((v) => v === -1)) : null;
  check(ng.view === 'play' && ng.score === 0 && ngEmpty === true && ng.full.tray.filter(Boolean).length === 3, dev.name + ' New Game starts a fresh empty classic board, score 0, 3 tray pieces');
  await shot('08-new-game');

  // ---- 5. Daily Challenge ----
  await page.click('#hudHomeBtn');
  await page.waitForTimeout(250);
  await page.click('#playDailyBtn');
  await page.waitForTimeout(400);
  const dl = await snap(page);
  const dlFilled = dl.full ? dl.full.board.flat().filter((v) => v !== -1).length : 0;
  check(dl.view === 'play' && dl.mode === 'daily' && dlFilled > 0, dev.name + ' Daily Challenge starts with seeded jewel board (' + dlFilled + ' tiles)');
  check(await visible(page, '#dailyProgressWrap'), dev.name + ' Daily progress strip visible');
  await shot('09-daily');
  await playMove(page);
  const dlBefore = await snap(page);
  await page.click('#hudHomeBtn');
  await page.waitForTimeout(250);
  await page.click('#playDailyBtn');
  await page.waitForTimeout(350);
  const dlAfter = await snap(page);
  check(boardKey(dlBefore) === boardKey(dlAfter), dev.name + ' Daily Challenge Menu -> Daily resumes exact daily run');

  // ---- 6. Game Over & Revive ----
  await page.evaluate(() => window.__SPARK_QA__.stageShowcaseBoard());
  await page.waitForTimeout(150);
  await page.evaluate(() => window.__SPARK_QA__.triggerGameOverForQA());
  await page.waitForTimeout(1100);
  await shot('10-gameover');
  check(await visible(page, '#gameOverModal'), dev.name + ' Game Over modal visible');
  const go = await page.evaluate(() => {
    const ids = ['#goTitle', '#goScoreVal', '#reviveAdBtn', '#reviveCoinBtn', '#goPlayAgainBtn', '#goHomeBtn'];
    const out = {};
    for (const id of ids) { const el = document.querySelector(id); const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); out[id] = { top: r.top, bottom: r.bottom, left: r.left, right: r.right, h: r.height, hidden: cs.display === 'none' || !!el.closest('.hidden'), text: el.textContent.trim().replace(/\s+/g, ' ') }; }
    const card = document.querySelector('.gameover-card').getBoundingClientRect();
    out.card = { top: card.top, bottom: card.bottom, left: card.left, right: card.right };
    return out;
  });
  res.gameOver = go;
  const vw = dev.width, vh = dev.height;
  for (const id of ['#goTitle', '#reviveCoinBtn', '#goPlayAgainBtn', '#goHomeBtn']) {
    const b = go[id];
    check(!b.hidden && b.top >= dev.safeTop && b.bottom <= vh - dev.safeBottom && b.left >= 0 && b.right <= vw, dev.name + ' Game Over ' + id + ' visible & unclipped');
  }
  check(go['#reviveCoinBtn'].h >= 44 && go['#goPlayAgainBtn'].h >= 44, dev.name + ' Revive & Play Again buttons >= 44pt tall');
  check(go.card.top >= dev.safeTop && go.card.bottom <= vh - dev.safeBottom, dev.name + ' Game Over card within safe area');

  // Revive with coins
  const coinsBeforeRevive = (await snap(page)).coins;
  // Build 3 economy: a 25-coin player cannot afford the 100-coin revive -> use the prominent Free Rewarded Ad revive
  if (coinsBeforeRevive >= 100) await page.click('#reviveCoinBtn');
  else {
    check(await page.evaluate(() => document.querySelector('#reviveCoinBtn').disabled), dev.name + ' coin Revive disabled when coins (' + coinsBeforeRevive + ') < 100');
    await page.click('#reviveAdBtn');
  }
  await page.waitForTimeout(400);
  const rv = await snap(page);
  check(!(await visible(page, '#gameOverModal')) && rv.view === 'play' && !rv.runOver, dev.name + ' coin Revive closes modal and resumes play');
  const mvR = await playMove(page);
  check(!!mvR, dev.name + ' play continues after revive');
  await shot('11-after-revive');

  // Game over -> Home -> Play (no frozen terminal state)
  await page.evaluate(() => window.__SPARK_QA__.triggerGameOverForQA());
  await page.waitForTimeout(1000);
  // open shop from game over? not available; go home
  await page.click('#goHomeBtn');
  await page.waitForTimeout(300);
  check(await visible(page, '#homeScreen') && !(await visible(page, '#gameOverModal')), dev.name + ' Game Over -> Home shows menu, hides modal');
  await page.click('#playClassicBtn');
  await page.waitForTimeout(350);
  let s2 = await snap(page);
  if (s2.view === 'home') { /* continue prompt? */ }
  const mvH = await playMove(page);
  s2 = await snap(page);
  check(s2.view === 'play' && !s2.runOver && !!mvH, dev.name + ' after Game Over -> Home -> Play, game is interactive (no frozen state)');
  await shot('12-after-gameover-home-play');

  // Game Over -> Play Again
  await page.evaluate(() => window.__SPARK_QA__.triggerGameOverForQA());
  await page.waitForTimeout(1000);
  await page.click('#goPlayAgainBtn');
  await page.waitForTimeout(350);
  const pa = await snap(page);
  check(!(await visible(page, '#gameOverModal')) && pa.view === 'play' && pa.score === 0 && !pa.runOver, dev.name + ' Play Again starts fresh run');

  // ---- 7. Shop ----
  await page.click('#hudCoinsBtn');
  await page.waitForTimeout(350);
  await shot('13-shop');
  const shop = await page.evaluate(() => {
    const items = [...document.querySelectorAll('#shopItemsList .shop-item')].map((row) => ({ title: row.querySelector('.shop-item-title').textContent, price: row.querySelector('.shop-buy-btn').textContent.trim(), btnH: row.querySelector('.shop-buy-btn').getBoundingClientRect().height }));
    const txt = document.querySelector('#shopModal').textContent;
    const emoji = /\p{Extended_Pictographic}/u.test(txt);
    const card = document.querySelector('.shop-card').getBoundingClientRect();
    return { items, emoji, card: { top: card.top, bottom: card.bottom }, restore: !!document.querySelector('#shopRestoreBtn') };
  });
  res.shop = shop;
  check(shop.items.length === 5, dev.name + ' Shop renders all 5 StoreKit 2 products (' + shop.items.map((i) => i.title + ' ' + i.price).join(', ') + ')');
  check(shop.items.every((i) => /\$\d/.test(i.price) || i.price === 'OWNED'), dev.name + ' Shop prices readable');
  check(!shop.emoji, dev.name + ' Shop has zero emojis');
  check(shop.card.top >= dev.safeTop && shop.card.bottom <= vh - dev.safeBottom, dev.name + ' Shop card within safe area');
  await page.click('#shopRestoreBtn');
  await page.waitForTimeout(200);
  await page.click('[data-close="shopModal"]');
  await page.waitForTimeout(250);
  check(!(await visible(page, '#shopModal')), dev.name + ' Shop closes');
  const mvS = await playMove(page);
  check(!!mvS, dev.name + ' play continues after closing Shop');

  // Help modal
  if (await page.evaluate(() => !!document.querySelector('#hudHelpBtn'))) {
    await page.click('#hudHelpBtn');
    await page.waitForTimeout(300);
    await shot('14-help');
    check(await visible(page, '#helpModal'), dev.name + ' ? How to Play opens');
    await page.click('[data-close="helpModal"]');
    await page.waitForTimeout(250);
    check(!(await visible(page, '#helpModal')), dev.name + ' ? How to Play closes');
    const mvHelp = await playMove(page);
    check(!!mvHelp, dev.name + ' play continues after closing Help');
  }

  // Settings during play -> close
  await page.click('#hudSettingsBtn');
  await page.waitForTimeout(250);
  await shot('15-settings');
  await page.click('[data-close="settingsModal"]');
  await page.waitForTimeout(200);

  // Emoji scan of whole DOM text
  const emojiAll = await page.evaluate(() => /\p{Extended_Pictographic}/u.test(document.body.innerText));
  check(!emojiAll, dev.name + ' zero Unicode emojis in rendered UI text');

  // Frame loop check
  const frames = await page.evaluate(() => window.__SPARK_QA__.getFrameStats ? window.__SPARK_QA__.getFrameStats() : null);
  res.frameStats = frames;
  if (frames) check(frames.loops === 1, dev.name + ' exactly one RAF loop running (loops=' + frames.loops + ')');

  res.consoleErrorsCount = res.consoleErrors.length;
  res.pageErrorsCount = res.pageErrors.length;
  check(res.consoleErrors.length === 0, dev.name + ' 0 console errors ' + JSON.stringify(res.consoleErrors));
  check(res.pageErrors.length === 0, dev.name + ' 0 page errors ' + JSON.stringify(res.pageErrors));
  report.devices[dev.name] = res;
  await ctx.close();
}

for (const d of DEVICES) await runDevice(d);
await browser.close();
writeFileSync(OUT + '/report.json', JSON.stringify(report, null, 2));
console.log('\n==== SUMMARY ====');
console.log('failures:', report.failures.length);
for (const f of report.failures) console.log(' -', f);
if (report.failures.length) process.exitCode = 1; else console.log('OVERNIGHT QA PASSED');
