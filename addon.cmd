@echo off
rem =====================================================================
rem  Ядро запуска локального аддона NNM + RuTracker.
rem  Сам по себе не запускается — вызывается из start-addon.cmd.
rem  Задача: найти системный прокси/VPN (без него nnmclub.to в РФ
rem  режется по TLS, а запросы идут по 5-10 секунд) и завести ноду через него.
rem =====================================================================
setlocal EnableExtensions
chcp 65001 >nul
title NNM+RuTracker addon core

set "APP_DIR=%~dp0addon"
cd /d "%APP_DIR%" || exit /b 1

rem --- 1. Прокси: явный PROXY_URL важнее системного ---
set "PROXY="
if defined PROXY_URL set "PROXY=%PROXY_URL%"

if not defined PROXY (
  for /f "usebackq delims=" %%P in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$p=Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue; if($p -and $p.ProxyEnable -eq 1 -and $p.ProxyServer){ $s=[string]$p.ProxyServer; if($s -match '='){ $m=[regex]::Match($s,'(?:https|http)=([^;]+)'); $s=if($m.Success){$m.Groups[1].Value}else{''} }; if($s){ if($s -notmatch '^[a-z]+://'){ $s='http://'+$s }; $s } }"`) do set "PROXY=%%P"
)

if defined PROXY (
  set "NODE_USE_ENV_PROXY=1"
  set "HTTP_PROXY=%PROXY%"
  set "HTTPS_PROXY=%PROXY%"
  set "ALL_PROXY=%PROXY%"
  set "NO_PROXY=localhost,127.0.0.1,::1"
  echo [i] Прокси: %PROXY%
) else (
  echo [!] Системный прокси не найден — работаем напрямую.
  echo     Если NNM отвечает по 5-10 секунд, задайте PROXY_URL=http://127.0.0.1:ПОРТ
)

rem --- 2. Node.js ---
where node >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js не найден. Поставьте Node.js 20+ с https://nodejs.org и запустите снова.
  exit /b 1
)

rem --- 3. Порт уже занят? ---
set "PORT_FREE="
for /f "usebackq delims=" %%R in (`powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 7331 -State Listen -ErrorAction SilentlyContinue) { 'busy' } else { 'free' }"`) do set "PORT_FREE=%%R"
if /i "%PORT_FREE%"=="busy" (
  echo [i] Аддон уже слушает порт 7331 — второй экземпляр не нужен.
  exit /b 0
)

echo [i] Запускаю аддон на http://127.0.0.1:7331 ...
node bin\start.mjs
exit /b %errorlevel%
