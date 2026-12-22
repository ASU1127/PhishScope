@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20+ is needed only for this optional live exercise.
  echo To run the included replay, open the PhishScope extension and choose Incident replay.
  pause
  exit /b 1
)
node serve.mjs
if errorlevel 1 pause
