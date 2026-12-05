"""Sounds played by chat commands and by the buttons in the dock.

They play on the stage, the app's own browser source. Added to OBS with "Control audio via OBS" it has a fader of its own in
the mixer, so the sounds can be set, muted and recorded like any other audio. The app itself makes no noise: it has no sound
output of its own, which is why there is nothing of it to capture."""
import re
import threading
import time

MEDIA = re.compile(r"^(https://|/media/[A-Za-z0-9_-]+\.(mp3|wav|ogg|m4a|webm)$|/assets/(?:[A-Za-z0-9_.~%-]+/){0,4}[A-Za-z0-9_.~%-]+\.(?i:mp3|wav|ogg|m4a|webm)$)")
DEFAULTS = {"on": True, "volume": 100, "gap": 5}
LONGEST = 30                      # seconds any one sound may run


def source(value):
    """A command's sound as it will be kept: a file added here, or an https address."""
    value = str(value or "").strip()[:500]
    if value and not MEDIA.match(value):
        raise ValueError("A sound is a file you added (mp3, wav, ogg, m4a or webm), or an https address.")
    return value


class Soundboard:
    def __init__(self, settings, hub, commands, clock=time.monotonic):
        self.settings, self.hub, self.commands, self.clock = settings, hub, commands, clock
        self.last = -1e9
        self.lock = threading.Lock()

    def config(self):
        return dict(DEFAULTS, **self.settings.get("sounds", {}))

    def configure(self, sent):
        kept = self.config()
        if "on" in sent:
            kept["on"] = sent["on"] is True
            if not kept["on"]:
                self.stop()
        for key, high, label in (("volume", 100, "volume"), ("gap", 600, "seconds between sounds")):
            if key in sent:
                value = sent[key]
                if not isinstance(value, int) or isinstance(value, bool) or not 0 <= value <= high:
                    raise ValueError(f"Give the {label} from 0 to {high}.")
                kept[key] = value
        self.settings.set("sounds", kept)

    def board(self):
        """Every command with a sound, for the buttons."""
        return [{"name": c["name"], "sound": c["sound"], "volume": c.get("volume", 70), "on": c.get("on", True),
                 "access": c.get("access", "everyone")} for c in self.commands() if c.get("sound")]

    def ready(self, staff=False):
        """Whether a command typed in chat may make its sound just now."""
        config = self.config()
        return config["on"] and (staff or self.clock() - self.last >= config["gap"])

    def play(self, sound, volume=70):
        loud = round(volume * self.config()["volume"] / 100)
        with self.lock:
            self.last = self.clock()
        self.hub.tell({"t": "sound", "sound": sound, "volume": loud, "max": LONGEST}, instance="stage")

    def press(self, name):
        """A button, which plays whatever the gap or the command's own wait, as long as sounds are on."""
        found = next((s for s in self.board() if s["name"] == name), None)
        if not found:
            raise ValueError("That sound has gone.")
        if not self.config()["on"]:
            raise ValueError("Sounds are switched off.")
        if not self.hub.open_counts().get("stage"):
            raise ValueError("The stage is not open, so nothing can be heard. Add it to OBS from the Sounds page.")
        self.play(found["sound"], found["volume"])

    def stop(self):
        self.hub.tell({"t": "quiet"}, instance="stage")
