import assert from 'node:assert/strict';
import {
  BOARD_SIZE,
  SHAPES,
  createEmptyBoard,
  canPlace,
  listPlacements,
  hasAnyMove,
  evaluateClears,
  resolveMove,
  applyPrismBomb,
  applyColorZap,
  applyReviveBlast,
  canPlaceSequence,
  dealFairTray,
  createDailyChallenge,
  completionCoinBonus,
  mulberry32,
} from '../src/engine.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('PASS:', name);
}

test('Row, column, and multi-line clear detection', () => {
  const b = createEmptyBoard();
  for (let c = 0; c < BOARD_SIZE; c++) b[2][c] = c % 6;
  for (let r = 0; r < BOARD_SIZE; r++) b[r][5] = r % 6;
  const res = evaluateClears(b);
  assert.deepEqual(res.clearedRows, [2]);
  assert.deepEqual(res.clearedCols, [5]);
  assert.equal(res.totalLines, 2);
  assert.equal(res.lineCells.length, 15);
  assert.equal(res.chainCells.length, 0);
  assert.equal(res.allClear, true);
});

test('Spark Chain triggers when 4+ tiles in a cleared line share a color', () => {
  const b = createEmptyBoard();
  // Fill row 4 with 5 Ruby (0) tiles and 3 Sapphire (3) tiles
  b[4] = [0, 0, 0, 0, 0, 3, 3, 3];
  // Attach an L-shaped cluster of Ruby (0) tiles above row 4
  b[3][1] = 0;
  b[2][1] = 0;
  b[2][2] = 0;
  // Unrelated Amber (1) tile should NOT clear
  b[0][0] = 1;

  const res = evaluateClears(b);
  assert.deepEqual(res.clearedRows, [4]);
  assert.deepEqual(res.chainColors, [0]);
  assert.equal(res.chainCells.length, 3);
  assert.equal(res.allClear, false);
});

test('Streak multiplier and Fever Mode ignition + free Prism Bomb grant', () => {
  const b = createEmptyBoard();
  for (let c = 0; c < 7; c++) b[0][c] = 2; // 7 Emerald tiles in row 0
  const dot = { shape: SHAPES[0], color: 2 }; // 1x1 Emerald finishes row 0
  // This clear is 1 line + All Clear, no Spark Chain tiles, streak -> 3:
  // v1.0.1 half-speed Fever charge = +14 + 0 + 5 = +19 (was +28 + 0 + 10 = +38).
  const res = resolveMove({ board: b, streak: 2, feverGauge: 80, feverMovesLeft: 0 }, dot, 0, 7);
  assert.equal(res.ok, true);
  assert.equal(res.streak, 3);
  assert.equal(res.clears.totalLines, 1);
  // Under the old speed 80 + 38 ignited Fever; at half speed 80 + 19 = 99 does not.
  assert.equal(res.feverTriggered, false);
  assert.equal(res.feverGauge, 99);

  const ignite = resolveMove({ board: b, streak: 2, feverGauge: 81, feverMovesLeft: 0 }, dot, 0, 7);
  assert.equal(ignite.feverTriggered, true);
  assert.equal(ignite.freeBombGranted, true);
  assert.equal(ignite.feverMovesLeft, 6);
  assert.equal(ignite.feverMult, 2);
  // Build 3 tight economy: Fever pays a small fractional coin bonus, never a big dump
  assert.ok(ignite.coinsEarned > 0 && ignite.coinsEarned <= 2, `Fever coin bonus must be tiny, got ${ignite.coinsEarned}`);
});

test('v1.0.1 Fever charges at half speed (incl. Spark Chain bonus) and decays at half speed', () => {
  // Plain single-line clear, mixed colors (no Spark Chain), streak 1: +14 (was +28)
  const b = createEmptyBoard();
  b[0] = [0, 1, 2, 3, 0, 1, 2, -1];
  const dot = { shape: SHAPES[0], color: 3 };
  let res = resolveMove({ board: b, streak: 0, feverGauge: 0, feverMovesLeft: 0 }, dot, 0, 7);
  assert.equal(res.clears.totalLines, 1);
  assert.equal(res.clears.chainCells.length, 0);
  assert.equal(res.feverGauge, 14);

  // Plain single-line clear with streak reaching 3: +14 + 5 = +19 (was +28 + 10)
  res = resolveMove({ board: b, streak: 2, feverGauge: 10, feverMovesLeft: 0 }, dot, 0, 7);
  assert.equal(res.streak, 3);
  assert.equal(res.feverGauge, 29);

  // Spark Chain clear, streak 1: 5 Ruby in row 4 with a touching Ruby cluster above.
  const c = createEmptyBoard();
  c[4] = [0, 0, 0, 0, 0, 3, 3, -1];
  c[3][1] = 0; c[2][1] = 0; c[2][2] = 0;
  res = resolveMove({ board: c, streak: 0, feverGauge: 0, feverMovesLeft: 0 }, { shape: SHAPES[0], color: 3 }, 4, 7);
  assert.equal(res.clears.totalLines, 1);
  assert.ok(res.clears.chainCells.length > 0);
  assert.equal(res.feverGauge, 14 + 9); // was 28 + 18

  // Non-clear placement decays the gauge by 3 (was 6)
  const empty = createEmptyBoard();
  res = resolveMove({ board: empty, streak: 1, feverGauge: 40, feverMovesLeft: 0 }, { shape: SHAPES[0], color: 1 }, 3, 3);
  assert.equal(res.clears.totalLines, 0);
  assert.equal(res.feverGauge, 37);

  // Free Prism Bomb is still granted when Fever fills
  res = resolveMove({ board: b, streak: 0, feverGauge: 86, feverMovesLeft: 0 }, dot, 0, 7);
  assert.equal(res.feverTriggered, true);
  assert.equal(res.freeBombGranted, true);
});

test('Prism Bomb 3x3 detonation + Spark Chain + Color Zap + Revive Blast', () => {
  const b = createEmptyBoard();
  b[3][3] = 1; b[3][4] = 1; b[4][3] = 1;
  b[3][5] = 1; // Adjacent to 3x3 blast centered at (3,3) -> should Spark Chain!
  b[0][0] = 4; b[7][7] = 4;

  const bombRes = applyPrismBomb(b, 3, 3);
  assert.equal(bombRes.board[3][3], -1);
  assert.equal(bombRes.board[3][5], -1); // chained!
  assert.equal(bombRes.chainCount, 1);

  const zapRes = applyColorZap(bombRes.board, 4);
  assert.equal(zapRes.snapshots.length, 2);
  assert.equal(zapRes.board[0][0], -1);
  assert.equal(zapRes.board[7][7], -1);

  const full = Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(0));
  const rev = applyReviveBlast(full);
  assert.equal(rev.snapshots.length, 16);
  assert.equal(rev.board[3][3], -1);
  assert.equal(rev.board[0][0], 0);
});

test('Daily Challenge determinism across identical and distinct dates', () => {
  const d1 = createDailyChallenge('2026-12-18');
  const d1Again = createDailyChallenge('2026-12-18');
  const d2 = createDailyChallenge('2026-12-19');
  assert.deepEqual(d1.board, d1Again.board);
  assert.equal(d1.seed, d1Again.seed);
  assert.notEqual(d1.seed, d2.seed);
  assert.notDeepEqual(d1.board, d2.board);
});

test('Provably Fair Spawner across 120 dense & random boards', () => {
  const rng = mulberry32(20261218);
  let checked = 0;
  for (let i = 0; i < 120; i++) {
    const b = createEmptyBoard();
    const fillRate = 0.25 + rng() * 0.55; // up to 80% dense!
    let empties = 0;
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (rng() < fillRate) b[r][c] = Math.floor(rng() * 6);
        else empties++;
      }
    }
    // Ensure no pre-completed lines
    for (let r = 0; r < BOARD_SIZE; r++) {
      if (b[r].every((v) => v !== -1)) { b[r][0] = -1; empties++; }
    }
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (b.every((row) => row[c] !== -1)) { b[0][c] = -1; empties++; }
    }
    if (empties < 3) continue;

    const { tray, guaranteed } = dealFairTray(b, rng, 1500);
    assert.equal(tray.length, 3);
    assert.equal(guaranteed, true, `Spawner failed guarantee on board #${i} (empties=${empties})`);
    assert.equal(canPlaceSequence(b, tray), true);
    checked++;
  }
  assert.ok(checked >= 100);
});

test('100-game headless pacing simulation', () => {
  const rng = mulberry32(998877);
  let totalScore = 0;
  let totalMoves = 0;
  let totalLines = 0;
  let totalChains = 0;
  let totalFevers = 0;
  let totalCoins = 0;
  let totalCoinsWithBonus = 0;

  for (let g = 0; g < 100; g++) {
    let state = { board: createEmptyBoard(), streak: 0, feverGauge: 0, feverMovesLeft: 0 };
    let score = 0;
    let moves = 0;
    let gameCoins = 0;
    let tray = dealFairTray(state.board, rng, 0).tray;

    while (moves < 180 && hasAnyMove(state.board, tray)) {
      // Greedy heuristic bot: pick placement that maximizes immediate points
      let best = null;
      for (let i = 0; i < 3; i++) {
        const piece = tray[i];
        if (!piece) continue;
        const spots = listPlacements(state.board, piece.shape);
        for (const [r, c] of spots) {
          const res = resolveMove(state, piece, r, c);
          if (!best || res.points > best.res.points) {
            best = { i, res };
          }
        }
      }
      if (!best) break;
      state = {
        board: best.res.board,
        streak: best.res.streak,
        feverGauge: best.res.feverGauge,
        feverMovesLeft: best.res.feverMovesLeft,
      };
      score += best.res.points;
      totalLines += best.res.clears.totalLines;
      if (best.res.clears.chainCells.length > 0) totalChains++;
      if (best.res.feverTriggered) totalFevers++;
      totalCoins += best.res.coinsEarned;
      gameCoins += best.res.coinsEarned;
      tray[best.i] = null;
      moves++;

      if (tray.every((p) => p === null)) {
        tray = dealFairTray(state.board, rng, score).tray;
      }
    }
    totalScore += score;
    totalMoves += moves;
    const completionBonus = completionCoinBonus(score);
    totalCoinsWithBonus += Math.floor(gameCoins + 1e-9) + completionBonus;
  }

  const avgScore = Math.round(totalScore / 100);
  const avgMoves = (totalMoves / 100).toFixed(1);
  // Per-game earned coins = banked whole coins from play + end-of-run completion bonus (mirrors game.js)
  const avgCoins = +(totalCoinsWithBonus / 100).toFixed(1);
  console.log(`  100-game sim: avgScore=${avgScore}, avgMoves=${avgMoves}, lines=${totalLines}, sparkChains=${totalChains}, fevers=${totalFevers}, avgCoinsPerGame=${avgCoins} (play=${(totalCoins / 100).toFixed(1)})`);
  assert.ok(avgScore >= 800, `Average score too low: ${avgScore}`);
  assert.ok(totalFevers >= 20, `Fever mode should trigger regularly across 100 games: ${totalFevers}`);
  // v1.0.1: slower faucet (~20%) with the 6-coin completion-bonus cap removed.
  assert.ok(avgCoins >= 6 && avgCoins <= 25, `Average coins earned per game must stay modest (~6-25), got ${avgCoins}`);
  assert.ok(totalChains >= 5, `Spark Chains should trigger across 100 games: ${totalChains}`);
});

test('v1.0.1 completion coin bonus is uncapped', () => {
  assert.equal(completionCoinBonus(0), 2);
  assert.equal(completionCoinBonus(24999), 2);
  assert.equal(completionCoinBonus(100000), 6);
  assert.equal(completionCoinBonus(150000), 8); // Build 3 capped this at 6
  assert.equal(completionCoinBonus(1000000), 42);
});

console.log(`\nALL ${passed} ENGINE & SIMULATION TESTS PASSED!`);
