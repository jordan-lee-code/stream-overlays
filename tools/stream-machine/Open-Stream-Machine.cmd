@echo off
setlocal
cd /d "%~dp0"
if not exist "stream_machine.py" (
    echo Extract all the files from the ZIP before opening this launcher.
    pause
    exit /b 1
)

set "RUNNER="
py -3 -c "import sys; sys.exit(sys.version_info < (3, 8))" >nul 2>&1
if not errorlevel 1 set "RUNNER=py -3"
if not defined RUNNER (
    python -c "import sys; sys.exit(sys.version_info < (3, 8))" >nul 2>&1
    if not errorlevel 1 set "RUNNER=python"
)

if defined RUNNER (
    %RUNNER% -X utf8 stream_machine.py
    if errorlevel 1 pause
    exit /b
)

echo.
echo  Stream Machine needs Python, and it could not find a copy that works.
echo.
echo  To install it:
echo    1. Open https://www.python.org/downloads/windows/ (opening it for you now).
echo    2. Download the latest Python 3 and run the installer.
echo    3. On the first screen, tick "Add python.exe to PATH".
echo    4. When it finishes, double-click this launcher again.
echo.
start "" "https://www.python.org/downloads/windows/"
pause
exit /b 1
