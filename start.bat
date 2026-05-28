@echo off
title T-WAKAS HARDWARE POS
chcp 65001 >nul

echo =============================================
echo   T-WAKAS HARDWARE POS - Starting Services
echo =============================================
echo.

:: Paths
set PGBIN=C:\Program Files\PostgreSQL\16\bin
set PGDATA=C:\Program Files\PostgreSQL\16\data
set PHPBIN=C:\wamp64\bin\php\php8.2.26
set PATH=%PATH%;%PGBIN%;%PHPBIN%
set PGPASSWORD=postgres

:: ── 1. PostgreSQL ──────────────────────────────────────────────────────────
echo [1/3] Starting PostgreSQL...
pg_ctl status -D "%PGDATA%" >nul 2>&1
if errorlevel 1 (
    :: Remove stale pid file if present
    if exist "%PGDATA%\postmaster.pid" del /f "%PGDATA%\postmaster.pid"
    pg_ctl start -D "%PGDATA%" -l "%PGDATA%\pg.log" -w
    if errorlevel 1 (
        echo ERROR: Could not start PostgreSQL. Check %PGDATA%\log\
        pause
        exit /b 1
    )
    echo     PostgreSQL started.
) else (
    echo     PostgreSQL already running.
)

:: ── 2. PHP API ─────────────────────────────────────────────────────────────
echo [2/3] Starting PHP API on port 8000...
taskkill /fi "WINDOWTITLE eq T-WAKAS PHP API" /f >nul 2>&1
start "T-WAKAS PHP API" /min cmd /c "set PATH=%PATH%;%PGBIN%;%PHPBIN% && set PGPASSWORD=postgres && cd /d "%~dp0backend" && php -S 0.0.0.0:8000 index.php"

timeout /t 2 /nobreak >nul

:: ── 3. Vite frontend ───────────────────────────────────────────────────────
echo [3/3] Starting Frontend on port 5173...
taskkill /fi "WINDOWTITLE eq T-WAKAS Frontend" /f >nul 2>&1
start "T-WAKAS Frontend" /min cmd /c "cd /d "%~dp0frontend" && npm run dev"

timeout /t 5 /nobreak >nul

echo.
echo =============================================
echo   All services started!
echo   Open  : http://localhost:5173
echo   Login : admin / admin123
echo =============================================
echo.
start http://localhost:5173
