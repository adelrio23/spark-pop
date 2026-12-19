# Spark Pop — App Store Listing & ASO Kit

**App Name:** Spark Pop
**Bundle ID:** `com.riverdevelopment.sparkpop`
**Developer / Team:** River Development (Team ID: `JNW9Q9HS8T`)
**Primary Category:** Games → Puzzle
**Secondary Category:** Games → Casual
**Price:** Free (with In-App Purchases & AdMob)

---

## App Store Metadata

### Name (30 chars max)
`Spark Pop` (11 chars)

### Subtitle (30 chars max)
`Block Puzzle & Color Chains` (27 chars)

### Promotional Text (170 chars max)
`Drop glossy jewel blocks, ignite 4+ same-color Spark Chains, charge 2X Fever Mode, and detonate 3x3 Prism Bombs! Play Classic Endless & Daily Challenges offline.`

### Keywords (100 chars max, comma-separated, no spaces after commas)
`puzzle,color,jewel,grid,8x8,combo,brain,offline,casual,gem,daily,chain,fever,pop,tile,spark,clear`
*(97 chars)*

### Description
**Spark Pop** is a vibrant, hyper-satisfying 8×8 jewel block puzzle built for explosive chain combos, strategic clears, and instant offline play.

Drag and drop 3D glossy jewel shapes onto the 8×8 board to complete full rows and columns — then push your score into overdrive with two signature twists:

**SPARK CHAIN MULTIPLIERS**
Clear any row or column containing 4 or more jewels of the same color to unleash a **Spark Chain**! Every adjacent jewel of that color touching the cleared line detonates in a cascading electric surge for massive bonus points.

**FEVER MODE & PRISM BOMBS**
Chain consecutive clears to build your **Streak Multiplier** and charge the **Fever Gauge**. Hit 100% to ignite **2X FEVER MODE** and earn a FREE **Prism Bomb** that blasts a 3×3 shockwave + color-chain burst anywhere on the board!

**GAME MODES & FEATURES**
- **Classic Endless:** Chase personal bests with a provably fair piece spawner that never deals impossible hands when the board has room.
- **Daily Challenge:** A fresh date-seeded 8×8 puzzle every day with 3-star milestones, daily streaks, and bonus coin rewards.
- **Tactile Boosters:** Earn Coins as you play and spend them on **Prism Bombs**, **Tray Shuffles**, and **Color Zaps**.
- **Juicy Audio & Haptics:** Tactile 3D jewel blocks, laser sweep beams, crisp WebAudio marimba/synth combos, and native iOS haptic feedback.
- **Play Offline Anywhere:** Zero account required — your scores, streaks, and coins are saved right on your device.

### What's New (Version 1.0.0)
`Welcome to Spark Pop! Master 8x8 jewel block clears, unleash 4+ color Spark Chains, ignite 2X Fever Mode with Prism Bombs, and conquer the Daily Challenge.`

---

## StoreKit 2 In-App Purchases (App Store Connect Setup)

Create all 5 products in **App Store Connect → Monetization → In-App Purchases** matching these exact Product IDs (Apple Guideline 3.1.1):

| Reference Name | Product ID | Type | Price | Grant / Effect |
|---|---|---|---|---|
| Starter Pack | `com.riverdevelopment.sparkpop.starter_pack` | Non-Consumable | **$2.99** | 600 Coins + 3 Prism Bombs + 3 Color Zaps + 3 Tray Shuffles (one-time) |
| Remove Ads | `com.riverdevelopment.sparkpop.remove_ads` | Non-Consumable | **$3.99** | Permanently disables interstitial ads (opt-in rewarded ads stay available) |
| Spark Pouch | `com.riverdevelopment.sparkpop.coins_small` | Consumable | **$0.99** | 250 Coins |
| Prism Chest | `com.riverdevelopment.sparkpop.coins_medium` | Consumable | **$2.99** | 900 Coins + 2 Tray Shuffles |
| Spark Vault | `com.riverdevelopment.sparkpop.coins_large` | Consumable | **$6.99** | 2,500 Coins + 4 Prism Bombs + 4 Color Zaps |

**IAP Review Checklist:**
- [ ] Paid Applications Agreement is **Active** (banking + tax complete)
- [ ] Restore Purchases button verified in both **Prism Shop** and **Settings**
- [ ] Submit all 5 IAPs alongside Version 1.0.0 for initial App Review

---

## App Store Connect Compliance Checklist

### Availability & China Mainland
- In **Pricing and Availability → App Availability**, **uncheck China mainland** (keep the remaining 174 regions) to avoid China's Security Assessment / AIGC filing requirement.

### Age Rating
- Answer **Advertising = Yes** (Google AdMob interstitial & rewarded ads; `maxAdContentRating: 'ParentalGuidance'`).
- No violence, gambling, or user-generated content → **4+ / 9+**.

### Support & Privacy URLs (GitHub Pages Ready)
GitHub repo: `https://github.com/adelrio23/spark-pop` — GitHub Pages is enabled from `main / docs`.
- **Support Email:** `80riveronpc+RiverDevelopment@gmail.com`
- **Support URL:** `https://adelrio23.github.io/spark-pop/support.html`
- **Privacy Policy URL:** `https://adelrio23.github.io/spark-pop/privacy.html`

### App Privacy Nutrition Label (Google AdMob — 6 Disclosures)
1. **Identifiers → Device ID:** Third-Party Advertising + Analytics, **Linked = Yes**, **Tracking = Yes** (required for ATT).
2. **Location → Coarse Location:** Third-Party Advertising + Analytics, Linked = No, Tracking = No.
3. **Usage Data → Product Interaction:** Third-Party Advertising + Analytics, Linked = No, Tracking = No.
4. **Usage Data → Advertising Data:** Third-Party Advertising + Analytics, Linked = No, Tracking = No.
5. **Diagnostics → Crash Data:** App Functionality + Analytics, Linked = No, Tracking = No.
6. **Diagnostics → Performance Data:** App Functionality + Analytics, Linked = No, Tracking = No.

### Screenshots (Build 4 — fresh captures, lead with Spark Chains & Fever Mode)
All captured from the Build 4 web build with Playwright at exact App Store resolutions; wallet shows the current 25-coin starting economy and no tip/coach banners.

**iPhone 6.9" (`1320×2868`)** — `app-store/screenshots/`
1. `iphone-69-01-spark-chain.png` — **Spark Chains:** active 8×8 board of glossy jewel blocks mid "SPARK CHAIN x4!" with +480 chain bonus, Fever gauge charging, clean HUD.
2. `iphone-69-02-fever-mode.png` — **Fever Mode:** 2X Fever active (glowing gold board rim, full Fever gauge), Spark Chain x5, Prism Bomb / Shuffle / Color Zap boosters.
3. `iphone-69-03-home.png` — **Spark Pop home:** logo, "Spark Chains • Fever Prism Bombs" tagline, Best Score, Daily Streak, Classic Play, Daily Challenge.
4. `iphone-69-04-daily-challenge.png` — **Daily Challenge:** date-seeded board with star-milestone progress bar ("All 3 stars earned!").
5. `iphone-69-05-shop-boosters.png` — **Prism Shop:** Starter Pack, Remove Ads, Spark Pouch, Prism Chest, Spark Vault, Restore Purchases (custom icons, zero emojis).

**iPad 13" (`2064×2752`)** — `app-store/screenshots/`
1. `ipad-13-01-spark-chain.png` — Spark Chains on the big iPad board.
2. `ipad-13-02-fever-mode.png` — 2X Fever Mode with Spark Chain.
3. `ipad-13-03-home.png` — Spark Pop home screen.
4. `ipad-13-04-daily-challenge.png` — Daily Challenge with star milestones.
5. `ipad-13-05-shop-boosters.png` — Prism Shop.
