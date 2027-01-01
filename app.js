import {
  SOUND_CHANNELS,
  BUILT_IN_PRESETS,
  FADE_PRESETS_MIN,
  SLEEP_LATENCY_MINUTES,
  validateMixLevels,
  computeFadeGain,
  formatCountdown,
  calculateWakeTimesFromNow,
  calculateBedtimesForWake,
  getTodayIso,
  upsertSleepLog,
  computeSleepStats,
  buildTrendSvgModel,
  I18N,
  t
} from './core.js';

import {
  loadEntitlements,
  isChannelUnlocked,
  shouldShowAds,
  hasActiveRewardedPass,
  canSaveUnlimitedPresets,
  activateSubscription,
  grantRewardedPass,
  restorePurchases
} from './monetization.js';

const STORAGE_KEY_STATE = 'sleepdrift_state_v1';

// ---------------------------------------------------------------------------
// REAL Multi-Layer Procedural WebAudio Soundscape Synthesizer (100% Offline)
// ---------------------------------------------------------------------------
class SoundscapeEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.fadeGain = null;
    this.channelGains = {};
    this.activeNodes = [];
    this.isPlaying = false;
    this.masterVolume = 0.8;
    this.levels = validateMixLevels({ rain: 55, ocean: 35, wind: 20, fireplace: 0, drone: 0 });
  }

  _createNoiseBuffer(ctx, type = 'pink', seconds = 4) {
    const sampleRate = ctx.sampleRate;
    const length = sampleRate * seconds;
    const buffer = ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      if (type === 'white') {
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      } else if (type === 'pink') {
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.96900 * b2 + white * 0.1538520;
          b3 = 0.86650 * b3 + white * 0.3104856;
          b4 = 0.55000 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.0168980;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
          b6 = white * 0.115926;
        }
      } else if (type === 'brown') {
        let lastOut = 0;
        for (let i = 0; i < length; i++) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.02 * white) / 1.02;
          data[i] = lastOut * 2.8;
        }
      } else if (type === 'crackle') {
        // Sparse crisp wooden fireplace pops & embers
        for (let i = 0; i < length; i++) {
          const r = Math.random();
          if (r > 0.9986) {
            data[i] = (Math.random() * 2 - 1) * (0.45 + Math.random() * 0.55);
          } else if (r > 0.994) {
            data[i] = (Math.random() * 2 - 1) * 0.12;
          } else {
            data[i] = 0;
          }
        }
      }
    }
    return buffer;
  }

  _loopSource(buffer) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    this.activeNodes.push(src);
    return src;
  }

  _initGraph() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (this.ctx) return true;

    this.ctx = new AudioCtx();
    this.fadeGain = this.ctx.createGain();
    this.fadeGain.gain.value = 1;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.masterVolume;

    this.fadeGain.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    const pinkBuf = this._createNoiseBuffer(this.ctx, 'pink', 5);
    const brownBuf = this._createNoiseBuffer(this.ctx, 'brown', 6);
    const crackleBuf = this._createNoiseBuffer(this.ctx, 'crackle', 5);

    // 1. RAIN: Filtered pink noise + soft high-shelf shimmer + subtle amplitude LFO
    const rainGain = this.ctx.createGain();
    const rainSrc = this._loopSource(pinkBuf);
    const rainHp = this.ctx.createBiquadFilter();
    rainHp.type = 'highpass';
    rainHp.frequency.value = 420;
    const rainLp = this.ctx.createBiquadFilter();
    rainLp.type = 'lowpass';
    rainLp.frequency.value = 4200;
    rainSrc.connect(rainHp);
    rainHp.connect(rainLp);
    rainLp.connect(rainGain);
    rainGain.connect(this.fadeGain);
    rainSrc.start();
    this.channelGains.rain = rainGain;

    // 2. OCEAN WAVES: Brown noise through LFO-modulated lowpass swell (~9s wave cycle)
    const oceanGain = this.ctx.createGain();
    const oceanSrc = this._loopSource(brownBuf);
    const oceanFilter = this.ctx.createBiquadFilter();
    oceanFilter.type = 'lowpass';
    oceanFilter.frequency.value = 340;
    oceanFilter.Q.value = 0.8;
    const waveLfo = this.ctx.createOscillator();
    waveLfo.type = 'sine';
    waveLfo.frequency.value = 0.11;
    const waveDepth = this.ctx.createGain();
    waveDepth.gain.value = 210;
    waveLfo.connect(waveDepth);
    waveDepth.connect(oceanFilter.frequency);
    oceanSrc.connect(oceanFilter);
    oceanFilter.connect(oceanGain);
    oceanGain.connect(this.fadeGain);
    oceanSrc.start();
    waveLfo.start();
    this.activeNodes.push(waveLfo);
    this.channelGains.ocean = oceanGain;

    // 3. FOREST WIND: Dual resonant bandpass pink noise drifted by slow asynchronous LFOs
    const windGain = this.ctx.createGain();
    const windSrc = this._loopSource(pinkBuf);
    const windBp = this.ctx.createBiquadFilter();
    windBp.type = 'bandpass';
    windBp.frequency.value = 520;
    windBp.Q.value = 2.4;
    const windLfo = this.ctx.createOscillator();
    windLfo.type = 'sine';
    windLfo.frequency.value = 0.08;
    const windLfoGain = this.ctx.createGain();
    windLfoGain.gain.value = 240;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windBp.frequency);
    windSrc.connect(windBp);
    windBp.connect(windGain);
    windGain.connect(this.fadeGain);
    windSrc.start();
    windLfo.start();
    this.activeNodes.push(windLfo);
    this.channelGains.wind = windGain;

    // 4. FIREPLACE CRACKLE: Warm low hearth rumble + crisp sparse crackle pops
    const fireGain = this.ctx.createGain();
    const hearthSrc = this._loopSource(brownBuf);
    const hearthLp = this.ctx.createBiquadFilter();
    hearthLp.type = 'lowpass';
    hearthLp.frequency.value = 150;
    const hearthSubGain = this.ctx.createGain();
    hearthSubGain.gain.value = 0.7;
    hearthSrc.connect(hearthLp);
    hearthLp.connect(hearthSubGain);
    hearthSubGain.connect(fireGain);

    const crackleSrc = this._loopSource(crackleBuf);
    const crackleBp = this.ctx.createBiquadFilter();
    crackleBp.type = 'bandpass';
    crackleBp.frequency.value = 2600;
    crackleBp.Q.value = 1.2;
    const crackleSubGain = this.ctx.createGain();
    crackleSubGain.gain.value = 0.95;
    crackleSrc.connect(crackleBp);
    crackleBp.connect(crackleSubGain);
    crackleSubGain.connect(fireGain);

    fireGain.connect(this.fadeGain);
    hearthSrc.start();
    crackleSrc.start();
    this.channelGains.fireplace = fireGain;

    // 5. DEEP WARM DRONE: Detuned A1 + E2 + A2 harmonic chord with warm lowpass & breathing LFO
    const droneGain = this.ctx.createGain();
    const droneFilter = this.ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 240;

    const droneFreqs = [55, 82.41, 110.2];
    droneFreqs.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = idx === 1 ? 'triangle' : 'sine';
      osc.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.value = idx === 0 ? 0.14 : 0.08;
      osc.connect(g);
      g.connect(droneFilter);
      osc.start();
      this.activeNodes.push(osc);
    });

    const droneLfo = this.ctx.createOscillator();
    droneLfo.type = 'sine';
    droneLfo.frequency.value = 0.06;
    const droneLfoDepth = this.ctx.createGain();
    droneLfoDepth.gain.value = 70;
    droneLfo.connect(droneLfoDepth);
    droneLfoDepth.connect(droneFilter.frequency);
    droneLfo.start();
    this.activeNodes.push(droneLfo);

    droneFilter.connect(droneGain);
    droneGain.connect(this.fadeGain);
    this.channelGains.drone = droneGain;

    this.applyLevels(this.levels);
    return true;
  }

  async play() {
    if (!this._initGraph()) return false;
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    this.isPlaying = true;
    this.setFadeGain(1);
    this.applyLevels(this.levels);
    return true;
  }

  async pause() {
    this.isPlaying = false;
    if (this.ctx && this.ctx.state === 'running') {
      await this.ctx.suspend();
    }
  }

  setMasterVolume(pct) {
    this.masterVolume = Math.max(0, Math.min(1, pct / 100));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.06);
    }
  }

  setFadeGain(gain) {
    if (this.fadeGain && this.ctx) {
      this.fadeGain.gain.setTargetAtTime(Math.max(0, Math.min(1, gain)), this.ctx.currentTime, 0.12);
    }
  }

  applyLevels(levels) {
    this.levels = validateMixLevels(levels);
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const ch of SOUND_CHANNELS) {
      const node = this.channelGains[ch.id];
      if (!node) continue;
      // Perceptual quadratic volume curve for smooth slider response
      const normalized = this.levels[ch.id] / 100;
      const gainVal = normalized * normalized * 0.9;
      node.gain.setTargetAtTime(gainVal, now, 0.08);
    }
  }
}

// ---------------------------------------------------------------------------
// Haptics Helper (Capacitor Haptics + Web fallback)
// ---------------------------------------------------------------------------
async function triggerHaptic(style = 'light') {
  try {
    const capHaptics = window.Capacitor?.Plugins?.Haptics;
    if (capHaptics?.impact) {
      await capHaptics.impact({ style: style === 'medium' ? 'MEDIUM' : 'LIGHT' });
      return;
    }
    if (navigator.vibrate) navigator.vibrate(style === 'medium' ? 18 : 8);
  } catch {
    // Graceful no-op
  }
}

// ---------------------------------------------------------------------------
// App State & Persistence
// ---------------------------------------------------------------------------
function loadAppState() {
  const defaultLang = (navigator.language || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr';
  const fallback = {
    lang: defaultLang,
    onboardingDone: false,
    masterVolume: 80,
    levels: { rain: 55, ocean: 35, wind: 20, fireplace: 0, drone: 0 },
    activePresetId: 'midnightRain',
    customPresets: [],
    fadeMinutes: 0,
    cycleMode: 'sleepNow',
    wakeTime: '07:00',
    latencyMinutes: SLEEP_LATENCY_MINUTES,
    logs: []
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY_STATE);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      ...fallback,
      ...parsed,
      levels: validateMixLevels(parsed.levels || fallback.levels)
    };
  } catch {
    return fallback;
  }
}

const state = loadAppState();
let entitlements = loadEntitlements(localStorage);
const audioEngine = new SoundscapeEngine();
audioEngine.masterVolume = state.masterVolume / 100;
audioEngine.levels = { ...state.levels };

let selectedPlan = 'annual';
let onboardingStep = 0;
let draftQuality = 4;
let draftEnergy = 4;
let fadeTimerHandle = null;
let fadeTotalSeconds = 0;
let fadeElapsedSeconds = 0;
let toastTimer = null;

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY_STATE, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues
  }
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

// ---------------------------------------------------------------------------
// Fade-Out Timer Logic
// ---------------------------------------------------------------------------
function stopFadeTimer() {
  if (fadeTimerHandle) {
    clearInterval(fadeTimerHandle);
    fadeTimerHandle = null;
  }
  fadeTotalSeconds = 0;
  fadeElapsedSeconds = 0;
  audioEngine.setFadeGain(1);
  updateFadeUI();
}

function startFadeTimer(minutes) {
  stopFadeTimer();
  state.fadeMinutes = minutes;
  saveState();
  if (minutes <= 0) {
    renderFadeChips();
    updateFadeUI();
    return;
  }

  fadeTotalSeconds = minutes * 60;
  fadeElapsedSeconds = 0;
  renderFadeChips();
  updateFadeUI();

  fadeTimerHandle = setInterval(async () => {
    if (!audioEngine.isPlaying) return;
    fadeElapsedSeconds += 1;
    const gain = computeFadeGain(fadeElapsedSeconds, fadeTotalSeconds, 1);
    audioEngine.setFadeGain(gain);
    updateFadeUI();

    if (fadeElapsedSeconds >= fadeTotalSeconds) {
      await audioEngine.pause();
      stopFadeTimer();
      state.fadeMinutes = 0;
      saveState();
      renderFadeChips();
      updatePlaybackUI();
    }
  }, 1000);
}

function updateFadeUI() {
  const box = document.getElementById('fadeCountdownBox');
  const txt = document.getElementById('fadeCountdownText');
  const activeLbl = document.getElementById('activeFadeLabel');
  const ring = document.getElementById('fadeRing');
  const circumference = 402.1;

  if (fadeTotalSeconds > 0) {
    const remaining = Math.max(0, fadeTotalSeconds - fadeElapsedSeconds);
    box.classList.remove('hidden');
    txt.textContent = formatCountdown(remaining);
    activeLbl.textContent = `${state.fadeMinutes} ${t(state.lang, 'minUnit')}`;
    const progress = fadeElapsedSeconds / fadeTotalSeconds;
    ring.style.strokeDashoffset = String((progress * circumference).toFixed(1));
  } else {
    box.classList.add('hidden');
    activeLbl.textContent = t(state.lang, 'fadeOff');
    ring.style.strokeDashoffset = String(circumference);
  }
}

// ---------------------------------------------------------------------------
// UI Renderers
// ---------------------------------------------------------------------------
function applyTranslations() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    const val = t(state.lang, key);
    if (typeof val === 'string') el.textContent = val;
  });

  document.getElementById('langToggleBtn').textContent = state.lang === 'fr' ? '🇫🇷' : '🇬🇧';
  document.getElementById('setLangFr').classList.toggle('active', state.lang === 'fr');
  document.getElementById('setLangEn').classList.toggle('active', state.lang === 'en');
  document.getElementById('sleepNoteInput').placeholder = t(state.lang, 'sleepNotePlaceholder');
  document.getElementById('legalBody').textContent = t(state.lang, 'legalModalBody');

  updatePlaybackUI();
  renderFadeChips();
  renderChannels();
  renderPresets();
  renderCycles();
  renderJournal();
  renderEntitlementUI();
  if (!document.getElementById('onboardingModal').classList.contains('hidden')) {
    renderOnboarding();
  }
}

function updatePlaybackUI() {
  const playIcon = document.getElementById('playIcon');
  const statusBadge = document.getElementById('audioStatusBadge');
  const haloWrap = document.querySelector('.halo-wrap');

  playIcon.textContent = audioEngine.isPlaying ? '❚❚' : '▶';
  statusBadge.textContent = audioEngine.isPlaying ? t(state.lang, 'playing') : t(state.lang, 'paused');
  statusBadge.classList.toggle('live', audioEngine.isPlaying);
  haloWrap.classList.toggle('playing', audioEngine.isPlaying);
}

function renderFadeChips() {
  const wrap = document.getElementById('fadeChips');
  wrap.innerHTML = '';

  const options = [0, ...FADE_PRESETS_MIN];
  options.forEach((mins) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip-btn${state.fadeMinutes === mins ? ' active' : ''}`;
    btn.textContent = mins === 0 ? t(state.lang, 'fadeOff') : `${mins} ${t(state.lang, 'minUnit')}`;
    btn.addEventListener('click', () => {
      triggerHaptic('light');
      startFadeTimer(mins);
    });
    wrap.appendChild(btn);
  });
}

function renderChannels() {
  const container = document.getElementById('channelsList');
  container.innerHTML = '';

  SOUND_CHANNELS.forEach((ch) => {
    const unlocked = isChannelUnlocked(ch.tier, entitlements);
    const val = unlocked ? state.levels[ch.id] : 0;

    const row = document.createElement('div');
    row.className = `channel-row${unlocked ? '' : ' locked'}`;
    row.innerHTML = `
      <div class="channel-top">
        <div class="channel-info">
          <span class="channel-ico">${ch.icon}</span>
          <div>
            <div class="channel-name">
              <span>${t(state.lang, `channels.${ch.id}`)}</span>
              ${!unlocked ? `<span class="lock-tag">🔒 ${t(state.lang, 'plusBadge')}</span>` : ''}
            </div>
            <div class="channel-sub">${t(state.lang, `channelSub.${ch.id}`)}</div>
          </div>
        </div>
        <span class="channel-pct" id="pct-${ch.id}">${val}%</span>
      </div>
      <input type="range" min="0" max="100" value="${val}" class="range-slider" data-channel="${ch.id}" aria-label="${t(state.lang, `channels.${ch.id}`)}" />
    `;

    const slider = row.querySelector('input');
    slider.addEventListener('input', (e) => {
      if (!unlocked) {
        e.target.value = '0';
        triggerHaptic('medium');
        openPaywall();
        return;
      }
      const nextVal = Number(e.target.value);
      state.levels[ch.id] = nextVal;
      state.activePresetId = '';
      document.getElementById(`pct-${ch.id}`).textContent = `${nextVal}%`;
      audioEngine.applyLevels(state.levels);
      saveState();
    });

    container.appendChild(row);
  });
}

function renderPresets() {
  const builtInEl = document.getElementById('builtInPresets');
  builtInEl.innerHTML = '';

  BUILT_IN_PRESETS.forEach((preset) => {
    const unlocked = isChannelUnlocked(preset.tier, entitlements);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `preset-card${state.activePresetId === preset.id ? ' active' : ''}`;
    btn.innerHTML = `
      <span>${t(state.lang, `presets.${preset.id}`)}</span>
      ${!unlocked ? '<span class="lock-tag">🔒</span>' : ''}
    `;
    btn.addEventListener('click', async () => {
      triggerHaptic('light');
      if (!unlocked) {
        openPaywall();
        return;
      }
      state.levels = validateMixLevels(preset.levels);
      state.activePresetId = preset.id;
      saveState();
      audioEngine.applyLevels(state.levels);
      if (!audioEngine.isPlaying) {
        await audioEngine.play();
        updatePlaybackUI();
      }
      renderChannels();
      renderPresets();
    });
    builtInEl.appendChild(btn);
  });

  const customEl = document.getElementById('customPresets');
  customEl.innerHTML = '';

  if (state.customPresets.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'card-desc';
    empty.style.gridColumn = '1 / -1';
    empty.textContent = t(state.lang, 'noCustomPresets');
    customEl.appendChild(empty);
    return;
  }

  state.customPresets.forEach((preset) => {
    const wrap = document.createElement('div');
    wrap.className = `preset-card${state.activePresetId === preset.id ? ' active' : ''}`;
    wrap.innerHTML = `
      <span class="preset-name-tap">${preset.name}</span>
      <button type="button" class="preset-del" aria-label="Delete">✕</button>
    `;
    wrap.querySelector('.preset-name-tap').addEventListener('click', async () => {
      triggerHaptic('light');
      state.levels = validateMixLevels(preset.levels);
      state.activePresetId = preset.id;
      saveState();
      audioEngine.applyLevels(state.levels);
      if (!audioEngine.isPlaying) {
        await audioEngine.play();
        updatePlaybackUI();
      }
      renderChannels();
      renderPresets();
    });
    wrap.querySelector('.preset-del').addEventListener('click', (e) => {
      e.stopPropagation();
      state.customPresets = state.customPresets.filter((p) => p.id !== preset.id);
      saveState();
      renderPresets();
      showToast(t(state.lang, 'presetDeleted'));
    });
    customEl.appendChild(wrap);
  });
}

function renderCycles() {
  const isNow = state.cycleMode === 'sleepNow';
  document.getElementById('modeSleepNowBtn').classList.toggle('active', isNow);
  document.getElementById('modeWakeAtBtn').classList.toggle('active', !isNow);
  document.getElementById('wakePickerWrap').classList.toggle('hidden', isNow);
  document.getElementById('wakeTimeInput').value = state.wakeTime;
  document.getElementById('latencySlider').value = String(state.latencyMinutes);
  document.getElementById('latencyValue').textContent = String(state.latencyMinutes);

  const heading = document.getElementById('cycleResultsHeading');
  heading.textContent = isNow ? t(state.lang, 'bestWakeTimes') : t(state.lang, 'bestBedtimes');

  let results;
  if (isNow) {
    results = calculateWakeTimesFromNow(new Date(), state.latencyMinutes, [5, 6, 4]);
  } else {
    const [h, m] = (state.wakeTime || '07:00').split(':').map(Number);
    results = calculateBedtimesForWake(h || 7, m || 0, state.latencyMinutes, [5, 6, 4]);
  }

  const grid = document.getElementById('cycleResultsGrid');
  grid.innerHTML = '';

  results.forEach((item) => {
    const qualityKey =
      item.quality === 'optimal'
        ? 'qualityOptimal'
        : item.quality === 'deep'
        ? 'qualityDeep'
        : 'qualityShort';

    const card = document.createElement('div');
    card.className = `cycle-card${item.quality === 'optimal' ? ' optimal' : ''}`;
    card.innerHTML = `
      <div class="cycle-time">${item.timeLabel}</div>
      <div class="cycle-meta">
        <span class="cycle-badge">${t(state.lang, qualityKey)}</span>
        <span class="cycle-sub">${item.durationLabel} · ${item.cycles} ${t(state.lang, 'cyclesWord')}</span>
      </div>
    `;
    grid.appendChild(card);
  });
}

function renderStars() {
  const buildRow = (elId, currentVal, onSelect) => {
    const el = document.getElementById(elId);
    el.innerHTML = '';
    for (let i = 1; i <= 5; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `star-btn${i <= currentVal ? ' active' : ''}`;
      btn.textContent = `${i}★`;
      btn.addEventListener('click', () => {
        triggerHaptic('light');
        onSelect(i);
        renderStars();
      });
      el.appendChild(btn);
    }
  };

  buildRow('qualityStars', draftQuality, (v) => { draftQuality = v; });
  buildRow('energyStars', draftEnergy, (v) => { draftEnergy = v; });
}

function renderJournal() {
  renderStars();
  const stats = computeSleepStats(state.logs, 14);
  document.getElementById('statQuality').textContent = stats.count ? `${stats.avgQuality}/5` : '—';
  document.getElementById('statEnergy').textContent = stats.count ? `${stats.avgEnergy}/5` : '—';
  document.getElementById('statHours').textContent = stats.count ? `${stats.avgHours}h` : '—';
  document.getElementById('statStreak').textContent = `${stats.streak}${t(state.lang, 'daysUnit')}`;

  const chartEl = document.getElementById('trendChartContainer');
  if (stats.series.length === 0) {
    chartEl.innerHTML = `<p class="card-desc" style="text-align:center;margin:16px 0;">${t(state.lang, 'noLogsYet')}</p>`;
  } else {
    const model = buildTrendSvgModel(stats.series, 320, 146, 20);
    const guides = model.yGuides
      .map(
        (g) => `
          <line x1="20" y1="${g.y}" x2="300" y2="${g.y}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="3 3" />
          <text x="6" y="${g.y + 3}" fill="#64748B" font-size="9">${g.value}</text>
        `
      )
      .join('');

    const dots = model.points
      .map(
        (p) => `
          <circle cx="${p.x}" cy="${p.qy}" r="3.6" fill="#A78BFA" />
          <circle cx="${p.x}" cy="${p.ey}" r="3.2" fill="#38BDF8" />
          <text x="${p.x}" y="142" text-anchor="middle" fill="#64748B" font-size="8">${p.shortDate}</text>
        `
      )
      .join('');

    chartEl.innerHTML = `
      <svg class="chart-svg" viewBox="0 0 320 146" role="img" aria-label="${t(state.lang, 'trendTitle')}">
        <defs>
          <linearGradient id="qFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#A78BFA" stop-opacity="0.32" />
            <stop offset="100%" stop-color="#A78BFA" stop-opacity="0" />
          </linearGradient>
        </defs>
        ${guides}
        ${model.qualityArea ? `<path d="${model.qualityArea}" fill="url(#qFill)" />` : ''}
        ${model.qualityPath ? `<path d="${model.qualityPath}" fill="none" stroke="#A78BFA" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />` : ''}
        ${model.energyPath ? `<path d="${model.energyPath}" fill="none" stroke="#38BDF8" stroke-width="2.2" stroke-dasharray="4 3" stroke-linecap="round" stroke-linejoin="round" />` : ''}
        ${dots}
      </svg>
    `;
  }

  const listEl = document.getElementById('recentLogsList');
  listEl.innerHTML = '';
  const recentDesc = [...state.logs].reverse().slice(0, 10);
  if (recentDesc.length === 0) {
    listEl.innerHTML = `<p class="card-desc">${t(state.lang, 'noLogsYet')}</p>`;
    return;
  }

  recentDesc.forEach((entry) => {
    const item = document.createElement('div');
    item.className = 'log-item';
    item.innerHTML = `
      <div>
        <div class="log-date">${entry.date} · ${entry.hours}h</div>
        ${entry.note ? `<div class="log-note">${entry.note}</div>` : ''}
      </div>
      <div class="log-scores">🌙 ${entry.quality}/5 · ⚡ ${entry.energy}/5</div>
    `;
    listEl.appendChild(item);
  });
}

function renderEntitlementUI() {
  const headerBtn = document.getElementById('plusHeaderBtn');
  const headerLbl = document.getElementById('plusHeaderLabel');
  const adBanner = document.getElementById('adBannerSlot');
  const subPill = document.getElementById('subStatusPill');
  const subDesc = document.getElementById('subStatusDesc');
  const upgBtn = document.getElementById('settingsUpgradeBtn');

  if (entitlements.isPlus) {
    headerBtn.classList.add('active-plus');
    headerLbl.textContent = t(state.lang, 'plusBadge');
    subPill.textContent = t(state.lang, 'plusBadge');
    subPill.classList.add('live');
    subDesc.textContent = t(state.lang, 'subscriptionActiveDesc');
    upgBtn.textContent = t(state.lang, 'manageSubBtn');
  } else if (hasActiveRewardedPass(entitlements)) {
    headerBtn.classList.remove('active-plus');
    headerLbl.textContent = '24H';
    subPill.textContent = t(state.lang, 'rewardedPassActive');
    subPill.classList.add('live');
    subDesc.textContent = t(state.lang, 'subscriptionFreeDesc');
    upgBtn.textContent = t(state.lang, 'upgradeBtn');
  } else {
    headerBtn.classList.remove('active-plus');
    headerLbl.textContent = t(state.lang, 'plusBadge');
    subPill.textContent = t(state.lang, 'freeBadge');
    subPill.classList.remove('live');
    subDesc.textContent = t(state.lang, 'subscriptionFreeDesc');
    upgBtn.textContent = t(state.lang, 'upgradeBtn');
  }

  adBanner.classList.toggle('hidden', !shouldShowAds(entitlements));
}

// ---------------------------------------------------------------------------
// Modals (Onboarding, Paywall, Legal)
// ---------------------------------------------------------------------------
function renderOnboarding() {
  const cards = I18N[state.lang].onboarding;
  const card = cards[onboardingStep] || cards[0];
  document.getElementById('onboardingIcon').textContent = card.icon;
  document.getElementById('onboardingTitle').textContent = card.title;
  document.getElementById('onboardingBody').textContent = card.body;

  const dots = document.getElementById('onboardingDots');
  dots.innerHTML = cards
    .map((_, idx) => `<span class="ob-dot${idx === onboardingStep ? ' active' : ''}"></span>`)
    .join('');

  const nextBtn = document.getElementById('onboardingNextBtn');
  nextBtn.textContent =
    onboardingStep < cards.length - 1 ? t(state.lang, 'onboardingNext') : t(state.lang, 'onboardingStart');
}

function openOnboarding() {
  onboardingStep = 0;
  renderOnboarding();
  document.getElementById('onboardingModal').classList.remove('hidden');
}

function closeOnboarding() {
  state.onboardingDone = true;
  saveState();
  document.getElementById('onboardingModal').classList.add('hidden');
}

function openPaywall() {
  document.getElementById('paywallModal').classList.remove('hidden');
}

function closePaywall() {
  document.getElementById('paywallModal').classList.add('hidden');
}

function openLegal() {
  document.getElementById('legalBody').textContent = t(state.lang, 'legalModalBody');
  document.getElementById('legalModal').classList.remove('hidden');
}

function closeLegal() {
  document.getElementById('legalModal').classList.add('hidden');
}

// ---------------------------------------------------------------------------
// Event Wiring
// ---------------------------------------------------------------------------
function bindEvents() {
  // Bottom tabs
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      triggerHaptic('light');
      const tab = btn.dataset.tab;
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
      if (tab === 'cycles') renderCycles();
      if (tab === 'journal') renderJournal();
    });
  });

  // Language switcher
  const setLang = (lang) => {
    triggerHaptic('light');
    state.lang = lang;
    saveState();
    applyTranslations();
  };
  document.getElementById('langToggleBtn').addEventListener('click', () => setLang(state.lang === 'fr' ? 'en' : 'fr'));
  document.getElementById('setLangFr').addEventListener('click', () => setLang('fr'));
  document.getElementById('setLangEn').addEventListener('click', () => setLang('en'));

  // Play / Pause master
  document.getElementById('masterPlayBtn').addEventListener('click', async () => {
    triggerHaptic('medium');
    if (audioEngine.isPlaying) {
      await audioEngine.pause();
    } else {
      await audioEngine.play();
    }
    updatePlaybackUI();
  });

  // Master volume
  const masterVol = document.getElementById('masterVolSlider');
  masterVol.value = String(state.masterVolume);
  document.getElementById('masterVolVal').textContent = `${state.masterVolume}%`;
  masterVol.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    state.masterVolume = val;
    document.getElementById('masterVolVal').textContent = `${val}%`;
    audioEngine.setMasterVolume(val);
    saveState();
  });

  // Save custom mix
  document.getElementById('saveMixBtn').addEventListener('click', () => {
    triggerHaptic('light');
    if (!canSaveUnlimitedPresets(entitlements, state.customPresets.length)) {
      openPaywall();
      return;
    }
    const name = window.prompt(t(state.lang, 'presetNamePrompt'), `Mix #${state.customPresets.length + 1}`);
    if (!name || !name.trim()) return;
    const preset = {
      id: `custom_${Date.now()}`,
      name: name.trim().slice(0, 28),
      levels: validateMixLevels(state.levels)
    };
    state.customPresets.unshift(preset);
    state.activePresetId = preset.id;
    saveState();
    renderPresets();
    showToast(t(state.lang, 'presetSaved'));
  });

  // REM Cycles events
  document.getElementById('modeSleepNowBtn').addEventListener('click', () => {
    triggerHaptic('light');
    state.cycleMode = 'sleepNow';
    saveState();
    renderCycles();
  });

  document.getElementById('modeWakeAtBtn').addEventListener('click', () => {
    triggerHaptic('light');
    state.cycleMode = 'wakeAt';
    saveState();
    renderCycles();
  });

  document.getElementById('wakeTimeInput').addEventListener('input', (e) => {
    state.wakeTime = e.target.value || '07:00';
    saveState();
    renderCycles();
  });

  document.getElementById('latencySlider').addEventListener('input', (e) => {
    state.latencyMinutes = Number(e.target.value);
    saveState();
    renderCycles();
  });

  document.getElementById('quickFadeBtn').addEventListener('click', async () => {
    triggerHaptic('medium');
    if (!audioEngine.isPlaying) {
      await audioEngine.play();
      updatePlaybackUI();
    }
    startFadeTimer(30);
    document.querySelector('.nav-btn[data-tab="mixer"]').click();
  });

  // Sleep journal form
  const hoursInput = document.getElementById('hoursSleptInput');
  hoursInput.addEventListener('input', () => {
    document.getElementById('hoursSleptVal').textContent = `${hoursInput.value}h`;
  });

  document.getElementById('sleepLogForm').addEventListener('submit', (e) => {
    e.preventDefault();
    triggerHaptic('medium');
    state.logs = upsertSleepLog(state.logs, {
      date: getTodayIso(),
      quality: draftQuality,
      energy: draftEnergy,
      hours: Number(hoursInput.value),
      note: document.getElementById('sleepNoteInput').value,
      presetId: state.activePresetId
    });
    document.getElementById('sleepNoteInput').value = '';
    saveState();
    renderJournal();
    showToast(t(state.lang, 'logSaved'));
  });

  // Paywall & Monetization actions
  document.getElementById('plusHeaderBtn').addEventListener('click', openPaywall);
  document.getElementById('adUpgradeBtn').addEventListener('click', openPaywall);
  document.getElementById('settingsUpgradeBtn').addEventListener('click', openPaywall);
  document.getElementById('paywallCloseBtn').addEventListener('click', closePaywall);

  const selectPlan = (plan) => {
    selectedPlan = plan;
    document.getElementById('planAnnualBtn').classList.toggle('selected', plan === 'annual');
    document.getElementById('planMonthlyBtn').classList.toggle('selected', plan === 'monthly');
  };
  document.getElementById('planAnnualBtn').addEventListener('click', () => selectPlan('annual'));
  document.getElementById('planMonthlyBtn').addEventListener('click', () => selectPlan('monthly'));

  document.getElementById('subscribeCtaBtn').addEventListener('click', async () => {
    triggerHaptic('medium');
    entitlements = await activateSubscription(selectedPlan, localStorage);
    closePaywall();
    renderEntitlementUI();
    renderChannels();
    renderPresets();
    showToast(t(state.lang, 'paywall.unlockedToast'));
  });

  const handleRewarded = async () => {
    triggerHaptic('medium');
    entitlements = await grantRewardedPass(localStorage);
    closePaywall();
    renderEntitlementUI();
    renderChannels();
    renderPresets();
    showToast(t(state.lang, 'paywall.rewardedToast'));
  };
  document.getElementById('rewardedUnlockBtn').addEventListener('click', handleRewarded);
  document.getElementById('adRewardBtn').addEventListener('click', handleRewarded);

  const handleRestore = async () => {
    triggerHaptic('light');
    const res = await restorePurchases(localStorage);
    entitlements = res.state;
    renderEntitlementUI();
    renderChannels();
    renderPresets();
    showToast(t(state.lang, res.restored ? 'purchasesRestored' : 'noPurchasesFound'));
  };
  document.getElementById('restoreBtn').addEventListener('click', handleRestore);
  document.getElementById('pwRestoreBtn').addEventListener('click', handleRestore);

  // Settings actions
  document.getElementById('replayOnboardingBtn').addEventListener('click', openOnboarding);
  document.getElementById('openPrivacyBtn').addEventListener('click', openLegal);
  document.getElementById('pwLegalBtn').addEventListener('click', openLegal);
  document.getElementById('legalCloseBtn').addEventListener('click', closeLegal);
  document.getElementById('legalOkBtn').addEventListener('click', closeLegal);

  document.getElementById('exportJournalBtn').addEventListener('click', () => {
    const payload = JSON.stringify({ app: 'SleepDrift', exportedAt: new Date().toISOString(), logs: state.logs }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sleepdrift-journal-${getTodayIso()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(t(state.lang, 'exportedToast'));
  });

  document.getElementById('resetDataBtn').addEventListener('click', () => {
    if (!window.confirm(t(state.lang, 'resetConfirm'))) return;
    state.logs = [];
    state.customPresets = [];
    saveState();
    renderPresets();
    renderJournal();
    showToast(t(state.lang, 'resetDone'));
  });

  // Onboarding
  document.getElementById('onboardingSkipBtn').addEventListener('click', closeOnboarding);
  document.getElementById('onboardingNextBtn').addEventListener('click', () => {
    triggerHaptic('light');
    if (onboardingStep < I18N[state.lang].onboarding.length - 1) {
      onboardingStep += 1;
      renderOnboarding();
    } else {
      closeOnboarding();
    }
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
bindEvents();
applyTranslations();
if (!state.onboardingDone) {
  openOnboarding();
}
