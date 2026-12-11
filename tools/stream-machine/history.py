"""What happened in each stream: who subscribed, gifted, cheered, tipped, raided, followed and redeemed, added up, kept on this
computer and downloadable as a spreadsheet. A stream is from Twitch saying it started to Twitch saying it ended."""
import csv
import io
import threading
import time

import analytics
from twitch import TwitchError

KEEP = 100                  # streams
ROWS = 5000                 # things remembered about any one of them
SAME_STREAM = 15 * 60       # a stream that drops and comes back within this is carried on, not counted as two
CHATTERS = 5000             # people whose messages are counted in one stream
SAMPLES = 2000              # looks at the number watching: over a day of them, one a minute
HEAVY = ("rows", "samples", "chat", "chatters")


def blank(started):
    return {"started": started, "ended": None, "subs": 0, "gifted": 0, "bits": 0, "tips": {}, "follows": 0, "raids": 0,
            "raiders": 0, "redemptions": 0, "rows": []}


class History:
    def __init__(self, document, clock=time.time):
        self.document, self.clock = document, clock
        self.lock = threading.RLock()
        self.streams = document.get("streams", [])

    def save(self):
        self.document.set("streams", self.streams)

    def live(self):
        with self.lock:
            return bool(self.streams) and self.streams[-1]["ended"] is None

    def began(self):
        with self.lock:
            if self.live():
                return
            last = self.streams[-1] if self.streams else None
            if last and self.clock() - last["ended"] < SAME_STREAM:
                last["ended"] = None
            else:
                self.streams = (self.streams + [blank(self.clock())])[-KEEP:]
            self.save()

    def finished(self):
        with self.lock:
            if self.live():
                self.streams[-1]["ended"] = self.clock()
                self.save()

    def twitch(self, kind, event):
        if kind == "stream.online":
            self.began()
        elif kind == "stream.offline":
            self.finished()

    def check(self, account):
        """When the connection is made: the app may have been opened in the middle of a stream, or after one ended."""
        user = account.saved().get("user_id")
        if not user:
            return
        try:
            on = bool(account.helix("streams?user_id=" + user).get("data"))
        except TwitchError:
            return
        if on:
            self.began()
        else:
            self.finished()

    def chat(self, event):
        """A chat message, as Twitch sends it. Only who spoke and when is counted, never what was said."""
        source = event.get("source_broadcaster_user_id")
        if source and source != event.get("broadcaster_user_id"):
            return
        with self.lock:
            if not self.live():
                return
            stream = self.streams[-1]
            minute = str(int((self.clock() - stream["started"]) // 60))
            chat, people = stream.setdefault("chat", {}), stream.setdefault("chatters", {})
            chat[minute] = chat.get(minute, 0) + 1
            name = str(event.get("chatter_user_name", ""))[:50]
            if name and (name in people or len(people) < CHATTERS):
                people[name] = people.get(name, 0) + 1
            # Written down with the next look at the viewers, not once a message.

    def sample(self, account):
        """Once a minute while live: how many are watching, and what the stream is called."""
        user = account.saved().get("user_id")
        if not user or not self.live():
            return
        try:
            found = account.helix("streams?user_id=" + user).get("data") or []
        except TwitchError:
            found = []
        with self.lock:
            if not self.live():
                return
            stream = self.streams[-1]
            if found:
                samples = stream.setdefault("samples", [])
                if len(samples) < SAMPLES:
                    samples.append([round(self.clock()), int(found[0].get("viewer_count", 0))])
                stream["title"] = str(found[0].get("title", ""))[:200]
                stream["category"] = str(found[0].get("game_name", ""))[:100]
            self.save()

    def find(self, ident):
        for index, stream in enumerate(self.streams):
            if stream["started"] == ident:
                return index
        raise KeyError(ident)

    def trends(self, key):
        with self.lock:
            return analytics.trends(self.streams, key, self.clock())

    def report(self, ident=None, compare=analytics.USUAL):
        """The report on one stream, or on the latest, beside the average of the span asked for."""
        with self.lock:
            if not self.streams:
                raise ValueError("There is no stream to report on yet.")
            index = len(self.streams) - 1 if ident is None else self.find(ident)
            return analytics.report(self.streams, index, self.clock(), compare)

    def news(self):
        """The report on a stream that has just ended, for as long as it is still news."""
        with self.lock:
            last = self.streams[-1] if self.streams else None
            if not last or last["ended"] is None or self.clock() - last["ended"] > analytics.FRESH:
                return None
            return analytics.report(self.streams, len(self.streams) - 1, self.clock())

    def event(self, listener, event):
        """Something the overlays were told of."""
        with self.lock:
            if not self.live():
                return
            stream, name, amount = self.streams[-1], str(event.get("name", "")), event.get("amount", 1)
            kind = listener.replace("-latest", "")
            if listener == "subscriber-latest":
                if event.get("isCommunityGift"):
                    return                                 # counted once, by the gift to the crowd it belongs to
                if event.get("bulkGifted"):
                    kind, name = "gift", str(event.get("sender") or name)
                    stream["subs"] += amount
                    stream["gifted"] += amount
                else:
                    kind = "gift" if event.get("gifted") else "sub"
                    name = str(event.get("sender") or name) if event.get("gifted") else name
                    stream["subs"] += 1
                    stream["gifted"] += 1 if event.get("gifted") else 0
                    amount = 1
            elif listener == "cheer-latest":
                kind = "bits"
                stream["bits"] += amount
            elif listener == "tip-latest":
                currency = str(event.get("currency") or "?")
                stream["tips"][currency] = round(stream["tips"].get(currency, 0) + amount, 2)
            elif listener == "follower-latest":
                kind, amount = "follow", 1
                stream["follows"] += 1
            elif listener == "raid-latest":
                stream["raids"] += 1
                stream["raiders"] += amount
            elif listener == "redemption-latest":
                stream["redemptions"] += 1
            else:
                return
            if len(stream["rows"]) < ROWS:
                stream["rows"].append([round(self.clock()), kind, name[:50], amount,
                                       str(event.get("currency") or event.get("item") or "")[:60]])
            self.save()

    def summary(self):
        with self.lock:
            out = []
            for index, stream in enumerate(self.streams):
                totals = {}
                for _, kind, name, amount, _ in stream["rows"]:
                    if kind in ("bits", "gift", "tip") and name:
                        totals.setdefault(kind, {})
                        totals[kind][name] = round(totals[kind].get(name, 0) + amount, 2)
                top = {kind: sorted(found.items(), key=lambda p: -p[1])[:5] for kind, found in totals.items()}
                out.append(dict({k: v for k, v in stream.items() if k not in HEAVY}, index=index, top=top, id=stream["started"]))
            return out[::-1]

    def sheet(self, index):
        """One stream as a CSV file. A name that a spreadsheet would read as a sum is kept as words."""
        with self.lock:
            if not 0 <= index < len(self.streams):
                raise KeyError(index)
            out = io.StringIO()
            writer = csv.writer(out)
            writer.writerow(["time (UTC)", "what", "who", "amount", "detail"])
            for at, kind, name, amount, detail in self.streams[index]["rows"]:
                safe = ["'" + v if v[:1] in "=+-@\t\r" else v for v in (name, detail)]
                writer.writerow([time.strftime("%Y-%m-%d %H:%M:%S", time.gmtime(at)), kind, safe[0], amount, safe[1]])
            return out.getvalue()
