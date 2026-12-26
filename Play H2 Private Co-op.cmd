@echo off
where.exe node.exe >nul 2>nul
if errorlevel 1 (
    echo Install Node.js LTS from https://nodejs.org/en/download then open this file again.
    pause
    exit /b 1
)
node "%~dp0coop.mjs" play "%~dp0.."
if errorlevel 1 pause
