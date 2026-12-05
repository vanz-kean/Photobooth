@echo off
:: Ctrl + Snap Booth Launcher
:: Starts the Node.js server and opens Chrome in kiosk mode on the guest view

title Ctrl + Snap Booth

:: Get the directory this script is in
set "SCRIPT_DIR=%~dp0"
set "APP_DIR=%SCRIPT_DIR%ctrl-snap"

:: Check if Node.js is available
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo.
    echo ERROR: Node.js not found in PATH.
    echo Please install Node.js 20+ from https://nodejs.org/
    echo.
    pause
    exit /b 1
)

:: Check if we're in the right directory
if not exist "%APP_DIR%\package.json" (
    echo.
    echo ERROR: Could not find ctrl-snap\package.json
    echo Expected at: %APP_DIR%
    echo.
    pause
    exit /b 1
)

:: Change to app directory
cd /d "%APP_DIR%"

:: Install dependencies if node_modules missing
if not exist "node_modules" (
    echo Installing dependencies...
    npm install
    if %errorlevel% neq 0 (
        echo.
        echo ERROR: npm install failed
        echo.
        pause
        exit /b 1
    )
)

:: Initialize database if needed
if not exist "data\booth.db" (
    echo Initializing database...
    node scripts/init-db.js
    if %errorlevel% neq 0 (
        echo.
        echo WARNING: Database initialization failed (may already exist)
    )
)

:: Start the server in background
echo Starting Ctrl + Snap server...
start "Ctrl + Snap Server" /min cmd /c "node server/index.js"

:: Wait a moment for server to start
timeout /t 3 /nobreak >nul

:: Get local IP for iPad connection
for /f "tokens=2 delims=[]" %%a in ('ping -n 1 -4 "%computername%" ^| find "["') do set LOCAL_IP=%%a

echo.
echo ========================================
echo Ctrl + Snap Booth is starting...
echo ========================================
echo.
echo Server: http://localhost:3000
echo Guest view (laptop):  http://localhost:3000/guest
echo Guest view (iPad):    http://%LOCAL_IP%:3000/guest
echo Operator view:        http://localhost:3000/operator
echo.
echo Opening guest view in Chrome kiosk mode...
echo.

:: Open Chrome in kiosk mode on guest view
:: Adjust Chrome path if needed
set "CHROME_PATH=C:\Program Files\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME_PATH%" set "CHROME_PATH=C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"

if exist "%CHROME_PATH%" (
    start "" "%CHROME_PATH%" --kiosk --no-first-run --disable-infobars --disable-session-crashed-bubble "http://localhost:3000/guest"
) else (
    echo WARNING: Chrome not found at default location.
    echo Please open http://localhost:3000/guest manually in full screen.
)

echo.
echo ========================================
echo Booth is ready!
echo Press Ctrl+C in the server window to stop.
echo ========================================
echo.

:: Keep this window open so you can see server logs
echo This window shows the launcher. The server runs in a separate minimized window.
echo Close the "Ctrl + Snap Server" window to stop the booth.
pause