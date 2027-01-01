# 🌙 SleepDrift

**Procedural Multi-Layer Sleep Soundscape Mixer, 90-Minute REM Sleep Cycle Calculator & 14-Day Morning Journal** — built for **iOS & Android** (Capacitor 7), 100% offline, zero external audio downloads, FR / EN bilingual.

---

## ✨ Key Features

- **Real-Time 5-Layer WebAudio Synthesizer**: Mix **Night Rain**, **Ocean Waves**, **Forest Wind**, **Fireplace Crackle**, and **Deep Warm Drone** simultaneously with zero audio file bloat and zero looping seams.
- **Smooth Sleep Fade-Out Timer**: 15 / 30 / 45 / 60 / 90 min cosine-eased master gain taper with live circular progress indicator.
- **90-Minute REM Sleep Cycle Calculator**: Instant *"Sleep Now"* and *"Wake Up At..."* modes factoring in configurable sleep onset latency (default 14 min).
- **Custom Mix Presets**: 5 curated soundscapes + save unlimited custom mixes.
- **Morning Sleep Journal & 14-Day SVG Trend Chart**: Log quality (1–5), morning energy (1–5), hours slept, notes, and export your history as JSON.
- **Bilingual FR / EN**: Instant 🇫🇷 / 🇬🇧 flag toggle translating the entire UI.
- **App Store Compliant**: `PrivacyInfo.xcprivacy`, `ITSAppUsesNonExemptEncryption=false`, 3-card onboarding, in-app Privacy Policy & Terms, Restore Purchases, and hybrid monetization (AdMob + 24h Rewarded Pass + SleepDrift Plus €3.99/mo or €24.99/yr with 3-day trial).

---

## 🚀 Quick Start

```bash
# Run unit tests (Node 22 built-in runner)
npm test
```

Or double-click **`Lancer_Projet.bat`** on Windows to launch the local web preview immediately.

---

## 📱 Automated iOS IPA & Android APK Builds

Push to `main` triggers `.github/workflows/mobile.yml` which:
1. Runs `npm test` and prepares `www/`.
2. Builds `SleepDrift.apk` via Capacitor 7 Android + Gradle.
3. Builds unsigned `SleepDrift.ipa` via Capacitor 7 iOS + Xcode with `PrivacyInfo.xcprivacy` and `app-icon.png`.
4. Publishes both binaries to the `mobile-latest` GitHub Release.
