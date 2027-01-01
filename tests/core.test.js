import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SLEEP_LATENCY_MINUTES,
  REM_CYCLE_MINUTES,
  SOUND_CHANNELS,
  BUILT_IN_PRESETS,
  validateMixLevels,
  getActiveChannelCount,
  getMixEnergy,
  computeFadeGain,
  formatTime24,
  formatDuration,
  formatCountdown,
  calculateWakeTimesFromNow,
  calculateBedtimesForWake,
  upsertSleepLog,
  computeSleepStats,
  buildTrendSvgModel,
  I18N,
  t
} from '../core.js';

import {
  createDefaultEntitlements,
  isChannelUnlocked,
  shouldShowAds,
  canSaveUnlimitedPresets,
  activateSubscription,
  grantRewardedPass,
  restorePurchases,
  hasActiveRewardedPass,
  PRODUCTS
} from '../monetization.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  };
}

test('SOUND_CHANNELS and BUILT_IN_PRESETS define 5 independent layers', () => {
  assert.equal(SOUND_CHANNELS.length, 5);
  assert.deepEqual(
    SOUND_CHANNELS.map((c) => c.id),
    ['rain', 'ocean', 'wind', 'fireplace', 'drone']
  );
  assert.ok(BUILT_IN_PRESETS.length >= 5);
});

test('validateMixLevels clamps out-of-range and NaN inputs cleanly', () => {
  const clean = validateMixLevels({ rain: 150, ocean: -20, wind: 'bad', fireplace: 42.6 });
  assert.deepEqual(clean, { rain: 100, ocean: 0, wind: 0, fireplace: 43, drone: 0 });
  assert.equal(getActiveChannelCount(clean), 2);
  assert.ok(getMixEnergy(clean) > 0.28 && getMixEnergy(clean) < 0.29);
});

test('computeFadeGain produces smooth cosine taper from startGain to 0', () => {
  assert.equal(computeFadeGain(0, 1800, 1), 1);
  assert.equal(computeFadeGain(900, 1800, 1), 0.5);
  assert.equal(computeFadeGain(1800, 1800, 1), 0);
  assert.equal(computeFadeGain(2400, 1800, 0.8), 0);
  assert.ok(computeFadeGain(300, 1800, 1) > 0.9);
  assert.ok(computeFadeGain(1500, 1800, 1) < 0.1);
});

test('calculateWakeTimesFromNow accounts for 14-min latency and 90-min REM cycles', () => {
  assert.equal(SLEEP_LATENCY_MINUTES, 14);
  assert.equal(REM_CYCLE_MINUTES, 90);
  const bed = new Date(2026, 0, 15, 22, 30, 0); // 22:30
  const results = calculateWakeTimesFromNow(bed, 14, [4, 5, 6]);

  assert.equal(results.length, 3);
  // 22:30 + 14m = 22:44; + 6h (360m) = 04:44; + 7h30 (450m) = 06:14; + 9h (540m) = 07:44
  assert.equal(results[0].timeLabel, '04:44');
  assert.equal(results[0].durationLabel, '6h');
  assert.equal(results[1].timeLabel, '06:14');
  assert.equal(results[1].quality, 'optimal');
  assert.equal(results[2].timeLabel, '07:44');
  assert.equal(results[2].quality, 'deep');
});

test('calculateBedtimesForWake computes exact bedtimes across midnight', () => {
  const results = calculateBedtimesForWake(7, 0, 14, [6, 5, 4]);
  // 07:00 - (540+14) = 07:00 - 9h14 = 21:46
  // 07:00 - (450+14) = 07:00 - 7h44 = 23:16
  // 07:00 - (360+14) = 07:00 - 6h14 = 00:46
  assert.equal(results[0].timeLabel, '21:46');
  assert.equal(results[1].timeLabel, '23:16');
  assert.equal(results[2].timeLabel, '00:46');
});

test('Time and countdown formatting helpers work accurately', () => {
  assert.equal(formatTime24(7, 5), '07:05');
  assert.equal(formatTime24(-1, 0), '23:00');
  assert.equal(formatDuration(450), '7h30');
  assert.equal(formatDuration(360), '6h');
  assert.equal(formatCountdown(125), '02:05');
  assert.equal(formatCountdown(0), '00:00');
});

test('upsertSleepLog deduplicates by date, sorts, and computes stats & streak', () => {
  let logs = [];
  logs = upsertSleepLog(logs, { date: '2026-05-01', quality: 3, energy: 3, hours: 6.5 });
  logs = upsertSleepLog(logs, { date: '2026-05-02', quality: 4, energy: 5, hours: 7.5 });
  logs = upsertSleepLog(logs, { date: '2026-05-03', quality: 5, energy: 4, hours: 8.0 });
  // Overwrite May 2
  logs = upsertSleepLog(logs, { date: '2026-05-02', quality: 5, energy: 5, hours: 8.0 });

  assert.equal(logs.length, 3);
  const stats = computeSleepStats(logs, 14);
  assert.equal(stats.count, 3);
  assert.equal(stats.streak, 3);
  assert.equal(stats.avgQuality, 4.3);
  assert.equal(stats.avgEnergy, 4.0);
  assert.equal(stats.avgHours, 7.5);
  assert.equal(stats.bestNight.date, '2026-05-02');
});

test('buildTrendSvgModel generates valid SVG paths for 14-day trend chart', () => {
  const series = [
    { date: '2026-05-01', quality: 3, energy: 2, hours: 6.5 },
    { date: '2026-05-02', quality: 4, energy: 4, hours: 7.5 },
    { date: '2026-05-03', quality: 5, energy: 4, hours: 8.0 }
  ];
  const model = buildTrendSvgModel(series, 320, 140, 18);
  assert.equal(model.points.length, 3);
  assert.ok(model.qualityPath.startsWith('M '));
  assert.ok(model.energyPath.startsWith('M '));
  assert.ok(model.qualityArea.endsWith('Z'));
});

test('Monetization hybrid model handles free tier, 24h rewarded pass, Plus subscription & restore', async () => {
  const storage = createMemoryStorage();
  const base = createDefaultEntitlements();
  assert.equal(shouldShowAds(base), true);
  assert.equal(isChannelUnlocked('free', base), true);
  assert.equal(isChannelUnlocked('plus', base), false);
  assert.equal(canSaveUnlimitedPresets(base, 0), true);
  assert.equal(canSaveUnlimitedPresets(base, 1), false);

  const now = 1_700_000_000_000;
  const rewarded = await grantRewardedPass(storage, now);
  assert.equal(hasActiveRewardedPass(rewarded, now + 1000), true);
  assert.equal(isChannelUnlocked('plus', rewarded, now + 1000), true);
  assert.equal(isChannelUnlocked('plus', rewarded, now + 25 * 3_600_000), false);
  // Rewarded pass unlocks pro layers, while full ad removal is part of SleepDrift Plus
  assert.equal(shouldShowAds(rewarded), true);

  const sub = await activateSubscription('annual', storage, now);
  assert.equal(sub.isPlus, true);
  assert.equal(sub.plan, 'annual');
  assert.equal(PRODUCTS.monthly.priceEur, 3.99);
  assert.equal(PRODUCTS.annual.priceEur, 24.99);
  assert.equal(shouldShowAds(sub), false);
  assert.equal(canSaveUnlimitedPresets(sub, 20), true);

  const restored = await restorePurchases(storage, now + 5000);
  assert.equal(restored.restored, true);
  assert.equal(restored.state.isPlus, true);
});

test('I18N has complete parity between FR and EN dictionaries', () => {
  assert.ok(I18N.fr && I18N.en);
  assert.equal(I18N.fr.onboarding.length, 3);
  assert.equal(I18N.en.onboarding.length, 3);
  assert.notEqual(t('fr', 'cyclesTitle'), t('en', 'cyclesTitle'));
  assert.equal(t('en', 'channels.fireplace'), 'Fireplace Crackle');
  assert.equal(t('fr', 'channels.fireplace'), 'Feu de Cheminée');
});
