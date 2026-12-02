@echo off
setlocal
cd /d "%~dp0"
if not exist "control_panel.py" (
    echo Extract all the files from the ZIP before opening this launcher.
    pause
    exit /b 1
)
for %%D in ("%LOCALAPPDATA%\Python" "%USERPROFILE%\AppData\Local\Python") do (
    for /f "delims=" %%P in ('dir /b /ad /o-n "%%~D\pythoncore-*" 2^>nul') do (
        if exist "%%~D\%%P\python.exe" (
            "%%~D\%%P\python.exe" -c "import tkinter" >nul 2>&1
            if not errorlevel 1 (
                "%%~D\%%P\python.exe" control_panel.py
                goto finished
            )
        )
    )
)
py -3 -c "import tkinter" >nul 2>&1
if not errorlevel 1 (
    py -3 control_panel.py
    goto finished
)
python -c "import tkinter" >nul 2>&1
if not errorlevel 1 (
    python control_panel.py
    goto finished
)
echo Could not start Python with Tkinter. Install Python for Windows
echo with Tcl/Tk support and try opening this launcher again.
pause
exit /b 1

:finished
if not errorlevel 1 exit /b 0
echo.
echo The app stopped with an error. See the message above.
pause
exit /b 1
