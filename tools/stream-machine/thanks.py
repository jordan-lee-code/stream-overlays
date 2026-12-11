"""Thank-yous in chat for support: subs, resubs, gifted subs, bits, tips and raids, each with its own words and its own
switch. (Follows have theirs in follows.py, since they can also be left unnamed.)

A gift to the whole crowd is thanked once, not once for each person who received one, and there is a limit to how many can
go out in half a minute, so a rush never turns the chat into a list."""
import threading
import time

KINDS = ("sub", "resub", "gift", "cheer", "tip", "raid")
DEFAULTS = {
    "sub": {"on": False, "text": "Thank you for subscribing, {user}!"},
    "resub": {"on": False, "text": "Thank you for {months} months, {user}!"},
    "gift": {"on": False, "text": "{user} just gifted {amount} subs. Thank you!"},
    "cheer": {"on": False, "text": "Thank you for the {amount} bits, {user}!", "least": 100},
    "tip": {"on": False, "text": "Thank you for the {amount} tip, {user}!", "least": 1},
    "raid": {"on": False, "text": "Welcome in, raiders! Thank you {user} for bringing {amount} of you.", "least": 1},
}
WINDOW, MOST = 30, 6          # at most this many in this many seconds


class Thanks:
    def __init__(self, settings, say, clock=time.monotonic):
        self.settings, self.say, self.clock = settings, say, clock
        self.lock = threading.Lock()
        self.sent = []

    def config(self):
        found = self.settings.get("thanks", {})
        return {kind: dict(DEFAULTS[kind], **found.get(kind, {})) for kind in KINDS}

    def save(self, sent):
        kept = self.config()
        for kind in KINDS:
            given = sent.get(kind)
            if not isinstance(given, dict):
                continue
            if "on" in given:
                kept[kind]["on"] = given["on"] is True
            if "text" in given:
                text = " ".join(str(given["text"]).split())[:400]
                if text.startswith(("/", ".")):
                    raise ValueError("A thank you cannot begin with / or a full stop, which Twitch reads as a command.")
                kept[kind]["text"] = text or DEFAULTS[kind]["text"]
            if "least" in DEFAULTS[kind] and "least" in given:
                least = given["least"]
                if not isinstance(least, (int, float)) or isinstance(least, bool) or not 0 <= least <= 1000000:
                    raise ValueError("Give the smallest amount as a number.")
                kept[kind]["least"] = least
        self.settings.set("thanks", kept)

    def words(self, listener, event):
        """(kind, the thank you) for something that happened, or None."""
        amount, name = event.get("amount", 0), str(event.get("name", ""))
        if listener == "subscriber-latest":
            if event.get("isCommunityGift"):
                return None                          # thanked once already, with the gift to the crowd
            if event.get("gifted"):
                kind, name, amount = "gift", str(event.get("sender") or name), amount if event.get("bulkGifted") else 1
            else:
                kind = "resub" if amount > 1 else "sub"
        else:
            kind = {"cheer-latest": "cheer", "tip-latest": "tip", "raid-latest": "raid"}.get(listener)
        if not kind:
            return None
        config = self.config()[kind]
        if not config["on"] or amount < config.get("least", 0):
            return None
        text = config["text"]
        if kind == "gift" and amount == 1:
            text = text.replace("{amount} subs", "a sub")
        shown = f"{amount:,}" if isinstance(amount, int) else f"{amount:,.2f}"
        if kind == "tip" and event.get("currency"):
            shown += " " + str(event["currency"])
        values = {"{user}": name or "friend", "{amount}": shown, "{months}": str(amount), "{tier}": str(event.get("tier", "")).replace("000", "") or "1"}
        for key, value in values.items():
            text = text.replace(key, value)
        return kind, text.lstrip("/. ")

    def event(self, listener, event):
        found = self.words(listener, event)
        if not found:
            return
        now = self.clock()
        with self.lock:
            self.sent = [at for at in self.sent if now - at < WINDOW]
            if len(self.sent) >= MOST and found[0] != "raid":
                return
            self.sent.append(now)
        self.say(found[1])
