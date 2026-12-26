@echo off
setlocal
where.exe node.exe >nul 2>nul
if errorlevel 1 (
    echo Install Node.js LTS from https://nodejs.org/en/download then open this file again.
    goto failed
)
node "%~dp0coop.mjs" install campaign "%~dp0.."
if errorlevel 1 goto failed
if exist "%~dp0..\mods\specops\info.json" (
    node "%~dp0coop.mjs" install specops "%~dp0.."
    if errorlevel 1 goto failed
)
if exist "%~dp0..\mods\survival\info.json" (
    node "%~dp0coop.mjs" install survival "%~dp0.."
    if errorlevel 1 goto failed
)
if not exist "%~dp0..\mods\specops\info.json" echo Spec Ops skipped. To add it, see README.md.
if not exist "%~dp0..\mods\survival\info.json" echo Survival skipped. To add it, see README.md.
echo Open Play H2 Private Co-op.cmd, then choose Private Co-op in the game.
pause
exit /b 0
:failed
pause
exit /b 1
