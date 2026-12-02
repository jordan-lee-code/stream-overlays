@echo off
rem Puts a "Song Requests" shortcut with the music note icon on your desktop.
set "HERE=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Song Requests.lnk')); $s.TargetPath = Join-Path $env:HERE 'Open-Song-Requests.cmd'; $s.WorkingDirectory = $env:HERE; $s.IconLocation = (Join-Path $env:HERE 'icon.ico'); $s.WindowStyle = 7; $s.Description = 'Song Requests'; $s.Save()"
if errorlevel 1 (
    echo Could not create the shortcut. You can right-click Open-Song-Requests.cmd and choose Send to, then Desktop.
    pause
    exit /b 1
)
echo A "Song Requests" shortcut is now on your desktop. Keep this folder where it is, because the shortcut opens the app from here.
pause
