"""Hype Trains: whether one can start, how close chat is to starting it, and how far one gets.

What comes from Twitch and is certain: a train's level, progress and end, its all-time best, and, when a train ends, the
moment the next one may start. What Twitch does not tell apps, and so is set here to match the channel's own settings in the
Creator Dashboard, is how many different people it takes to start one and in how long. The count of people is therefore this
app's reckoning, and the train itself is always Twitch's word.

Tips taken outside Twitch are unknown to Twitch and do not move its trains, so they are left out unless asked for."""
import datetime
import re
import threading
import time

from twitch import TwitchError

DEFAULTS = {"needed": 3, "window": 5, "cooldown": 90, "bits": 100, "tips": False, "say": False}
LIMITS = {"needed": (1, 25, "people to start one"), "window": (1, 30, "minutes they have"), "cooldown": (15, 600, "minutes between trains"),
          "bits": (1, 100000, "smallest cheer that counts")}
KEPT = 100                      # past trains remembered
OVERDUE = 90                    # seconds past its end before a train with no word of ending is taken to be over
KINDS = {"golden_kappa": "Golden Kappa", "treasure": "Treasure", "mythic": "Mythic", "regular": ""}
SIGN_IN_AGAIN = "Sign out of Twitch and sign in again, so the app may see Hype Trains."
READY_WORDS = "A Hype Train can start again: {needed} different people within {window} minutes will get one going!"


def when(text):
    """A time as Twitch writes it, in seconds, or None."""
    found = re.sub(r"\.\d+", "", str(text or "")).replace("Z", "+00:00")
    try:
        return datetime.datetime.fromisoformat(found).timestamp() if found else None
    except ValueError:
        return None


def whole(value):
    return value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else 0


def train_of(found):
    """A running train, from an event or from asking."""
    return {"id": str(found.get("id", "")), "level": whole(found.get("level")), "total": whole(found.get("total")),
            "progress": whole(found.get("progress")), "goal": whole(found.get("goal")), "started": when(found.get("started_at")),
            "expires": when(found.get("expires_at")), "type": str(found.get("type") or "regular"),
            "shared": found.get("is_shared_train") is True,
            "top": [{"name": str(c.get("user_name", "")), "type": str(c.get("type", "")), "total": whole(c.get("total"))}
                    for c in (found.get("top_contributions") or [])[:5] if isinstance(c, dict)]}


def clock_words(seconds):
    seconds = max(0, int(seconds))
    if seconds >= 3600:
        return f"{seconds // 3600} h {seconds % 3600 // 60} min"
    return f"{seconds // 60} min {seconds % 60:02} s" if seconds >= 60 else f"{seconds} s"


class HypeTrain:
    def __init__(self, document, settings, account, history, say=lambda text: None, clock=time.time):
        self.document, self.settings, self.account, self.history, self.say, self.clock = document, settings, account, history, say, clock
        self.lock = threading.RLock()
        saved = document.get("state", {})
        self.train = saved.get("train")                  # the one running, as Twitch last described it
        self.until = saved.get("until")                  # when the next may start
        self.estimated = bool(saved.get("estimated"))    # whether that time is reckoned here and not Twitch's
        self.best = saved.get("best")                    # {level, total}: the channel's all-time high
        self.past = saved.get("past", [])
        self.recent = []                                 # [when, who, what] of what may start one
        self.told = saved.get("told", True)              # whether chat has been told this cooldown is over
        self.problem = ""
        self.stopped = threading.Event()
        self.tell = lambda shown: None                   # the overlays, told whenever what they would show has changed
        self.last = None

    def save(self):
        self.document.set("state", {"train": self.train, "until": self.until, "estimated": self.estimated, "best": self.best,
                                    "past": self.past[-KEPT:], "told": self.told})

    # ---- telling the overlays ----------------------------------------------------------------------------------------

    def shown(self):
        found = self.status()
        return {key: found[key] for key in ("phase", "train", "until", "estimated", "kickoff", "best", "stream", "past", "settings")}

    def changed(self, again=False):
        with self.lock:
            found = self.shown()
            if again or found != self.last:
                self.last = found
                self.tell(found)

    # ---- what is set -------------------------------------------------------------------------------------------------

    def config(self):
        return dict(DEFAULTS, **self.settings.get("hypetrain", {}))

    def configure(self, sent):
        kept = self.config()
        for key, (low, high, label) in LIMITS.items():
            if key in sent:
                value = sent[key]
                if not isinstance(value, int) or isinstance(value, bool) or not low <= value <= high:
                    raise ValueError(f"Give the {label} from {low} to {high}.")
                kept[key] = value
        for key in ("tips", "say"):
            if key in sent:
                kept[key] = sent[key] is True
        self.settings.set("hypetrain", kept)
        self.changed()

    # ---- the trains, from Twitch -------------------------------------------------------------------------------------

    def note_best(self, level, total):
        if level and (not self.best or (level, total) > (self.best["level"], self.best["total"])):
            self.best = {"level": level, "total": total}

    def twitch(self, kind, event):
        with self.lock:
            if kind in ("channel.hype_train.begin", "channel.hype_train.progress"):
                found = train_of(event)
                if self.train and self.train["id"] == found["id"] and found["total"] < self.train["total"]:
                    return                                   # an older report arriving late
                if any(p["id"] == found["id"] for p in self.past):
                    return
                self.train, self.recent = found, []
                if "all_time_high_level" in event:
                    self.note_best(whole(event.get("all_time_high_level")), whole(event.get("all_time_high_total")))
                self.note_best(found["level"], found["total"])
                self.until, self.estimated = None, False
                self.save()
            elif kind == "channel.hype_train.end":
                self.finish(train_of(event), when(event.get("ended_at")), when(event.get("cooldown_ends_at")))
            self.changed()

    def finish(self, found, ended=None, until=None):
        ended = ended or self.clock()
        if not any(p["id"] == found["id"] for p in self.past):
            self.past = (self.past + [{"id": found["id"], "level": found["level"], "total": found["total"], "ended": ended,
                                       "type": found["type"], "stream": str(self.history.streams[-1]["started"]) if self.history.live() else ""}])[-KEPT:]
        self.note_best(found["level"], found["total"])
        self.train, self.recent = None, []
        self.estimated = until is None
        self.until = until if until is not None else ended + self.config()["cooldown"] * 60
        self.told = False
        self.save()

    def check(self):
        """Ask how things stand, when the connection is made: a train may have started or ended while the app was away."""
        me = self.account.saved().get("user_id", "")
        if not me:
            return
        try:
            data = (self.account.helix("hypetrain/status?broadcaster_id=" + me).get("data") or [{}])[0]
        except TwitchError as error:
            self.problem = SIGN_IN_AGAIN if "scope" in error.detail.lower() else f"Hype Trains could not be asked about. {error}"[:300]
            return
        with self.lock:
            self.problem = ""
            high = data.get("all_time_high") or {}
            self.note_best(whole(high.get("level")), whole(high.get("total")))
            if data.get("current"):
                self.twitch("channel.hype_train.progress", data["current"])
            elif self.train:
                self.finish(self.train, min(self.clock(), self.train.get("expires") or self.clock()))
            self.save()
            self.changed()

    # ---- what may start one ------------------------------------------------------------------------------------------

    def event(self, listener, event):
        """Something the overlays were told of."""
        config = self.config()
        amount = event.get("amount", 1)
        if listener == "subscriber-latest":
            if event.get("isCommunityGift"):
                return
            gifted = event.get("bulkGifted") or event.get("gifted")
            who, what = event.get("sender") if gifted else event.get("name"), "gift" if gifted else "sub"
        elif listener == "cheer-latest" and isinstance(amount, (int, float)) and amount >= config["bits"]:
            who, what = event.get("name"), "bits"
        elif listener == "tip-latest" and config["tips"]:
            who, what = event.get("name"), "tip"
        else:
            return
        who = str(who or "").strip()
        with self.lock:
            if who and self.phase() in ("ready", "building"):
                self.recent.append([self.clock(), who[:50], what])
                del self.recent[:-200]
                self.changed()

    def kickoff(self):
        """The different people who have done something that counts, within the time allowed."""
        config, now = self.config(), self.clock()
        with self.lock:
            self.recent = [r for r in self.recent if now - r[0] < config["window"] * 60]
            people = {}
            for at, who, what in self.recent:
                people.setdefault(who.lower(), {"name": who, "what": what, "until": 0})
                people[who.lower()]["until"] = at + config["window"] * 60          # it counts while their latest does
        found = sorted(people.values(), key=lambda p: p["until"])
        needed = config["needed"]
        # When the count would first drop: for a full set, when the one it can least spare goes.
        drops = found[max(0, len(found) - needed)]["until"] if found else None
        return {"count": len(found), "needed": needed, "window": config["window"], "drops": drops, "who": found[-needed:]}

    def phase(self):
        if self.train:
            return "running"
        if self.until and self.clock() < self.until:
            return "cooldown"
        return "building" if self.recent and self.kickoff()["count"] else "ready"

    # ---- keeping time ------------------------------------------------------------------------------------------------

    def tick(self):
        now = self.clock()
        with self.lock:
            if self.train and self.train.get("expires") and now > self.train["expires"] + OVERDUE:
                self.finish(self.train, self.train["expires"])
            if not self.told and self.until and now >= self.until:
                late = now - self.until > 300
                self.told = True
                self.save()
                config = self.config()
                if config["say"] and self.history.live() and not late:
                    self.say(READY_WORDS.format(needed=config["needed"], window=config["window"]))
            self.changed()                               # time alone ends a wait, and drops people from the count

    def start(self):
        def run():
            while not self.stopped.wait(1):
                try:
                    self.tick()
                except Exception as error:
                    self.problem = f"Keeping Hype Train time went wrong: {error}"
        threading.Thread(target=run, daemon=True).start()

    # ---- what is shown and said --------------------------------------------------------------------------------------

    def status(self):
        with self.lock:
            phase = self.phase()
            stream = str(self.history.streams[-1]["started"]) if self.history.live() else ""
            these = [p for p in self.past if stream and p["stream"] == stream]
            return {"phase": phase, "now": self.clock(), "train": self.train, "until": self.until if phase == "cooldown" else None,
                    "estimated": self.estimated, "seen": bool(self.past or self.train), "kickoff": self.kickoff(), "best": self.best,
                    "stream": {"trains": len(these), "level": max([p["level"] for p in these] or [0])},
                    "past": self.past[-10:][::-1], "settings": self.config(), "problem": self.problem}

    def words(self):
        """How things stand, in a sentence for chat."""
        found = self.status()
        best = f" Our best is level {found['best']['level']}." if found["best"] else ""
        if found["phase"] == "running":
            t = found["train"]
            kind = (KINDS.get(t["type"], "") + " ").lstrip()
            share = round(100 * t["progress"] / t["goal"]) if t["goal"] else 0
            left = f", {clock_words(t['expires'] - found['now'])} left" if t.get("expires") else ""
            return f"A {kind}Hype Train is running: level {t['level']}, {share}% to the next{left}!{best}"
        if found["phase"] == "cooldown":
            about = "about " if found["estimated"] else ""
            return f"The next Hype Train can start in {about}{clock_words(found['until'] - found['now'])}.{best}"
        k = found["kickoff"]
        if found["phase"] == "building":
            more = k["needed"] - k["count"]
            if more > 0:
                return f"Hype Train building: {k['count']} of {k['needed']}. {more} more {'person' if more == 1 else 'people'} within {clock_words(k['drops'] - found['now'])}!{best}"
            return f"{k['count']} people are in: waiting for Twitch to start the Hype Train.{best}"
        return f"A Hype Train is ready: {k['needed']} different people subbing, gifting or cheering {found['settings']['bits']}+ bits within {k['window']} minutes will start it.{best}"
