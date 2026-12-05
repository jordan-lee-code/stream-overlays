"""The bits goal a streamer has set on Twitch, used to measure the bits spent. Each time Twitch's figure rises, the rise is
passed to the overlays that have chosen to count bits this way, which add it to their own total in place of the cheers they
would otherwise count. Their targets and resets stay their own, so the goal on Twitch never needs making afresh.

Only goals for bits are looked at. When several are running the newest is the one measured, since the same bits move all of
them, and when none is running the overlays go back to counting what happens."""
import threading
import time

from twitch import TwitchError

KIND = "new_bit"
ALLOW = "Sign out of Twitch and sign in again, so that the app is allowed to read your goals."
STILL_NEWS = 12 * 3600          # how long a figure can have gone unchecked and still be measured from: one long stream


def whole(value):
    try:
        return max(0, int(value))
    except (TypeError, ValueError):
        return 0


class Goals:
    def __init__(self, account, hub, settings, followers, clock=time.time):
        self.account, self.hub, self.settings, self.followers, self.clock = account, hub, settings, followers, clock
        self.lock = threading.RLock()
        self.over = set()
        self.problem = ""
        self.restore()

    def restore(self):
        saved = self.settings.get("goals", {})
        self.user, self.at = saved.get("user", ""), saved.get("at", 0)
        self.found = dict(saved.get("goals", {})) if self.recent() else {}

    def recent(self):
        """Whether the figures held are recent enough that a difference from them is bits spent just now."""
        return bool(self.user) and self.user == self.account.saved().get("user_id") and self.clock() - self.at < STILL_NEWS

    def save(self):
        self.settings.set("goals", {"user": self.user, "at": self.at, "goals": self.found})

    def forget_stale(self):
        if self.user and not self.recent():
            self.found, self.user, self.at = {}, "", 0

    def newest(self):
        return max(self.found, key=lambda i: self.found[i]["started"]) if self.found else None

    def current(self):
        with self.lock:
            ident = self.newest()
            return dict(self.found[ident]) if ident else None

    def status(self):
        return {"goal": self.current(), "problem": self.problem}

    def message(self, on):
        return {"t": "event", "listener": "goal-feed", "event": {"kind": "bits", "on": on}}

    def tell(self):
        with self.lock:
            for ident in self.followers():
                self.hub.stand(ident, self.message(bool(self.found)))

    def release(self, ident):
        self.hub.stand(ident, self.message(False), keep=False)

    def take(self, goal, started, measured, began=False):
        """Note one goal's figure. Returns the bits spent since it was last noted. `measured` is whether everything running
        was already known, so that a goal not seen before must be a new one, which started at nothing."""
        ident, amount = str(goal.get("id", "")), whole(goal.get("current_amount"))
        known = self.found.get(ident)
        if known:
            before = known["amount"]
            if amount == 0 and not began:
                before = 0                       # the streamer has reset it
            # A lower figure that is not nothing is most likely an older message arriving late. Going down with it would count
            # the same bits twice on the way back up.
            amount = max(amount, before)
        else:
            before = 0 if measured else amount
        self.found[ident] = {"amount": amount, "target": whole(goal.get("target_amount")),
                             "name": str(goal.get("description") or "")[:80],
                             "started": str(started or (known or {}).get("started") or "")}
        return amount - before

    def spent(self, ident, bits):
        if bits > 0 and ident == self.newest():
            self.hub.publish("goal-bits", {"type": "goal-bits", "amount": bits, "name": self.found[ident]["name"]})

    def refresh(self):
        """Ask Twitch what is running now: when the connection is made, every hour, and when an overlay starts using it."""
        user = self.account.saved().get("user_id", "")
        if not user:
            return self.clear()
        try:
            data = self.account.helix(f"goals?broadcaster_id={user}").get("data") or []
        except TwitchError as error:
            refused = "scope" in error.detail.lower()
            with self.lock:
                self.problem = ALLOW if refused else str(error)
                if refused:
                    self.found = {}
                return self.tell()          # a passing failure leaves the last figures where they are
        with self.lock:
            self.forget_stale()
            measured = self.recent()
            self.user, self.at, self.problem = user, self.clock(), ""
            running = {str(g.get("id", "")): g for g in data if g.get("type") == KIND and str(g.get("id", "")) not in self.over}
            self.found = {i: g for i, g in self.found.items() if i in running}
            rises = [(i, self.take(g, g.get("created_at"), measured)) for i, g in running.items()]
            self.save()
            self.tell()
            for ident, bits in rises:
                self.spent(ident, bits)

    def event(self, kind, goal):
        """A goal starting, moving or ending, as Twitch says it happens. These can arrive out of order."""
        ident = str(goal.get("id", ""))
        with self.lock:
            if goal.get("type") != KIND or ident in self.over:
                return
            self.forget_stale()
            measured = self.recent()
            if measured:
                self.at = self.clock()      # only a full look at what is running can start the measuring
            bits = self.take(goal, goal.get("started_at"), measured, began=kind == "channel.goal.begin")
            if kind == "channel.goal.end":
                self.spent(ident, bits)             # what it gained at the last moment, before it goes
                self.over.add(ident)
                del self.found[ident]
                self.tell()
            else:
                self.tell()
                self.spent(ident, bits)
            self.save()

    def clear(self):
        with self.lock:
            if self.found or self.problem or self.user:
                self.found, self.over, self.problem, self.user, self.at = {}, set(), "", "", 0
                self.save()
                self.tell()
