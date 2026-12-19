import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
let pw;
for (const p of ['/workspace/tunnel-game/node_modules/playwright', '/tmp/pw/node_modules/playwright']) {
  try { pw = require(p); break; } catch {}
}
if (!pw) throw new Error('Playwright not found');

const URL = 'http://127.0.0.1:8769/index.html';
const OUT = '/workspace/color-blast/qa-screenshots';

const browser = await pw.chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const consoleErrors = [];
const pageErrors = [];

function attachListeners(page) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
}

// ============================================================
// 1. iPhone 6.9" (440x956 @ 3x = 1320x2868) — Smoke + Shots
// ============================================================
const iphoneCtx = await browser.newContext({
  viewport: { width: 440, height: 956 },
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
});
const page = await iphoneCtx.newPage();
attachListeners(page);

await page.goto(URL, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(350);

// Verify bundled Fredoka font loaded
const fontLoaded = await page.evaluate(() => {
  return [...document.fonts].some((f) => f.family.includes('Fredoka') && f.status === 'loaded');
});
assert.equal(fontLoaded, true, 'Bundled Fredoka font must load offline');

// Shot 1: iPhone Home
await page.screenshot({ path: `${OUT}/iphone-home.png` });

// Exercise Classic Play + real placement + booster
await page.click('#playClassicBtn');
await page.waitForTimeout(250);
const placed = await page.evaluate(() => window.__SPARK_QA__.placeFirstValidMove());
assert.equal(placed, true, 'Should place first valid piece');
const stAfterMove = await page.evaluate(() => window.__SPARK_QA__.getState());
assert.ok(stAfterMove.score > 0, 'Score should increase after move');

// Shot 2: iPhone Gameplay (rich mid-game showcase)
await page.evaluate(() => window.__SPARK_QA__.stageShowcaseBoard());
await page.waitForTimeout(180);
await page.screenshot({ path: `${OUT}/iphone-gameplay.png` });

// Shot 3: iPhone Combo + Fever Mode Active
await page.evaluate(() => window.__SPARK_QA__.stageFeverComboShowcase());
await page.waitForTimeout(80);
await page.screenshot({ path: `${OUT}/iphone-combo-fever.png` });

// Shot 4: iPhone Daily Challenge
await page.click('#hudHomeBtn');
await page.waitForTimeout(150);
await page.click('#playDailyBtn');
await page.waitForTimeout(250);
await page.screenshot({ path: `${OUT}/iphone-daily.png` });

// Shot 5: iPhone Shop + Full StoreKit 2 IAP Purchase & Restore Smoke Test
await page.click('#hudCoinsBtn');
await page.waitForTimeout(220);
await page.screenshot({ path: `${OUT}/iphone-shop.png` });

// Test Starter Pack purchase -> marks OWNED & grants coins/boosters
const beforeCoins = (await page.evaluate(() => window.__SPARK_QA__.getState())).coins;
await page.click('[data-product-id="com.riverdevelopment.sparkpop.starter_pack"]');
await page.waitForTimeout(150);
const afterStarter = await page.evaluate(() => window.__SPARK_QA__.getState());
assert.equal(afterStarter.starterPackOwned, true, 'Starter Pack must be marked owned');
assert.equal(afterStarter.coins, beforeCoins + 600, 'Starter Pack must grant 600 coins');

// Test Remove Ads purchase -> marks OWNED
await page.click('[data-product-id="com.riverdevelopment.sparkpop.remove_ads"]');
await page.waitForTimeout(150);
const afterNoAds = await page.evaluate(() => window.__SPARK_QA__.getState());
assert.equal(afterNoAds.removeAds, true, 'Remove Ads must be marked owned');

// Test Restore Purchases in Shop
await page.click('#shopRestoreBtn');
await page.waitForTimeout(150);
await page.click('[data-close="shopModal"]');
await page.waitForTimeout(150);

// Test Settings modal + Sound toggle + Restore Purchases
await page.click('#hudSettingsBtn');
await page.waitForTimeout(150);
await page.click('#toggleSoundBtn');
await page.click('#settingsRestoreBtn');
await page.waitForTimeout(150);
await page.click('[data-close="settingsModal"]');

// Test localStorage persistence across reload
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(200);
const afterReload = await page.evaluate(() => window.__SPARK_QA__.getState());
assert.equal(afterReload.removeAds, true, 'removeAds must persist across reload');
assert.equal(afterReload.starterPackOwned, true, 'starterPackOwned must persist across reload');
assert.ok(afterReload.coins >= beforeCoins + 600, 'coins must persist across reload');

// Shot 6: iPhone Game Over Modal
await page.evaluate(() => {
  window.__SPARK_QA__.stageShowcaseBoard();
  window.__SPARK_QA__.triggerGameOverForQA();
});
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/iphone-gameover.png` });

await iphoneCtx.close();

// ============================================================
// 2. iPad 13" (1032x1376 @ 2x = 2064x2752) — Full Shots
// ============================================================
const ipadCtx = await browser.newContext({
  viewport: { width: 1032, height: 1376 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});
const ipad = await ipadCtx.newPage();
attachListeners(ipad);

await ipad.goto(URL, { waitUntil: 'networkidle' });
await ipad.evaluate(() => document.fonts.ready);
await ipad.waitForTimeout(300);

await ipad.screenshot({ path: `${OUT}/ipad-home.png` });

await ipad.evaluate(() => window.__SPARK_QA__.stageShowcaseBoard());
await ipad.waitForTimeout(200);
await ipad.screenshot({ path: `${OUT}/ipad-gameplay.png` });

await ipad.click('#hudHomeBtn');
await ipad.waitForTimeout(150);
await ipad.click('#playDailyBtn');
await ipad.waitForTimeout(250);
await ipad.screenshot({ path: `${OUT}/ipad-daily.png` });

await ipad.click('#hudCoinsBtn');
await ipad.waitForTimeout(200);
await ipad.screenshot({ path: `${OUT}/ipad-shop.png` });

await ipadCtx.close();
await browser.close();

console.log('CONSOLE ERRORS:', consoleErrors.length, consoleErrors);
console.log('PAGE ERRORS:', pageErrors.length, pageErrors);
assert.equal(consoleErrors.length, 0, 'Must have 0 console errors');
assert.equal(pageErrors.length, 0, 'Must have 0 uncaught page errors');
console.log('PLAYWRIGHT SMOKE & SCREENSHOT QA PASSED (0 ERRORS)!');
