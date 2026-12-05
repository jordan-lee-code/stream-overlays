"""Reading tips, cheers and the like aloud. The sound is made by the computer's own voice, so nothing anybody typed leaves
the computer, and it is only made when an alert actually asks for it.

What is read was typed by a viewer, so it is treated with care: it reaches the voice through a file and never through a
command line, addresses are not spelled out, and a message with a word you have listed is not read at all."""
import collections
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

KINDS = {"cheer-latest": "bits", "tip-latest": "tips", "subscriber-latest": "subs", "redemption-latest": "points"}
LONGEST = 300
KEPT = 60
CHEERMOTE = re.compile(r"\b[A-Za-z]{2,25}\d{1,7}\b")
LINK = re.compile(r"\b(?:https?://|www\.)\S+|\b\S+\.(?:com|net|org|tv|gg|io|co\.uk)\b\S*", re.I)
DEFAULTS = {"on": False, "bits": 100, "tips": 1, "subs": True, "points": False, "blocked": ""}
WINDOWS = ("Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
           "$s.SetOutputToWaveFile($env:SM_OUT); $s.Speak([IO.File]::ReadAllText($env:SM_IN)); $s.Dispose()")


def engine(platform=None, which=shutil.which):
    """The computer's own voice, as (name, program), or None."""
    platform = platform or sys.platform
    if platform.startswith("win"):
        found = which("powershell")
        return ("windows", found) if found else None
    if platform == "darwin":
        found = which("say")
        return ("mac", found) if found else None
    found = which("espeak-ng") or which("espeak")
    return ("espeak", found) if found else None


def command(voice, text_file, sound_file):
    """The command that turns the words in one file into sound in another, and what to add to its surroundings."""
    name, program = voice
    if name == "windows":
        return [program, "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", WINDOWS], {"SM_IN": text_file, "SM_OUT": sound_file}
    if name == "mac":
        return [program, "-f", text_file, "-o", sound_file, "--file-format=WAVE", "--data-format=LEI16@22050"], {}
    return [program, "-f", text_file, "-w", sound_file], {}


def readable(message, blocked=""):
    """A viewer's message as it should be read, or nothing when it should not be."""
    text = "".join(c for c in str(message) if c.isprintable())
    text = LINK.sub(" a link ", CHEERMOTE.sub(" ", text))
    text = " ".join(text.split())[:LONGEST]
    low = text.lower()
    for word in (w.strip().lower() for w in str(blocked).split(",")):
        if word and word in low:
            return ""
    return text


class Speech:
    def __init__(self, settings, find=engine, run=subprocess.run):
        self.settings, self.find, self.run = settings, find, run
        self.waiting = collections.OrderedDict()      # token -> [words, sound or None]
        self.lock = threading.Lock()
        self.problem = ""

    def config(self):
        return dict(DEFAULTS, **self.settings.get("speech", {}))

    def save(self, sent):
        kept = dict(self.config())
        for key in ("on", "subs", "points"):
            if key in sent:
                kept[key] = sent[key] is True
        for key in ("bits", "tips"):
            if key in sent:
                if not isinstance(sent[key], int) or not 0 <= sent[key] <= 1000000:
                    raise ValueError("Give the smallest amount as a whole number.")
                kept[key] = sent[key]
        if "blocked" in sent:
            kept["blocked"] = str(sent["blocked"])[:2000]
        self.settings.set("speech", kept)

    def status(self):
        return dict(self.config(), voice=bool(self.find()), problem=self.problem)

    def words(self, listener, event):
        """What would be read for something that happened, or nothing."""
        config = self.config()
        kind = KINDS.get(listener)
        if not config["on"] or not kind or event.get("isCommunityGift"):
            return ""
        amount = event.get("amount", 0)
        if kind in ("bits", "tips") and not amount >= config[kind]:
            return ""
        if kind in ("subs", "points") and not config[kind]:
            return ""
        message = readable(event.get("message", ""), config["blocked"])
        if not message:
            return ""
        name = readable(event.get("name", ""), config["blocked"]) or "Someone"
        return f"{name} says: {message}"[:LONGEST]

    def offer(self, words):
        token = secrets.token_urlsafe(12)
        with self.lock:
            self.waiting[token] = [words, None]
            while len(self.waiting) > KEPT:
                self.waiting.popitem(last=False)
        return f"/speech/{token}"

    def decorate(self, listener, event):
        """Give an event the address its message can be heard at, before the overlays are told of it."""
        words = self.words(listener, event)
        if words and self.find():
            event["speech"] = self.offer(words)

    def sound(self, token):
        with self.lock:
            kept = self.waiting.get(token)
        if not kept:
            raise KeyError(token)
        if kept[1] is None:
            kept[1] = self.make(kept[0])
        return kept[1]

    def make(self, words):
        voice = self.find()
        if not voice:
            raise ValueError("This computer has no voice to read with.")
        with tempfile.TemporaryDirectory() as folder:
            text, sound = Path(folder) / "words.txt", Path(folder) / "sound.wav"
            text.write_text(words, encoding="utf-8-sig" if voice[0] == "windows" else "utf-8")
            line, extra = command(voice, str(text), str(sound))
            try:
                done = self.run(line, env=dict(os.environ, **extra), capture_output=True, timeout=25,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                if done.returncode != 0 or not sound.is_file():
                    raise OSError((done.stderr or b"").decode("utf-8", "replace")[:200])
                self.problem = ""
                return sound.read_bytes()
            except (OSError, subprocess.SubprocessError) as error:
                self.problem = f"The computer's voice did not work. {error}"[:300]
                raise ValueError(self.problem) from None
