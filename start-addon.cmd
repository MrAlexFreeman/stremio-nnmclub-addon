@echo off
rem  Одна кнопка: поднимает аддон NNM+RuTracker в отдельном свёрнутом окне
rem  и открывает manifest для установки в Stremio.
setlocal EnableExtensions
chcp 65001 >nul
title NNM + RuTracker -> Stremio

where node >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js не найден. Поставьте Node.js 20+ с https://nodejs.org
  pause
  exit /b 1
)

start "nnm-rutracker-addon" /min cmd /c ""%~dp0addon.cmd""
timeout /t 3 >nul

echo.
echo   Аддон запущен. Дальше в Stremio:
echo     Аддоны ^-^> "Добавить аддон" ^-^> вставить:  http://127.0.0.1:7331/manifest.json
echo.
echo   RuTracker (необязательно, открывается отдельно по CF-cookie):
echo     tools\get-rutracker-cookie.cmd  ^-^> войти на rutracker.org в открывшемся окне
echo.
start "" "http://127.0.0.1:7331/manifest.json"
pause
