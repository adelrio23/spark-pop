// Spark Pop — Core 8x8 Block Puzzle Engine, Spark Chain, Fever Prism Bomb & Provably Fair Spawner

export const BOARD_SIZE = 8;

export const COLORS = [
  { id: 0, name: 'Ruby',     hex: '#FF3366', light: '#FF85A6', dark: '#A60D38', glow: 'rgba(255,51,102,0.75)',  facet: 'diamond' },
  { id: 1, name: 'Amber',    hex: '#FFB300', light: '#FFE07D', dark: '#B36B00', glow: 'rgba(255,179,0,0.75)',   facet: 'octa' },
  { id: 2, name: 'Emerald',  hex: '#00E08A', light: '#82FFCB', dark: '#008752', glow: 'rgba(0,224,138,0.75)',   facet: 'hex' },
  { id: 3, name: 'Sapphire', hex: '#00BFFF', light: '#8CE5FF', dark: '#006EA3', glow: 'rgba(0,191,255,0.75)',   facet: 'square' },
  { id: 4, name: 'Amethyst', hex: '#A855F7', light: '#DCABFF', dark: '#611CA6', glow: 'rgba(168,85,247,0.75)',  facet: 'star' },
  { id: 5, name: 'Coral',    hex: '#FF6B2B', light: '#FFB08A', dark: '#AD3600', glow: 'rgba(255,107,43,0.75)',  facet: 'tri' },
];

// Curated polyomino shapes with tier weights
export const SHAPES = [
  // Tier 1: small & flexible
  { id: 'dot',    tier: 1, cells: [[0,0]] },
  { id: 'h2',     tier: 1, cells: [[0,0],[0,1]] },
  { id: 'v2',     tier: 1, cells: [[0,0],[1,0]] },
  { id: 'h3',     tier: 1, cells: [[0,0],[0,1],[0,2]] },
  { id: 'v3',     tier: 1, cells: [[0,0],[1,0],[2,0]] },
  { id: 'c3_tl',  tier: 1, cells: [[0,0],[0,1],[1,0]] },
  { id: 'c3_tr',  tier: 1, cells: [[0,0],[0,1],[1,1]] },
  { id: 'c3_bl',  tier: 1, cells: [[0,0],[1,0],[1,1]] },
  { id: 'c3_br',  tier: 1, cells: [[0,1],[1,0],[1,1]] },
  { id: 'sq2',    tier: 1, cells: [[0,0],[0,1],[1,0],[1,1]] },
  // Tier 2: medium tactical
  { id: 'h4',     tier: 2, cells: [[0,0],[0,1],[0,2],[0,3]] },
  { id: 'v4',     tier: 2, cells: [[0,0],[1,0],[2,0],[3,0]] },
  { id: 't_up',   tier: 2, cells: [[0,1],[1,0],[1,1],[1,2]] },
  { id: 't_dn',   tier: 2, cells: [[0,0],[0,1],[0,2],[1,1]] },
  { id: 'l4_a',   tier: 2, cells: [[0,0],[1,0],[2,0],[2,1]] },
  { id: 'l4_b',   tier: 2, cells: [[0,1],[1,1],[2,1],[2,0]] },
  { id: 's4',     tier: 2, cells: [[0,1],[0,2],[1,0],[1,1]] },
  { id: 'z4',     tier: 2, cells: [[0,0],[0,1],[1,1],[1,2]] },
  // Tier 3: heavy high-reward
  { id: 'h5',     tier: 3, cells: [[0,0],[0,1],[0,2],[0,3],[0,4]] },
  { id: 'v5',     tier: 3, cells: [[0,0],[1,0],[2,0],[3,0],[4,0]] },
  { id: 'r23',    tier: 3, cells: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2]] },
  { id: 'r32',    tier: 3, cells: [[0,0],[0,1],[1,0],[1,1],[2,0],[2,1]] },
  { id: 'sq3',    tier: 3, cells: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,0],[2,1],[2,2]] },
  { id: 'bigL',   tier: 3, cells: [[0,0],[1,0],[2,0],[2,1],[2,2]] },
];

// Build 3 tightened F2P economy (Alex, Dec 19): boosters 50-80 coins, revive 100 coins.
export const BOOSTER_COSTS = {
  bomb: 80,
  shuffle: 50,
  zap: 60,
  revive: 100,
};

// v1.0.1 (Alex): no coin caps anywhere. To balance uncapped earning, the coin faucet is
// ~20% slower than Build 3: fractional coin progress per clear event. The game banks the
// fraction across moves and pays out whole coins.
export const COIN_RATES = {
  perLine: 0.08,
  sparkChain: 0.08,
  fever: 0.08,
  allClear: 0.8,
};

// End-of-run completion bonus: 2 coins base, +1 per 25,000 points. v1.0.1: uncapped
// (Build 3 capped this at 6 coins).
export function completionCoinBonus(score) {
  return Math.max(2, 2 + Math.floor((Number(score) || 0) / 25000));
}

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getTodayDateStr(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createEmptyBoard() {
  return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(-1));
}

export function cloneBoard(board) {
  return board.map((row) => row.slice());
}

export function getShapeBounds(shape) {
  let maxR = 0, maxC = 0;
  for (const [r, c] of shape.cells) {
    if (r > maxR) maxR = r;
    if (c > maxC) maxC = c;
  }
  return { rows: maxR + 1, cols: maxC + 1 };
}

export function canPlace(board, shape, row, col) {
  for (const [dr, dc] of shape.cells) {
    const r = row + dr;
    const c = col + dc;
    if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) return false;
    if (board[r][c] !== -1) return false;
  }
  return true;
}

export function listPlacements(board, shape) {
  const out = [];
  const { rows, cols } = getShapeBounds(shape);
  for (let r = 0; r <= BOARD_SIZE - rows; r++) {
    for (let c = 0; c <= BOARD_SIZE - cols; c++) {
      if (canPlace(board, shape, r, c)) out.push([r, c]);
    }
  }
  return out;
}

export function hasAnyPlacement(board, shape) {
  const { rows, cols } = getShapeBounds(shape);
  for (let r = 0; r <= BOARD_SIZE - rows; r++) {
    for (let c = 0; c <= BOARD_SIZE - cols; c++) {
      if (canPlace(board, shape, r, c)) return true;
    }
  }
  return false;
}

export function hasAnyMove(board, tray) {
  for (const piece of tray) {
    if (piece && hasAnyPlacement(board, piece.shape)) return true;
  }
  return false;
}

/**
 * Evaluates full rows/columns AND our signature SPARK CHAIN mechanic:
 * If any cleared row or column has >= 4 tiles of the same color, all orthogonally
 * connected board tiles of that same color touching the cleared line also detonate!
 */
export function evaluateClears(board) {
  const clearedRows = [];
  const clearedCols = [];

  for (let r = 0; r < BOARD_SIZE; r++) {
    let full = true;
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (board[r][c] === -1) { full = false; break; }
    }
    if (full) clearedRows.push(r);
  }

  for (let c = 0; c < BOARD_SIZE; c++) {
    let full = true;
    for (let r = 0; r < BOARD_SIZE; r++) {
      if (board[r][c] === -1) { full = false; break; }
    }
    if (full) clearedCols.push(c);
  }

  const lineSet = new Set();
  const chainSeeds = []; // { r, c, color }
  const chainColors = new Set();

  for (const r of clearedRows) {
    const counts = new Array(COLORS.length).fill(0);
    for (let c = 0; c < BOARD_SIZE; c++) {
      lineSet.add(r * BOARD_SIZE + c);
      const col = board[r][c];
      if (col >= 0) counts[col]++;
    }
    for (let color = 0; color < COLORS.length; color++) {
      if (counts[color] >= 4) {
        chainColors.add(color);
        for (let c = 0; c < BOARD_SIZE; c++) {
          if (board[r][c] === color) chainSeeds.push({ r, c, color });
        }
      }
    }
  }

  for (const c of clearedCols) {
    const counts = new Array(COLORS.length).fill(0);
    for (let r = 0; r < BOARD_SIZE; r++) {
      lineSet.add(r * BOARD_SIZE + c);
      const col = board[r][c];
      if (col >= 0) counts[col]++;
    }
    for (let color = 0; color < COLORS.length; color++) {
      if (counts[color] >= 4) {
        chainColors.add(color);
        for (let r = 0; r < BOARD_SIZE; r++) {
          if (board[r][c] === color) chainSeeds.push({ r, c, color });
        }
      }
    }
  }

  // BFS flood-fill for Spark Chain tiles adjacent to qualifying cleared lines
  const chainSet = new Set();
  const queue = [...chainSeeds];
  const visited = new Set(chainSeeds.map((s) => s.r * BOARD_SIZE + s.c));
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  while (queue.length > 0) {
    const cur = queue.shift();
    for (const [dr, dc] of dirs) {
      const nr = cur.r + dr;
      const nc = cur.c + dc;
      if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) continue;
      const key = nr * BOARD_SIZE + nc;
      if (visited.has(key)) continue;
      if (board[nr][nc] === cur.color) {
        visited.add(key);
        if (!lineSet.has(key)) chainSet.add(key);
        queue.push({ r: nr, c: nc, color: cur.color });
      }
    }
  }

  const lineCells = [...lineSet].map((k) => [Math.floor(k / BOARD_SIZE), k % BOARD_SIZE]);
  const chainCells = [...chainSet].map((k) => [Math.floor(k / BOARD_SIZE), k % BOARD_SIZE]);

  // Check All Clear
  let remaining = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const key = r * BOARD_SIZE + c;
      if (board[r][c] !== -1 && !lineSet.has(key) && !chainSet.has(key)) remaining++;
    }
  }
  const allClear = (lineCells.length > 0 || chainCells.length > 0) && remaining === 0;

  return {
    clearedRows,
    clearedCols,
    lineCells,
    chainCells,
    chainColors: [...chainColors],
    totalLines: clearedRows.length + clearedCols.length,
    totalCleared: lineCells.length + chainCells.length,
    allClear,
  };
}

/**
 * Preview clears + Spark Chain for ghost hover before dropping a piece.
 */
export function previewPlacement(board, shape, row, col, colorIdx) {
  if (!canPlace(board, shape, row, col)) return null;
  const next = cloneBoard(board);
  for (const [dr, dc] of shape.cells) {
    next[row + dr][col + dc] = colorIdx;
  }
  return evaluateClears(next);
}

/**
 * Apply placement + clears + streak/fever/coin scoring cleanly.
 */
export function resolveMove(state, piece, row, col) {
  if (!canPlace(state.board, piece.shape, row, col)) {
    return { ok: false };
  }
  const nextBoard = cloneBoard(state.board);
  for (const [dr, dc] of piece.shape.cells) {
    nextBoard[row + dr][col + dc] = piece.color;
  }

  const clears = evaluateClears(nextBoard);
  const clearedSnapshots = [];
  for (const [r, c] of clears.lineCells) {
    clearedSnapshots.push({ r, c, color: nextBoard[r][c], kind: 'line' });
    nextBoard[r][c] = -1;
  }
  for (const [r, c] of clears.chainCells) {
    clearedSnapshots.push({ r, c, color: nextBoard[r][c], kind: 'chain' });
    nextBoard[r][c] = -1;
  }

  const placementPts = piece.shape.cells.length * 10;
  let streak = state.streak || 0;
  let feverGauge = state.feverGauge || 0;
  let feverMovesLeft = state.feverMovesLeft || 0;
  let feverTriggered = false;
  let freeBombGranted = false;

  const wasInFever = feverMovesLeft > 0;
  let clearPts = 0;
  let chainPts = 0;
  let allClearPts = 0;
  let coinsEarned = 0;

  if (clears.totalLines > 0) {
    streak += 1;
    const lineMult = 1 + (clears.totalLines - 1) * 0.65;
    clearPts = Math.round(clears.totalLines * 120 * lineMult);
    if (clears.chainCells.length > 0) {
      chainPts = 200 + clears.chainCells.length * 150;
      coinsEarned += COIN_RATES.sparkChain;
    }
    if (clears.allClear) {
      allClearPts = 1200;
      coinsEarned += COIN_RATES.allClear;
    }
    coinsEarned += clears.totalLines * COIN_RATES.perLine;

    if (!wasInFever) {
      feverGauge = Math.min(100, feverGauge + clears.totalLines * 14 + (clears.chainCells.length > 0 ? 9 : 0) + (streak >= 3 ? 5 : 0));
      if (feverGauge >= 100) {
        feverTriggered = true;
        freeBombGranted = true;
        feverMovesLeft = 6;
        feverGauge = 100;
        coinsEarned += COIN_RATES.fever;
      }
    } else {
      feverMovesLeft = Math.max(0, feverMovesLeft - 1);
      if (feverMovesLeft === 0) feverGauge = 0;
    }
  } else {
    streak = 0;
    if (wasInFever) {
      feverMovesLeft = Math.max(0, feverMovesLeft - 1);
      if (feverMovesLeft === 0) feverGauge = 0;
    } else {
      feverGauge = Math.max(0, feverGauge - 3);
    }
  }

  const streakMult = streak > 1 ? Math.min(4, 1 + (streak - 1) * 0.5) : 1;
  const feverMult = (wasInFever || feverTriggered) ? 2 : 1;
  const totalPoints = placementPts + Math.round((clearPts + chainPts + allClearPts) * streakMult * feverMult);

  return {
    ok: true,
    board: nextBoard,
    clears,
    clearedSnapshots,
    points: totalPoints,
    placementPts,
    clearPts,
    chainPts,
    allClearPts,
    streak,
    streakMult,
    feverGauge,
    feverMovesLeft,
    feverTriggered,
    freeBombGranted,
    feverMult,
    coinsEarned,
  };
}

/**
 * Prism Bomb Booster: detonates a 3x3 shockwave centered on (row, col)
 * PLUS triggers a Spark Chain on adjacent jewels matching the dominant blast color!
 */
export function applyPrismBomb(board, centerR, centerC) {
  const nextBoard = cloneBoard(board);
  const blastSet = new Set();
  const colorCounts = new Array(COLORS.length).fill(0);
  const snapshots = [];

  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const r = centerR + dr;
      const c = centerC + dc;
      if (r < 0 || r >= BOARD_SIZE || c < 0 || c >= BOARD_SIZE) continue;
      blastSet.add(r * BOARD_SIZE + c);
      const col = nextBoard[r][c];
      if (col >= 0) colorCounts[col]++;
    }
  }

  // Find dominant color in blast to spark a Spark Chain!
  let domColor = -1, domMax = 0;
  for (let i = 0; i < colorCounts.length; i++) {
    if (colorCounts[i] > domMax) { domMax = colorCounts[i]; domColor = i; }
  }

  const chainSet = new Set();
  if (domColor >= 0 && domMax >= 2) {
    const queue = [];
    const visited = new Set(blastSet);
    for (const key of blastSet) {
      const r = Math.floor(key / BOARD_SIZE), c = key % BOARD_SIZE;
      if (nextBoard[r][c] === domColor) queue.push([r, c]);
    }
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    while (queue.length > 0) {
      const [r, c] = queue.shift();
      for (const [dr, dc] of dirs) {
        const nr = r + dr, nc = c + dc;
        if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) continue;
        const k = nr * BOARD_SIZE + nc;
        if (visited.has(k)) continue;
        if (nextBoard[nr][nc] === domColor) {
          visited.add(k);
          chainSet.add(k);
          queue.push([nr, nc]);
        }
      }
    }
  }

  for (const key of blastSet) {
    const r = Math.floor(key / BOARD_SIZE), c = key % BOARD_SIZE;
    if (nextBoard[r][c] !== -1) {
      snapshots.push({ r, c, color: nextBoard[r][c], kind: 'bomb' });
      nextBoard[r][c] = -1;
    }
  }
  for (const key of chainSet) {
    const r = Math.floor(key / BOARD_SIZE), c = key % BOARD_SIZE;
    if (nextBoard[r][c] !== -1) {
      snapshots.push({ r, c, color: nextBoard[r][c], kind: 'chain' });
      nextBoard[r][c] = -1;
    }
  }

  const points = 250 + snapshots.length * 80 + chainSet.size * 100;
  const coinsEarned = 0; // boosters are coin sinks, not faucets
  return { board: nextBoard, snapshots, chainCount: chainSet.size, points, coinsEarned };
}

/**
 * Color Zap Booster: clears all tiles of targetColor on the board.
 */
export function applyColorZap(board, targetColor) {
  const nextBoard = cloneBoard(board);
  const snapshots = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (nextBoard[r][c] === targetColor) {
        snapshots.push({ r, c, color: targetColor, kind: 'zap' });
        nextBoard[r][c] = -1;
      }
    }
  }
  const points = snapshots.length * 90;
  const coinsEarned = 0; // boosters are coin sinks, not faucets
  return { board: nextBoard, snapshots, points, coinsEarned };
}

/**
 * Revive Blast: clears center 4x4 (rows 2..5, cols 2..5) so the player can continue cleanly.
 */
export function applyReviveBlast(board) {
  const nextBoard = cloneBoard(board);
  const snapshots = [];
  for (let r = 2; r <= 5; r++) {
    for (let c = 2; c <= 5; c++) {
      if (nextBoard[r][c] !== -1) {
        snapshots.push({ r, c, color: nextBoard[r][c], kind: 'bomb' });
        nextBoard[r][c] = -1;
      }
    }
  }
  return { board: nextBoard, snapshots };
}

function placeAndClearFast(board, shape, row, col, color = 0) {
  const next = cloneBoard(board);
  for (const [dr, dc] of shape.cells) next[row + dr][col + dc] = color;
  // Clear full rows/cols
  const fullRows = [];
  const fullCols = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    let f = true;
    for (let c = 0; c < BOARD_SIZE; c++) if (next[r][c] === -1) { f = false; break; }
    if (f) fullRows.push(r);
  }
  for (let c = 0; c < BOARD_SIZE; c++) {
    let f = true;
    for (let r = 0; r < BOARD_SIZE; r++) if (next[r][c] === -1) { f = false; break; }
    if (f) fullCols.push(c);
  }
  for (const r of fullRows) for (let c = 0; c < BOARD_SIZE; c++) next[r][c] = -1;
  for (const c of fullCols) for (let r = 0; r < BOARD_SIZE; r++) next[r][c] = -1;
  return next;
}

/**
 * Verifies whether a sequence of pieces (in ANY permutation) can all be legally placed
 * on the current board (accounting for intermediate line clears!).
 */
export function canPlaceSequence(board, pieces, maxBranch = 10) {
  if (pieces.length === 0) return true;

  // Try each remaining piece as the next move
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    const rest = pieces.filter((_, idx) => idx !== i);
    const placements = listPlacements(board, piece.shape);
    if (placements.length === 0) continue;
    if (rest.length === 0) return true;

    // Sort placements to prioritize line-clearing moves first for fast proof
    const scored = placements.map(([r, c]) => {
      let lineBonus = 0;
      for (const [dr, dc] of piece.shape.cells) {
        let rFilled = 1, cFilled = 1;
        for (let k = 0; k < BOARD_SIZE; k++) {
          if (board[r + dr][k] !== -1) rFilled++;
          if (board[k][c + dc] !== -1) cFilled++;
        }
        if (rFilled >= BOARD_SIZE) lineBonus += 10;
        if (cFilled >= BOARD_SIZE) lineBonus += 10;
      }
      return { r, c, score: lineBonus };
    });
    scored.sort((a, b) => b.score - a.score);

    const limit = Math.min(scored.length, maxBranch);
    for (let k = 0; k < limit; k++) {
      const nextBoard = placeAndClearFast(board, piece.shape, scored[k].r, scored[k].c, piece.color);
      if (canPlaceSequence(nextBoard, rest, Math.max(4, Math.floor(maxBranch / 2)))) {
        return true;
      }
    }
  }
  return false;
}

function pickWeightedShape(rng, score, density) {
  // Progressive difficulty curve while staying generous on tight boards
  const t1 = density > 0.65 ? 0.72 : (score < 600 ? 0.58 : 0.42);
  const t2 = density > 0.65 ? 0.24 : (score < 600 ? 0.34 : 0.38);
  const roll = rng();
  const tier = roll < t1 ? 1 : (roll < t1 + t2 ? 2 : 3);
  const pool = SHAPES.filter((s) => s.tier === tier);
  return pool[Math.floor(rng() * pool.length)];
}

function pickSmartColor(board, rng) {
  // Slight bias toward colors already present on the board to encourage exciting Spark Chains!
  const counts = new Array(COLORS.length).fill(0);
  let total = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (board[r][c] >= 0) { counts[board[r][c]]++; total++; }
    }
  }
  if (total >= 6 && rng() < 0.45) {
    // Pick one of the top 2 colors on the board
    const ranked = counts.map((cnt, idx) => ({ cnt, idx })).sort((a, b) => b.cnt - a.cnt);
    const pick = rng() < 0.65 ? ranked[0].idx : ranked[1].idx;
    if (counts[pick] > 0) return pick;
  }
  return Math.floor(rng() * COLORS.length);
}

/**
 * Provably Fair Piece Spawner:
 * Guarantees that the dealt 3-piece tray has at least one valid 3-piece placement sequence
 * whenever the board can fit ANY 3-piece tray!
 */
export function dealFairTray(board, rng = Math.random, score = 0) {
  let filled = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) if (board[r][c] !== -1) filled++;
  }
  const density = filled / (BOARD_SIZE * BOARD_SIZE);

  // Attempt up to 36 curated candidates first
  for (let attempt = 0; attempt < 36; attempt++) {
    const tray = [0, 1, 2].map((i) => ({
      uid: `p_${Math.floor(rng() * 1e9)}_${i}`,
      shape: pickWeightedShape(rng, score, density),
      color: pickSmartColor(board, rng),
    }));
    if (canPlaceSequence(board, tray)) {
      return { tray, guaranteed: true };
    }
  }

  // Fallback constructive solver: build a guaranteed solvable sequence step-by-step
  // from shapes that actually fit on the evolving board!
  const chosen = [];
  let simBoard = cloneBoard(board);
  const bySizeAsc = [...SHAPES].sort((a, b) => a.cells.length - b.cells.length);

  for (let slot = 0; slot < 3; slot++) {
    // Shuffle among fitting shapes preferring medium-small so it still feels fun
    const fitting = bySizeAsc.filter((s) => hasAnyPlacement(simBoard, s));
    if (fitting.length === 0) break;
    // Prefer non-trivial shapes if available, else dot
    const nonDot = fitting.filter((s) => s.cells.length >= 2);
    const pool = nonDot.length > 0 ? nonDot.slice(0, Math.min(6, nonDot.length)) : fitting;
    const shape = pool[Math.floor(rng() * pool.length)];
    const color = pickSmartColor(simBoard, rng);
    const placements = listPlacements(simBoard, shape);
    const [pr, pc] = placements[Math.floor(rng() * placements.length)];
    simBoard = placeAndClearFast(simBoard, shape, pr, pc, color);
    chosen.push({
      uid: `p_${Math.floor(rng() * 1e9)}_${slot}`,
      shape,
      color,
    });
  }

  // Fill any remaining slots (only happens if board literally has <3 empty cells and no clears)
  while (chosen.length < 3) {
    chosen.push({
      uid: `p_${Math.floor(rng() * 1e9)}_${chosen.length}`,
      shape: SHAPES[0],
      color: pickSmartColor(board, rng),
    });
  }

  return { tray: chosen, guaranteed: canPlaceSequence(board, chosen) };
}

/**
 * Deterministic Date-Seeded Daily Challenge Generator.
 * Produces an engaging jewel cluster board + target score & 3-star thresholds.
 */
export function createDailyChallenge(dateStr = getTodayDateStr()) {
  const seed = hashString('sparkpop-daily-v1:' + dateStr);
  const rng = mulberry32(seed);
  const board = createEmptyBoard();

  // Place 3-4 symmetric/artistic jewel clusters (~18-24 tiles) leaving open rows/cols
  const paletteOrder = [0, 1, 2, 3, 4, 5].sort(() => rng() - 0.5);
  const pattern = Math.floor(rng() * 3);

  if (pattern === 0) {
    // Diamond core + corner accents
    const coords = [
      [2,3],[2,4],[3,2],[3,3],[3,4],[3,5],[4,2],[4,3],[4,4],[4,5],[5,3],[5,4],
      [0,0],[0,1],[0,6],[0,7],[7,0],[7,1],[7,6],[7,7]
    ];
    coords.forEach(([r, c], idx) => {
      board[r][c] = paletteOrder[idx < 12 ? (idx % 3) : 3 + (idx % 2)];
    });
  } else if (pattern === 1) {
    // Twin diagonal ribbons (great for Spark Chains!)
    for (let i = 0; i < 6; i++) {
      board[i + 1][i] = paletteOrder[0];
      board[i][i + 2] = paletteOrder[1];
      if (i % 2 === 0) board[7 - i][i] = paletteOrder[2];
    }
    board[3][3] = paletteOrder[0];
    board[4][4] = paletteOrder[1];
  } else {
    // Four jewel vaults
    const vaults = [[1,1],[1,5],[5,1],[5,5]];
    vaults.forEach(([vr, vc], vi) => {
      const col = paletteOrder[vi % 4];
      board[vr][vc] = col;
      board[vr][vc + 1] = col;
      board[vr + 1][vc] = col;
      if (rng() < 0.6) board[vr + 1][vc + 1] = paletteOrder[(vi + 1) % 4];
    });
  }

  return {
    dateStr,
    seed,
    board,
    goalScore: 2200,
    starThresholds: [2200, 3600, 5200],
  };
}
