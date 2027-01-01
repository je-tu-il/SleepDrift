// SleepDrift — Core pure logic, REM cycle engine, soundscape metadata, journal analytics & FR/EN i18n

export const SLEEP_LATENCY_MINUTES = 14;
export const REM_CYCLE_MINUTES = 90;
export const FADE_PRESETS_MIN = [15, 30, 45, 60, 90];

export const SOUND_CHANNELS = [
  { id: 'rain', icon: '🌧️', defaultLevel: 55, tier: 'free', color: '#38BDF8' },
  { id: 'ocean', icon: '🌊', defaultLevel: 35, tier: 'free', color: '#2DD4BF' },
  { id: 'wind', icon: '🌲', defaultLevel: 20, tier: 'free', color: '#818CF8' },
  { id: 'fireplace', icon: '🔥', defaultLevel: 0, tier: 'plus', color: '#FB923C' },
  { id: 'drone', icon: '✨', defaultLevel: 0, tier: 'plus', color: '#A78BFA' }
];

export const BUILT_IN_PRESETS = [
  {
    id: 'midnightRain',
    tier: 'free',
    levels: { rain: 72, ocean: 15, wind: 25, fireplace: 0, drone: 0 }
  },
  {
    id: 'coastalBreeze',
    tier: 'free',
    levels: { rain: 0, ocean: 78, wind: 32, fireplace: 0, drone: 0 }
  },
  {
    id: 'cabinHearth',
    tier: 'plus',
    levels: { rain: 45, ocean: 0, wind: 20, fireplace: 75, drone: 15 }
  },
  {
    id: 'deepSpaceDrift',
    tier: 'plus',
    levels: { rain: 15, ocean: 35, wind: 15, fireplace: 0, drone: 78 }
  },
  {
    id: 'stormShelter',
    tier: 'plus',
    levels: { rain: 82, ocean: 30, wind: 58, fireplace: 50, drone: 25 }
  }
];

export function clamp(value, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, num));
}

export function validateMixLevels(levels = {}) {
  const sanitized = {};
  for (const ch of SOUND_CHANNELS) {
    sanitized[ch.id] = Math.round(clamp(levels[ch.id] ?? 0, 0, 100));
  }
  return sanitized;
}

export function getActiveChannelCount(levels = {}) {
  const clean = validateMixLevels(levels);
  return Object.values(clean).filter((v) => v > 0).length;
}

export function getMixEnergy(levels = {}) {
  const clean = validateMixLevels(levels);
  const vals = Object.values(clean);
  const sum = vals.reduce((a, b) => a + b, 0);
  return clamp(sum / (vals.length * 100), 0, 1);
}

/**
 * Smooth cosine-eased fade-out curve for gentle sleep transition.
 * @param {number} elapsedSec
 * @param {number} totalSec
 * @param {number} startGain
 * @returns {number}
 */
export function computeFadeGain(elapsedSec, totalSec, startGain = 1) {
  const gain0 = clamp(startGain, 0, 1);
  if (totalSec <= 0) return 0;
  const progress = clamp(elapsedSec / totalSec, 0, 1);
  // Smooth S-curve cosine taper (stays gentle at start, softens smoothly to silence)
  const factor = 0.5 * (1 + Math.cos(Math.PI * progress));
  return Number((gain0 * factor).toFixed(4));
}

export function formatTime24(hours, minutes) {
  const h = ((Math.floor(hours) % 24) + 24) % 24;
  const m = ((Math.floor(minutes) % 60) + 60) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDuration(totalMinutes) {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

export function formatCountdown(totalSeconds) {
  const secs = Math.max(0, Math.ceil(totalSeconds));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function cycleQualityForCount(cycles) {
  if (cycles === 5) return 'optimal';
  if (cycles === 6) return 'deep';
  if (cycles === 4) return 'short';
  return 'nap';
}

/**
 * Given a bedtime Date (e.g., now), calculate best wake times at the end of 90-min REM cycles
 * after accounting for sleep onset latency (default 14 min).
 */
export function calculateWakeTimesFromNow(
  bedtimeDate = new Date(),
  latencyMinutes = SLEEP_LATENCY_MINUTES,
  cycleCounts = [4, 5, 6]
) {
  const baseMs = bedtimeDate instanceof Date ? bedtimeDate.getTime() : Date.now();
  const latency = clamp(latencyMinutes, 0, 60);
  return cycleCounts.map((cycles) => {
    const sleepMinutes = cycles * REM_CYCLE_MINUTES;
    const totalMinutes = latency + sleepMinutes;
    const target = new Date(baseMs + totalMinutes * 60_000);
    return {
      cycles,
      sleepMinutes,
      totalMinutes,
      hours: target.getHours(),
      minutes: target.getMinutes(),
      timeLabel: formatTime24(target.getHours(), target.getMinutes()),
      durationLabel: formatDuration(sleepMinutes),
      quality: cycleQualityForCount(cycles)
    };
  });
}

/**
 * Given a target wake time (HH:MM), calculate ideal bedtimes accounting for 90-min REM cycles
 * plus sleep onset latency (default 14 min).
 */
export function calculateBedtimesForWake(
  wakeHours,
  wakeMinutes,
  latencyMinutes = SLEEP_LATENCY_MINUTES,
  cycleCounts = [6, 5, 4]
) {
  const wH = clamp(Math.floor(wakeHours), 0, 23);
  const wM = clamp(Math.floor(wakeMinutes), 0, 59);
  const latency = clamp(latencyMinutes, 0, 60);
  const wakeTotalMin = wH * 60 + wM;

  return cycleCounts.map((cycles) => {
    const sleepMinutes = cycles * REM_CYCLE_MINUTES;
    const totalOffset = sleepMinutes + latency;
    const bedTotalMin = ((wakeTotalMin - totalOffset) % 1440 + 1440) % 1440;
    const hours = Math.floor(bedTotalMin / 60);
    const minutes = bedTotalMin % 60;
    return {
      cycles,
      sleepMinutes,
      totalMinutes: totalOffset,
      hours,
      minutes,
      timeLabel: formatTime24(hours, minutes),
      durationLabel: formatDuration(sleepMinutes),
      quality: cycleQualityForCount(cycles)
    };
  });
}

export function getTodayIso(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function upsertSleepLog(logs = [], entry) {
  if (!entry || typeof entry !== 'object') return [...logs];
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(entry.date || ''))
    ? String(entry.date)
    : getTodayIso();
  const normalized = {
    date,
    quality: Math.round(clamp(entry.quality ?? 3, 1, 5)),
    energy: Math.round(clamp(entry.energy ?? 3, 1, 5)),
    hours: Number(clamp(entry.hours ?? 7.5, 0.5, 16).toFixed(1)),
    note: String(entry.note || '').trim().slice(0, 140),
    presetId: entry.presetId ? String(entry.presetId).slice(0, 40) : ''
  };

  const filtered = (Array.isArray(logs) ? logs : []).filter((l) => l && l.date !== date);
  filtered.push(normalized);
  filtered.sort((a, b) => a.date.localeCompare(b.date));
  return filtered.slice(-90);
}

export function computeSleepStats(logs = [], windowDays = 14) {
  const sorted = [...(Array.isArray(logs) ? logs : [])]
    .filter((l) => l && /^\d{4}-\d{2}-\d{2}$/.test(l.date))
    .sort((a, b) => a.date.localeCompare(b.date));
  const recent = sorted.slice(-windowDays);

  if (recent.length === 0) {
    return {
      count: 0,
      avgQuality: 0,
      avgEnergy: 0,
      avgHours: 0,
      streak: 0,
      bestNight: null,
      series: []
    };
  }

  const sumQ = recent.reduce((acc, l) => acc + Number(l.quality || 0), 0);
  const sumE = recent.reduce((acc, l) => acc + Number(l.energy || 0), 0);
  const sumH = recent.reduce((acc, l) => acc + Number(l.hours || 0), 0);

  // Calculate consecutive logged days ending at the most recent entry
  let streak = 1;
  for (let i = sorted.length - 1; i > 0; i--) {
    const curr = new Date(`${sorted[i].date}T00:00:00Z`).getTime();
    const prev = new Date(`${sorted[i - 1].date}T00:00:00Z`).getTime();
    const diffDays = Math.round((curr - prev) / 86_400_000);
    if (diffDays === 1) streak++;
    else break;
  }

  const bestNight = recent.reduce((best, cur) => {
    const curScore = cur.quality + cur.energy;
    const bestScore = best.quality + best.energy;
    return curScore >= bestScore ? cur : best;
  }, recent[0]);

  return {
    count: recent.length,
    avgQuality: Number((sumQ / recent.length).toFixed(1)),
    avgEnergy: Number((sumE / recent.length).toFixed(1)),
    avgHours: Number((sumH / recent.length).toFixed(1)),
    streak,
    bestNight,
    series: recent
  };
}

/**
 * Build normalized SVG coordinates & polyline paths for the 14-day sleep quality & energy trend chart.
 */
export function buildTrendSvgModel(series = [], width = 320, height = 140, pad = 18) {
  const safe = Array.isArray(series) ? series.slice(-14) : [];
  if (safe.length === 0) {
    return { qualityPath: '', energyPath: '', qualityArea: '', points: [], yGuides: [1, 2, 3, 4, 5] };
  }

  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const stepX = safe.length === 1 ? 0 : innerW / (safe.length - 1);

  const mapY = (val) => {
    const ratio = (clamp(val, 1, 5) - 1) / 4;
    return Number((pad + innerH - ratio * innerH).toFixed(1));
  };

  const points = safe.map((item, idx) => {
    const x = safe.length === 1 ? Number((width / 2).toFixed(1)) : Number((pad + idx * stepX).toFixed(1));
    return {
      date: item.date,
      shortDate: item.date.slice(5),
      x,
      qy: mapY(item.quality),
      ey: mapY(item.energy),
      quality: item.quality,
      energy: item.energy,
      hours: item.hours
    };
  });

  const makePath = (key) =>
    points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p[key]}`).join(' ');

  const qualityPath = makePath('qy');
  const energyPath = makePath('ey');
  const bottomY = Number((height - pad).toFixed(1));
  const qualityArea =
    points.length > 1
      ? `${qualityPath} L ${points[points.length - 1].x} ${bottomY} L ${points[0].x} ${bottomY} Z`
      : '';

  return {
    qualityPath,
    energyPath,
    qualityArea,
    points,
    yGuides: [5, 4, 3, 2, 1].map((v) => ({ value: v, y: mapY(v) }))
  };
}

export const I18N = {
  fr: {
    appName: 'SleepDrift',
    tagline: 'Ambiances sonores & cycles REM',
    tabs: {
      mixer: 'Ambiances',
      cycles: 'Cycles REM',
      journal: 'Journal',
      settings: 'Réglages'
    },
    channels: {
      rain: 'Pluie Nocturne',
      ocean: 'Vagues Océan',
      wind: 'Vent de Forêt',
      fireplace: 'Feu de Cheminée',
      drone: 'Drone Profond'
    },
    channelSub: {
      rain: 'Gouttes fines & bruit rose filtré',
      ocean: 'Houle lente synchronisée',
      wind: 'Brise organique dans les pins',
      fireplace: 'Crépitement chaud du foyer',
      drone: 'Harmoniques graves apaisantes'
    },
    presetsTitle: 'Ambiances prêtes',
    customPresetsTitle: 'Mes mix personnalisés',
    presets: {
      midnightRain: 'Pluie de Minuit',
      coastalBreeze: 'Brise Côtière',
      cabinHearth: 'Chalet au Feu',
      deepSpaceDrift: 'Dérive Astrale',
      stormShelter: 'Refuge d’Orage'
    },
    play: 'Lancer la nuit',
    pause: 'Pause',
    playing: 'Synthèse active',
    paused: 'En pause',
    masterVolume: 'Volume général',
    fadeTimer: 'Fondu progressif',
    fadeOff: 'Continu',
    fadeRemaining: 'Extinction douce dans',
    savePreset: 'Sauvegarder ce mix',
    presetNamePrompt: 'Nom de votre mix nocturne :',
    presetSaved: 'Mix sauvegardé !',
    presetDeleted: 'Mix supprimé',
    noCustomPresets: 'Ajustez vos curseurs puis enregistrez votre mix idéal.',
    plusBadge: 'PLUS',
    freeBadge: 'GRATUIT',
    rewardedPassActive: 'Pass 24h actif',
    unlockLayer: 'Débloquer avec Plus ou Pass 24h',
    adBannerLabel: 'Sponsorisé · Passez à SleepDrift Plus pour une nuit 100% sans pub',
    adBannerCta: 'Enlever les pubs',
    rewardedCta: 'Pass 24h offert',
    cyclesTitle: 'Calculateur de Cycles REM (90 min)',
    cyclesSubtitle: 'Inclut 14 min d’endormissement moyen pour vous réveiller entre deux cycles, sans inertie matinale.',
    modeSleepNow: 'Je dors maintenant',
    modeWakeAt: 'Je me réveille à...',
    wakeTimeLabel: 'Heure de réveil souhaitée',
    latencyLabel: 'Temps d’endormissement',
    minUnit: 'min',
    bestWakeTimes: 'Meilleures heures de réveil',
    bestBedtimes: 'Meilleures heures de coucher',
    cyclesWord: 'cycles',
    qualityOptimal: 'Optimal',
    qualityDeep: 'Récupération max',
    qualityShort: 'Nuit courte',
    setFadeForCycle: 'Lancer fondu 30 min',
    journalTitle: 'Journal Matinal & Tendance 14 Jours',
    logMorning: 'Enregistrer ma nuit',
    sleepQuality: 'Qualité du sommeil',
    morningEnergy: 'Énergie au réveil',
    hoursSlept: 'Durée dormie (h)',
    sleepNote: 'Note rapide (optionnel)',
    sleepNotePlaceholder: 'Ex: Endormi vite avec la pluie...',
    saveLog: 'Enregistrer la nuit',
    logSaved: 'Nuit enregistrée dans votre journal !',
    statAvgQuality: 'Qualité moy.',
    statAvgEnergy: 'Énergie moy.',
    statAvgHours: 'Durée moy.',
    statStreak: 'Série',
    daysUnit: 'j',
    trendTitle: 'Évolution sur 14 jours',
    legendQuality: 'Qualité',
    legendEnergy: 'Énergie',
    noLogsYet: 'Enregistrez votre première nuit pour voir votre courbe de sommeil sur 14 jours.',
    recentNights: 'Dernières nuits',
    settingsTitle: 'Réglages & Confidentialité',
    language: 'Langue de l’application',
    subscriptionCardTitle: 'SleepDrift Plus',
    subscriptionActiveDesc: 'Tous les sons, mix illimités et 0 publicité sont actifs.',
    subscriptionFreeDesc: 'Débloquez Feu de Cheminée, Drone Profond, mix illimités et supprimez la publicité.',
    upgradeBtn: 'Essai gratuit 3 jours',
    manageSubBtn: 'Gérer mon accès',
    restorePurchases: 'Restaurer les achats',
    purchasesRestored: 'Achats vérifiés et restaurés.',
    noPurchasesFound: 'Aucun abonnement actif trouvé sur ce compte.',
    replayOnboarding: 'Revoir l’introduction',
    exportJournal: 'Exporter mon journal (JSON)',
    exportedToast: 'Journal exporté !',
    privacyTerms: 'Confidentialité & Conditions',
    resetData: 'Réinitialiser les données locales',
    resetConfirm: 'Supprimer vos mix personnalisés et votre journal de sommeil local ?',
    resetDone: 'Données locales réinitialisées.',
    versionLabel: 'Version 1.0.0 · 100% hors-ligne',
    paywall: {
      title: 'Dormez plus profondément avec SleepDrift Plus',
      subtitle: 'Essai gratuit de 3 jours, annulable à tout moment.',
      feat1: 'Les 5 ambiances WebAudio en temps réel (Cheminée & Drone Profond inclus)',
      feat2: 'Mix personnalisés illimités & tous les presets experts',
      feat3: 'Zéro bannière publicitaire — sérénité totale la nuit',
      feat4: '100% hors-ligne, audio généré sur votre appareil sans aucun téléchargement',
      annualTitle: 'Annuel · Meilleure offre (-48%)',
      annualPrice: '24,99 € / an',
      annualSub: 'Soit 2,08 €/mois après 3 jours offerts',
      monthlyTitle: 'Mensuel',
      monthlyPrice: '3,99 € / mois',
      monthlySub: 'Facturation mensuelle après 3 jours offerts',
      startTrial: 'Démarrer l’essai gratuit 3 jours',
      watchRewarded: 'Ou débloquer 24h gratuitement',
      legal: 'Essai gratuit de 3 jours puis renouvellement automatique au tarif choisi sauf annulation 24h avant la fin de la période dans les réglages de votre compte App Store / Google Play.',
      close: 'Plus tard',
      unlockedToast: 'Bienvenue dans SleepDrift Plus !',
      rewardedToast: 'Pass 24h activé — toutes les pistes sont débloquées !'
    },
    onboarding: [
      {
        icon: '🌙',
        title: 'Mixeur Nocturne Temps Réel',
        body: 'Combinez pluie, vagues, vent, cheminée et drone profond. L’audio est synthétisé en direct sur votre appareil, 100% hors-ligne.'
      },
      {
        icon: '⏱️',
        title: 'Cycles REM de 90 Minutes',
        body: 'Calculez instantanément l’heure idéale de coucher ou de réveil (avec 14 min d’endormissement) et lancez un fondu sonore progressif.'
      },
      {
        icon: '📈',
        title: 'Suivi Matinal Privé',
        body: 'Notez votre qualité de sommeil et votre énergie au réveil pour suivre votre courbe sur 14 jours. Vos données restent sur votre téléphone.'
      }
    ],
    onboardingSkip: 'Passer',
    onboardingNext: 'Suivant',
    onboardingStart: 'Commencer',
    legalModalTitle: 'Confidentialité & Conditions',
    legalModalBody: `SleepDrift respecte strictement votre vie privée.

1. Stockage 100% local : Vos mix personnalisés, réglages de langue et entrées du journal de sommeil sont enregistrés uniquement sur votre appareil (localStorage). Aucune donnée personnelle n’est vendue ni transférée sur nos serveurs.

2. Synthèse audio locale : Les 5 ambiances sonores sont générées en temps réel via l’API WebAudio de votre appareil, sans accès microphone ni téléchargement externe.

3. Abonnements & Publicités : La version gratuite affiche une bannière discrète et propose un pass 24h optionnel. SleepDrift Plus supprime toute publicité. Les abonnements sont gérés de façon sécurisée par Apple App Store ou Google Play et peuvent être annulés à tout moment.

4. Contact : support@jetuil.app`
  },
  en: {
    appName: 'SleepDrift',
    tagline: 'Procedural Soundscapes & REM Cycles',
    tabs: {
      mixer: 'Soundscapes',
      cycles: 'REM Cycles',
      journal: 'Journal',
      settings: 'Settings'
    },
    channels: {
      rain: 'Night Rain',
      ocean: 'Ocean Waves',
      wind: 'Forest Wind',
      fireplace: 'Fireplace Crackle',
      drone: 'Deep Warm Drone'
    },
    channelSub: {
      rain: 'Soft droplets & filtered pink noise',
      ocean: 'Slow rhythmic coastal swell',
      wind: 'Organic breeze through pines',
      fireplace: 'Warm hearth embers & crackle',
      drone: 'Low harmonic restorative resonance'
    },
    presetsTitle: 'Curated Soundscapes',
    customPresetsTitle: 'My Custom Mixes',
    presets: {
      midnightRain: 'Midnight Rain',
      coastalBreeze: 'Coastal Breeze',
      cabinHearth: 'Cabin Hearth',
      deepSpaceDrift: 'Deep Drift',
      stormShelter: 'Storm Shelter'
    },
    play: 'Start Sleep Mix',
    pause: 'Pause',
    playing: 'Live Synthesis',
    paused: 'Paused',
    masterVolume: 'Master Volume',
    fadeTimer: 'Sleep Fade-Out',
    fadeOff: 'Continuous',
    fadeRemaining: 'Gentle fade-out in',
    savePreset: 'Save Current Mix',
    presetNamePrompt: 'Name your custom sleep mix:',
    presetSaved: 'Custom mix saved!',
    presetDeleted: 'Mix removed',
    noCustomPresets: 'Dial in your sliders and save your favorite bedtime mix.',
    plusBadge: 'PLUS',
    freeBadge: 'FREE',
    rewardedPassActive: '24h Pass Active',
    unlockLayer: 'Unlock with Plus or 24h Pass',
    adBannerLabel: 'Sponsored · Upgrade to SleepDrift Plus for an ad-free night',
    adBannerCta: 'Remove Ads',
    rewardedCta: 'Free 24h Pass',
    cyclesTitle: '90-Minute REM Sleep Calculator',
    cyclesSubtitle: 'Accounts for an average 14-minute sleep onset so you wake cleanly between cycles without grogginess.',
    modeSleepNow: 'Sleep Now',
    modeWakeAt: 'Wake Up At...',
    wakeTimeLabel: 'Target Wake Time',
    latencyLabel: 'Time to Fall Asleep',
    minUnit: 'min',
    bestWakeTimes: 'Optimal Wake Times',
    bestBedtimes: 'Recommended Bedtimes',
    cyclesWord: 'cycles',
    qualityOptimal: 'Optimal',
    qualityDeep: 'Deep Rest',
    qualityShort: 'Light Night',
    setFadeForCycle: 'Start 30m Fade',
    journalTitle: 'Morning Log & 14-Day Trend',
    logMorning: 'Log Last Night',
    sleepQuality: 'Sleep Quality',
    morningEnergy: 'Morning Energy',
    hoursSlept: 'Hours Slept',
    sleepNote: 'Quick Note (optional)',
    sleepNotePlaceholder: 'e.g. Drifted off quickly with rain...',
    saveLog: 'Save Sleep Entry',
    logSaved: 'Night saved to your sleep journal!',
    statAvgQuality: 'Avg Quality',
    statAvgEnergy: 'Avg Energy',
    statAvgHours: 'Avg Hours',
    statStreak: 'Streak',
    daysUnit: 'd',
    trendTitle: '14-Day Sleep Trend',
    legendQuality: 'Quality',
    legendEnergy: 'Energy',
    noLogsYet: 'Log your first morning check-in to unlock your 14-day sleep quality & energy chart.',
    recentNights: 'Recent Nights',
    settingsTitle: 'Settings & Privacy',
    language: 'App Language',
    subscriptionCardTitle: 'SleepDrift Plus',
    subscriptionActiveDesc: 'All 5 sound layers, unlimited custom mixes, and zero ads are unlocked.',
    subscriptionFreeDesc: 'Unlock Fireplace Crackle, Deep Warm Drone, unlimited custom mixes, and remove ads.',
    upgradeBtn: 'Start 3-Day Free Trial',
    manageSubBtn: 'Manage Access',
    restorePurchases: 'Restore Purchases',
    purchasesRestored: 'Purchases verified and restored.',
    noPurchasesFound: 'No active subscription found for this account.',
    replayOnboarding: 'Replay Onboarding',
    exportJournal: 'Export Sleep Journal (JSON)',
    exportedToast: 'Journal exported!',
    privacyTerms: 'Privacy Policy & Terms',
    resetData: 'Reset Local Data',
    resetConfirm: 'Delete your custom mixes and local sleep journal?',
    resetDone: 'Local data cleared.',
    versionLabel: 'Version 1.0.0 · 100% Offline',
    paywall: {
      title: 'Drift Off Deeper with SleepDrift Plus',
      subtitle: '3-day free trial, cancel anytime in one tap.',
      feat1: 'All 5 live WebAudio sound layers (including Fireplace & Deep Drone)',
      feat2: 'Unlimited custom soundscape presets & expert mixes',
      feat3: 'Zero banner ads — uninterrupted dark-room calm',
      feat4: '100% offline procedural synthesis, zero audio downloads',
      annualTitle: 'Annual · Best Value (Save 48%)',
      annualPrice: '€24.99 / year',
      annualSub: 'Just €2.08/month after 3-day free trial',
      monthlyTitle: 'Monthly',
      monthlyPrice: '€3.99 / month',
      monthlySub: 'Billed monthly after 3-day free trial',
      startTrial: 'Start 3-Day Free Trial',
      watchRewarded: 'Or unlock 24h access free',
      legal: '3-day free trial then auto-renews at selected price unless cancelled at least 24 hours before the end of the current period in your App Store or Google Play account settings.',
      close: 'Not Now',
      unlockedToast: 'Welcome to SleepDrift Plus!',
      rewardedToast: '24-hour Pass activated — all sound layers unlocked!'
    },
    onboarding: [
      {
        icon: '🌙',
        title: 'Live Procedural Soundscapes',
        body: 'Blend rain, ocean waves, forest wind, crackling hearth, and warm drone. Synthesized in real time on-device, 100% offline.'
      },
      {
        icon: '⏱️',
        title: '90-Minute REM Cycles',
        body: 'Calculate optimal bedtimes and wake windows (including 14-minute sleep latency) and pair them with a smooth fade-out timer.'
      },
      {
        icon: '📈',
        title: 'Private Morning Insights',
        body: 'Track sleep quality and morning energy with a crisp 14-day trend chart. Every entry stays privately on your device.'
      }
    ],
    onboardingSkip: 'Skip',
    onboardingNext: 'Next',
    onboardingStart: 'Get Started',
    legalModalTitle: 'Privacy Policy & Terms',
    legalModalBody: `SleepDrift is built with privacy first.

1. 100% On-Device Storage: Your custom mixes, language preferences, and sleep journal entries are stored locally on your device. We never sell or transmit your personal sleep records.

2. Local Audio Synthesis: All 5 soundscapes are generated in real time using your device's WebAudio engine. No microphone access or external audio streaming is used.

3. Subscriptions & Ads: The free tier displays a subtle banner and offers an optional 24-hour rewarded pass. SleepDrift Plus removes all ads and unlocks every sound layer. Subscriptions are billed through Apple App Store or Google Play and can be cancelled anytime.

4. Contact: support@jetuil.app`
  }
};

export function t(lang, path) {
  const dict = I18N[lang] || I18N.fr;
  const parts = String(path).split('.');
  let cur = dict;
  for (const part of parts) {
    if (cur && Object.prototype.hasOwnProperty.call(cur, part)) {
      cur = cur[part];
    } else {
      return path;
    }
  }
  return cur;
}
