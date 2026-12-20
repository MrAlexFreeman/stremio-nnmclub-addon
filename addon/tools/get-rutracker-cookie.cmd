@echo off
rem  Один раз (и потом при протухании cf_clearance): забирает cookies RuTracker
rem  из настоящего браузера. Откроется окно Chrome с отдельным профилем —
rem  войдите на rutracker.org, скрипт сам сохранит cookies и закроется.
setlocal EnableExtensions
chcp 65001 >nul
title RuTracker cookies for Stremio addon
cd /d "%~dp0.." || exit /b 1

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
)

where node >nul 2>nul
if errorlevel 1 (
  echo [!] Node.js не найден.
  pause
  exit /b 1
)

node tools\rutracker-cookie.mjs %*
echo.
pause
