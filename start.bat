@echo off
title MyHost Server
color 0A
cls

echo.
echo  =============================================
echo    MyHost - Web Hosting Management System
echo  =============================================
echo.

:: Change to project directory
cd /d "%~dp0"

:: Check if Node.js is installed
where node >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo  [ERROR] Node.js is not installed or not in PATH.
    echo  Download it from: https://nodejs.org
    echo.
    pause
    exit /b 1
)

echo  [OK] Node.js found.
echo.

:: Check if node_modules exists
if not exist "node_modules\" (
    echo  [INFO] node_modules not found. Installing all dependencies...
    call npm install
    if %ERRORLEVEL% NEQ 0 (
        echo  [ERROR] npm install failed.
        pause
        exit /b 1
    )
    echo  [OK] Dependencies installed.
    echo.
    goto :db_setup
)

:db_setup
:: Run DB setup
echo  [INFO] Setting up database...
node setup-db.js
if %ERRORLEVEL% NEQ 0 (
    echo  [WARN] Database setup had issues. Check your .env DB credentials.
)
echo.

:: ── Kill any existing process on port 3000 (clean restart) ──────────────────
echo  [INFO] Checking for existing server on port 3000...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3000 " ^| findstr "LISTENING"') do (
    echo  [INFO] Found process PID: %%a — stopping it...
    taskkill /PID %%a /F >nul 2>&1
    echo  [OK] Old server stopped.
)
echo.

:: Open browser after a short delay (in background)
echo  [INFO] Opening browser at http://localhost:3000 ...
start "" timeout /t 3 >nul
start "" "http://localhost:3000"

:: Start the server
echo  [INFO] Starting MyHost server...
echo  [INFO] Press Ctrl+C to stop the server.
echo.
echo  =============================================
echo    Visit: http://localhost:3000
echo  =============================================
echo.

node server.js

echo.
echo  [INFO] Server stopped.
pause
