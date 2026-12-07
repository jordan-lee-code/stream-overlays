"""Doing things without the dashboard: from a Stream Deck button, or a key pressed while a game has the keyboard.

Every action has a private address on this computer that does it, which a Stream Deck or anything else can call. The
address holds a secret made on this computer, so another website cannot press your buttons.

Keys that work from anywhere are listened for by a small program of their own (hotkey_worker.py), on Windows and on Linux
with X11. Where the system does not allow an app to do that, such as Wayland and macOS, the address can be given to a
shortcut made in the system's own settings."""
import json
import os
import secrets
import subprocess
import sys
import threading
from pathlib import Path

MODIFIERS = ("ctrl", "alt", "shift", "super")
NAMED = ("space", "insert", "delete", "home", "end", "pageup", "pagedown", "left", "right", "up", "down")
KEYS = tuple("abcdefghijklmnopqrstuvwxyz0123456789") + tuple(f"f{n}" for n in range(1, 25)) + tuple(f"numpad{n}" for n in range(10)) + NAMED
WORKER = Path(__file__).resolve().parent / "hotkey_worker.py"


def parse(combo):
    """("ctrl+alt+s") -> (("ctrl", "alt"), "s"), or a ValueError saying why it cannot be used."""
    parts = [p.strip() for p in str(combo).lower().split("+") if p.strip()]
    if not parts:
        raise ValueError("Press the keys you want.")
    mods, key = parts[:-1], parts[-1]
    if key not in KEYS or any(m not in MODIFIERS for m in mods) or len(set(mods)) != len(mods):
        raise ValueError(f"{combo} is not a shortcut that can be used.")
    # A plain letter taken from every program would stop you typing it. F13 and up are on no ordinary keyboard.
    spare = key.startswith("f") and key[1:].isdigit() and int(key[1:]) >= 13
    if not spare and not set(mods) & {"ctrl", "alt", "super"}:
        raise ValueError("Use Ctrl, Alt or the Windows key with it, so it does not take an ordinary key from your game.")
    return tuple(m for m in MODIFIERS if m in mods), key


def system(platform=None, env=None):
    """"windows", "x11", or "" where an app cannot listen for keys everywhere."""
    platform, env = platform or sys.platform, os.environ if env is None else env
    if platform.startswith("win"):
        return "windows"
    if platform.startswith("linux") and env.get("DISPLAY") and not env.get("WAYLAND_DISPLAY") and env.get("XDG_SESSION_TYPE") != "wayland":
        return "x11"
    return ""


class Shortcuts:
    def __init__(self, settings, logins, run, start=subprocess.Popen, where=system):
        self.settings, self.logins, self.run, self.start_program, self.where = settings, logins, run, start, where
        self.lock = threading.RLock()
        self.process = None
        self.failed, self.problem = [], ""
        self.running = False

    def key(self):
        with self.lock:
            found = self.logins.get("shortcuts")
            if not found:
                found = {"key": secrets.token_urlsafe(18)}
                self.logins.set("shortcuts", found)
            return found["key"]

    def config(self):
        return self.settings.get("shortcuts", {})

    def save(self, sent):
        kept, used = {}, {}
        for action, combo in sent.items():
            if not combo:
                continue
            mods, key = parse(combo)
            written = "+".join(mods + (key,))
            if written in used:
                raise ValueError(f"{written} is given to two things.")
            used[written] = action
            kept[str(action)[:80]] = written
        self.settings.set("shortcuts", kept)
        if self.running:
            self.listen()

    def status(self):
        return {"keys": self.config(), "everywhere": self.where(), "failed": self.failed, "problem": self.problem}

    # ---- listening ----------------------------------------------------------------------------------------------------

    def begin(self):
        self.running = True
        self.listen()

    def listen(self):
        """(Re)starts the program that listens, if there is anything to listen for."""
        with self.lock:
            self.close_program()
            self.failed, self.problem = [], ""
            bindings = self.config()
            if not bindings or not self.where():
                return
            try:
                process = self.start_program([sys.executable, "-B", "-X", "utf8", str(WORKER), self.where()], stdin=subprocess.PIPE,
                                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8",
                                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                process.stdin.write(json.dumps({"bindings": bindings}) + "\n")
                process.stdin.flush()
            except OSError as error:
                self.problem = f"Shortcut keys could not be listened for. {error}"[:200]
                return
            self.process = process
            threading.Thread(target=self.hear, args=(process,), daemon=True).start()

    def hear(self, process):
        for line in process.stdout:
            try:
                said = json.loads(line)
                if "failed" in said:
                    self.failed = list(said["failed"])
                    self.problem = said.get("problem", "")
                elif said.get("pressed") in self.config():
                    self.run(said["pressed"])
            except (ValueError, OSError, KeyError) as error:
                self.problem = str(error)[:200]

    def close_program(self):
        process, self.process = self.process, None
        if process:
            try:
                process.kill()
                process.wait(timeout=5)
            except (OSError, subprocess.SubprocessError):
                pass

    def close(self):
        self.running = False
        with self.lock:
            self.close_program()
