// Spark Pop — Native StoreKit 2 IAP Bridge + Clean Web QA Fallback
// Standard studio catalog following /workspace/ios-games-kb/MONETIZATION_AND_IAP.md

export const PRODUCT_CATALOG = [
  {
    id: 'com.riverdevelopment.sparkpop.starter_pack',
    title: 'Starter Pack',
    subtitle: '600 Coins + 3 Prism Bombs + 3 Zaps + 3 Shuffles',
    badge: 'BEST VALUE',
    icon: 'starterPack',
    price: '$2.99',
    type: 'non_consumable',
    grant: { coins: 600, bomb: 3, zap: 3, shuffle: 3, starterPack: true },
  },
  {
    id: 'com.riverdevelopment.sparkpop.remove_ads',
    title: 'Remove Ads',
    subtitle: 'No interstitial ads forever (opt-in rewards stay)',
    badge: 'PERMANENT',
    icon: 'shield',
    price: '$3.99',
    type: 'non_consumable',
    grant: { removeAds: true },
  },
  {
    id: 'com.riverdevelopment.sparkpop.coins_small',
    title: 'Spark Pouch',
    subtitle: '250 Coins for boosters & revives',
    badge: '',
    icon: 'pouch',
    price: '$0.99',
    type: 'consumable',
    grant: { coins: 250 },
  },
  {
    id: 'com.riverdevelopment.sparkpop.coins_medium',
    title: 'Prism Chest',
    subtitle: '900 Coins + 2 Tray Shuffles',
    badge: 'POPULAR',
    icon: 'chest',
    price: '$2.99',
    type: 'consumable',
    grant: { coins: 900, shuffle: 2 },
  },
  {
    id: 'com.riverdevelopment.sparkpop.coins_large',
    title: 'Spark Vault',
    subtitle: '2,500 Coins + 4 Prism Bombs + 4 Color Zaps',
    badge: 'VAULT',
    icon: 'vault',
    price: '$6.99',
    type: 'consumable',
    grant: { coins: 2500, bomb: 4, zap: 4 },
  },
];

const MOCK_ENTITLEMENTS_KEY = 'sparkpop_mock_entitlements_v1';

function getNativeStoreKit() {
  if (typeof window === 'undefined') return null;
  if (!window.Capacitor?.isNativePlatform?.()) return null;
  return window.Capacitor?.Plugins?.StoreKit || null;
}

function readMockEntitlements() {
  try {
    return JSON.parse(localStorage.getItem(MOCK_ENTITLEMENTS_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveMockEntitlement(productId) {
  try {
    const cur = new Set(readMockEntitlements());
    cur.add(productId);
    localStorage.setItem(MOCK_ENTITLEMENTS_KEY, JSON.stringify([...cur]));
  } catch {}
}

export function subscribeTransactionUpdates(onProductVerified) {
  const native = getNativeStoreKit();
  if (!native?.addListener) return;
  try {
    native.addListener('transactionUpdate', (data) => {
      if (data?.productId) onProductVerified(data.productId);
    });
  } catch {}
}

export async function loadStoreProducts() {
  const native = getNativeStoreKit();
  const ids = PRODUCT_CATALOG.map((p) => p.id);
  if (!native) {
    return PRODUCT_CATALOG.map((p) => ({ ...p, displayPrice: p.price }));
  }
  try {
    const res = await native.getProducts({ productIds: ids });
    const byId = new Map((res?.products || []).map((p) => [p.id, p]));
    return PRODUCT_CATALOG.map((item) => {
      const live = byId.get(item.id);
      return {
        ...item,
        displayPrice: live?.displayPrice || item.price,
      };
    });
  } catch {
    return PRODUCT_CATALOG.map((p) => ({ ...p, displayPrice: p.price }));
  }
}

export async function purchaseProduct(productId) {
  const item = PRODUCT_CATALOG.find((p) => p.id === productId);
  if (!item) return { status: 'error', message: 'Unknown product' };

  const native = getNativeStoreKit();
  if (!native) {
    if (item.type === 'non_consumable') saveMockEntitlement(productId);
    return { status: 'purchased', productId, grant: item.grant, mock: true };
  }

  try {
    const res = await native.purchase({ productId });
    if (res?.status === 'purchased') {
      return { status: 'purchased', productId, grant: item.grant };
    }
    return { status: res?.status || 'cancelled', productId };
  } catch (err) {
    return { status: 'error', message: err?.message || 'Purchase failed' };
  }
}

export async function restoreStorePurchases() {
  const native = getNativeStoreKit();
  if (!native) {
    return { ok: true, entitlements: readMockEntitlements(), mock: true };
  }
  try {
    const res = await native.restorePurchases();
    return { ok: true, entitlements: res?.entitlements || [] };
  } catch (err) {
    return { ok: false, entitlements: [], message: err?.message || 'Restore failed' };
  }
}

export async function fetchOwnedEntitlements() {
  const native = getNativeStoreKit();
  if (!native) return readMockEntitlements();
  try {
    const res = await native.getEntitlements();
    return res?.entitlements || [];
  } catch {
    return [];
  }
}
