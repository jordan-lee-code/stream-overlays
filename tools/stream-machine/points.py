"""Loyalty points: viewers gather them by being there while you are live, and spend them in chat. Everything is kept on this
computer. Nothing is earned while you are offline, and your own account and any you list gather nothing."""
import threading
import time

from twitch import TwitchError

DEFAULTS = {"on": False, "name": "points", "every": 10, "amount": 10, "chat": 1, "sub": 100, "ignore": "nightbot, streamelements, streamlabs, moobot"}
MOST_PEOPLE = 20000
MOST = 10 ** 12


def whole(value, low, high, label):
    if not isinstance(value, int) or isinstance(value, bool) or not low <= value <= high:
        raise ValueError(f"{label}: give a whole number from {low} to {high}.")
    return value


class Points:
    def __init__(self, document, settings, account, live, clock=time.time):
        self.document, self.settings, self.account, self.live, self.clock = document, settings, account, live, clock
        self.lock = threading.RLock()
        self.people = document.get("people", {})            # user id -> [name, points]
        self.spoke = set()                                  # who has chatted since the last payment
        self.paid = None
        self.changed = False
        self.problem = ""
        self.stopped = threading.Event()

    def config(self):
        return dict(DEFAULTS, **self.settings.get("points", {}))

    def save_settings(self, sent):
        kept = self.config()
        if "on" in sent:
            kept["on"] = sent["on"] is True
        if "name" in sent:
            kept["name"] = " ".join(str(sent["name"]).split())[:30] or "points"
        for key, low, high, label in (("every", 1, 120, "Minutes between payments"), ("amount", 0, 100000, "Paid each time"),
                                      ("chat", 0, 100000, "Extra for having chatted"), ("sub", 0, 1000000, "For a sub or gift")):
            if key in sent:
                kept[key] = whole(sent[key], low, high, label)
        if "ignore" in sent:
            kept["ignore"] = str(sent["ignore"])[:2000]
        self.settings.set("points", kept)

    def save(self):
        with self.lock:
            if self.changed:
                self.document.set("people", self.people)
                self.changed = False

    def ignored(self, name):
        names = {n.strip().lower() for n in self.config()["ignore"].split(",") if n.strip()}
        return str(name).lower() in names

    def give(self, ident, name, amount):
        """Add to (or take from) one person. Nobody goes below nothing. Returns what they have now."""
        ident = str(ident)
        with self.lock:
            row = self.people.get(ident)
            if row is None:
                if len(self.people) >= MOST_PEOPLE or amount <= 0:
                    return 0
                row = self.people[ident] = [str(name)[:50], 0]
            row[0] = str(name)[:50] or row[0]
            row[1] = max(0, min(MOST, row[1] + int(amount)))
            self.changed = True
            return row[1]

    def of(self, ident):
        with self.lock:
            return self.people.get(str(ident), ["", 0])[1]

    def find(self, name):
        name = str(name).strip().lstrip("@").lower()
        with self.lock:
            return next((ident for ident, row in self.people.items() if row[0].lower() == name), None)

    def spend(self, ident, amount):
        """Take points for something. False, and nothing taken, when they have too few."""
        with self.lock:
            if amount < 0 or self.of(ident) < amount:
                return False
            if amount:
                self.people[str(ident)][1] -= amount
                self.changed = True
            return True

    def on(self):
        return self.config()["on"]

    def short(self, user, word, cost):
        return f"{user}, {word} costs {cost} {self.config()['name']}."

    def command(self, word, rest, ident, user, badges):
        """The points commands. What to say, or None when the word is not one of them or points are off."""
        config = self.config()
        if not config["on"] or word not in ("!points", "!top", "!givepoints", "!addpoints"):
            return None
        name, args = config["name"], rest.split()
        if word == "!top":
            rows = self.top(5)
            return "Most " + name + ": " + ", ".join(f"{r['name']} {r['points']}" for r in rows) if rows else f"Nobody has any {name} yet."
        if word == "!points":
            if not args:
                return f"{user} has {self.of(ident)} {name}."
            found = self.find(args[0])
            return f"{args[0].lstrip('@')} has {self.of(found) if found else 0} {name}."
        if word == "!addpoints" and not badges & {"broadcaster", "moderator"}:
            return ""
        if word == "!addpoints" and len(args) == 2 and args[0].lower() == "everyone" and args[1].isdigit() and 0 < len(args[1]) <= 9 and int(args[1]):
            try:
                count = self.gift_everyone(int(args[1]))
            except TwitchError:
                return "Twitch would not say who is in chat, so nothing was given."
            return f"{count} people in chat have been given {int(args[1])} {name}."
        found = self.find(args[0]) if len(args) == 2 else None
        signed = args[1][1:] if len(args) == 2 and args[1].startswith("-") and word == "!addpoints" else (args[1] if len(args) == 2 else "")
        if len(args) != 2 or not signed.isdigit() or len(signed) > 9:
            return f"Use {word} name amount."
        if not found:
            return f"{args[0].lstrip('@')} has not gathered any {name} yet."
        amount = int(args[1])
        if word == "!givepoints":
            if found == str(ident) or amount <= 0:
                return ""
            with self.lock:
                if not self.spend(ident, amount):
                    return f"{user}, you have {self.of(ident)} {name}."
                self.give(found, "", amount)
            return f"{user} gave {args[0].lstrip('@')} {amount} {name}."
        return f"{args[0].lstrip('@')} now has {self.give(found, '', amount)} {name}."

    def gift_everyone(self, amount):
        """Points for everybody in chat just now, leaving out you and those who gather nothing. Returns how many."""
        me = self.account.saved().get("user_id", "")
        present = [(ident, name) for ident, name, login in self.watching() if ident != me and not self.ignored(login) and not self.ignored(name)]
        for ident, name in present:
            self.give(ident, name, amount)
        self.save()
        return len(present)

    def balances(self, search="", count=100):
        """What people have, the most first, narrowed to names holding `search`."""
        search = str(search).strip().lstrip("@").lower()
        with self.lock:
            rows = [(ident, name, points) for ident, (name, points) in self.people.items() if search in name.lower()]
        return [{"id": ident, "name": name, "points": points} for ident, name, points in sorted(rows, key=lambda r: (-r[2], r[1].lower()))[:count]]

    def put(self, ident, amount):
        """Set what one person has."""
        whole(amount, 0, MOST, "Their balance")
        with self.lock:
            if str(ident) not in self.people:
                raise ValueError("They are not in the list any more.")
            self.people[str(ident)][1] = amount
            self.changed = True
        self.save()

    def forget(self, ident):
        with self.lock:
            if self.people.pop(str(ident), None) is not None:
                self.changed = True
        self.save()

    def top(self, count=10):
        with self.lock:
            rows = sorted(self.people.values(), key=lambda row: -row[1])[:count]
            return [{"name": name, "points": points} for name, points in rows if points]

    def chat(self, event):
        source = event.get("source_broadcaster_user_id")
        if source and source != event.get("broadcaster_user_id"):
            return
        with self.lock:
            if len(self.spoke) < MOST_PEOPLE:
                self.spoke.add(str(event.get("chatter_user_id", "")))

    def subscribed(self, event):
        """Somebody subscribed or gifted. Twitch's own notice is used, which says who."""
        config = self.config()
        kind = event.get("notice_type")
        if config["on"] and kind in ("sub", "resub", "community_sub_gift", "sub_gift") and not event.get("chatter_is_anonymous"):
            detail = event.get(kind) or {}
            if kind == "sub_gift" and detail.get("community_gift_id"):
                return
            times = int(detail.get("total") or 1) if kind == "community_sub_gift" else 1
            self.give(event.get("chatter_user_id", ""), event.get("chatter_user_name", ""), config["sub"] * times)

    def watching(self):
        """Everybody in chat just now, as (id, name)."""
        me = self.account.saved().get("user_id", "")
        found, after = [], ""
        for _ in range(20):
            page = self.account.helix(f"chat/chatters?broadcaster_id={me}&moderator_id={me}&first=1000"
                                      + (f"&after={after}" if after else ""))
            found += [(row.get("user_id", ""), row.get("user_name", ""), row.get("user_login", "")) for row in page.get("data") or []]
            after = (page.get("pagination") or {}).get("cursor", "")
            if not after:
                break
        return found

    def pay(self):
        """Called often. Pays everybody present once each time the interval has passed while live."""
        config, now = self.config(), self.clock()
        if not config["on"] or not self.live() or not self.account.saved():
            self.paid = None
            self.save()
            return
        if self.paid is None:
            self.paid = now
        if now - self.paid < config["every"] * 60:
            self.save()
            return
        try:
            present = self.watching()
            self.problem = ""
        except TwitchError as error:
            self.problem = ("Sign out of Twitch and sign in again, so the app may see who is in chat."
                            if "scope" in error.detail.lower() else str(error))
            return
        self.paid = now
        me = self.account.saved().get("user_id", "")
        with self.lock:
            spoke, self.spoke = self.spoke, set()
        for ident, name, login in present:
            if ident != me and not self.ignored(login) and not self.ignored(name):
                self.give(ident, name, config["amount"] + (config["chat"] if ident in spoke else 0))
        self.save()

    def status(self):
        return {"settings": self.config(), "top": self.top(50), "people": len(self.people), "problem": self.problem}

    def start(self):
        def run():
            while not self.stopped.wait(30):
                try:
                    self.pay()
                except (OSError, ValueError):
                    pass
        threading.Thread(target=run, daemon=True).start()
