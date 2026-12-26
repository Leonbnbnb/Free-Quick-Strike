@echo off
setlocal
cd /d "%~dp0"
title FuRui KuaiDa - Local Server

where node >nul 2>nul
if errorlevel 1 goto nonode

echo Starting local server: http://localhost:8080
echo Close this window or press Ctrl+C to stop.
echo.

start "" /min cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8080"

node server.js

echo.
echo Server stopped.
pause
exit /b 0

:nonode
echo [ERROR] Node.js not found. Please install Node.js first.
echo Download: https://nodejs.org/
pause
exit /b 1
