# Starts the copy of Stream Machine in a folder, with its own Python, asks it a few things, and stops it again.
param([Parameter(Mandatory)][string]$App)
$ErrorActionPreference = "Stop"
# The laid out copy is what the installer is made from, so trying it must leave nothing behind in it.
$env:PYTHONDONTWRITEBYTECODE = "1"
$python = Join-Path $App "python\python.exe"
& $python -c "import tkinter, ssl, zipfile"
if ($LASTEXITCODE -ne 0) { throw "The Python beside the app is missing something it needs." }
$data = Join-Path $env:RUNNER_TEMP ("check-" + [guid]::NewGuid())
$running = Start-Process -FilePath $python -ArgumentList "-X", "utf8", "`"$(Join-Path $App 'launcher.py')`"", "--no-browser", "--port", "18920", "--kofi-port", "18921", "--data", "`"$data`"" -PassThru -NoNewWindow
try {
    $state = $null
    foreach ($try in 1..60) {
        Start-Sleep -Seconds 1
        try { $state = Invoke-RestMethod "http://127.0.0.1:18920/api/state"; break } catch { }
    }
    if (-not $state) { throw "The app did not answer." }
    if ($state.library.Count -lt 10) { throw "The overlays are missing." }
    if (-not $state.songs.available) { throw "The song bot is missing." }
    Invoke-RestMethod "http://127.0.0.1:18920/api/games/lie/on" -Method Post -ContentType "application/json" -Body '{"on":true}' | Out-Null
    $lie = Invoke-RestMethod "http://127.0.0.1:18920/games/lie/state"
    $wheel = Invoke-RestMethod "http://127.0.0.1:18920/games/wheel/state"
    if ($null -eq $lie.rev -or $null -eq $wheel.entries) { throw "The games inside the app did not answer." }
    # Shortcut keys: given one, the installed copy must really register it with this Windows.
    Invoke-RestMethod "http://127.0.0.1:18920/api/shortcuts" -Method Post -ContentType "application/json" -Body '{"keys":{"stop":"ctrl+alt+shift+f12"}}' | Out-Null
    Start-Sleep -Seconds 4
    $keys = Invoke-RestMethod "http://127.0.0.1:18920/api/shortcuts"
    if ($keys.everywhere -ne "windows" -or $keys.failed.Count -ne 0 -or $keys.problem) { throw "The shortcut key was not registered: $($keys | ConvertTo-Json -Compress)" }
    Invoke-RestMethod "http://127.0.0.1:18920/api/shortcuts" -Method Post -ContentType "application/json" -Body '{"keys":{}}' | Out-Null
    # Its own window: opened for real on this Windows, left to draw the dashboard, and closed again.
    & $python -c "import webview, clr"
    if ($LASTEXITCODE -ne 0) { throw "The window's libraries are missing." }
    $window = & $python -X utf8 (Join-Path $App "native_window.py") "http://127.0.0.1:18920/?window=1" (Join-Path $data "window") --check
    Write-Host $window
    if ($LASTEXITCODE -ne 0 -or -not ($window -match "window ok")) { throw "The app's own window did not work." }
    $available = & $python -X utf8 -c "import sys; sys.path.insert(0, r'$App'); import native_window; print(native_window.available())"
    if ($available -ne "True") { throw "The app would not use its own window here: $available" }
    Invoke-RestMethod "http://127.0.0.1:18920/api/quit" -Method Post -ContentType "application/json" -Body '{}' | Out-Null
    if (-not $running.WaitForExit(20000)) { throw "The app did not close." }
    Write-Host "Stream Machine in $App starts, answers for its games and closes."
} finally {
    if (-not $running.HasExited) { Stop-Process -Id $running.Id -Force }
}
