"""Redeems: things viewers spend loyalty points on, each with a command of its own, such as !airhorn.

A redeem can play a sound, show a picture and words, set off a screen effect, switch an OBS scene for a while, say something in
chat, read the viewer's message aloud, change a counter, skip the song, or ask you to do something, which waits for you to say
it is done or to give the points back. Points are only kept when the thing can happen."""
import re
import threading
import time
import uuid

from actions import MEDIA
from chatbot import fill
from walkons import EFFECTS

WORD = re.compile(r"^![a-z0-9_]{1,30}$")
WHO = {"everyone": None, "subscriber": {"subscriber", "founder", "vip", "moderator", "broadcaster"},
       "vip": {"vip", "moderator", "broadcaster"}, "mod": {"moderator", "broadcaster"}}
MOST = 100
WAITING = 200


def usual(command, cost, **more):
    return dict({"command": command, "on": False, "cost": cost, "cooldown": 30, "perStream": 0, "who": "everyone", "sound": "", "volume": 70,
                 "picture": "", "seconds": 8, "effect": "none", "words": "", "message": "", "scene": "", "back": True, "aloud": False,
                 "counter": "", "step": 1, "skip": False, "ask": False}, **more)


# Switched off until you want them.
STARTERS = (usual("!airhorn", 200, words="AIRHORN! Thank you, {user}"),
            usual("!confetti", 150, effect="confetti", words="{user} is celebrating!"),
            usual("!sayit", 300, aloud=True, cooldown=60),
            usual("!sip", 100, words="{user} says take a sip!", message="{user} would like everyone to have a drink of water."),
            usual("!dare", 2000, ask=True, perStream=3, message="{user} has asked for: {input}"),
            usual("!skipsong", 500, skip=True, cooldown=120))


def whole(value, low, high, label):
    if not isinstance(value, int) or isinstance(value, bool) or not low <= value <= high:
        raise ValueError(f"{label}: give a whole number from {low} to {high}.")
    return value


def tidy(sent):
    if not isinstance(sent, list) or len(sent) > MOST:
        raise ValueError(f"Up to {MOST} redeems.")
    rows, seen = [], set()
    for given in sent:
        if not isinstance(given, dict):
            raise ValueError("That is not a redeem.")
        command = str(given.get("command", "")).strip().lower()
        if not WORD.match(command):
            raise ValueError("Each redeem needs a command: ! then letters, numbers or _.")
        if command in seen:
            raise ValueError(f"{command} is there twice.")
        seen.add(command)
        row = usual(command, whole(given.get("cost"), 0, 1000000000, f"{command}: the price"))
        for key, low, high, label in (("cooldown", 0, 86400, "the wait between uses"), ("perStream", 0, 1000, "the limit each stream"),
                                      ("volume", 0, 100, "the volume"), ("seconds", 1, 120, "how long it lasts"), ("step", -1000000, 1000000, "the counter change")):
            row[key] = whole(given.get(key, row[key]), low, high, f"{command}: {label}")
        for key in ("sound", "picture"):
            value = str(given.get(key, "")).strip()[:500]
            if value and not MEDIA.match(value):
                raise ValueError(f"{command}: a {key} is a file from your computer, not a web address.")
            row[key] = value
        row.update(on=given.get("on") is True, back=given.get("back") is not False, aloud=given.get("aloud") is True,
                   skip=given.get("skip") is True, ask=given.get("ask") is True,
                   who=given.get("who") if given.get("who") in WHO else "everyone",
                   effect=given.get("effect") if given.get("effect") in EFFECTS else "none",
                   words=str(given.get("words", "")).strip()[:200], message=str(given.get("message", "")).strip()[:450],
                   scene=str(given.get("scene", "")).strip()[:200],
                   counter=re.sub(r"[^a-z0-9_]", "", str(given.get("counter", "")).lower())[:30])
        rows.append(row)
    return rows


def shows(row):
    """Whether it needs the stage browser source."""
    return bool(row["sound"] or row["picture"] or row["words"] or row["effect"] != "none" or row["aloud"])


class Redeems:
    def __init__(self, settings, points, hub, say, speech, songs, obs, variables, stream, clock=time.time, later=None):
        self.settings, self.points, self.hub, self.say, self.speech = settings, points, hub, say, speech
        self.songs, self.obs, self.variables, self.stream, self.clock = songs, obs, variables, stream, clock
        self.later = later or self.timer
        self.lock = threading.RLock()
        self.used = {}                       # command -> when it was last redeemed
        self.problem = ""

    @staticmethod
    def timer(seconds, work):
        waiting = threading.Timer(seconds, work)
        waiting.daemon = True
        waiting.start()

    def rows(self):
        found = self.settings.get("redeems", None)
        return [dict(usual(row["command"], row.get("cost", 0)), **row) for row in found] if found is not None else [dict(r) for r in STARTERS]

    def save(self, sent):
        self.settings.set("redeems", tidy(sent))

    def find(self, command):
        return next((row for row in self.rows() if row["command"] == command and row["on"]), None)

    # ---- how often -------------------------------------------------------------------------------------------------

    def taken(self, command):
        found = self.settings.get("redeemed", {})
        return found.get("counts", {}).get(command, 0) if found.get("stream") == self.stream() else 0

    def count(self, command, by=1):
        found = self.settings.get("redeemed", {})
        counts = dict(found.get("counts", {})) if found.get("stream") == self.stream() else {}
        counts[command] = max(0, counts.get(command, 0) + by)
        self.settings.set("redeemed", {"stream": self.stream(), "counts": counts})

    # ---- from chat -------------------------------------------------------------------------------------------------

    def cannot(self, row):
        """Why it could not happen now, or ""."""
        if shows(row) and not self.hub.open_counts().get("stage"):
            return "the stream is not set up to show it right now"
        if row["skip"] and not self.songs().ready():
            return "song requests are not running"
        return ""

    def chat(self, command, said, ident, user, badges, background=True):
        """What to say about a redeem somebody typed: None when the word is not one, "" to say nothing."""
        row = self.find(command)
        if not row or not self.points.on():
            return None
        allowed = WHO[row["who"]]
        if allowed and not badges & allowed:
            return ""
        said = " ".join(str(said).split())[:200]
        name = self.points.config()["name"]
        with self.lock:
            if self.clock() - self.used.get(command, -1e12) < row["cooldown"]:
                return ""
            if row["perStream"] and self.taken(command) >= row["perStream"]:
                return f"{user}, {command} has been used all it can be this stream."
            if row["aloud"] and not said:
                return f"{user}, type what to say after {command}."
            why = self.cannot(row)
            if why:
                return f"{user}, {command} cannot be done because {why}. No {name} were taken."
            if not self.points.spend(ident, row["cost"]):
                return self.points.short(user, command, row["cost"])
            self.used[command] = self.clock()
            self.count(command)
        paid = {"ident": str(ident), "user": user, "cost": row["cost"], "command": command}
        self.do(row, user, said, paid, background)
        return ""

    def refund(self, paid):
        self.points.give(paid["ident"], paid["user"], paid["cost"])
        self.count(paid["command"], -1)
        self.used.pop(paid["command"], None)

    def do(self, row, user, said="", paid=None, background=True):
        said = "" if said and self.speech.blocks(said) else said           # not shown, repeated in chat or read out
        shown = "Someone" if self.speech.blocks(user) else user
        values = {"user": shown, "input": said, "reward": row["command"]}
        if shows(row):
            sound = row["sound"]
            if row["aloud"] and said:
                words = self.speech.line(user, said)
                sound = self.speech.offer(words, speaker=user) if words else sound
            self.hub.tell({"t": "play", "sound": sound, "volume": row["volume"], "picture": row["picture"], "effect": row["effect"],
                           "words": fill(row["words"], **values), "seconds": row["seconds"]}, instance="stage")
        if row["message"]:
            self.say(fill(row["message"], **values))
        if row["counter"] and row["step"]:
            held = self.variables()
            try:
                now = int(float(held.get(row["counter"]) or 0))
            except (TypeError, ValueError):
                now = 0
            held.set(row["counter"], str(now + row["step"]))
        if row["skip"]:
            try:
                self.songs().queue_action("skip")
            except (ValueError, OSError) as error:
                self.problem = str(error)
                if paid:
                    self.refund(paid)
        if row["ask"] and paid:
            with self.lock:
                waiting = self.settings.get("requests", [])
                waiting.append({"id": uuid.uuid4().hex[:12], "at": round(self.clock()), "said": said, **paid})
                self.settings.set("requests", waiting[-WAITING:])
        if row["scene"]:
            if background:                   # OBS can be slow to answer, and Twitch's events must not wait for it
                threading.Thread(target=self.scene, args=(row, paid), daemon=True).start()
            else:
                self.scene(row, paid)

    def scene(self, row, paid=None):
        try:
            before = self.obs.switch(row["scene"])
            self.problem = ""
        except ValueError as error:
            self.problem = str(error)
            if paid:
                self.refund(paid)
                self.say(f"{paid['user']}, that could not be done, so your {self.points.config()['name']} are back.")
            return
        if row["back"] and before and before != row["scene"]:
            def back():
                try:
                    self.obs.switch(before)
                except ValueError as error:
                    self.problem = str(error)
            self.later(row["seconds"], back)

    # ---- what is waiting for you -----------------------------------------------------------------------------------

    def requests(self):
        return self.settings.get("requests", [])

    def settle(self, ident, refund=False):
        with self.lock:
            waiting = self.settings.get("requests", [])
            found = next((r for r in waiting if r["id"] == ident), None)
            if not found:
                raise ValueError("That request has already been dealt with.")
            self.settings.set("requests", [r for r in waiting if r["id"] != ident])
        if refund:
            self.refund(found)

    def test(self, command):
        """Do one now, taking no points and saying nothing in chat."""
        row = next((r for r in self.rows() if r["command"] == command), None)
        if not row:
            raise ValueError("Save it first.")
        if shows(row) and not self.hub.open_counts().get("stage"):
            raise ValueError("Open the stage browser source to see or hear it.")
        self.do(dict(row, message="", counter="", skip=False, ask=False), "You", "This is a test.", None)
