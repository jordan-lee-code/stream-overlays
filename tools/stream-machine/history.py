"""What happened in each stream: who subscribed, gifted, cheered, tipped, raided, followed and redeemed, added up, kept on this
computer and downloadable as a spreadsheet. A stream is from Twitch saying it started to Twitch saying it ended."""
import csv
import io
import threading
import time

from twitch import TwitchError

KEEP = 100                  # streams
ROWS = 5000                 # things remembered about any one of them
SAME_STREAM = 15 * 60       # a stream that drops and comes back within this is carried on, not counted as two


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
                out.append(dict({k: v for k, v in stream.items() if k != "rows"}, index=index, top=top))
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
