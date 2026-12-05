"""The dashboard in a window of its own, as an app has: no address bar and no tabs, so there is no address to read off a shared
screen and it is never one tab among the ones being shown. It is drawn by a browser already on the computer that can do
this (Edge, Chrome, Chromium or Brave), with a profile of its own so that it stays apart from the person's browsing.

Closing the window stops the app, as closing any app does, with one exception: never while you are live, because the
overlays on stream come from here. Opening the app again then brings the window back."""
import os
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path
from urllib.parse import urlsplit

HANDED_OVER = 5          # a browser that returns this quickly passed the window to one already running, so it says nothing
SETTLE = 6               # seconds after the window goes, for another dashboard to make itself heard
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
        return [f"/Applications/{name}.app/Contents/MacOS/{name}"
                for name in ("Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium")]
    return ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"]


def find(places=None, which=shutil.which):
    for place in candidates() if places is None else places:
        found = which(place)
        if found:
            return found
    return None


def command(browser, address, profile):
    return [browser, f"--app={address}", f"--user-data-dir={profile}", "--no-first-run", "--no-default-browser-check",
            "--window-size=1320,900", "--class=StreamMachine"]


def outside(address, opener=webbrowser.open):
    """Open one of the few outside pages the dashboard links to in the person's usual browser."""
    parts = urlsplit(str(address))
    if parts.scheme != "https" or parts.hostname not in OUTSIDE:
        raise ValueError("The window only opens Twitch's and Spotify's own pages.")
    opener(str(address))


class Window:
    def __init__(self, profile, stays, quit, seen, browser=find, run=subprocess.Popen, clock=time.time, wait=time.sleep):
        self.profile = Path(profile)
        self.stays, self.quit, self.seen = stays, quit, seen       # why not to quit, how to quit, when a dashboard last asked
        self.browser, self.run, self.clock, self.wait = browser, run, clock, wait
        self.process, self.closing = None, False

    def open(self, address):
        """Open the dashboard. Returns True when it is in a window of its own, False when it had to be an ordinary tab."""
        found = self.browser()
        if not found:
            webbrowser.open(address)
            return False
        self.profile.mkdir(parents=True, exist_ok=True)
        quiet = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
        try:
            process = self.run(command(found, address, self.profile.resolve()), **quiet)
        except OSError:
            webbrowser.open(address)
            return False
        if self.process is None or self.process.poll() is not None:
            self.process = process
            threading.Thread(target=self.watch, args=(process,), daemon=True).start()
        return True

    def watch(self, process):
        began = self.clock()
        process.wait()
        gone = self.clock()
        if self.closing or gone - began < HANDED_OVER:
            return
        self.wait(SETTLE)
        if not self.closing and self.seen() <= gone + 1 and not self.stays():
            self.quit()

    def close(self):
        """The app is stopping, so its window goes with it."""
        self.closing = True
        if self.process and self.process.poll() is None:
            self.process.terminate()
