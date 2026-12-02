@echo off
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
    py -3 song_requests.py %*
) else (
    python song_requests.py %*
)
if errorlevel 1 pause
