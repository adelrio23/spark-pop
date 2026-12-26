// Spark Pop — Commercial 60fps Canvas Renderer, Touch/Mouse Controller, Juice, Boosters & StoreKit 2 Shop

import {
  BOARD_SIZE,
  COLORS,
  SHAPES,
  BOOSTER_COSTS,
  completionCoinBonus,
  createEmptyBoard,
  getShapeBounds,
  canPlace,
  hasAnyMove,
  previewPlacement,
  resolveMove,
  applyPrismBomb,
  applyColorZap,
  applyReviveBlast,
  dealFairTray,
  createDailyChallenge,
  getTodayDateStr,
  mulberry32,
} from './engine.js';
import {
  setSoundEnabled,
  setHapticsEnabled,
  sfxPickup,
  sfxDrop,
  sfxInvalid,
  sfxClear,
  sfxSparkChain,
  sfxFever,
  sfxBomb,
  sfxCoin,
  sfxClick,
  sfxGameOver,
  hapticSelect,
} from './audio.js';
import {
  initAds,
  setRemoveAdsOwned,
  maybeShowInterstitialOnRunEnd,
  noteRunCompleted,
  setPlayActive,
  setStarterPackOwned,
  showRewardedAd,
  isRewardedAvailable,
} from './ads.js';
import {
  PRODUCT_CATALOG,
  loadStoreProducts,
  purchaseProduct,
  restoreStorePurchases,
  fetchOwnedEntitlements,
  subscribeTransactionUpdates,
} from './iap.js';
import { ICONS } from './icons.js';

const STORAGE_KEY = 'sparkpop_save_v1';

const defaultSave = () => ({
  bestScore: 0,
  coins: 25,
  boosters: { bomb: 1, shuffle: 1, zap: 1 },
  economyV3: true,
  sound: true,
  haptics: true,
  removeAds: false,
  starterPackOwned: false,
  dailyStreak: 0,
  lastDailyDate: '',
  dailyBestByDate: {},
  dailyStarsByDate: {},
  tutorialSeen: false,
  runs: { classic: null, daily: null },
});

function loadSave() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const base = defaultSave();
    return {
      ...base,
      ...raw,
      boosters: { ...base.boosters, ...(raw.boosters || {}) },
      dailyBestByDate: { ...(raw.dailyBestByDate || {}) },
      dailyStarsByDate: { ...(raw.dailyStarsByDate || {}) },
      runs: { classic: null, daily: null, ...(raw.runs || {}) },
    };
  } catch {
    return defaultSave();
  }
}

let save = loadSave();
// One-time economy rebalance for saves created before Build 3 (old 250-coin starter grant).
if (!save.economyV3) {
  const c = Number(save.coins) || 0;
  save.coins = c <= 250 ? Math.min(c, 25) : Math.max(25, Math.round((c - 250) / 10));
  save.economyV3 = true;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(save)); } catch {}
}
function persistSave() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(save)); } catch {}
}

// Inject all custom SVG icons (ZERO Unicode emojis)
function hydrateIcons() {
  document.querySelectorAll('[data-icon]').forEach((el) => {
    const key = el.getAttribute('data-icon');
    if (ICONS[key]) el.innerHTML = ICONS[key];
  });
}

// DOM Elements
const $ = (id) => document.getElementById(id);
const appEl = $('app');
const canvas = $('gameCanvas');
const ctx = canvas.getContext('2d');
const homeScreen = $('homeScreen');
const gameHud = $('gameHud');
const boosterDock = $('boosterDock');
const shopModal = $('shopModal');
const settingsModal = $('settingsModal');
const gameOverModal = $('gameOverModal');
const helpModal = $('helpModal');
const coachCue = $('coachCue');
const sparkChainTip = $('sparkChainTip');
const toastEl = $('toast');

// Runtime State
let view = 'home'; // 'home' | 'play'
let mode = 'classic'; // 'classic' | 'daily'
let board = createEmptyBoard();
let tray = [null, null, null];
let score = 0;
let displayScore = 0;
let streak = 0;
let feverGauge = 0;
let feverMovesLeft = 0;
let revivedThisRun = false;
let runCoinsEarned = 0;
let runOver = false;
let dailyMeta = null;
let dailyRng = null;
let armedBooster = null; // null | 'bomb' | 'zap'
let pendingGameOver = false;
let storeProducts = PRODUCT_CATALOG.map((p) => ({ ...p, displayPrice: p.price }));

// Layout metrics (computed on resize)
let W = 440, H = 956, DPR = 1;
let boardX = 0, boardY = 0, boardPx = 360, cellPx = 44;
let trayY = 600, trayH = 130;

// Dragging state
let drag = null; // { slotIdx, piece, pointerX, pointerY, targetR, targetC, valid, preview, isTouch }

// Juice & VFX state
const motes = Array.from({ length: 34 }, () => ({
  x: Math.random(),
  y: Math.random(),
  r: 1.2 + Math.random() * 2.6,
  vy: -0.008 - Math.random() * 0.016,
  phase: Math.random() * Math.PI * 2,
  hue: Math.random() < 0.5 ? '#70E8FF' : (Math.random() < 0.5 ? '#D48CFF' : '#FFE17D'),
}));
let particles = [];
let beams = [];
let shockwaves = [];
let chainArcs = [];
let popups = [];
let cellPopAnims = []; // { r, c, t }
let shakeTime = 0;
let shakeAmp = 0;
let toastTimer = null;

// First-move cue: ONE floating overlay on move 1 of the player's first-ever game only.
const FIRST_CUE_KEY = 'sparkPop_seenFirstMoveCue';
let firstCueActive = false;
let earlyMoves = 0;           // placements made in the current run
let runCoinProgress = 0;      // fractional coin bank (tight economy)

function hasSeenFirstCue() {
  try { if (localStorage.getItem(FIRST_CUE_KEY) === '1') return true; } catch {}
  return !!save.tutorialSeen; // players who already played Build 2 are not first-ever players
}
function markFirstCueSeen() {
  try { localStorage.setItem(FIRST_CUE_KEY, '1'); } catch {}
  if (!save.tutorialSeen) { save.tutorialSeen = true; persistSave(); }
}
let gameOverTimer = null;
let noMovesBanner = 0;        // seconds left of the "NO MOVES LEFT" beat before the sheet

// Frame-loop diagnostics (guards against orphaned double RAF loops)
let rafLoopsStarted = 0;
let framesDrawn = 0;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2400);
}

// ============================================================
// 3D GLOSSY JEWEL RENDERER (used by main board, tray & home logo)
// ============================================================
function roundRectPath(c, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

function drawJewelBlock(c, x, y, size, colorIdx, alpha = 1, scale = 1, highlightGlow = false) {
  const pal = COLORS[colorIdx % COLORS.length];
  c.save();
  c.globalAlpha = alpha;
  if (scale !== 1) {
    const cx = x + size / 2;
    const cy = y + size / 2;
    c.translate(cx, cy);
    c.scale(scale, scale);
    c.translate(-cx, -cy);
  }

  const pad = Math.max(1.5, size * 0.055);
  const bx = x + pad;
  const by = y + pad;
  const bs = size - pad * 2;
  const rad = Math.max(4, bs * 0.22);

  if (highlightGlow) {
    c.shadowColor = pal.hex;
    c.shadowBlur = bs * 0.55;
  }

  // Bottom 3D lip shadow
  roundRectPath(c, bx, by + bs * 0.06, bs, bs, rad);
  c.fillStyle = pal.dark;
  c.fill();
  c.shadowBlur = 0;

  // Main pillow gradient body
  const grad = c.createLinearGradient(bx, by, bx + bs, by + bs);
  grad.addColorStop(0, pal.light);
  grad.addColorStop(0.32, pal.hex);
  grad.addColorStop(1, pal.dark);
  roundRectPath(c, bx, by, bs, bs * 0.94, rad);
  c.fillStyle = grad;
  c.fill();

  // Inner faceted gem plate
  const inset = bs * 0.16;
  const innerGrad = c.createLinearGradient(bx + inset, by + inset, bx + bs - inset, by + bs - inset);
  innerGrad.addColorStop(0, 'rgba(255,255,255,0.38)');
  innerGrad.addColorStop(0.5, 'rgba(255,255,255,0.06)');
  innerGrad.addColorStop(1, 'rgba(0,0,0,0.22)');
  roundRectPath(c, bx + inset, by + inset, bs - inset * 2, bs * 0.94 - inset * 2, Math.max(3, rad * 0.55));
  c.fillStyle = innerGrad;
  c.fill();

  // Top-left specular gloss arc
  c.save();
  roundRectPath(c, bx + bs * 0.09, by + bs * 0.07, bs * 0.82, bs * 0.36, rad * 0.7);
  const gloss = c.createLinearGradient(bx, by, bx, by + bs * 0.42);
  gloss.addColorStop(0, 'rgba(255,255,255,0.68)');
  gloss.addColorStop(1, 'rgba(255,255,255,0.0)');
  c.fillStyle = gloss;
  c.fill();
  c.restore();

  // Crisp bright specular dot
  c.fillStyle = 'rgba(255,255,255,0.85)';
  c.beginPath();
  c.ellipse(bx + bs * 0.23, by + bs * 0.2, bs * 0.075, bs * 0.045, -0.5, 0, Math.PI * 2);
  c.fill();

  // Subtle top rim stroke
  roundRectPath(c, bx + 0.5, by + 0.5, bs - 1, bs * 0.94 - 1, rad);
  c.strokeStyle = 'rgba(255,255,255,0.32)';
  c.lineWidth = Math.max(1, size * 0.025);
  c.stroke();

  c.restore();
}

function renderHomeLogo() {
  const lc = $('logoCanvas');
  if (!lc) return;
  const g = lc.getContext('2d');
  const s = lc.width;
  g.clearRect(0, 0, s, s);

  // Radial starburst glow
  const rg = g.createRadialGradient(s * 0.5, s * 0.5, 10, s * 0.5, s * 0.5, s * 0.48);
  rg.addColorStop(0, 'rgba(255, 224, 125, 0.85)');
  rg.addColorStop(0.35, 'rgba(255, 61, 139, 0.45)');
  rg.addColorStop(0.72, 'rgba(92, 60, 255, 0.18)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, s, s);

  // Draw crisp 3x3 explosive jewel cluster
  const cell = s * 0.225;
  const start = (s - cell * 3) / 2;
  const layout = [
    [0, 0, 3], [0, 1, 3], [0, 2, 4],
    [1, 0, 0], [1, 1, 1], [1, 2, 4],
    [2, 0, 0], [2, 1, 2], [2, 2, 2],
  ];
  for (const [r, c, col] of layout) {
    const isCenter = r === 1 && c === 1;
    drawJewelBlock(g, start + c * cell, start + r * cell, cell, col, 1, isCenter ? 1.12 : 0.96, isCenter);
  }
}

// ============================================================
// LAYOUT & RESIZE
// ============================================================
function updateLayout() {
  DPR = Math.min(window.devicePixelRatio || 1, 3);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

  const hudEl = gameHud;
  const dockEl = boosterDock;
  const topReserve = Math.max(142, (hudEl && !hudEl.classList.contains('hidden') ? hudEl.offsetHeight : 148) + 10);
  const bottomDockH = Math.max(82, (dockEl && !dockEl.classList.contains('hidden') ? dockEl.offsetHeight : 88) + 6);
  const maxTrayH = W >= 768 ? 185 : 146;
  const trayReserve = Math.min(maxTrayH, Math.max(112, H * 0.145));

  // Board geometry never depends on any cue/banner: overlays are position:absolute and take 0px of flow.
  const availH = H - topReserve - trayReserve - bottomDockH - 26;
  const availW = W - (W >= 768 ? 120 : 22);
  boardPx = Math.floor(Math.min(availW, availH, W >= 768 ? 640 : 440));
  cellPx = boardPx / BOARD_SIZE;
  boardX = Math.floor((W - boardPx) / 2);
  const blockH = boardPx + 18 + trayReserve;
  const freeV = Math.max(0, (H - topReserve - bottomDockH) - blockH);
  boardY = Math.floor(topReserve + freeV * 0.42);

  trayY = boardY + boardPx + 18;
  trayH = Math.floor(trayReserve);
  if (coachCue) positionFirstCue();
  positionSparkChainTip();
}

// ============================================================
// UI SYNC
// ============================================================
function updateUI() {
  $('homeCoinsVal').textContent = save.coins.toLocaleString();
  $('hudCoinsVal').textContent = save.coins.toLocaleString();
  $('shopCoinsVal').textContent = save.coins.toLocaleString();
  $('homeBestVal').textContent = save.bestScore.toLocaleString();
  $('homeStreakVal').textContent = String(save.dailyStreak);

  const today = getTodayDateStr();
  const todayStars = save.dailyStarsByDate[today] || 0;
  $('homeDailySub').textContent = todayStars > 0
    ? `Today: ${todayStars}/3 Stars Earned`
    : 'Earn 3 Stars & +6 Coins';

  $('hudBestVal').textContent = (mode === 'daily'
    ? Math.max(score, save.dailyBestByDate[today] || 0)
    : Math.max(score, save.bestScore)).toLocaleString();
  $('hudScoreVal').textContent = Math.round(displayScore).toLocaleString();

  // Fever Bar
  const feverFill = $('feverFill');
  const feverLabel = $('feverLabel');
  if (feverMovesLeft > 0) {
    feverFill.style.width = `${Math.round((feverMovesLeft / 6) * 100)}%`;
    feverLabel.textContent = `FEVER 2X ACTIVE (${feverMovesLeft} MOVES)`;
    appEl.classList.add('fever-active');
  } else {
    feverFill.style.width = `${Math.round(feverGauge)}%`;
    feverLabel.textContent = `FEVER CHARGE ${Math.round(feverGauge)}%`;
    appEl.classList.remove('fever-active');
  }

  const streakPill = $('streakPill');
  if (streak >= 2) {
    streakPill.textContent = `STREAK x${Math.min(4, 1 + (streak - 1) * 0.5).toFixed(1).replace('.0', '')}`;
    streakPill.classList.remove('hidden');
  } else {
    streakPill.classList.add('hidden');
  }

  // Daily progress bar
  const dailyWrap = $('dailyProgressWrap');
  const modeBadge = $('hudModeBadge');
  if (mode === 'daily' && dailyMeta) {
    dailyWrap.classList.remove('hidden');
    modeBadge.classList.remove('hidden');
    const maxStar = dailyMeta.starThresholds[2];
    const pct = Math.min(100, Math.round((score / maxStar) * 100));
    $('dailyFill').style.width = `${pct}%`;
    const nextGoal = dailyMeta.starThresholds.find((t) => score < t);
    $('dailyGoalText').textContent = nextGoal
      ? `NEXT STAR: ${nextGoal.toLocaleString()}`
      : 'ALL 3 STARS EARNED!';
    [0, 1, 2].forEach((i) => {
      $(`dStar${i + 1}`).classList.toggle('earned', score >= dailyMeta.starThresholds[i]);
    });
  } else {
    dailyWrap.classList.add('hidden');
    modeBadge.classList.add('hidden');
  }

  // Boosters
  const map = [
    { key: 'bomb', badge: 'bombCountBadge', cost: 'bombCostTag', btn: 'boosterBombBtn' },
    { key: 'shuffle', badge: 'shuffleCountBadge', cost: 'shuffleCostTag', btn: 'boosterShuffleBtn' },
    { key: 'zap', badge: 'zapCountBadge', cost: 'zapCostTag', btn: 'boosterZapBtn' },
  ];
  for (const item of map) {
    const cnt = save.boosters[item.key] || 0;
    const bEl = $(item.badge);
    bEl.textContent = String(cnt);
    bEl.classList.toggle('empty', cnt <= 0);
    $(item.cost).textContent = cnt > 0 ? 'READY' : (save.coins < BOOSTER_COSTS[item.key] ? 'WATCH AD' : `${BOOSTER_COSTS[item.key]} COINS`);
    $(item.btn).classList.toggle('armed', armedBooster === item.key);
  }

  const banner = $('boosterBanner');
  const bannerWasHidden = banner.classList.contains('hidden');
  let bannerHiddenNow = true;
  if (armedBooster === 'bomb') {
    $('boosterBannerText').textContent = 'Tap any cell on the board to detonate 3x3 Prism Bomb!';
    banner.classList.remove('hidden');
  } else if (armedBooster === 'zap') {
    $('boosterBannerText').textContent = 'Tap any jewel on the board to zap ALL tiles of that color!';
    banner.classList.remove('hidden');
    bannerHiddenNow = false;
  } else {
    banner.classList.add('hidden');
  }
  // Booster instruction pill is an absolute overlay; never relayout/resize the board.
  void bannerWasHidden; void bannerHiddenNow;

  // Settings toggles
  const sBtn = $('toggleSoundBtn');
  sBtn.classList.toggle('on', save.sound);
  sBtn.textContent = save.sound ? 'ON' : 'OFF';
  sBtn.setAttribute('aria-checked', String(save.sound));

  const hBtn = $('toggleHapticsBtn');
  hBtn.classList.toggle('on', save.haptics);
  hBtn.textContent = save.haptics ? 'ON' : 'OFF';
  hBtn.setAttribute('aria-checked', String(save.haptics));
  $('settingsRestartBtn').classList.toggle('hidden', view !== 'play');

  // Home resume affordances
  const savedClassic = getSavedRun('classic');
  const savedDaily = getSavedRun('daily');
  $('playClassicLabel').textContent = savedClassic ? 'CONTINUE' : 'CLASSIC PLAY';
  const cSub = $('playClassicSub');
  cSub.classList.toggle('hidden', !savedClassic);
  if (savedClassic) cSub.textContent = 'Classic run - Score ' + (savedClassic.snap.score || 0).toLocaleString();
  $('newGameBtn').classList.toggle('hidden', !savedClassic);
  $('playDailyLabel').textContent = savedDaily ? 'CONTINUE DAILY' : 'DAILY CHALLENGE';
  if (savedDaily) $('homeDailySub').textContent = 'Daily run - Score ' + (savedDaily.snap.score || 0).toLocaleString();
}

function renderShopItems() {
  const list = $('shopItemsList');
  list.innerHTML = '';
  for (const item of storeProducts) {
    const isStarter = item.id.endsWith('.starter_pack');
    const isRemoveAds = item.id.endsWith('.remove_ads');
    const owned = (isStarter && save.starterPackOwned) || (isRemoveAds && save.removeAds);
    const featured = isStarter || item.badge === 'MOST POPULAR';

    const row = document.createElement('div');
    row.className = 'shop-item' + (featured ? ' featured' : '');
    const icoKey = item.icon || (isRemoveAds ? 'shield' : (isStarter ? 'starterPack' : 'coin'));

    row.innerHTML = `
      <div class="shop-item-left">
        <div class="shop-item-ico"><span class="ico">${ICONS[icoKey]}</span></div>
        <div class="shop-item-info">
          ${item.badge ? `<span class="shop-item-badge">${item.badge}</span>` : ''}
          <span class="shop-item-title">${item.title}</span>
          <span class="shop-item-sub">${item.subtitle}</span>
        </div>
      </div>
      <button class="shop-buy-btn ${owned ? 'owned' : ''}" data-product-id="${item.id}" ${owned ? 'disabled' : ''}>
        ${owned ? 'OWNED' : item.displayPrice}
      </button>
    `;
    list.appendChild(row);
  }

  list.querySelectorAll('.shop-buy-btn:not(.owned)').forEach((btn) => {
    btn.addEventListener('click', () => handlePurchase(btn.getAttribute('data-product-id')));
  });
}

async function handlePurchase(productId) {
  sfxClick();
  const res = await purchaseProduct(productId);
  if (res.status === 'purchased' && res.grant) {
    if (res.grant.coins) save.coins += res.grant.coins;
    if (res.grant.bomb) save.boosters.bomb += res.grant.bomb;
    if (res.grant.zap) save.boosters.zap += res.grant.zap;
    if (res.grant.shuffle) save.boosters.shuffle += res.grant.shuffle;
    if (res.grant.starterPack) { save.starterPackOwned = true; setStarterPackOwned(true); }
    if (res.grant.removeAds) {
      save.removeAds = true;
      setRemoveAdsOwned(true);
    }
    persistSave();
    sfxCoin();
    renderShopItems();
    updateUI();
    showToast('Purchase unlocked! Thank you!');
  } else if (res.status === 'cancelled') {
    showToast('Purchase cancelled');
  } else if (res.status === 'error') {
    showToast(res.message || 'Purchase unavailable');
  }
}

async function handleRestore() {
  sfxClick();
  const res = await restoreStorePurchases();
  if (!res.ok) {
    showToast(res.message || 'Could not restore purchases');
    return;
  }
  const set = new Set(res.entitlements || []);
  let restoredAny = false;
  if (set.has('com.riverdevelopment.sparkpop.remove_ads')) {
    save.removeAds = true;
    setRemoveAdsOwned(true);
    restoredAny = true;
  }
  if (set.has('com.riverdevelopment.sparkpop.starter_pack')) {
    save.starterPackOwned = true;
    setStarterPackOwned(true);
    restoredAny = true;
  }
  persistSave();
  renderShopItems();
  updateUI();
  showToast(restoredAny ? 'Purchases restored!' : 'No previous non-consumable purchases found');
}

// ============================================================
// RUN PERSISTENCE (Menu -> Play resume + cold relaunch resume)
// ============================================================
function makeCountingRng(seed, startCalls = 0) {
  const base = mulberry32(seed);
  let calls = 0;
  for (let i = 0; i < startCalls; i++) { base(); calls++; }
  const fn = () => { calls++; return base(); };
  fn.calls = () => calls;
  return fn;
}

function serializeTray() {
  return tray.map((p) => (p ? { uid: p.uid, shapeId: p.shape.id, color: p.color } : null));
}
function deserializeTray(arr) {
  if (!Array.isArray(arr) || arr.length !== 3) return null;
  const out = arr.map((p) => {
    if (!p) return null;
    const shape = SHAPES.find((s) => s.id === p.shapeId);
    if (!shape) return undefined;
    return { uid: p.uid, shape, color: p.color };
  });
  return out.includes(undefined) ? null : out;
}
function validBoard(b) {
  return Array.isArray(b) && b.length === BOARD_SIZE && b.every((row) => Array.isArray(row) && row.length === BOARD_SIZE && row.every((v) => Number.isInteger(v) && v >= -1 && v < COLORS.length));
}

function snapshotRun() {
  return {
    mode,
    board: board.map((r) => r.slice()),
    tray: serializeTray(),
    score, streak, feverGauge, feverMovesLeft,
    revivedThisRun, runCoinsEarned, earlyMoves, runCoinProgress,
    dailyDate: dailyMeta ? dailyMeta.dateStr : null,
    dailyRngCalls: dailyRng && dailyRng.calls ? dailyRng.calls() : 0,
    savedAt: Date.now(),
  };
}

function saveActiveRun() {
  if (view !== 'play' || runOver || pendingGameOver) return;
  save.runs[mode] = snapshotRun();
  persistSave();
}

function clearSavedRun(m) {
  if (save.runs && save.runs[m]) {
    save.runs[m] = null;
    persistSave();
  }
}

function getSavedRun(m) {
  const snap = save.runs && save.runs[m];
  if (!snap || !validBoard(snap.board)) return null;
  const t = deserializeTray(snap.tray);
  if (!t) return null;
  if (m === 'daily' && snap.dailyDate !== getTodayDateStr()) return null;
  if (!hasAnyMove(snap.board, t)) return null;
  return { snap, tray: t };
}

function restoreRun(m) {
  const saved = getSavedRun(m);
  if (!saved) return false;
  const { snap } = saved;
  mode = m;
  view = 'play';
  board = snap.board.map((r) => r.slice());
  tray = saved.tray;
  score = snap.score || 0;
  displayScore = score;
  streak = snap.streak || 0;
  feverGauge = snap.feverGauge || 0;
  feverMovesLeft = snap.feverMovesLeft || 0;
  revivedThisRun = !!snap.revivedThisRun;
  runCoinsEarned = snap.runCoinsEarned || 0;
  earlyMoves = snap.earlyMoves || 0;
  runCoinProgress = Number(snap.runCoinProgress) || 0;
  runOver = false;
  pendingGameOver = false;
  armedBooster = null;
  drag = null;
  particles = []; beams = []; shockwaves = []; chainArcs = []; popups = []; cellPopAnims = [];
  if (mode === 'daily') {
    dailyMeta = createDailyChallenge(snap.dailyDate);
    dailyRng = makeCountingRng(dailyMeta.seed ^ 0x9E3779B9, snap.dailyRngCalls || 0);
  } else {
    dailyMeta = null;
    dailyRng = null;
  }
  firstCueActive = false; // resumed runs are never "move 1 of the first-ever game"
  setPlayActive(true);
  enterPlayView();
  return true;
}

function enterPlayView() {
  homeScreen.classList.add('hidden');
  homeScreen.inert = true;
  homeScreen.setAttribute('aria-hidden', 'true');
  gameOverModal.classList.add('hidden');
  helpModal.classList.add('hidden');
  gameHud.classList.remove('hidden');
  boosterDock.classList.remove('hidden');
  updateUI();
  updateLayout();
  updateFirstCue();
}

// ============================================================
// GAME LIFECYCLE
// ============================================================
function startRun(newMode = 'classic') {
  sfxClick();
  clearTimeout(gameOverTimer);
  pendingGameOver = false;
  noMovesBanner = 0;
  clearSavedRun(newMode);
  mode = newMode;
  view = 'play';
  score = 0;
  displayScore = 0;
  streak = 0;
  feverGauge = 0;
  feverMovesLeft = 0;
  revivedThisRun = false;
  runCoinsEarned = 0;
  runOver = false;
  armedBooster = null;
  drag = null;
  particles = [];
  beams = [];
  shockwaves = [];
  chainArcs = [];
  popups = [];

  if (mode === 'daily') {
    dailyMeta = createDailyChallenge(getTodayDateStr());
    board = dailyMeta.board.map((r) => r.slice());
    dailyRng = makeCountingRng(dailyMeta.seed ^ 0x9E3779B9);
    tray = dealFairTray(board, dailyRng, 0).tray;
  } else {
    dailyMeta = null;
    dailyRng = null;
    board = createEmptyBoard();
    tray = dealFairTray(board, Math.random, 0).tray;
  }

  earlyMoves = 0;
  runCoinProgress = 0;
  declinedBoosterAds.clear();   // per-run decline memory resets on every new run
  runCountedAsCompleted = false;
  setPlayActive(true);
  // Only the very first-ever game (cue never seen, no saved run in the other mode) shows the cue.
  firstCueActive = !hasSeenFirstCue() && !getSavedRun(mode === 'daily' ? 'classic' : 'daily');
  enterPlayView();
  saveActiveRun();
}

function continueOrStart(m) {
  if (getSavedRun(m)) {
    sfxClick();
    restoreRun(m);
    return;
  }
  startRun(m);
}

async function goHome() {
  if (!gameOverModal.classList.contains('hidden') && gameOverInputLocked()) return;
  sfxClick();
  await finishCompletedRunForAds();
  clearTimeout(gameOverTimer);
  if (pendingGameOver) {
    // Leaving during the "NO MOVES LEFT" beat: finish the run cleanly instead of freezing it
    pendingGameOver = false;
    noMovesBanner = 0;
    triggerGameOver();
  }
  saveActiveRun();
  view = 'home';
  setPlayActive(false);
  armedBooster = null;
  drag = null;
  appEl.classList.remove('fever-active');
  gameHud.classList.add('hidden');
  boosterDock.classList.add('hidden');
  gameOverModal.classList.add('hidden');
  helpModal.classList.add('hidden');
  hideFirstCue();
  hideSparkChainTip();
  homeScreen.classList.remove('hidden');
  homeScreen.inert = false;
  homeScreen.setAttribute('aria-hidden', 'false');
  updateUI();
  renderHomeLogo();
}

function dealNextTrayIfEmpty() {
  if (tray.every((p) => p === null)) {
    const rng = mode === 'daily' && dailyRng ? dailyRng : Math.random;
    tray = dealFairTray(board, rng, score).tray;
  }
}

function checkRunEnd() {
  if (runOver || pendingGameOver) return;
  if (!hasAnyMove(board, tray)) {
    // Readable ending: brief beat showing the stuck tray (dimmed, red-rimmed) before the sheet
    pendingGameOver = true;
    armedBooster = null;
    drag = null;
    noMovesBanner = 0.75;
    addPopup(boardX + boardPx / 2, boardY + boardPx * 0.5, 'NO MOVES LEFT', '#FF94BF', 30);
    triggerShake(6, 0.25);
    clearTimeout(gameOverTimer);
    gameOverTimer = setTimeout(() => {
      if (!pendingGameOver) return;
      pendingGameOver = false;
      noMovesBanner = 0;
      if (view === 'play') triggerGameOver();
    }, 700);
  }
}

function triggerGameOver() {
  runOver = true;
  setPlayActive(false);
  pendingGameOver = false;
  armedBooster = null;
  hideFirstCue();
  hideSparkChainTip();
  clearSavedRun(mode);
  sfxGameOver();

  const completionBonus = completionCoinBonus(score); // v1.0.1: uncapped
  runCoinsEarned += completionBonus;
  save.coins += completionBonus;

  let starsEarned = 0;
  const today = getTodayDateStr();
  if (mode === 'classic') {
    if (score > save.bestScore) save.bestScore = score;
  } else if (dailyMeta) {
    starsEarned = dailyMeta.starThresholds.filter((t) => score >= t).length;
    const prevBest = save.dailyBestByDate[today] || 0;
    if (score > prevBest) save.dailyBestByDate[today] = score;
    const prevStars = save.dailyStarsByDate[today] || 0;
    if (starsEarned > prevStars) {
      const starBonus = (starsEarned - prevStars) * 2;
      save.coins += starBonus;
      runCoinsEarned += starBonus;
      save.dailyStarsByDate[today] = starsEarned;
    }
    if (starsEarned >= 1 && save.lastDailyDate !== today) {
      save.dailyStreak += 1;
      save.lastDailyDate = today;
    }
  }
  persistSave();

  const goBadge = $('goBadge');
  const goTitle = $('goTitle');
  const goStarsRow = $('goStarsRow');

  if (mode === 'daily' && starsEarned >= 1) {
    goBadge.textContent = `DAILY CHALLENGE ${starsEarned}/3 STARS`;
    goBadge.classList.add('victory');
    goTitle.textContent = starsEarned === 3 ? 'PERFECT BLAST!' : 'DAILY CLEARED!';
    goStarsRow.classList.remove('hidden');
    [0, 1, 2].forEach((i) => $(`goStar${i + 1}`).classList.toggle('earned', i < starsEarned));
  } else {
    goBadge.textContent = 'NO MOVES LEFT';
    goBadge.classList.remove('victory');
    goTitle.textContent = 'RUN COMPLETE';
    goStarsRow.classList.add('hidden');
  }

  $('goScoreVal').textContent = score.toLocaleString();
  $('goBestVal').textContent = (mode === 'daily'
    ? (save.dailyBestByDate[today] || score)
    : save.bestScore).toLocaleString();
  $('goCoinsEarned').textContent = `+${runCoinsEarned} Coins Earned`;

  const canRevive = !revivedThisRun;
  $('goReviveGroup').classList.toggle('hidden', !canRevive);
  $('reviveAdBtn').classList.toggle('hidden', !isRewardedAvailable());
  const dblBtn = $('doubleCoinsAdBtn');
  if (dblBtn) {
    dblBtn.classList.toggle('hidden', !isRewardedAvailable() || runCoinsEarned <= 0);
    dblBtn.disabled = false;
    dblBtn.style.opacity = '1';
  }
  const shortCoins = save.coins < BOOSTER_COSTS.revive;
  $('reviveCoinBtn').disabled = shortCoins;
  $('reviveCoinBtn').style.opacity = shortCoins ? '0.55' : '1';
  $('reviveCoinLabel').textContent = `REVIVE FOR ${BOOSTER_COSTS.revive} COINS`;
  $('goReviveGroup').classList.toggle('short-coins', shortCoins && canRevive);

  gameOverModal.classList.remove('hidden');
  armGameOverLockout();
  updateUI();
  // Build 4: NEVER show an interstitial here — only after the player resolves Revive
  // (Play Again / Home), see finishCompletedRunForAds().
}

// ---- 700ms Game Over input lockout: frantic end-of-run taps can't hit Revive / Play Again / Home ----
const GAME_OVER_LOCKOUT_MS = 700;
let gameOverOpenedAt = -Infinity;
let gameOverLockTimer = null;
function gameOverInputLocked() {
  return performance.now() - gameOverOpenedAt < GAME_OVER_LOCKOUT_MS;
}
function armGameOverLockout() {
  gameOverOpenedAt = performance.now();
  gameOverModal.classList.add('go-input-locked');
  clearTimeout(gameOverLockTimer);
  gameOverLockTimer = setTimeout(() => gameOverModal.classList.remove('go-input-locked'), GAME_OVER_LOCKOUT_MS);
}
// Swallow any pointer/click that lands on the Game Over sheet during the lockout (capture phase)
['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'click'].forEach((type) => {
  gameOverModal.addEventListener(type, (e) => {
    if (gameOverInputLocked()) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }
  }, true);
});

// ---- Post-Revive interstitial: fires only when leaving a finished run via Play Again / Home ----
let runCountedAsCompleted = false;
let finishingRun = false;
async function finishCompletedRunForAds() {
  if (!runOver || runCountedAsCompleted || finishingRun) return;
  runCountedAsCompleted = true;
  finishingRun = true;
  noteRunCompleted(); // exactly once per completed run
  try {
    await maybeShowInterstitialOnRunEnd();
  } catch {}
  finishingRun = false;
}

function performRevive() {
  revivedThisRun = true;
  runOver = false;
  setPlayActive(true);
  gameOverModal.classList.remove('go-input-locked');
  const { board: nextB, snapshots } = applyReviveBlast(board);
  board = nextB;
  spawnClearVFX(snapshots, true);
  addPopup(boardX + boardPx / 2, boardY + boardPx / 2, 'BLAST REVIVE!', '#35F2A7', 30);
  sfxBomb();
  triggerShake(12, 0.35);

  const rng = mode === 'daily' && dailyRng ? dailyRng : Math.random;
  tray = dealFairTray(board, rng, score).tray;
  gameOverModal.classList.add('hidden');
  updateUI();
  checkRunEnd();
  saveActiveRun();
}

// ============================================================
// BOOSTERS
// ============================================================
function tryActivateBooster(key) {
  if (view !== 'play' || runOver || pendingGameOver) return;
  sfxClick();

  if (armedBooster === key) {
    armedBooster = null;
    updateUI();
    return;
  }

  const hasFree = (save.boosters[key] || 0) > 0;
  if (!hasFree && save.coins < BOOSTER_COSTS[key]) {
    // §15: once the player declined this booster's ad offer in this run, never reopen it — gentle wiggle only.
    if (declinedBoosterAds.has(key)) {
      wiggleBoosterBadge(key);
      return;
    }
    // Short on coins: offer a free rewarded-ad booster instead of bouncing to the shop.
    openBoosterAdOffer(key);
    return;
  }

  if (key === 'shuffle') {
    if (hasFree) save.boosters.shuffle -= 1;
    else save.coins -= BOOSTER_COSTS.shuffle;
    persistSave();
    const rng = mode === 'daily' && dailyRng ? dailyRng : Math.random;
    tray = dealFairTray(board, rng, score).tray;
    addPopup(W / 2, trayY + 20, 'FRESH TRAY!', '#60EFFF', 24);
    sfxPickup();
    updateUI();
    checkRunEnd();
    saveActiveRun();
    return;
  }

  armedBooster = key;
  updateUI();
}

function useArmedBoosterAt(r, c) {
  if (!armedBooster) return;
  const key = armedBooster;
  const hasFree = (save.boosters[key] || 0) > 0;

  if (key === 'bomb') {
    const res = applyPrismBomb(board, r, c);
    board = res.board;
    if (hasFree) save.boosters.bomb -= 1;
    else save.coins -= BOOSTER_COSTS.bomb;
    score += res.points;
    save.coins += res.coinsEarned;
    runCoinsEarned += res.coinsEarned;
    if (mode === 'classic' && score > save.bestScore) save.bestScore = score;
    persistSave();

    const cx = boardX + (c + 0.5) * cellPx;
    const cy = boardY + (r + 0.5) * cellPx;
    shockwaves.push({ x: cx, y: cy, r: cellPx * 0.4, maxR: cellPx * 3.1, t: 0, color: '#FF4D94' });
    spawnClearVFX(res.snapshots, true);
    addPopup(cx, cy - 18, res.chainCount > 0 ? `PRISM BOOM + CHAIN!` : 'PRISM BOOM!', '#FFE066', 26);
    sfxBomb();
    triggerShake(13, 0.35);
    armedBooster = null;
    updateUI();
    checkRunEnd();
    saveActiveRun();
    return;
  }

  if (key === 'zap') {
    const targetColor = board[r][c];
    if (targetColor === -1) {
      sfxInvalid();
      showToast('Tap a colored jewel to zap its color!');
      return;
    }
    const res = applyColorZap(board, targetColor);
    board = res.board;
    if (hasFree) save.boosters.zap -= 1;
    else save.coins -= BOOSTER_COSTS.zap;
    score += res.points;
    save.coins += res.coinsEarned;
    runCoinsEarned += res.coinsEarned;
    if (mode === 'classic' && score > save.bestScore) save.bestScore = score;
    persistSave();

    spawnClearVFX(res.snapshots, true);
    const pal = COLORS[targetColor];
    addPopup(boardX + boardPx / 2, boardY + boardPx / 2, `${pal.name.toUpperCase()} ZAP!`, pal.light, 28);
    sfxSparkChain();
    triggerShake(10, 0.28);
    armedBooster = null;
    updateUI();
    checkRunEnd();
    saveActiveRun();
  }
}

// ============================================================
// VFX & PARTICLES
// ============================================================
function triggerShake(amp, dur) {
  shakeAmp = Math.max(shakeAmp, amp);
  shakeTime = Math.max(shakeTime, dur);
}

function addPopup(x, y, text, color = '#FFFFFF', size = 24) {
  popups.push({ x, y, text, color, size, t: 0, dur: 1.05 });
}

function spawnClearVFX(snapshots, intense = false) {
  const countPerTile = intense ? 11 : 8;
  for (const snap of snapshots) {
    const cx = boardX + (snap.c + 0.5) * cellPx;
    const cy = boardY + (snap.r + 0.5) * cellPx;
    const pal = COLORS[snap.color % COLORS.length];
    for (let i = 0; i < countPerTile; i++) {
      const ang = (Math.PI * 2 * i) / countPerTile + (Math.random() - 0.5) * 0.6;
      const spd = (110 + Math.random() * 240) * (intense ? 1.25 : 1);
      particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        size: 4 + Math.random() * 6,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 12,
        color: i % 3 === 0 ? pal.light : pal.hex,
        t: 0,
        dur: 0.45 + Math.random() * 0.35,
      });
    }
    if (snap.kind === 'chain') {
      chainArcs.push({ x: cx, y: cy, color: pal.light, t: 0, dur: 0.45 });
    }
  }
}

// ============================================================
// TRAY GEOMETRY & POINTER DRAG-AND-DROP
// ============================================================
function getTraySlotRect(slotIdx) {
  const pad = Math.max(12, (W - Math.min(W - 24, boardPx + 24)) / 2);
  const totalW = W - pad * 2;
  const slotW = totalW / 3;
  return {
    x: pad + slotIdx * slotW,
    y: trayY,
    w: slotW,
    h: trayH,
    cx: pad + (slotIdx + 0.5) * slotW,
    cy: trayY + trayH * 0.5,
  };
}

function getTrayPieceScale(shape) {
  const { rows, cols } = getShapeBounds(shape);
  const slotW = Math.min(130, (W - 32) / 3 - 14);
  const maxCellW = slotW / Math.max(cols, 3.2);
  const maxCellH = (trayH - 18) / Math.max(rows, 3.2);
  return Math.min(cellPx * 0.62, maxCellW, maxCellH);
}

function hitTestTray(px, py) {
  for (let i = 0; i < 3; i++) {
    if (!tray[i]) continue;
    const rect = getTraySlotRect(i);
    if (px >= rect.x && px <= rect.x + rect.w && py >= rect.y - 16 && py <= rect.y + rect.h + 16) {
      return i;
    }
  }
  return -1;
}

function computeDragSnap(piece, px, py, isTouch) {
  const liftY = isTouch ? Math.max(68, cellPx * 1.65) : 0;
  const { rows, cols } = getShapeBounds(piece.shape);
  const pieceW = cols * cellPx;
  const pieceH = rows * cellPx;
  const topLeftX = px - pieceW / 2;
  const topLeftY = py - liftY - pieceH / 2;

  const targetC = Math.round((topLeftX - boardX) / cellPx);
  const targetR = Math.round((topLeftY - boardY) / cellPx);

  const valid = canPlace(board, piece.shape, targetR, targetC);
  const preview = valid ? previewPlacement(board, piece.shape, targetR, targetC, piece.color) : null;
  return { topLeftX, topLeftY, targetR, targetC, valid, preview };
}

function onPointerDown(e) {
  if (view !== 'play' || runOver || pendingGameOver) return;
  if (!shopModal.classList.contains('hidden') || !settingsModal.classList.contains('hidden') || !helpModal.classList.contains('hidden') || !$('boosterAdModal').classList.contains('hidden')) return;
  dismissFirstCue(); // any touch ends the one-time cue forever
  const rect = canvas.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const py = e.clientY - rect.top;

  // Booster board tap
  if (armedBooster) {
    if (px >= boardX && px < boardX + boardPx && py >= boardY && py < boardY + boardPx) {
      const c = Math.floor((px - boardX) / cellPx);
      const r = Math.floor((py - boardY) / cellPx);
      useArmedBoosterAt(r, c);
      return;
    }
  }

  const slotIdx = hitTestTray(px, py);
  if (slotIdx === -1) return;
  const piece = tray[slotIdx];
  if (!piece) return;

  const isTouch = e.pointerType === 'touch';
  const snap = computeDragSnap(piece, px, py, isTouch);
  drag = { slotIdx, piece, pointerX: px, pointerY: py, isTouch, ...snap };
  sfxPickup();
  canvas.setPointerCapture?.(e.pointerId);
}

function onPointerMove(e) {
  if (!drag) return;
  const rect = canvas.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const py = e.clientY - rect.top;
  const snap = computeDragSnap(drag.piece, px, py, drag.isTouch);
  drag = { ...drag, pointerX: px, pointerY: py, ...snap };
}

function commitPiecePlacement(slotIdx, r, c) {
  const piece = tray[slotIdx];
  if (!piece) return false;
  const res = resolveMove({ board, streak, feverGauge, feverMovesLeft }, piece, r, c);
  if (!res.ok) return false;

  board = res.board;
  tray[slotIdx] = null;
  score += res.points;
  streak = res.streak;
  feverGauge = res.feverGauge;
  feverMovesLeft = res.feverMovesLeft;

  for (const [dr, dc] of piece.shape.cells) {
    cellPopAnims.push({ r: r + dr, c: c + dc, t: 0 });
  }

  if (res.coinsEarned > 0) {
    runCoinProgress += res.coinsEarned;
    const whole = Math.floor(runCoinProgress + 1e-9);
    if (whole > 0) {
      runCoinProgress -= whole;
      save.coins += whole;
      runCoinsEarned += whole;
    }
  }
  if (res.freeBombGranted) {
    save.boosters.bomb += 1;
  }
  if (mode === 'classic' && score > save.bestScore) {
    save.bestScore = score;
  }
  persistSave();

  sfxDrop();

  const centerX = boardX + (c + 1) * cellPx;
  const centerY = boardY + (r + 0.5) * cellPx;

  if (res.clears.totalLines > 0) {
    for (const rr of res.clears.clearedRows) {
      beams.push({ kind: 'row', idx: rr, t: 0, dur: 0.36, color: feverMovesLeft > 0 ? '#FFD147' : '#60EFFF' });
    }
    for (const cc of res.clears.clearedCols) {
      beams.push({ kind: 'col', idx: cc, t: 0, dur: 0.36, color: feverMovesLeft > 0 ? '#FFD147' : '#60EFFF' });
    }
    spawnClearVFX(res.clearedSnapshots, res.clears.chainCells.length > 0 || feverMovesLeft > 0);
    sfxClear(res.clears.totalLines, streak);
    triggerShake(res.clears.totalLines >= 2 || res.clears.chainCells.length > 0 ? 10 : 5, 0.25);

    const label = res.clears.allClear
      ? 'ALL CLEAR!'
      : res.clears.totalLines >= 4 ? 'QUAD BLAST!'
      : res.clears.totalLines === 3 ? 'TRIPLE BLAST!'
      : res.clears.totalLines === 2 ? 'DOUBLE BLAST!'
      : streak >= 2 ? 'COMBO x' + streak + '!'
      : '+' + res.points;
    addPopup(boardX + boardPx / 2, Math.max(boardY + 40, centerY - 12), label, '#FFE47A', 28);

    if (res.clears.chainCells.length > 0) {
      sfxSparkChain();
      addPopup(boardX + boardPx / 2, boardY + boardPx * 0.42, 'SPARK CHAIN +' + res.clears.chainCells.length + '!', '#60EFFF', 26);
    }
    if (res.clears.chainCells.length > 0) maybeShowSparkChainTip();

    if (res.feverTriggered) {
      sfxFever();
      triggerShake(14, 0.42);
      shockwaves.push({
        x: boardX + boardPx / 2,
        y: boardY + boardPx / 2,
        r: 20,
        maxR: boardPx * 0.72,
        t: 0,
        color: '#FFD147',
      });
      addPopup(boardX + boardPx / 2, boardY + boardPx * 0.28, 'FEVER 2X + FREE BOMB!', '#FF6AD5', 26);
    }
  }

  dealNextTrayIfEmpty();
  earlyMoves++;
  dismissFirstCue();
  updateUI();
  checkRunEnd();
  saveActiveRun();
  return true;
}

function onPointerUp() {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (d.valid) {
    commitPiecePlacement(d.slotIdx, d.targetR, d.targetC);
  } else {
    // Invalid drop: tactile feedback only (sound + haptic), no tip pop-ups.
    sfxInvalid();
    dismissFirstCue();
  }
}

let lastTs = 0;

function drawFrame(ts) {
  framesDrawn++;
  const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
  lastTs = ts;

  if (displayScore < score) {
    displayScore = Math.min(score, displayScore + Math.max(12, (score - displayScore) * dt * 12));
    $('hudScoreVal').textContent = Math.round(displayScore).toLocaleString();
  }

  ctx.clearRect(0, 0, W, H);

  for (const m of motes) {
    m.y += m.vy * dt;
    if (m.y < -0.04) { m.y = 1.04; m.x = Math.random(); }
    const pulse = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(ts * 0.0022 + m.phase));
    ctx.save();
    ctx.globalAlpha = pulse;
    ctx.fillStyle = m.hue;
    ctx.shadowColor = m.hue;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(m.x * W, m.y * H, m.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (view !== 'play') {
    requestAnimationFrame(drawFrame);
    return;
  }

  let sx = 0, sy = 0;
  if (shakeTime > 0) {
    shakeTime = Math.max(0, shakeTime - dt);
    const k = shakeTime * 3;
    sx = (Math.random() - 0.5) * shakeAmp * Math.min(1, k);
    sy = (Math.random() - 0.5) * shakeAmp * Math.min(1, k);
  }

  ctx.save();
  ctx.translate(sx, sy);

  const framePad = 10;
  ctx.save();
  roundRectPath(ctx, boardX - framePad, boardY - framePad, boardPx + framePad * 2, boardPx + framePad * 2, 24);
  const frameGrad = ctx.createLinearGradient(boardX, boardY - framePad, boardX, boardY + boardPx + framePad);
  frameGrad.addColorStop(0, feverMovesLeft > 0 ? '#3E1568' : '#241C5C');
  frameGrad.addColorStop(1, '#0F0B2B');
  ctx.fillStyle = frameGrad;
  ctx.shadowColor = feverMovesLeft > 0 ? 'rgba(255, 61, 139, 0.65)' : 'rgba(68, 128, 255, 0.42)';
  ctx.shadowBlur = feverMovesLeft > 0 ? 34 : 24;
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.lineWidth = feverMovesLeft > 0 ? 3 : 2;
  ctx.strokeStyle = feverMovesLeft > 0 ? '#FFD147' : 'rgba(140, 178, 255, 0.42)';
  ctx.stroke();
  ctx.restore();

  roundRectPath(ctx, boardX - 3, boardY - 3, boardPx + 6, boardPx + 6, 17);
  ctx.fillStyle = '#09071C';
  ctx.fill();

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const wx = boardX + c * cellPx + 2.5;
      const wy = boardY + r * cellPx + 2.5;
      const ws = cellPx - 5;
      roundRectPath(ctx, wx, wy, ws, ws, Math.max(5, cellPx * 0.18));
      ctx.fillStyle = (r + c) % 2 === 0 ? '#141136' : '#110E2E';
      ctx.fill();
      ctx.strokeStyle = 'rgba(120, 148, 255, 0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  const clearRowSet = new Set(drag?.preview?.clearedRows || []);
  const clearColSet = new Set(drag?.preview?.clearedCols || []);
  const chainPreviewSet = new Set((drag?.preview?.chainCells || []).map(([r, c]) => r * BOARD_SIZE + c));

  if (clearRowSet.size > 0 || clearColSet.size > 0) {
    ctx.save();
    for (const r of clearRowSet) {
      ctx.fillStyle = 'rgba(96, 239, 255, 0.22)';
      ctx.fillRect(boardX, boardY + r * cellPx, boardPx, cellPx);
    }
    for (const c of clearColSet) {
      ctx.fillStyle = 'rgba(96, 239, 255, 0.22)';
      ctx.fillRect(boardX + c * cellPx, boardY, cellPx, boardPx);
    }
    ctx.restore();
  }

  cellPopAnims = cellPopAnims.filter((a) => { a.t += dt * 5.5; return a.t < 1; });
  const popMap = new Map(cellPopAnims.map((a) => [a.r * BOARD_SIZE + a.c, a.t]));

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const col = board[r][c];
      if (col === -1) continue;
      const key = r * BOARD_SIZE + c;
      const animT = popMap.get(key);
      const scale = animT !== undefined ? 0.72 + 0.28 * Math.sin(animT * Math.PI * 0.65) + 0.08 * Math.sin(animT * Math.PI) : 1;
      const willClear = clearRowSet.has(r) || clearColSet.has(c) || chainPreviewSet.has(key);
      drawJewelBlock(ctx, boardX + c * cellPx, boardY + r * cellPx, cellPx, col, 1, scale, willClear);

      if (chainPreviewSet.has(key)) {
        ctx.save();
        ctx.strokeStyle = '#FFE46B';
        ctx.lineWidth = 2.5;
        roundRectPath(ctx, boardX + c * cellPx + 3, boardY + r * cellPx + 3, cellPx - 6, cellPx - 6, 8);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  if (drag && drag.valid) {
    for (const [dr, dc] of drag.piece.shape.cells) {
      const r = drag.targetR + dr;
      const c = drag.targetC + dc;
      drawJewelBlock(ctx, boardX + c * cellPx, boardY + r * cellPx, cellPx, drag.piece.color, 0.48, 0.96, true);
    }
  }

  beams = beams.filter((b) => { b.t += dt; return b.t < b.dur; });
  for (const b of beams) {
    const p = b.t / b.dur;
    const alpha = Math.sin(p * Math.PI);
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    ctx.fillStyle = b.color;
    ctx.shadowColor = b.color;
    ctx.shadowBlur = 24;
    if (b.kind === 'row') {
      const h = cellPx * (1 - p * 0.5);
      ctx.fillRect(boardX, boardY + (b.idx + 0.5) * cellPx - h / 2, boardPx, h);
    } else {
      const w = cellPx * (1 - p * 0.5);
      ctx.fillRect(boardX + (b.idx + 0.5) * cellPx - w / 2, boardY, w, boardPx);
    }
    ctx.restore();
  }

  shockwaves = shockwaves.filter((s) => { s.t += dt * 2.2; return s.t < 1; });
  for (const s of shockwaves) {
    const rad = s.r + (s.maxR - s.r) * (1 - Math.pow(1 - s.t, 3));
    ctx.save();
    ctx.globalAlpha = (1 - s.t) * 0.9;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 6 * (1 - s.t) + 1;
    ctx.shadowColor = s.color;
    ctx.shadowBlur = 20;
    ctx.beginPath();
    ctx.arc(s.x, s.y, rad, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  chainArcs = chainArcs.filter((a) => { a.t += dt; return a.t < a.dur; });
  for (const a of chainArcs) {
    const p = a.t / a.dur;
    ctx.save();
    ctx.globalAlpha = 1 - p;
    ctx.strokeStyle = a.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(a.x, a.y, cellPx * (0.35 + p * 0.65), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  for (let i = 0; i < 3; i++) {
    const rect = getTraySlotRect(i);
    roundRectPath(ctx, rect.x + 4, rect.y + 4, rect.w - 8, rect.h - 8, 18);
    ctx.fillStyle = 'rgba(18, 14, 48, 0.62)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(140, 175, 255, 0.18)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const piece = tray[i];
    if (!piece || (drag && drag.slotIdx === i)) continue;
    const stuck = (pendingGameOver || runOver) && !listPlacementsSafe(piece.shape);
    const { rows, cols } = getShapeBounds(piece.shape);
    const pCell = getTrayPieceScale(piece.shape);
    const startX = rect.cx - (cols * pCell) / 2;
    const startY = rect.cy - (rows * pCell) / 2;
    for (const [dr, dc] of piece.shape.cells) {
      drawJewelBlock(ctx, startX + dc * pCell, startY + dr * pCell, pCell, piece.color, stuck ? 0.38 : 1, 1, false);
    }
    if (stuck) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 92, 140, 0.85)';
      ctx.lineWidth = 2.5;
      roundRectPath(ctx, rect.x + 4, rect.y + 4, rect.w - 8, rect.h - 8, 18);
      ctx.stroke();
      ctx.restore();
    }
  }

  if (firstCueActive && !drag && !armedBooster && !pendingGameOver && !runOver && view === 'play') {
    drawTrayHighlight(firstPlayableSlot(), ts, '#FFE066');
  }

  if (drag) {
    for (const [dr, dc] of drag.piece.shape.cells) {
      drawJewelBlock(ctx, drag.topLeftX + dc * cellPx, drag.topLeftY + dr * cellPx, cellPx, drag.piece.color, 0.96, 1.06, true);
    }
  }

  particles = particles.filter((p) => { p.t += dt; return p.t < p.dur; });
  for (const p of particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 420 * dt;
    p.rot += p.vrot * dt;
    const alpha = 1 - p.t / p.dur;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 8;
    ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
    ctx.restore();
  }

  popups = popups.filter((p) => { p.t += dt; return p.t < p.dur; });
  for (const p of popups) {
    const k = p.t / p.dur;
    const scale = k < 0.18 ? 0.6 + (k / 0.18) * 0.52 : 1.12 - (k - 0.18) * 0.12;
    const alpha = k < 0.72 ? 1 : 1 - (k - 0.72) / 0.28;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(p.x, p.y - k * 48);
    ctx.scale(scale, scale);
    ctx.font = '700 ' + p.size + 'px Fredoka, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(10, 6, 30, 0.92)';
    ctx.strokeText(p.text, 0, 0);
    ctx.fillStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 14;
    ctx.fillText(p.text, 0, 0);
    ctx.restore();
  }

  ctx.restore();
  requestAnimationFrame(drawFrame);
}

// ============================================================
// ONBOARDING COACH, IDLE / MISTAKE NUDGES & HOW TO PLAY ART
// ============================================================
function firstPlayableSlot() {
  for (let i = 0; i < 3; i++) {
    if (tray[i] && listPlacementsSafe(tray[i].shape)) return i;
  }
  return -1;
}
function listPlacementsSafe(shape) {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (canPlace(board, shape, r, c)) return true;
    }
  }
  return false;
}

function positionFirstCue() {
  if (!coachCue || coachCue.classList.contains('hidden')) return;
  // Float the pill over the bottom edge of the board (absolute overlay, 0px of layout flow).
  const cueH = coachCue.offsetHeight || 36;
  const top = boardY + boardPx - cueH - Math.max(8, cellPx * 0.22);
  coachCue.style.top = Math.round(top) + 'px';
}

function hideFirstCue() {
  if (coachCue) coachCue.classList.add('hidden');
}

function updateFirstCue() {
  if (!coachCue) return;
  const show = firstCueActive && view === 'play' && !runOver && earlyMoves === 0;
  coachCue.classList.toggle('hidden', !show);
  if (show) {
    $('coachCueText').textContent = 'Drag a block onto the grid';
    positionFirstCue();
  }
}

// Hide the one-time cue and persist the flag so it never appears again.
// v1.0.1: one-time explanation the first time the player triggers a Spark Chain.
const SPARK_CHAIN_TIP_KEY = 'sparkPop_seenSparkChainTip';
let sparkChainTipTimer = null;
function hasSeenSparkChainTip() {
  try { return localStorage.getItem(SPARK_CHAIN_TIP_KEY) === '1'; } catch { return false; }
}
function hideSparkChainTip() {
  clearTimeout(sparkChainTipTimer);
  sparkChainTipTimer = null;
  if (sparkChainTip) sparkChainTip.classList.add('hidden');
}
function positionSparkChainTip() {
  if (!sparkChainTip || sparkChainTip.classList.contains('hidden')) return;
  // Float over the bottom edge of the board (same anchor as the first-move cue; absolute, 0px layout flow).
  const tipH = sparkChainTip.offsetHeight || 40;
  const top = boardY + boardPx - tipH - Math.max(8, cellPx * 0.22);
  sparkChainTip.style.top = Math.round(top) + 'px';
}
function maybeShowSparkChainTip() {
  if (!sparkChainTip || hasSeenSparkChainTip() || view !== 'play') return;
  try { localStorage.setItem(SPARK_CHAIN_TIP_KEY, '1'); } catch {}
  sparkChainTip.classList.remove('hidden');
  positionSparkChainTip();
  clearTimeout(sparkChainTipTimer);
  sparkChainTipTimer = setTimeout(hideSparkChainTip, 4200);
}

function dismissFirstCue() {
  if (!firstCueActive) return;
  firstCueActive = false;
  hideFirstCue();
  markFirstCueSeen();
}

function drawTrayHighlight(slotIdx, ts, color) {
  if (slotIdx < 0 || !tray[slotIdx] || (drag && drag.slotIdx === slotIdx)) return;
  const rect = getTraySlotRect(slotIdx);
  const pulse = 0.5 + 0.5 * Math.sin(ts * 0.006);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3 + pulse * 2;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14 + pulse * 16;
  ctx.globalAlpha = 0.65 + pulse * 0.35;
  roundRectPath(ctx, rect.x + 4, rect.y + 4, rect.w - 8, rect.h - 8, 18);
  ctx.stroke();
  ctx.restore();
}

function drawHelpArt() {
  document.querySelectorAll('.help-art').forEach((cv) => {
    const c = cv.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    if (!cv.dataset.w) { cv.dataset.w = cv.getAttribute('width'); cv.dataset.h = cv.getAttribute('height'); }
    const w = Number(cv.dataset.w), h = Number(cv.dataset.h);
    cv.width = w * dpr; cv.height = h * dpr;
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    roundRectPath(c, 1, 1, w - 2, h - 2, 14);
    c.fillStyle = '#0C0926';
    c.fill();
    c.strokeStyle = 'rgba(140, 178, 255, 0.35)';
    c.lineWidth = 1.5;
    c.stroke();
    const art = cv.getAttribute('data-art');
    const cell = 20;
    const grid = (gx, gy, n, m) => {
      for (let r = 0; r < m; r++) for (let q = 0; q < n; q++) {
        roundRectPath(c, gx + q * cell + 1.5, gy + r * cell + 1.5, cell - 3, cell - 3, 4);
        c.fillStyle = '#171340';
        c.fill();
      }
    };
    if (art === 'drag') {
      // mini tray piece -> arrow -> board
      drawJewelBlock(c, 8, 40, 22, 4);
      drawJewelBlock(c, 30, 40, 22, 4);
      drawJewelBlock(c, 30, 62, 22, 4);
      c.strokeStyle = '#FFE066'; c.lineWidth = 3; c.lineCap = 'round';
      c.beginPath(); c.moveTo(58, 60); c.lineTo(80, 60); c.lineTo(74, 54); c.moveTo(80, 60); c.lineTo(74, 66); c.stroke();
      grid(88, 18, 4, 4);
      drawJewelBlock(c, 88 + cell, 18 + cell, cell, 4, 0.55);
      drawJewelBlock(c, 88 + 2 * cell, 18 + cell, cell, 4, 0.55);
      drawJewelBlock(c, 88 + 2 * cell, 18 + 2 * cell, cell, 4, 0.55);
      drawJewelBlock(c, 88, 18 + 3 * cell, cell, 2);
      drawJewelBlock(c, 88 + 3 * cell, 18, cell, 1);
    } else if (art === 'chain') {
      grid(8, 18, 8, 4);
      const row = [0, 0, 0, 0, 0, 3, 1, 2];
      row.forEach((col, i) => drawJewelBlock(c, 8 + i * cell, 18 + 2 * cell, cell, col, 1, 1, true));
      drawJewelBlock(c, 8 + 1 * cell, 18 + 1 * cell, cell, 0, 1, 1, true);
      drawJewelBlock(c, 8 + 1 * cell, 18, cell, 0, 1, 1, true);
      drawJewelBlock(c, 8 + 3 * cell, 18 + 3 * cell, cell, 0, 1, 1, true);
      drawJewelBlock(c, 8 + 6 * cell, 18 + 1 * cell, cell, 1);
      c.strokeStyle = '#60EFFF'; c.lineWidth = 2.5;
      roundRectPath(c, 8, 18 + 2 * cell, 8 * cell, cell, 6);
      c.stroke();
    } else {
      // fever meter + bomb
      roundRectPath(c, 12, 22, w - 24, 16, 8);
      c.fillStyle = '#1A1446'; c.fill();
      const g = c.createLinearGradient(12, 0, w - 12, 0);
      g.addColorStop(0, '#38E8FF'); g.addColorStop(0.5, '#A855F7'); g.addColorStop(1, '#FFB300');
      roundRectPath(c, 12, 22, w - 24, 16, 8);
      c.fillStyle = g; c.fill();
      c.fillStyle = '#FFF3C4'; c.font = '700 12px Fredoka, sans-serif'; c.textAlign = 'center';
      c.fillText('FEVER 2X', w / 2, 34);
      drawJewelBlock(c, 30, 58, 30, 5);
      drawJewelBlock(c, 62, 58, 30, 0);
      drawJewelBlock(c, 94, 58, 30, 2);
      // bomb glyph
      c.save();
      c.shadowColor = '#FF4D94'; c.shadowBlur = 14;
      c.fillStyle = '#2A1B55';
      c.beginPath(); c.arc(142, 80, 17, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#FFD147'; c.lineWidth = 2.5; c.stroke();
      c.restore();
      c.strokeStyle = '#FFD147'; c.lineWidth = 3; c.lineCap = 'round';
      c.beginPath(); c.moveTo(150, 66); c.quadraticCurveTo(156, 56, 164, 58); c.stroke();
    }
  });
}

function openModal(id) {
  sfxClick();
  if (id === 'shopModal') renderShopItems();
  if (id === 'helpModal') drawHelpArt();
  drag = null;
  $(id).classList.remove('hidden');
  $(id).inert = false;
  updateUI();
}
function closeModal(id) {
  sfxClick();
  $(id).classList.add('hidden');
  // Never leave a terminal state without visible UI
  if (view === 'play' && runOver && gameOverModal.classList.contains('hidden')) {
    gameOverModal.classList.remove('hidden');
  }
}

// Booster rewarded-ad offer: shown when the player has no free booster and too few coins.
let boosterAdKey = null;
const declinedBoosterAds = new Set(); // per-run decline memory (§15), cleared on every new run
const BOOSTER_BTN_IDS = { bomb: 'boosterBombBtn', shuffle: 'boosterShuffleBtn', zap: 'boosterZapBtn' };
const BOOSTER_BADGE_IDS = { bomb: 'bombCountBadge', shuffle: 'shuffleCountBadge', zap: 'zapCountBadge' };
function markBoosterAdDeclined() {
  if (boosterAdKey) declinedBoosterAds.add(boosterAdKey);
  boosterAdKey = null;
}
function wiggleBoosterBadge(key) {
  const badge = $(BOOSTER_BADGE_IDS[key]);
  const btn = $(BOOSTER_BTN_IDS[key]);
  [badge, btn].forEach((el) => {
    if (!el) return;
    el.classList.remove('decline-wiggle');
    void el.offsetWidth;
    el.classList.add('decline-wiggle');
    setTimeout(() => el.classList.remove('decline-wiggle'), 450);
  });
  hapticSelect();
}
const BOOSTER_NAMES = { bomb: 'PRISM BOMB', shuffle: 'TRAY SHUFFLE', zap: 'COLOR ZAP' };
function openBoosterAdOffer(key) {
  boosterAdKey = key;
  const ico = $('boosterAdIco');
  ico.setAttribute('data-icon', key);
  if (ICONS[key]) ico.innerHTML = ICONS[key];
  $('boosterAdTitle').textContent = BOOSTER_NAMES[key];
  $('boosterAdText').textContent = `Costs ${BOOSTER_COSTS[key]} coins (you have ${save.coins}). Watch a short ad to use it free!`;
  openModal('boosterAdModal');
}
async function watchBoosterAd() {
  const key = boosterAdKey;
  if (!key) return;
  sfxClick();
  const res = await showRewardedAd();
  if (!res.rewarded) {
    showToast('Ad not ready yet — try again soon');
    return;
  }
  closeModal('boosterAdModal');
  save.boosters[key] = (save.boosters[key] || 0) + 1;
  persistSave();
  sfxCoin();
  boosterAdKey = null;
  tryActivateBooster(key);
}

function bindEvents() {
  $('boosterAdWatchBtn').addEventListener('click', watchBoosterAd);
  $('boosterAdShopBtn').addEventListener('click', () => { markBoosterAdDeclined(); closeModal('boosterAdModal'); openModal('shopModal'); });
  $('boosterAdCloseBtn').addEventListener('click', () => { markBoosterAdDeclined(); closeModal('boosterAdModal'); });
  $('playClassicBtn').addEventListener('click', () => continueOrStart('classic'));
  $('playDailyBtn').addEventListener('click', () => continueOrStart('daily'));
  $('newGameBtn').addEventListener('click', () => startRun('classic'));
  $('homeHelpBtn').addEventListener('click', () => openModal('helpModal'));
  $('hudHelpBtn').addEventListener('click', () => openModal('helpModal'));
  $('hudHomeBtn').addEventListener('click', goHome);
  $('goHomeBtn').addEventListener('click', goHome);
  $('goPlayAgainBtn').addEventListener('click', async () => {
    if (gameOverInputLocked()) return;
    await finishCompletedRunForAds();
    startRun(mode);
  });

  $('homeShopBtn').addEventListener('click', () => openModal('shopModal'));
  $('homeCoinsBtn').addEventListener('click', () => openModal('shopModal'));
  $('hudCoinsBtn').addEventListener('click', () => openModal('shopModal'));
  $('homeSettingsBtn').addEventListener('click', () => openModal('settingsModal'));
  $('hudSettingsBtn').addEventListener('click', () => openModal('settingsModal'));

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close')));
  });

  $('shopRestoreBtn').addEventListener('click', handleRestore);
  $('settingsRestoreBtn').addEventListener('click', handleRestore);
  $('settingsRestartBtn').addEventListener('click', () => {
    closeModal('settingsModal');
    startRun(mode);
  });

  $('toggleSoundBtn').addEventListener('click', () => {
    save.sound = !save.sound;
    setSoundEnabled(save.sound);
    persistSave();
    sfxClick();
    updateUI();
  });
  $('toggleHapticsBtn').addEventListener('click', () => {
    save.haptics = !save.haptics;
    setHapticsEnabled(save.haptics);
    persistSave();
    sfxClick();
    updateUI();
  });

  $('boosterBombBtn').addEventListener('click', () => tryActivateBooster('bomb'));
  $('boosterShuffleBtn').addEventListener('click', () => tryActivateBooster('shuffle'));
  $('boosterZapBtn').addEventListener('click', () => tryActivateBooster('zap'));
  $('cancelBoosterBtn').addEventListener('click', () => {
    armedBooster = null;
    updateUI();
  });

  $('doubleCoinsAdBtn')?.addEventListener('click', async () => {
    if (gameOverInputLocked()) return;
    sfxClick();
    const res = await showRewardedAd();
    if (res.rewarded) {
      save.coins += runCoinsEarned;
      persistSave();
      sfxCoin();
      $('goCoinsEarned').textContent = '+' + (runCoinsEarned * 2) + ' Coins Earned (2X!)';
      $('doubleCoinsAdBtn').classList.add('hidden');
      updateUI();
      showToast('+' + runCoinsEarned + ' Bonus Coins!');
    } else {
      showToast('Ad not ready yet');
    }
  });

  $('reviveAdBtn').addEventListener('click', async () => {
    if (gameOverInputLocked()) return;
    sfxClick();
    const res = await showRewardedAd();
    if (res.rewarded) performRevive();
    else showToast('Ad not ready yet — try again or use Coins');
  });

  $('reviveCoinBtn').addEventListener('click', () => {
    if (gameOverInputLocked()) return;
    if (save.coins < BOOSTER_COSTS.revive) {
      openModal('shopModal');
      return;
    }
    save.coins -= BOOSTER_COSTS.revive;
    persistSave();
    performRevive();
  });

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('resize', () => { updateLayout(); positionFirstCue(); });
  const saveOnLeave = () => { saveActiveRun(); persistSave(); };
  window.addEventListener('pagehide', saveOnLeave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveOnLeave();
    drag = null;
  });
  window.addEventListener('blur', () => { drag = null; });
}

window.__SPARK_QA__ = {
  getDeclinedBoosters: () => [...declinedBoosterAds],
  isGameOverLocked: () => gameOverInputLocked(),
  getGameOverOpenedAgo: () => performance.now() - gameOverOpenedAt,
  getState: () => ({ view, mode, runOver, pendingGameOver, firstCueActive, score, streak, feverGauge, feverMovesLeft, coins: save.coins, boosters: save.boosters, removeAds: save.removeAds, starterPackOwned: save.starterPackOwned, trayCount: tray.filter(Boolean).length }),
  getDragState: () => (drag ? { slotIdx: drag.slotIdx, px: drag.pointerX, py: drag.pointerY, tlx: drag.topLeftX, tly: drag.topLeftY, valid: drag.valid, isTouch: drag.isTouch } : null),
  getFrameStats: () => ({ loops: rafLoopsStarted, frames: framesDrawn }),
  getFullState: () => ({ board: board.map((r) => r.slice()), tray: tray.map((p) => (p ? { uid: p.uid, shape: { id: p.shape.id, cells: p.shape.cells }, color: p.color } : null)), runOver, revivedThisRun }),
  qaSetWallet: (coins, boosters) => { save.coins = coins; save.boosters = { ...save.boosters, ...boosters }; persistSave(); updateUI(); },
  getBoardMetrics: () => ({ boardX, boardY, boardPx, cellPx, trayY, trayH }),
  getTraySlotCenter: (i) => getTraySlotRect(i),
  stageShowcaseBoard: () => {
    startRun('classic');
    const demo = [
      [3, 3, -1, 4, 4, -1, 1, 1],
      [3, -1, -1, 4, 0, 0, 1, -1],
      [-1, 2, 2, -1, 0, 5, 5, -1],
      [0, 0, 2, 2, -1, 5, 3, 3],
      [-1, 1, 1, -1, 4, 4, 3, -1],
      [2, 2, -1, 0, 0, 0, -1, 5],
      [-1, -1, 3, 3, 1, 1, -1, 5],
      [4, 4, 3, -1, -1, 2, 2, -1],
    ];
    board = demo.map((r) => r.slice());
    score = 4820;
    displayScore = 4820;
    save.bestScore = Math.max(save.bestScore, 6450);
    streak = 3;
    feverGauge = 78;
    feverMovesLeft = 0;
    updateUI();
  },
  stageDailyShowcase: () => {
    startRun('daily');
    const demo = [
      [4, 4, -1, 2, 2, 2, -1, 0],
      [4, -1, -1, 2, -1, 5, 5, 0],
      [-1, 1, 1, -1, -1, 5, -1, -1],
      [3, 3, 1, 1, -1, -1, 4, 4],
      [3, -1, -1, 0, 0, -1, 4, -1],
      [-1, 2, 2, 0, -1, 1, -1, 5],
      [5, 2, -1, -1, 3, 3, 3, 5],
      [5, -1, -1, 4, 4, -1, 1, 1],
    ];
    board = demo.map((r) => r.slice());
    score = 5240;
    displayScore = 5240;
    streak = 2;
    feverGauge = 45;
    updateUI();
  },
  stageSparkChainShowcase: () => {
    window.__SPARK_QA__.stageShowcaseBoard();
    feverGauge = 64;
    feverMovesLeft = 0;
    streak = 3;
    // clear a row of same-color jewels mid-chain for the screenshot
    beams.push({ kind: 'row', idx: 5, t: 0.12, dur: 0.36, color: '#60EFFF' });
    beams.push({ kind: 'col', idx: 2, t: 0.12, dur: 0.36, color: '#FF6AD5' });
    shockwaves.push({ x: boardX + 2.5 * cellPx, y: boardY + 5.5 * cellPx, r: 20, maxR: boardPx * 0.42, t: 0.3, color: '#60EFFF' });
    spawnClearVFX([
      { r: 5, c: 0, color: 1, kind: 'line' },
      { r: 5, c: 1, color: 1, kind: 'line' },
      { r: 5, c: 2, color: 1, kind: 'chain' },
      { r: 5, c: 3, color: 1, kind: 'chain' },
      { r: 4, c: 2, color: 1, kind: 'chain' },
      { r: 6, c: 2, color: 1, kind: 'chain' },
    ], true);
    addPopup(boardX + boardPx * 0.5, boardY + boardPx * 0.62, 'SPARK CHAIN x4!', '#60EFFF', 30);
    addPopup(boardX + boardPx * 0.5, boardY + boardPx * 0.74, '+480 CHAIN BONUS', '#FFE066', 22);
    updateUI();
  },
  stageFeverComboShowcase: () => {
    window.__SPARK_QA__.stageShowcaseBoard();
    feverGauge = 100;
    feverMovesLeft = 5;
    streak = 4;
    score = 7340;
    displayScore = 7340;
    beams.push({ kind: 'row', idx: 3, t: 0.14, dur: 0.36, color: '#FFD147' });
    beams.push({ kind: 'col', idx: 4, t: 0.14, dur: 0.36, color: '#60EFFF' });
    shockwaves.push({ x: boardX + 4.5 * cellPx, y: boardY + 3.5 * cellPx, r: 24, maxR: boardPx * 0.52, t: 0.35, color: '#FF4D94' });
    spawnClearVFX([
      { r: 3, c: 2, color: 2, kind: 'line' },
      { r: 3, c: 3, color: 2, kind: 'line' },
      { r: 3, c: 4, color: 0, kind: 'chain' },
      { r: 3, c: 5, color: 5, kind: 'line' },
      { r: 2, c: 4, color: 0, kind: 'chain' },
    ], true);
    addPopup(boardX + boardPx / 2, boardY + boardPx * 0.36, 'SPARK CHAIN x5!', '#60EFFF', 28);
    addPopup(boardX + boardPx / 2, boardY + boardPx * 0.52, 'FEVER 2X ACTIVE!', '#FFE066', 26);
    updateUI();
  },
  triggerGameOverForQA: () => {
    score = 3940;
    displayScore = 3940;
    triggerGameOver();
  },
  placeFirstValidMove: () => {
    for (let i = 0; i < 3; i++) {
      const p = tray[i];
      if (!p) continue;
      for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
          if (canPlace(board, p.shape, r, c)) {
            return commitPiecePlacement(i, r, c);
          }
        }
      }
    }
    return false;
  },
};

async function init() {
  hydrateIcons();
  setSoundEnabled(save.sound);
  setHapticsEnabled(save.haptics);
  setRemoveAdsOwned(save.removeAds);
  setStarterPackOwned(save.starterPackOwned);
  bindEvents();
  updateLayout();
  renderHomeLogo();
  updateUI();

  initAds();
  subscribeTransactionUpdates((productId) => {
    if (productId === 'com.riverdevelopment.sparkpop.remove_ads') {
      save.removeAds = true;
      setRemoveAdsOwned(true);
      persistSave();
      updateUI();
    } else if (productId === 'com.riverdevelopment.sparkpop.starter_pack') {
      save.starterPackOwned = true;
      setStarterPackOwned(true);
      persistSave();
      updateUI();
    }
  });
  storeProducts = await loadStoreProducts();
  const owned = await fetchOwnedEntitlements();
  if (owned.includes('com.riverdevelopment.sparkpop.remove_ads')) {
    save.removeAds = true;
    setRemoveAdsOwned(true);
  }
  if (owned.includes('com.riverdevelopment.sparkpop.starter_pack')) {
    save.starterPackOwned = true;
    setStarterPackOwned(true);
  }
  persistSave();
  updateUI();
  rafLoopsStarted++;
  requestAnimationFrame(drawFrame);
}

init();
