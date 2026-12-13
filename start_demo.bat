@echo off
title Veillance - Edge Demo Launcher
echo ============================================================
echo   Veillance - Lancement de la demonstration 100%% Edge
echo ============================================================
echo.

cd /d "%~dp0"

REM Check if Veillance Edge server is already running on port 8000
powershell -NoProfile -Command "try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 1; exit 0 } catch { exit 1 }" >nul 2>&1
if %errorlevel%==0 (
    echo Serveur deja actif sur http://127.0.0.1:8000/ — ouverture du navigateur...
    start "" "http://127.0.0.1:8000/"
    exit /b 0
)

echo Demarrage du serveur Edge sur http://127.0.0.1:8000/ ...
echo (Fermez cette fenetre a tout moment pour arreter proprement le serveur.)
echo.

REM Open browser automatically 3 seconds after launch
start "" /b powershell -NoProfile -Command "Start-Sleep -Seconds 3; Start-Process 'http://127.0.0.1:8000/'"

REM Run server in foreground so closing window terminates Python cleanly
python -m src.api.server
pause
