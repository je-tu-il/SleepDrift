@echo off
title SleepDrift — Lancement Local
cd /d "%~dp0"
echo [SleepDrift] Demarrage du serveur local sur http://localhost:4173 ...
where python >nul 2>nul
if %errorlevel%==0 (
  start "" http://localhost:4173
  python -m http.server 4173
) else (
  start "" http://localhost:4173
  npx --yes serve . -l 4173
)
