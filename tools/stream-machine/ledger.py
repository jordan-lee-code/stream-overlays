"""The central record of everything that counts, in the order it happened.

Every number a live overlay shows comes from here. A sub, gift, cheer, tip, raid, follow or redemption is written down once,
with the commands given in chat, each person's first message, and the votes in a Chat Poll while one is open. A live overlay keeps nothing: when its browser source loads,
it is played the part of this record that its count covers, and then hears each new thing as it happens.

It is kept as one line of JSON for each thing, added to the end, so that writing it costs the same on the thousandth cheer as
on the first."""
import json
import os
import threading
import time

MOST = 60000                          # things kept
SPARE = 5000                          # how far past that it may grow before it is tidied
OLDEST = 400 * 24 * 3600
COUNTED = {"subscriber-latest", "cheer-latest", "tip-latest", "follower-latest", "raid-latest", "redemption-latest", "goal-bits"}
CHATTERS = 5000


class Ledger:
    def __init__(self, path, clock=time.time, needed=lambda: lambda fact: False):
        self.path, self.clock, self.needed = path, clock, needed
        self.vote = lambda listener, event, to=None: False      # whether a message is a vote in a poll that is open
        self.lock = threading.RLock()
        self.facts, self.n, self.spoke = [], 0, set()
        self.load()

    def load(self):
        try:
            lines = self.path.read_text(encoding="utf-8").splitlines()
        except (OSError, UnicodeError):
            lines = []
        for line in lines:
            try:
                fact = json.loads(line)
                self.n = max(self.n, int(fact["n"]))
                float(fact["at"]), fact["listener"], fact["event"]
            except (ValueError, KeyError, TypeError):
                continue                              # a line half written when the power went is worth no more than itself
            self.facts.append(fact)
        if len(self.facts) > MOST or (self.facts and self.clock() - self.facts[0]["at"] > OLDEST):
            self.tidy()

    def tidy(self):
        oldest = self.clock() - OLDEST
        needed = self.needed()
        # What a long count is built from stays however old it is, in up to half the room. The newest of the rest fill the
        # other half and whatever of the first is spare.
        held = [f for f in self.facts if needed(f)][-(MOST // 2):]
        numbers = {f["n"] for f in held}
        rest = [f for f in self.facts if f["n"] not in numbers and f["at"] >= oldest][-(MOST - len(held)):]
        self.facts = sorted(held + rest, key=lambda f: f["n"])
        spare = self.path.with_name(self.path.name + ".new")
        handle = os.open(spare, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(handle, "w", encoding="utf-8") as out:
            for fact in self.facts:
                out.write(json.dumps(fact, ensure_ascii=False) + "\n")
        os.replace(spare, self.path)

    def wanted(self, listener, event, to=None):
        """What of this is worth writing down, or None. Ordinary chat is never kept: only commands, bits shown in a message,
        votes while a poll is open, and that somebody spoke."""
        if listener in COUNTED:
            return event
        if listener == "lie-state":                       # a step of Two Truths and a Lie, which opens a vote
            self.vote(listener, event, to)
            return event
        if listener != "message":
            if listener != "widget-button":
                return None
            self.vote(listener, event, to)
            return event
        voted = self.vote(listener, event, to)
        data = event.get("data") or {}
        tags = data.get("tags") or {}
        if voted or str(data.get("text") or "").lstrip().startswith("!") or tags.get("bits") or tags.get("msg-id"):
            return event
        who = str(data.get("nick") or data.get("displayName") or "").lower()
        if not who or who in self.spoke:
            return None
        if len(self.spoke) >= CHATTERS:
            self.spoke.clear()
        self.spoke.add(who)
        return {"data": dict(data, text="", emotes=[])}

    def record(self, listener, event, to=None):
        """Writes something down, if it is a thing that is kept. Returns its number, or None."""
        with self.lock:
            kept = self.wanted(listener, event, to)
            if kept is None:
                return None
            self.n += 1
            fact = {"n": self.n, "at": self.clock(), "listener": listener, "event": kept}
            if to:
                fact["to"] = to
            self.facts.append(fact)
            try:
                handle = os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
                with os.fdopen(handle, "a", encoding="utf-8") as out:
                    out.write(json.dumps(fact, ensure_ascii=False) + "\n")
                if len(self.facts) > MOST + SPARE:
                    self.tidy()
            except OSError:
                pass                                  # it is still held, and the stream goes on
            return self.n

    def since(self, moment, to=None):
        """Everything from a moment on that is for everybody, or for the one named."""
        with self.lock:
            return [f for f in self.facts if f["at"] >= moment and f.get("to") in (None, to)]

    def new_stream(self):
        with self.lock:
            self.spoke.clear()
