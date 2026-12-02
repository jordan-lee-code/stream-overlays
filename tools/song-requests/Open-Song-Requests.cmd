@echo off
setlocal
cd /d "%~dp0"
if not exist "control_panel.py" (
    echo Extract all the files from the ZIP before opening this launcher.
    pause
    exit /b 1
)

rem Find a Python that has Tkinter, and remember the windowless "pythonw" twin of it,
rem so the app opens without a black console window behind it.
set "RUNNER="
for %%D in ("%LOCALAPPDATA%\Python" "%USERPROFILE%\AppData\Local\Python") do (
    for /f "delims=" %%P in ('dir /b /ad /o-n "%%~D\pythoncore-*" 2^>nul') do (
        if not defined RUNNER if exist "%%~D\%%P\python.exe" (
            "%%~D\%%P\python.exe" -c "import tkinter" >nul 2>&1
            if not errorlevel 1 set "RUNNER="%%~D\%%P\pythonw.exe""
        )
    )
)
if not defined RUNNER (
    py -3 -c "import tkinter" >nul 2>&1
    if not errorlevel 1 set "RUNNER=pyw -3"
)
if not defined RUNNER (
    python -c "import tkinter" >nul 2>&1
    if not errorlevel 1 set "RUNNER=pythonw"
)

if defined RUNNER (
    start "" %RUNNER% control_panel.py
    exit /b 0
)

echo.
echo  Song Requests needs Python, and it could not find a copy that works.
echo.
echo  To install it:
echo    1. Open https://www.python.org/downloads/windows/ (opening it for you now).
echo    2. Download the latest Python 3 and run the installer.
echo    3. On the first screen, tick "Add python.exe to PATH". Leave the
echo       "tcl/tk and IDLE" option ticked, because the control panel needs it.
echo    4. When it finishes, double-click this launcher again.
echo.
echo  If you already installed Python and still see this, run the installer again,
echo  choose Modify, and make sure "tcl/tk and IDLE" is ticked.
echo.
start "" "https://www.python.org/downloads/windows/"
pause
exit /b 1
