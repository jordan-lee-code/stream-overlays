"""The one set of numbers every live overlay draws from.

The app counts each sub, gift, cheer, tip, raid and follow here, once, and keeps beside them what else is true just now: the
Hype Train, Tier 3 supporters, the music and the song queue. Live overlays count nothing and keep nothing. They are told how
things stand, so two of them can never disagree, and one added halfway through a stream is right from its first moment.

The counts and goals are per stream. A new stream starts them from nothing. They are left up for a while after a stream ends,
for an end screen, and whatever arrives in the quiet before a stream is carried into it."""
import threading
import time

from history import SAME_STREAM

DEFAULTS = {"bits": {"target": 5000, "step": 500}, "subs": {"target": 50, "step": 10}, "follow": False}
WAITING_KEEPS = 12 * 3600       # how long what arrived before a stream is still thought to belong to the next one
NAMES = 5000                    # people kept for the top supporters
T3 = 500
MOST = 10 ** 9
PUT = {"hype-train": "hype", "tier3-roster": "tier3", "bar-music": "music", "bar-queue": "queue"}
COMMAND = "!totals"


def whole(value, fallback=0, low=0, high=MOST):
    try:
        return min(high, max(low, int(float(value))))
    except (TypeError, ValueError, OverflowError):
        return fallback


def blank(key, now):
    return {"key": key, "since": now, "bits": 0, "toward": 0, "subs": 0, "counted": 0, "gifted": 0, "follows": 0, "raids": 0, "raiders": 0,
            "tips": {}, "cheers": {}, "gifts": {}, "t3": {}, "latest": None, "news": {}, "targets": {}}


def leader(table):
    return max(table.values(), key=lambda row: row["total"]) if table else None


def stepped(count, target, step):
    """A goal that has been reached moves on by its step, as often as it needs to."""
    if step <= 0 or count < target:
        return target
    return target + step * ((count - target) // step + 1)


class Dataset:
    def __init__(self, document, history, goal=lambda: None, clock=time.time):
        self.document, self.history, self.goal, self.clock = document, history, goal, clock
        self.lock = threading.RLock()
        self.tell = lambda: None              # told after anything changes
        self.adopted = lambda since: None     # told when a stream takes in what arrived while waiting for it
        self.began = lambda: None             # told when the counts start afresh
        self.corrected = lambda counts: None  # told when a count is put right by hand
        self.retargeted = lambda: None        # told when a goal changes
        saved = document.get("stream")
        self.stream = dict(blank("", clock()), **saved) if isinstance(saved, dict) else blank("", clock())
        self.serial = whole(document.get("serial", 0), high=10 ** 15)
        self.now = {}                          # what is true just now: never written down
        self.after = []                        # what a change of stream still has to tell

    # ---- settings ------------------------------------------------------------------------------------------------

    def config(self):
        saved = self.document.get("goals", {})
        out = {}
        for what in ("bits", "subs"):
            one = saved.get(what) or {}
            out[what] = {"target": whole(one.get("target"), DEFAULTS[what]["target"], 1), "step": whole(one.get("step"), DEFAULTS[what]["step"])}
        out["follow"] = saved.get("follow") is True
        return out

    def configured(self):
        return self.document.get("goals") is not None

    def goals(self):
        """The goals as they stand for this stream, before any stepping on: a target changed for this stream alone wins."""
        config = self.config()
        with self.lock:
            return {what: {"target": self.stream["targets"].get(what, config[what]["target"]), "step": config[what]["step"]} for what in ("bits", "subs")}

    def configure(self, sent):
        config = self.config()
        with self.lock:
            for what in ("bits", "subs"):
                one = sent.get(what)
                if isinstance(one, dict):
                    config[what] = {"target": whole(one.get("target"), config[what]["target"], 1), "step": whole(one.get("step"), config[what]["step"])}
                    self.stream["targets"].pop(what, None)           # the new usual goal counts from this moment
            if "follow" in sent:
                config["follow"] = sent["follow"] is True
            self.document.set("goals", config)
            self.save()
        self.retargeted()
        self.tell()

    # ---- streams -------------------------------------------------------------------------------------------------

    def save(self):
        self.document.data["serial"] = self.serial
        self.document.set("stream", self.stream)

    def turn(self):
        """Starts the counts afresh where the stream they belong to is over. Returns whether anything changed."""
        now = self.clock()
        with self.history.lock:
            live = self.history.live()
            last = dict(self.history.streams[-1]) if self.history.streams else None
        key = self.stream["key"]
        if live:
            wanted = str(last["started"])
            if key == wanted:
                return False
            if key == "" and now - self.stream["since"] < WAITING_KEEPS:
                self.stream["key"] = wanted                       # what came in while waiting to start belongs to this stream
                self.after.append(lambda since=self.stream["since"]: self.adopted(since))
            else:
                self.stream = blank(wanted, now)
                self.after.append(self.began)
        else:
            over = key and (not last or str(last["started"]) != key or now - (last["ended"] or now) >= SAME_STREAM)
            stale = not key and now - self.stream["since"] >= WAITING_KEEPS
            if not over and not stale:
                return False
            self.stream = blank("", now)
            self.after.append(self.began)
        self.save()
        return True

    def settle(self):
        """Tells the rest of the app what a change of stream calls for, once the numbers are no longer being held."""
        with self.lock:
            due, self.after = self.after, []
        for tell in due:
            tell()

    def tick(self):
        with self.lock:
            changed = self.turn()
        self.settle()
        if changed:
            self.tell()

    def reset(self):
        with self.lock:
            self.turn()
            self.stream = blank(self.stream["key"], self.clock())
            self.after.append(self.began)
            self.save()
        self.settle()
        self.tell()

    # ---- counting ------------------------------------------------------------------------------------------------

    def push(self, *cards):
        """Marks cards as having news, so that a bar can bring them forward."""
        self.serial += 1
        for card in cards:
            self.stream["news"][card] = self.serial

    def following(self):
        return self.config()["follow"] and bool(self.goal())

    def latest(self, name, what):
        if name:
            self.stream["latest"] = {"name": str(name)[:40], "what": what}
            self.push("latest")

    def supporter(self, table, name, amount, card):
        before = leader(self.stream[table])
        key = name.lower()
        if key not in self.stream[table] and len(self.stream[table]) >= NAMES:
            return
        row = self.stream[table].setdefault(key, {"name": name, "total": 0})
        row["total"] = min(MOST, row["total"] + amount)
        after = leader(self.stream[table])
        if not before or after["name"] != before["name"]:
            self.push(card)

    def count(self, listener, event, following):
        stream = self.stream
        name = str(event.get("name") or "")[:40]
        amount = whole(event.get("amount", 1))
        if listener == "cheer-latest":
            if not amount:
                return False
            stream["bits"] += amount
            if not following:
                stream["toward"] += amount
                self.push("goal", "bitgoal")
            if name:
                self.supporter("cheers", name, amount, "topbits")
                self.latest(name, f"Cheered {amount:,} Bits")
        elif listener == "goal-bits":
            if not amount or not following:
                return False
            stream["toward"] += amount
            self.push("goal", "bitgoal")
        elif listener == "subscriber-latest":
            gifted, bulk = bool(event.get("gifted")), bool(event.get("bulkGifted"))
            if str(event.get("tier")) == "3000" and name and not bulk and len(stream["t3"]) < T3:
                if name.lower() not in stream["t3"]:
                    stream["t3"][name.lower()] = name
                    self.push("tier3")
            if event.get("isCommunityGift"):
                return True                                          # counted already, with the gift as a whole
            count = amount if bulk else 1
            stream["subs"] += count
            stream["counted"] += count
            self.push("goal", "subgoal")
            if bulk or gifted:
                stream["gifted"] += count
                giver = str(event.get("sender") or name)[:40]
                if giver and count:
                    self.supporter("gifts", giver, count, "topgifter")
                    self.latest(giver, "Gifted a sub" if count == 1 else f"Gifted {count:,} subs")
            else:
                self.latest(name, f"Resubscribed · {amount} months" if amount > 1 else "Subscribed")
        elif listener == "follower-latest":
            stream["follows"] += 1
            self.latest(name, "Followed")
        elif listener == "raid-latest":
            stream["raids"] += 1
            stream["raiders"] += amount
            self.latest(name, f"Raided with {amount:,}")
        elif listener == "tip-latest":
            try:
                money = round(max(0.0, min(float(MOST), float(event.get("amount", 0)))), 2)
            except (TypeError, ValueError):
                return False
            currency = str(event.get("currency") or "")[:8]
            stream["tips"][currency or "?"] = round(stream["tips"].get(currency or "?", 0) + money, 2)
            self.latest(name, f"Tipped {currency + ' ' if currency else ''}{money:g}")
        else:
            return False
        return True

    def event(self, listener, event):
        """Something the overlays were told of."""
        if listener == "message":
            return self.chat(event.get("data") or {})
        following = self.following()           # asked first: the goal's own lock is never taken while this one is held
        with self.lock:
            turned = self.turn()
            counted = self.count(listener, event, following)
            if counted:
                self.save()
        self.settle()
        if counted or turned:
            self.tell()

    def put(self, listener, event):
        """Something that is true just now, told here as the other overlays are told it."""
        name = PUT[listener]
        with self.lock:
            if name == "tier3":
                value = event.get("people")
            elif name == "queue":
                value = event.get("songs")
            elif name == "music":
                value = dict(event, heard=self.clock())
                before = self.now.get("music") or {}
                if value.get("playing") and before and before.get("title") != value.get("title"):
                    self.push("music")
            else:
                value = event
            self.now[name] = value
        self.tell()

    # ---- correcting ----------------------------------------------------------------------------------------------

    def correct(self, sent):
        """Puts a count or this stream's goal right."""
        with self.lock:
            self.turn()
            for key, field in (("bits", "toward"), ("subs", "counted")):
                if key in sent:
                    self.stream[field] = whole(sent[key], self.stream[field])
                if key + "Target" in sent:
                    self.stream["targets"][key] = whole(sent[key + "Target"], self.config()[key]["target"], 1)
            self.save()
        self.settle()
        if "bitsTarget" in sent or "subsTarget" in sent:
            self.retargeted()
        self.corrected({key: whole(sent[key]) for key in ("bits", "subs") if key in sent})
        self.tell()

    def chat(self, data):
        words = str(data.get("text") or "").split()
        if len(words) < 2 or words[0].lower() != COMMAND:
            return
        badges = {str(b.get("type")) for b in data.get("badges") or [] if isinstance(b, dict)}
        if not badges & {"broadcaster", "moderator"} and str((data.get("tags") or {}).get("mod")) != "1":
            return
        action = words[1].lower()
        if action == "reset" and len(words) == 2:
            return self.reset()
        if action != "set" or len(words) != 4:
            return
        key = {"bits": "bits", "subs": "subs", "bitsgoal": "bitsTarget", "subsgoal": "subsTarget"}.get(words[2].lower())
        if key and words[3].replace(",", "").isdigit():
            self.correct({key: words[3].replace(",", "")})

    # ---- how things stand ----------------------------------------------------------------------------------------

    def snapshot(self):
        with self.lock:
            stream, config = self.stream, self.config()
            goals = {}
            for what, field in (("bits", "toward"), ("subs", "counted")):
                base = stream["targets"].get(what, config[what]["target"])
                goals[what] = {"count": stream[field], "target": stepped(stream[field], base, config[what]["step"])}
            return {"stream": {"live": self.history.live(), "key": stream["key"]},
                    "goals": goals,
                    "totals": {k: (dict(stream[k]) if k == "tips" else stream[k]) for k in ("bits", "subs", "gifted", "follows", "raids", "raiders", "tips")},
                    "top": {"bits": leader(stream["cheers"]) and dict(leader(stream["cheers"])), "gifts": leader(stream["gifts"]) and dict(leader(stream["gifts"]))},
                    "latest": stream["latest"] and dict(stream["latest"]),
                    "news": dict(stream["news"]),
                    "seenT3": list(stream["t3"].values()),
                    "hype": self.now.get("hype"), "tier3": self.now.get("tier3"), "music": self.now.get("music"), "queue": self.now.get("queue")}


class Scratch:
    """A document and a history that are never written down, for a preview's own pretend numbers."""

    class Document:
        def __init__(self):
            self.data = {}

        def get(self, key, fallback=None):
            return self.data.get(key, fallback)

        def set(self, key, value):
            self.data[key] = value

    class History:
        def __init__(self):
            self.lock, self.streams = threading.RLock(), []

        def live(self):
            return False


def pretend(events, goals=None):
    """How things would stand after these pretend events, and nothing else. None of it touches the real numbers."""
    document = Scratch.Document()
    if goals:
        document.set("goals", goals)
    made = Dataset(document, Scratch.History())
    for pair in events[-200:] if isinstance(events, list) else []:
        if not (isinstance(pair, list) and len(pair) == 2 and isinstance(pair[1], dict)):
            continue
        listener, event = str(pair[0]), pair[1]
        if listener in PUT:
            made.put(listener, event)
        else:
            made.event(listener, event)
    return made.snapshot()
