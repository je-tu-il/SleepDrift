// SleepDrift — Production Hybrid Monetization Engine
// Model: AdMob Banner + Rewarded 24h Custom Mix Pass + SleepDrift Plus Subscription (€3.99/mo | €24.99/yr + 3-day trial)

export const STORAGE_KEY_MONETIZATION = 'sleepdrift_entitlements_v1';

export const PRODUCTS = {
  monthly: {
    id: 'com.jetuil.sleepdrift.plus.monthly',
    priceEur: 3.99,
    period: 'monthly',
    trialDays: 3
  },
  annual: {
    id: 'com.jetuil.sleepdrift.plus.annual',
    priceEur: 24.99,
    period: 'annual',
    trialDays: 3
  }
};

export const AD_UNITS = {
  ios: {
    banner: 'ca-app-pub-3940256099942544/2934735716',
    rewarded: 'ca-app-pub-3940256099942544/1712485313'
  },
  android: {
    banner: 'ca-app-pub-3940256099942544/6300978111',
    rewarded: 'ca-app-pub-3940256099942544/5224354917'
  }
};

export const REWARDED_PASS_HOURS = 24;

export function createDefaultEntitlements() {
  return {
    plan: 'free', // 'free' | 'monthly' | 'annual'
    isPlus: false,
    trialStartedAt: null,
    renewsAt: null,
    rewardedPassUntil: 0,
    receiptId: null,
    updatedAt: null
  };
}

export function loadEntitlements(storage) {
  try {
    const raw = storage?.getItem?.(STORAGE_KEY_MONETIZATION);
    if (!raw) return createDefaultEntitlements();
    const parsed = JSON.parse(raw);
    return {
      ...createDefaultEntitlements(),
      ...parsed
    };
  } catch {
    return createDefaultEntitlements();
  }
}

export function saveEntitlements(state, storage) {
  try {
    storage?.setItem?.(STORAGE_KEY_MONETIZATION, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors cleanly
  }
  return state;
}

export function hasActiveRewardedPass(state, nowMs = Date.now()) {
  return Boolean(state && Number(state.rewardedPassUntil || 0) > nowMs);
}

export function isPlusOrRewarded(state, nowMs = Date.now()) {
  if (!state) return false;
  if (state.isPlus) return true;
  return hasActiveRewardedPass(state, nowMs);
}

export function shouldShowAds(state) {
  return !(state && state.isPlus);
}

export function isChannelUnlocked(channelTier, state, nowMs = Date.now()) {
  if (channelTier === 'free') return true;
  return isPlusOrRewarded(state, nowMs);
}

export function canSaveUnlimitedPresets(state, currentCount, nowMs = Date.now()) {
  if (isPlusOrRewarded(state, nowMs)) return true;
  return currentCount < 1;
}

function getNativeBillingBridge() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins) return null;
  return cap.Plugins.Purchases || cap.Plugins.InAppPurchase || null;
}

function getNativeAdMobBridge() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap || !cap.Plugins) return null;
  return cap.Plugins.AdMob || null;
}

export async function activateSubscription(planKey = 'annual', storage, nowMs = Date.now()) {
  const product = PRODUCTS[planKey] || PRODUCTS.annual;
  const bridge = getNativeBillingBridge();

  if (bridge && typeof bridge.purchaseProduct === 'function') {
    await bridge.purchaseProduct({ productIdentifier: product.id });
  }

  const trialMs = product.trialDays * 86_400_000;
  const nextState = {
    ...loadEntitlements(storage),
    plan: product.period,
    isPlus: true,
    trialStartedAt: new Date(nowMs).toISOString(),
    renewsAt: new Date(nowMs + trialMs).toISOString(),
    receiptId: `sd_${product.period}_${nowMs}`,
    updatedAt: new Date(nowMs).toISOString()
  };

  return saveEntitlements(nextState, storage);
}

export async function grantRewardedPass(storage, nowMs = Date.now()) {
  const admob = getNativeAdMobBridge();
  if (admob && typeof admob.showRewardVideoAd === 'function') {
    await admob.showRewardVideoAd();
  }

  const expiresAt = nowMs + REWARDED_PASS_HOURS * 3_600_000;
  const nextState = {
    ...loadEntitlements(storage),
    rewardedPassUntil: expiresAt,
    updatedAt: new Date(nowMs).toISOString()
  };

  return saveEntitlements(nextState, storage);
}

export async function restorePurchases(storage, nowMs = Date.now()) {
  const bridge = getNativeBillingBridge();
  if (bridge && typeof bridge.restorePurchases === 'function') {
    const res = await bridge.restorePurchases();
    if (res && res.activeEntitlements && res.activeEntitlements.length > 0) {
      const restored = {
        ...loadEntitlements(storage),
        plan: 'annual',
        isPlus: true,
        updatedAt: new Date(nowMs).toISOString()
      };
      return { restored: true, state: saveEntitlements(restored, storage) };
    }
  }

  const current = loadEntitlements(storage);
  if (current.isPlus && current.receiptId) {
    return { restored: true, state: current };
  }
  return { restored: false, state: current };
}
