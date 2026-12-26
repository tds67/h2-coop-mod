@echo off
setlocal
where.exe node.exe >nul 2>nul
if errorlevel 1 (
    echo Install Node.js LTS from https://nodejs.org/en/download then open this file again.
    pause
    exit /b 1
)
node "%~dp0coop.mjs" doctor "%~dp0.."
set "result=%errorlevel%"
pause
exit /b %result%
