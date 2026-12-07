"""Text to speech, for everything in the app that reads something aloud: alerts, bit alerts and point redeems. The sound is
made on this computer, by the natural voices once they are downloaded and by the computer's own voice until then, so
nothing anybody typed leaves it. It plays through browser sources, which is how OBS hears it.

What is read was typed by a viewer, so it is treated with care: it never passes through a shell, addresses are not spelled
out, and a message with a word you have listed is not read at all.

Which kind of voice reads somebody is what they chose with `!tts voice`, or else the one that goes with their pronouns."""
import collections
import functools
import io
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import wave
from pathlib import Path

import blocklist
import naturalvoice

KINDS = {"cheer-latest": "bits", "tip-latest": "tips", "subscriber-latest": "subs", "redemption-latest": "points"}
LONGEST = 300
KEPT = 60
CHEERMOTE = re.compile(r"\b[A-Za-z]{2,25}\d{1,7}\b")
LINK = re.compile(r"\b(?:https?://|www\.)\S+|\b\S+\.(?:com|net|org|tv|gg|io|co\.uk)\b\S*", re.I)
KINDS_OF_VOICE = ("femme", "masc", "neutral")
DEFAULTS = {"on": False, "bits": 100, "tips": 1, "subs": True, "points": False, "blocked": blocklist.WORDS,
            "voice": "neutral", "choose": True, "pronouns": True, "says": True, "femme": "af_heart", "masc": "am_michael", "blend": 50, "speed": 100, "threads": 2}
RANGES = {"blend": (0, 100), "speed": (50, 200), "threads": (1, 8)}
MOST_CHOICES = 20000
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


LEET = str.maketrans("013457@$!|", "oieastasii")


def plain(text):
    """Lower case, without accents and other marks."""
    return "".join(c for c in unicodedata.normalize("NFKD", str(text).lower()) if not unicodedata.combining(c))


@functools.lru_cache(maxsize=2000)
def finder(word):
    """A blocked word as it might really be typed: as a whole word, with letters stretched or spaced out, or as a plural.
    Only whole words, so that blocking one does not also block every longer word that happens to hold it."""
    if not word.isascii():
        return re.compile(re.escape(word))              # other scripts often have no spaces to tell words apart
    letter = r"[^\W\d_]"
    parts = ["".join(re.escape(c) + "+" for c in part) for part in word.split()]
    ways = [r"[\W_]*".join(parts) + r"(?:s+|es|z+)?"]
    single = word.replace(" ", "")
    if len(single) > 2:
        ways.append(r"[\W_]+".join(re.escape(c) + "+" for c in single))
    return re.compile(rf"(?<!{letter})(?:{'|'.join(ways)})(?!{letter})")


@functools.lru_cache(maxsize=8)
def prepared(blocked):
    """The blocked words made ready once, not again for every line of chat: (first letter, how to find it)."""
    words = (plain(w).strip() for w in re.split(r"[,\n]", blocked))
    return tuple((word[0], finder(word)) for word in words if word)


def stopped(text, blocked):
    """Whether something holds a blocked word. `blocked` is the words with commas between."""
    found = plain(text)
    versions = (found, found.translate(LEET))
    # A word cannot be there if its first letter is not, which rules out most of the list at once.
    return any(first in version and how.search(version) for version in versions for first, how in prepared(str(blocked)))


def said_name(name, blocked=""):
    """A name as it should be read. It is not a message, so nothing in it is taken for a cheer emote or a link: plenty of
    names end in numbers. Underscores and capitals are where its words divide."""
    text = "".join(c for c in str(name) if c.isprintable())
    if stopped(text, blocked):
        return "Someone"
    text = re.sub(r"(?<=[a-z])(?=[A-Z])|(?<=[A-Za-z])(?=\d)", " ", text.replace("_", " "))
    text = " ".join(text.split())[:50]
    return "Someone" if not text or stopped(text, blocked) else text


def readable(message, blocked=""):
    """A viewer's message as it should be read, or nothing when it should not be."""
    text = "".join(c for c in str(message) if c.isprintable())
    if stopped(text, blocked):
        return ""
    text = LINK.sub(" a link ", CHEERMOTE.sub(" ", text))
    return " ".join(text.split())[:LONGEST]


class Speech:
    def __init__(self, settings, find=engine, run=subprocess.run, natural=None, pronouns=None):
        self.settings, self.find, self.run, self.natural, self.pronouns = settings, find, run, natural, pronouns
        self.logins = {}                              # display name -> Twitch login, for the names that differ
        self.waiting = collections.OrderedDict()      # token -> [words, sound or None, kind of voice or "", whose]
        self.lock = threading.Lock()
        self.making = threading.Lock()                # one message at a time, so a game keeps its processor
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
            kept["blocked"] = str(sent["blocked"])[:5000]
        for key in ("choose", "pronouns", "says"):
            if key in sent:
                kept[key] = sent[key] is True
        for key, offered in (("voice", KINDS_OF_VOICE), ("femme", naturalvoice.FEMME), ("masc", naturalvoice.MASC)):
            if key in sent:
                if sent[key] not in offered:
                    raise ValueError("Choose one of the voices offered.")
                kept[key] = sent[key]
        for key, (low, high) in RANGES.items():
            if key in sent:
                if not isinstance(sent[key], int) or isinstance(sent[key], bool) or not low <= sent[key] <= high:
                    raise ValueError(f"The {key} is a whole number from {low} to {high}.")
                kept[key] = sent[key]
        self.settings.set("speech", kept)
        with self.lock:
            self.waiting.clear()                       # what was made in the old voice is not offered again

    def warm(self):
        """Has the voice loaded before it is first wanted."""
        if self.neural():
            self.natural.warm(self.config()["voice"], self.config())

    def neural(self):
        return bool(self.natural and self.natural.installed())

    def can(self):
        """Whether there is any voice to read with."""
        return self.neural() or bool(self.find())

    def status(self):
        natural = dict(self.natural.status(), names=naturalvoice.NAMES, femmes=list(naturalvoice.FEMME), mascs=list(naturalvoice.MASC)) if self.natural else {}
        return dict(self.config(), voice=self.can(), problem=self.problem, natural=natural, choices=len(self.choices()), starter=blocklist.WORDS)

    # ---- which voice reads whose messages --------------------------------------------------------------------------

    def choices(self):
        return self.settings.get("speech_viewers", {})

    def chosen(self, name):
        found = self.choices().get(str(name or "").lower()) if self.config()["choose"] else None
        return found if found in KINDS_OF_VOICE else None

    def met(self, name, login):
        """Remembers the login behind a name written in another script, as chat gives both."""
        name, login = str(name or "").lower(), str(login or "").lower()
        if name and login and name != login:
            self.logins[name] = login
            while len(self.logins) > 500:
                self.logins.pop(next(iter(self.logins)))

    def kind_for(self, name):
        """Their own choice, else what goes with their pronouns, else the streamer's. This may ask over the network."""
        config = self.config()
        found = self.chosen(name)
        if not found and name and config["pronouns"] and self.pronouns:
            low = str(name).lower()
            found = self.pronouns.kind(self.logins.get(low, low))
        return found or config["voice"]

    def command(self, rest, name):
        """What `!tts` answers, or None when it is not about voices."""
        parts = rest.lower().split()
        if not parts or parts[0] != "voice" or not name:
            return None
        config = self.config()
        if not config["choose"]:
            return ""
        wanted = parts[1] if len(parts) > 1 else ""
        usual = "the voice that goes with your pronouns" if config["pronouns"] else f"the {config['voice']} voice"
        if wanted not in KINDS_OF_VOICE + ("default",):
            now = f"the {self.chosen(name)} voice" if self.chosen(name) else usual
            return f"@{name} your messages are read in {now}. Type !tts voice femme, masc or neutral to change it."
        with self.lock:
            kept = dict(self.choices())
            kept.pop(name.lower(), None)
            if wanted != "default":
                kept[name.lower()] = wanted
                while len(kept) > MOST_CHOICES:
                    kept.pop(next(iter(kept)))
            self.settings.set("speech_viewers", kept)
        later = "" if self.neural() else " It will be heard once the streamer has the natural voices."
        now = usual if wanted == "default" else f"the {wanted} voice"
        return f"@{name} your messages will now be read in {now}.{later}"

    def blocks(self, text):
        """Whether something holds a blocked word."""
        return stopped(text, self.config()["blocked"])

    def line(self, name, message):
        """A viewer's message as it is to be read, with who it is from first if wanted, or nothing if it should not be."""
        config = self.config()
        message = readable(message, config["blocked"])
        if not message or not config["says"]:
            return message
        return f"{said_name(name, config['blocked'])} says: {message}"[:LONGEST]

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
        return self.line(event.get("name", ""), event.get("message", ""))

    def offer(self, words, speaker="", kind=""):
        """The address `words` can be heard at, in `speaker`'s voice. Which voice that is gets worked out when the sound
        is made, so that nothing waits on it here."""
        who = "" if kind else str(speaker or "")
        with self.lock:
            for token, kept in self.waiting.items():
                if kept[0] == words and kept[2:] == [kind, who]:  # two overlays reading one message make it once
                    return f"/speech/{token}"
            token = secrets.token_urlsafe(12)
            self.waiting[token] = [words, None, kind, who]
            while len(self.waiting) > KEPT:
                self.waiting.popitem(last=False)
        if self.neural():
            # A natural voice takes a few seconds, so it is started now and is ready when the overlay asks.
            threading.Thread(target=self.early, args=(token,), daemon=True).start()
        return f"/speech/{token}"

    def early(self, token):
        try:
            self.sound(token)
        except (KeyError, ValueError):
            pass                                          # said on the TTS page, and tried again when asked for

    def decorate(self, listener, event):
        """Give an event the address its message can be heard at, before the overlays are told of it."""
        words = self.words(listener, event)
        if words and self.can():
            event["speech"] = self.offer(words, speaker=event.get("name", ""))

    def sound(self, token):
        with self.lock:
            kept = self.waiting.get(token)
        if not kept:
            raise KeyError(token)
        with self.making:
            if kept[1] is None:
                # Only the natural voices come in kinds, so nobody is looked up without them.
                kind = kept[2] or (self.kind_for(kept[3]) if self.neural() else "neutral")
                kept[1] = self.make(kept[0], kind)
        return kept[1]

    def timed(self, words, kind):
        """Makes something now and says how long that took, to judge what this computer can manage."""
        url = self.offer(words, kind=kind)
        started = time.monotonic()
        data = self.sound(url.rsplit("/", 1)[1])
        took = time.monotonic() - started
        try:
            lasts = naturalvoice.seconds(io.BytesIO(data))
        except (wave.Error, EOFError):
            lasts = 0
        return {"url": url, "took": round(took, 1), "lasts": round(lasts, 1)}

    def make(self, words, kind="neutral"):
        if self.neural():
            with tempfile.TemporaryDirectory() as folder:
                sound = Path(folder) / "sound.wav"
                try:
                    self.natural.make(words, kind, self.config(), sound)
                    self.problem = ""
                    return sound.read_bytes()
                except (OSError, ValueError, subprocess.SubprocessError) as error:
                    self.problem = f"The natural voice did not work. {error}"[:300]
                    if not self.find():
                        raise ValueError(self.problem) from None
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
                if not self.neural():
                    self.problem = ""                      # a natural voice that failed stays said
                return sound.read_bytes()
            except (OSError, subprocess.SubprocessError) as error:
                self.problem = f"The computer's voice did not work. {error}"[:300]
                raise ValueError(self.problem) from None
