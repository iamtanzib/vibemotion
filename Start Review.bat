@echo off
title Vibemotion Review
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get it free from https://nodejs.org & pause & exit /b 1)
node -e "if (Number(process.versions.node.split('.')[0]) < 22) process.exit(1)"
if errorlevel 1 (echo VibeMotion needs Node.js 22 or later. & pause & exit /b 1)
set OPEN=--open
:start
rem Pull the latest version from GitHub and install dependencies if they changed.
node updater.js
if errorlevel 1 (echo Installation failed. & pause & exit /b 1)
echo Starting Vibemotion Review... keep this window open while you review.
node server.js %OPEN%
rem 75 = updated itself, restart
if %errorlevel%==75 (set OPEN=& goto start)
pause
