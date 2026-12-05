@echo off
setlocal
cd /d "%~dp0"
if not exist "launcher.py" (
    echo Extract all the files from the ZIP before opening this launcher.
    pause
    exit /b 1
)

set "RUNNER="
rem A Python with Tkinter is preferred, since it gives the app its place in the taskbar, and any recent one will run it.
for %%N in (tkinter sys) do (
    if not defined RUNNER (
        py -3 -c "import sys, %%N; sys.exit(sys.version_info < (3, 9))" >nul 2>&1
        if not errorlevel 1 set "RUNNER=py -3"
    )
    if not defined RUNNER (
        python -c "import sys, %%N; sys.exit(sys.version_info < (3, 9))" >nul 2>&1
        if not errorlevel 1 set "RUNNER=python"
    )
)

rem The windowless twin of that Python, so the app opens without a black console window behind it.
if "%RUNNER%"=="py -3" set "QUIET=pyw -3"
if "%RUNNER%"=="python" set "QUIET=pythonw"

if defined RUNNER (
    start "" %QUIET% -X utf8 launcher.py
    exit /b 0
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
