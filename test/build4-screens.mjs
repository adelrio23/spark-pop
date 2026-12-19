// Build 4 App Store screenshots at exact 1320x2868 (6.9" iPhone) and 2064x2752 (13" iPad)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw;
for (const p of ['/workspace/tunnel-game/node_modules/playwright', '/tmp/pw/node_modules/playwright']) { try { pw = require(p); break; } catch {} }
const URL = 'http://127.0.0.1:8769/index.html';
const OUT = '/workspace/color-blast/app-store/screenshots';
mkdirSync(OUT, { recursive: true });
const DEVICES = [
  { name: 'iphone-69', width: 440, height: 956, dpr: 3, safeTop: 59, safeBottom: 34 },
  { name: 'ipad-13', width: 1032, height: 1376, dpr: 2, safeTop: 24, safeBottom: 20 },
];
const browser = await pw.chromium.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const errors = [];
for (const dev of DEVICES) {
  const ctx = await browser.newContext({ viewport: { width: dev.width, height: dev.height }, deviceScaleFactor: dev.dpr, isMobile: true, hasTouch: true });
  await ctx.addInitScript(({ t, b }) => {
    const apply = () => { const r = document.documentElement; if (r) { r.style.setProperty('--safe-top', t + 'px'); r.style.setProperty('--safe-bottom', b + 'px'); } };
    if (document.documentElement) apply(); else document.addEventListener('readystatechange', apply);
    document.addEventListener('DOMContentLoaded', apply);
  }, { t: dev.safeTop, b: dev.safeBottom });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(dev.name + ' ' + e));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(dev.name + ' ' + m.text()); });
  const shot = (n) => page.screenshot({ path: `${OUT}/${dev.name}-${n}.png` });
  // Seed BEFORE any page script runs (pagehide on reload would re-save the old in-memory save)
  await ctx.addInitScript(() => {
    try {
      if (sessionStorage.getItem('shotSeeded')) return;
      localStorage.clear();
      localStorage.setItem('sparkPop_seenFirstMoveCue', '1');
      localStorage.setItem('sparkpop_save_v1', JSON.stringify({ coins: 25, economyV3: true, bestScore: 18420, dailyStreak: 3, tutorialSeen: true, boosters: { bomb: 2, shuffle: 1, zap: 1 } }));
      sessionStorage.setItem('shotSeeded', '1');
    } catch {}
  });
  const fresh = async () => { await page.goto(URL, { waitUntil: 'networkidle' }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(500); };

  // 03 home
  await fresh();
  await page.evaluate(() => { const q = window.__SPARK_QA__; });
  await shot('03-home');

  // 01 spark chain
  await fresh();
  await page.evaluate(() => {
    const q = window.__SPARK_QA__;
    window.__SPARK_QA__.stageSparkChainShowcase();
  });
  await page.waitForTimeout(90);
  await shot('01-spark-chain');

  // 02 fever
  await fresh();
  await page.evaluate(() => { window.__SPARK_QA__.stageFeverComboShowcase(); window.__SPARK_QA__.qaSetWallet(25, { bomb: 3, shuffle: 1, zap: 2 }); });
  await page.waitForTimeout(90);
  await shot('02-fever-mode');

  // 04 daily
  await fresh();
  await page.evaluate(() => { window.__SPARK_QA__.stageDailyShowcase(); window.__SPARK_QA__.qaSetWallet(25, { bomb: 2, shuffle: 1, zap: 1 }); });
  await page.waitForTimeout(700);
  await shot('04-daily-challenge');

  // 05 shop
  await fresh();
  await page.click('#homeShopBtn'); await page.waitForTimeout(700);
  await shot('05-shop-boosters');
  await ctx.close();
}
await browser.close();
console.log('errors:', errors.length ? errors : 'none');
