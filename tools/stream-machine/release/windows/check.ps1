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
    $games = Invoke-RestMethod "http://127.0.0.1:18920/api/games"
    if (-not $games.node) { throw "Node.js beside the app was not found." }
    $on = Invoke-RestMethod "http://127.0.0.1:18920/api/games/lie/on" -Method Post -ContentType "application/json" -Body '{"on":true}'
    Start-Sleep -Seconds 3
    $games = Invoke-RestMethod "http://127.0.0.1:18920/api/games"
    if (-not $games.lie.running -or -not $games.lie.health) { throw "Two Truths did not start: $($games.lie.log -join ' ')" }
    Invoke-RestMethod "http://127.0.0.1:18920/api/quit" -Method Post -ContentType "application/json" -Body '{}' | Out-Null
    if (-not $running.WaitForExit(20000)) { throw "The app did not close." }
    Write-Host "Stream Machine in $App starts, runs a game and closes."
} finally {
    if (-not $running.HasExited) { Stop-Process -Id $running.Id -Force }
}
