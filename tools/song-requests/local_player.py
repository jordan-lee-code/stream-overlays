"""Talks to the Spotify desktop app on a Windows computer through Windows' own media session, the one behind the volume flyout's
song card, so that skipping, pausing and reading the song playing cost Spotify's web service nothing. It needs no sign-in and no
setup, and only the Spotify session is touched, never other players or the keyboard's media keys.

The bot uses this when it can and goes back to Spotify's web service when it cannot, so everything works as before on Linux and
macOS, or when Spotify is not open on this computer. Volume, searching and the queue are not available this way and stay on the
web service. Python can only reach the media session through PowerShell, so a small PowerShell program is kept running and sent
one line at a time. It is held here as text, because an update can only add program files of the kinds the app already knows."""
import base64
import json
import os
import queue
import subprocess
import sys
import threading

ANSWER_WITHIN = 5.0     # seconds to wait for the helper before giving up on one request
FIRST_ANSWER_WITHIN = 25.0   # PowerShell can take a while to start the first time, especially with security software watching it
ACTIONS = ("status", "play", "pause", "toggle", "next", "previous")

HELPER = r"""
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
function Wait-For($operation, [Type]$type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
    if (-not $task.Wait(3000)) { throw 'Windows did not answer' }
    return $task.Result
}
$manager = Wait-For ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
while ($null -ne ($line = [Console]::ReadLine())) {
    $id = $null
    try {
        if ($line.Length -gt 256) { throw 'Too long' }
        $request = $line | ConvertFrom-Json
        $id = [string]$request.id
        if ($request.action -cnotin @('status', 'play', 'pause', 'toggle', 'next', 'previous')) { throw 'Unknown request' }
        $sessions = @($manager.GetSessions() | Where-Object { $_.SourceAppUserModelId -match '(?i)spotify' })
        $session = $sessions | Sort-Object { if ($_.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing') { 0 } else { 1 } } | Select-Object -First 1
        if (-not $session) { $result = @{ id = $id; ok = $true; found = $false } }
        else {
            $before = $session.GetPlaybackInfo().PlaybackStatus.ToString()
            $did = $request.action
            if ($did -ceq 'toggle') { $did = if ($before -eq 'Playing') { 'pause' } else { 'play' } }
            $accepted = $null
            if ($did -ceq 'play' -and $before -ne 'Playing') { $accepted = Wait-For ($session.TryPlayAsync()) ([bool]) }
            if ($did -ceq 'pause' -and $before -eq 'Playing') { $accepted = Wait-For ($session.TryPauseAsync()) ([bool]) }
            if ($did -ceq 'next') { $accepted = Wait-For ($session.TrySkipNextAsync()) ([bool]) }
            if ($did -ceq 'previous') { $accepted = Wait-For ($session.TrySkipPreviousAsync()) ([bool]) }
            $now = [DateTimeOffset]::UtcNow
            $properties = Wait-For ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
            $timeline = $session.GetTimelineProperties()
            $status = $session.GetPlaybackInfo().PlaybackStatus.ToString()
            $duration = [Math]::Max(0, ($timeline.EndTime - $timeline.StartTime).TotalMilliseconds)
            $position = [Math]::Max(0, ($timeline.Position - $timeline.StartTime).TotalMilliseconds)
            if ($status -eq 'Playing') { $position += [Math]::Max(0, ($now - $timeline.LastUpdatedTime).TotalMilliseconds) }
            if ($duration -gt 0) { $position = [Math]::Min($position, $duration) }
            $result = @{ id = $id; ok = $true; found = $true; did = [string]$did; before = $before; accepted = $accepted; status = $status
                         title = [string]$properties.Title; artist = [string]$properties.Artist; album = [string]$properties.AlbumTitle
                         duration_ms = [Math]::Round($duration); position_ms = [Math]::Round($position) }
        }
    } catch { $result = @{ id = $id; ok = $false; error = 'Windows could not do that' } }
    [Console]::Out.WriteLine(($result | ConvertTo-Json -Compress -Depth 3))
    [Console]::Out.Flush()
}
"""


class LocalError(Exception):
    """The helper could not be used. uncertain is True when a command may have reached Spotify before it failed, in which case
    it must not be sent again by another route, because a skip repeated is a song lost."""

    def __init__(self, message, uncertain=False):
        super().__init__(message)
        self.uncertain = uncertain


def launch_helper():
    """Start the PowerShell helper with no window. Raises OSError when there is no PowerShell to start."""
    shell = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
    encoded = base64.b64encode(HELPER.encode("utf-16-le")).decode("ascii")
    return subprocess.Popen([shell, "-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def available():
    return sys.platform == "win32"


class LocalSpotify:
    """One long-running helper, asked one thing at a time. Only the bot's chat thread uses it, and the lock only guards against
    that ever changing."""

    def __init__(self, launch=launch_helper, timeout=ANSWER_WITHIN, first_timeout=FIRST_ANSWER_WITHIN):
        self.launch, self.timeout, self.first_timeout, self.warm = launch, timeout, max(first_timeout, timeout), False
        self.child, self.lines, self.number = None, queue.Queue(), 0
        self.lock = threading.Lock()

    def start(self):
        child = self.launch()
        self.lines = lines = queue.Queue()

        def read():
            for raw in child.stdout:
                lines.put(raw)
            lines.put(None)                    # the helper has ended
        threading.Thread(target=read, daemon=True, name="local-spotify").start()
        self.child = child

    def stop(self):
        child, self.child, self.warm = self.child, None, False
        if child is None:
            return
        try:
            child.stdin.close()
        except OSError:
            pass
        try:
            child.kill()
        except OSError:
            pass

    close = stop

    def ask(self, action):
        """Send one request and return the helper's answer. Raises LocalError."""
        if action not in ACTIONS:
            raise ValueError(action)
        with self.lock:
            if self.child is None:
                try:
                    self.start()
                except OSError as error:
                    raise LocalError(f"Spotify on this computer couldn't be reached: {error}") from None
            self.number += 1
            wanted = str(self.number)
            try:
                self.child.stdin.write((json.dumps({"id": wanted, "action": action}) + "\n").encode())
                self.child.stdin.flush()
            except OSError:
                self.stop()
                raise LocalError("The Windows helper had stopped.") from None
            while True:
                try:
                    raw = self.lines.get(timeout=self.timeout if self.warm else self.first_timeout)
                except queue.Empty:
                    self.stop()
                    raise LocalError("Windows didn't answer in time.", uncertain=action not in ("status",)) from None
                if raw is None:
                    self.stop()
                    raise LocalError("The Windows helper stopped.", uncertain=action not in ("status",))
                try:
                    answer = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(answer, dict) or answer.get("id") != wanted:
                    continue                    # an answer to something already given up on
                if answer.get("ok") is not True:
                    raise LocalError(answer.get("error") or "Windows could not do that.", uncertain=action not in ("status",))
                self.warm = True
                return answer

    def get_ready(self):
        """Start the helper and wait for its first answer, so the first real request does not have to. Run in the background."""
        try:
            self.ask("status")
        except LocalError:
            pass

    def song(self):
        """What Spotify on this computer is playing: {title, artist, playing, position_ms, duration_ms}, or None when it is not open."""
        answer = self.ask("status")
        if not answer.get("found"):
            return None
        return {"title": answer.get("title", ""), "artist": answer.get("artist", ""), "playing": answer.get("status") == "Playing",
                "position_ms": int(answer.get("position_ms") or 0), "duration_ms": int(answer.get("duration_ms") or 0)}

    def command(self, action):
        """Press a button in Spotify on this computer. Returns what was done, "play" or "pause" or the action itself, when Spotify
        took it, None when Spotify is not open or refused. Raises LocalError when it is not known whether it was done."""
        answer = self.ask(action)
        if not answer.get("found"):
            return None
        did = answer.get("did") or action
        if did == "play" and answer.get("before") == "Playing":
            return did                           # already playing, so there was nothing to do
        if did == "pause" and answer.get("before") != "Playing":
            return did
        return did if answer.get("accepted") is True else None


def same_song(local, item):
    """Whether the song Windows reports is the one in a Spotify player reading. Windows gives the title and the artist as text and
    no link, so they are compared as text, loosely on the artist because Windows may show only the first of several."""
    if not local or not item:
        return False
    title = (local.get("title") or "").strip().casefold()
    if not title or title != (item.get("name") or "").strip().casefold():
        return False
    artist = (local.get("artist") or "").strip().casefold()
    names = [(a.get("name") or "").strip().casefold() for a in item.get("artists") or []]
    if not artist or not any(names):
        return True
    return any(name and (name in artist or artist in name) for name in names)
