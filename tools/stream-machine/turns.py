"""One thing at a time on stream. Walk-ons, redeems, command sounds, bit alerts and alerts come from different browser
sources, which cannot see each other, so each asks for its turn before it begins and gives it up when it is done.

Two sources showing the very same thing, such as a copy of the Alert Box on a second scene, ask with the same key and share
a turn. A source that stops asking has gone, and nothing waits on it."""
import hashlib
import threading
import time

GONE_AFTER = 12          # a player not heard from for this long has gone
LONGEST = 180            # nothing holds its turn for longer than this
MOST = 100


class Turns:
    def __init__(self, ducking=None, clock=time.monotonic):
        self.ducking, self.clock = ducking, clock
        self.watch = lambda key, on: None   # told as each turn begins and ends
        self.lock = threading.RLock()
        self.line = []                      # [{"key", "kind", "who": {id: last heard}, "since": when it began or None}]

    def duck(self, ticket, on):
        if self.ducking:
            self.ducking.say(ticket["name"], ticket["kind"], on)

    def tidy(self, now):
        for ticket in list(self.line):
            ticket["who"] = {who: at for who, at in ticket["who"].items() if now - at <= GONE_AFTER}
            if not ticket["who"] or (ticket["since"] is not None and now - ticket["since"] > LONGEST):
                self.drop(ticket)

    def drop(self, ticket):
        self.line.remove(ticket)
        if ticket["since"] is not None:
            self.duck(ticket, False)
            self.watch(ticket["key"], False)

    def ask(self, who, kind, key):
        """Whether it is this player's turn yet. Asked again and again until it is, and now and then while it goes on."""
        who, kind, key = str(who)[:40], str(kind)[:20], str(key)[:500]
        now = self.clock()
        with self.lock:
            self.tidy(now)
            ticket = next((t for t in self.line if who in t["who"]), None) or next((t for t in self.line if t["key"] == key), None)
            if not ticket:
                if len(self.line) >= MOST:
                    return True                     # something is badly wrong, and silence would be worse
                ticket = {"key": key, "kind": kind, "who": {}, "since": None,
                          "name": hashlib.sha256(key.encode()).hexdigest()[:20]}
                self.line.append(ticket)
            ticket["who"][who] = now
            if ticket is not self.line[0]:
                return False
            if ticket["since"] is None:
                ticket["since"] = now
                self.watch(ticket["key"], True)
            self.duck(ticket, True)
            return True

    def done(self, who):
        with self.lock:
            for ticket in list(self.line):
                if ticket["who"].pop(str(who)[:40], None) is not None and not ticket["who"]:
                    self.drop(ticket)

    def clear(self):
        with self.lock:
            for ticket in list(self.line):
                self.drop(ticket)

    def waiting(self):
        with self.lock:
            self.tidy(self.clock())
            return len(self.line)
