"""The dashboard in a window of its own, as an app has: no address bar and no tabs, so there is no address to read off a shared
screen and it is never one tab among the ones being shown. The Windows installer's copy draws it itself, with Windows' own
WebView2 (see native_window.py). Otherwise it is drawn by a browser already on the computer that can do this (Edge, Chrome,
Chromium or Brave), with a profile of its own so that it stays apart from the person's browsing.

Closing the window either minimises the app to the taskbar, where it carries on, or quits it, as you choose. While you
are live it never quits that way, because the overlays on stream come from here. The window says for itself when it is
closed, since on a Mac the browser carries on running after its last window has gone."""
import os
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path
from urllib.parse import urlsplit

import native_window

HANDED_OVER = 5          # a browser that returns this quickly passed the window to one already running, so it says nothing
SETTLE = 5               # seconds after the window says it is going, for it to come back: a reload says the same
# The only places the window sends to your usual browser, where you are already signed in to them.
OUTSIDE = ("twitch.tv", "www.twitch.tv", "dev.twitch.tv", "clips.twitch.tv", "developer.spotify.com", "accounts.spotify.com")


def candidates(platform=None, env=None):
    """Where a browser that can open an app window may be, likeliest first."""
    platform, env = platform or sys.platform, os.environ if env is None else env
    if platform.startswith("win"):
        roots = [env.get(k) for k in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")]
        tails = ("Microsoft/Edge/Application/msedge.exe", "Google/Chrome/Application/chrome.exe",
                 "BraveSoftware/Brave-Browser/Application/brave.exe", "Chromium/Application/chrome.exe")
        return [str(Path(root) / tail) for tail in tails for root in roots if root]
    if platform == "darwin":
        folders = ["/Applications"] + ([f"{env['HOME']}/Applications"] if env.get("HOME") else [])
        return [f"{folder}/{name}.app/Contents/MacOS/{name}"
                for name in ("Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium") for folder in folders]
    return ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge",
            "microsoft-edge-stable", "brave-browser"]


def find(places=None, which=shutil.which):
    for place in candidates() if places is None else places:
        found = which(place)
        if found:
            return found
    return None


def command(browser, address, profile):
    return [browser, f"--app={address}", f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check", "--disk-cache-size=52428800",
            "--window-size=1320,900", "--class=StreamMachine"]


def outside(address, opener=webbrowser.open):
    """Open one of the few outside pages the dashboard links to in the person's usual browser."""
    parts = urlsplit(str(address))
    if parts.scheme != "https" or parts.hostname not in OUTSIDE:
        raise ValueError("The window only opens Twitch's and Spotify's own pages.")
    opener(str(address))


class Window:
    def __init__(self, profile, closes, quit, park, seen, browser=find, run=subprocess.Popen, clock=time.time,
                 wait=time.sleep, native=native_window.available, front=native_window.front):
        self.profile = Path(profile)
        # What closing should do just now ("quit" or "taskbar"), how to do each, and when a dashboard last asked anything.
        self.closes, self.quit, self.park, self.seen = closes, quit, park, seen
        self.browser, self.run, self.clock, self.wait = browser, run, clock, wait
        self.process, self.parked = None, None
        self.native, self.front = native, front
        self.own = False                       # the window that is open is the app's own, not a browser's
        self.up, self.closing = False, False
        self.lock = threading.Lock()

    def open(self, address):
        """Open the dashboard. Returns True when it is in a window of its own, False when it had to be an ordinary tab."""
        self.unpark()
        if self.native() and self.open_own(address):
            return True
        found = self.browser()
        if not found:
            webbrowser.open(address)
            return False
        self.profile.mkdir(parents=True, exist_ok=True)
        quiet = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
        try:
            process = self.run(command(found, address + "?window=1", self.profile.resolve()), **quiet)
        except OSError:
            webbrowser.open(address)
            return False
        self.up = True
        if self.process is None or self.process.poll() is not None:
            self.process = process
            threading.Thread(target=self.watch, args=(process,), daemon=True).start()
        return True

    def open_own(self, address):
        running = self.process is not None and self.process.poll() is None
        if running and self.own and self.front():
            self.up = True
            return True
        self.profile.mkdir(parents=True, exist_ok=True)
        try:
            process = self.run(native_window.command(address + "?window=1", self.profile.resolve() / "own"),
                               stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError:
            return False
        self.up, self.own, self.process = True, True, process
        threading.Thread(target=self.watch_own, args=(process, address), daemon=True).start()
        return True

    def watch_own(self, process, address):
        """Its own window ending is it being closed, unless it never managed to open, when a browser is used instead."""
        began = self.clock()
        code = process.wait()
        if self.process is not process:
            return
        if code and self.clock() - began < HANDED_OVER and not self.closing:
            self.native, self.own, self.process = (lambda: False), False, None
            self.open(address)
        else:
            self.closed()

    def watch(self, process):
        """A browser that ends has taken its window with it, even when the window had no time to say so."""
        began = self.clock()
        process.wait()
        if self.clock() - began >= HANDED_OVER:
            self.closed()

    def closed(self):
        """The window has gone, or is reloading. Wait to see which, then do what closing is set to do."""
        if self.closing or not self.up:
            return
        gone = self.clock()
        self.wait(SETTLE)
        with self.lock:                      # the window and its browser can both report the same closing
            if self.closing or not self.up or self.seen() > gone + 1:
                return
            self.up = False
        if self.closes() == "quit":
            self.quit()
        else:
            self.parked = self.park()

    def unpark(self):
        if self.parked and self.parked.poll() is None:
            self.parked.terminate()
        self.parked = None

    def close(self):
        """The app is stopping, so its window and its place in the taskbar go with it."""
        self.closing = True
        self.unpark()
        if self.process and self.process.poll() is None:
            self.process.terminate()
