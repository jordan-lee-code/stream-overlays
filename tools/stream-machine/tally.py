"""Who has given how many subs and bits: all along, and in the stream now on. Chat asks with !subs, !bits, !topsubs and
!topbits. It counts from the same events the overlays are told of, so bits spent in extensions are in it too.

A sub counts for whoever paid for it: their own sub or resub counts one, and each sub they give counts one. Anything given
anonymously counts for nobody."""
import threading
import time

from twitch import TwitchError

MOST_PEOPLE = 20000
MOST = 10 ** 12
TOP = 10
COMMANDS = {"!subs": "subs", "!bits": "bits", "!bit": "bits", "!topsubs": "topsubs", "!topbits": "topbits"}
COOLDOWN = 10


def counted(number, word):
    return f"{number:,} {word}{'' if number == 1 else 's'}"


class Tally:
    def __init__(self, document, settings, account, history, clock=time.time):
        self.document, self.settings, self.account, self.history, self.clock = document, settings, account, history, clock
        self.lock = threading.RLock()
        self.people = document.get("people", {})            # name in small letters -> its row
        self.stream = document.get("stream", "")
        self.used = {}

    def on(self):
        return self.settings.get("tally", {}).get("on", True) is not False

    def turn(self, on):
        self.settings.set("tally", {"on": bool(on)})

    def save(self):
        self.document.data.update(people=self.people)
        self.document.set("stream", self.stream)

    def now(self):
        """Names the stream now on, or nothing. A new stream starts its own counts from nothing."""
        if not self.history.live():
            return ""
        key = str(self.history.streams[-1]["started"])
        if key != self.stream:
            self.stream = key
            for row in self.people.values():
                row.pop("now", None)
        return key

    def row(self, name):
        key = str(name).strip().lstrip("@").lower()[:50]
        if not key or key == "anonymous":
            return None
        found = self.people.get(key)
        if found is None:
            if len(self.people) >= MOST_PEOPLE:
                return None
            found = self.people[key] = {"name": str(name).strip().lstrip("@")[:50], "subs": 0, "gifted": 0, "bits": 0}
        return found

    def add(self, name, **amounts):
        with self.lock:
            live = self.now()
            row = self.row(name)
            if row is None:
                return
            for what, amount in amounts.items():
                row[what] = min(MOST, row.get(what, 0) + amount)
                if live:
                    now = row.setdefault("now", {})
                    now[what] = min(MOST, now.get(what, 0) + amount)
            self.save()

    def event(self, listener, event):
        """Something the overlays were told of."""
        amount = event.get("amount", 1)
        if not isinstance(amount, (int, float)) or amount < 0:
            return
        amount = int(amount)
        if listener == "cheer-latest" and amount:
            self.add(event.get("name", ""), bits=amount)
        elif listener == "subscriber-latest":
            if event.get("isCommunityGift"):
                return                                       # counted already, by the gift to the crowd it belongs to
            if event.get("bulkGifted"):
                self.add(event.get("sender") or event.get("name", ""), subs=amount, gifted=amount)
            elif event.get("gifted"):
                self.add(event.get("sender", ""), subs=1, gifted=1)
            else:
                self.add(event.get("name", ""), subs=1)

    def of(self, name):
        with self.lock:
            self.now()
            return dict(self.people.get(str(name).strip().lstrip("@").lower(), {"name": str(name).strip().lstrip("@"), "subs": 0, "gifted": 0, "bits": 0}))

    def top(self, what, count=TOP, now=False):
        with self.lock:
            self.now()
            value = (lambda r: r.get("now", {}).get(what, 0)) if now else (lambda r: r.get(what, 0))
            rows = sorted((r for r in self.people.values() if value(r) > 0), key=lambda r: (-value(r), r["name"].lower()))[:count]
            return [{"name": r["name"], "amount": value(r)} for r in rows]

    def total(self, what):
        with self.lock:
            return sum(r.get(what, 0) for r in self.people.values())

    # ---- chat --------------------------------------------------------------------------------------------------------

    def reply(self, what, name):
        if what in ("topsubs", "topbits"):
            kind = what[3:]
            rows = self.top(kind)
            if not rows:
                return f"No {kind} have been counted yet."
            return f"Top {kind}: " + ", ".join(f"{place}. {r['name']} {r['amount']:,}" for place, r in enumerate(rows, 1))
        word = "sub" if what == "subs" else "bit"
        row = self.of(name)
        said = f"{row['name']} has given {counted(row[what], word)}"
        if what == "subs" and row["gifted"]:
            said += f" ({row['gifted']:,} gifted)"
        this = row.get("now", {}).get(what, 0)
        if self.history.live():
            said += f", {this:,} of them this stream"
        place = next((i for i, r in enumerate(self.top(what, MOST_PEOPLE), 1) if r["name"].lower() == row["name"].lower()), 0)
        return said + (f". That is number {place} on the list." if place else ".")

    def command(self, word, rest, name, badges):
        """The tally's commands. What to say, "" to say nothing, or None when the word is not one of them."""
        what = COMMANDS.get(word)
        if not what or not self.on():
            return None
        asked = rest.split()[0] if rest.split() and what in ("subs", "bits") else ""
        key = (what, asked.lstrip("@").lower() or name.lower())
        if not badges & {"broadcaster", "moderator"}:
            if self.clock() - self.used.get(key if what in ("subs", "bits") else what, -1e12) < COOLDOWN:
                return ""
        if len(self.used) > 5000:
            self.used.clear()
        self.used[key if what in ("subs", "bits") else what] = self.clock()
        if asked and not asked.lstrip("@").replace("_", "").isalnum():
            return ""                                        # only a name is ever said back
        return self.reply(what, asked or name)

    # ---- looking after it --------------------------------------------------------------------------------------------

    def from_twitch(self):
        """Fill in bits given before the app was counting, from Twitch's own all-time list of the top hundred. A figure
        here that is already higher, as bits spent in extensions make it, is kept."""
        if not self.account.saved():
            raise ValueError("Sign in to Twitch first.")
        try:
            rows = self.account.helix("bits/leaderboard?count=100&period=all").get("data") or []
        except TwitchError as error:
            raise ValueError(f"Twitch would not say. {error}") from None
        changed = 0
        with self.lock:
            for found in rows:
                row = self.row(found.get("user_name", ""))
                score = found.get("score", 0)
                if row is not None and isinstance(score, int) and score > row["bits"]:
                    row["bits"] = min(MOST, score)
                    changed += 1
            self.save()
        return changed

    def forget(self):
        with self.lock:
            self.people = {}
            self.save()

    def status(self):
        return {"on": self.on(), "live": self.history.live(), "people": len(self.people),
                "subs": {"total": self.total("subs"), "top": self.top("subs"), "now": self.top("subs", now=True)},
                "bits": {"total": self.total("bits"), "top": self.top("bits"), "now": self.top("bits", now=True)}}
