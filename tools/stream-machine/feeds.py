"""What some overlays show that no event brings them: everyone subscribed at Tier 3 right now, what Spotify is playing, and which songs are waiting.

Both are things that are true for a while rather than things that happen, so they are told to the overlays that want them as
standing messages, which a browser source loading later is given too."""
import threading
import time

from twitch import TwitchError

ROSTER = ("tier3-spotlight", "unified-bar")
ROSTER_EVERY, ROSTER_RETRY, SOON = 600, 300, 15
MUSIC_EVERY = 5
QUEUE_NAMES = {"queue", "songqueue", "songs", "nextsong"}    # what the bar answers to for its queue card
QUEUE_KEPT = 10
PAGES = 100                          # a hundred to a page, so ten thousand subscribers
SIGN_IN_AGAIN = "Sign out of Twitch and sign in again, so the app may see who is subscribed."


class Feeds:
    def __init__(self, account, hub, instances, songs, kept, dataset, shows, clock=time.monotonic):
        self.account, self.hub, self.instances, self.songs, self.kept, self.clock = account, hub, instances, songs, kept, clock
        self.dataset, self.shows = dataset, shows             # what the live overlays are drawn from, and whether one has a card
        self.people, self.problem = None, ""
        self.due, self.heard = 0, -1e9
        self.stopped = threading.Event()

    def of(self, *kinds):
        return [ident for ident, found in list(self.instances().items()) if found.get("overlay") in kinds]

    def soon(self):
        """Someone has just subscribed at Tier 3, or the connection has just been made."""
        self.due = min(self.due, self.clock() + SOON)

    def event(self, listener, event):
        if listener == "subscriber-latest" and str(event.get("tier")) == "3000":
            self.soon()

    def tell(self):
        self.dataset.put("tier3-roster", {"people": self.people})
        for ident in self.of(*ROSTER):
            self.hub.stand(ident, {"t": "event", "listener": "tier3-roster", "event": {"people": self.people}})

    def tier3(self):
        """Everyone subscribed at Tier 3, asking Twitch for the list. Someone whose sub has lapsed is not on it."""
        me = self.account.saved().get("user_id", "")
        found, after = [], ""
        for _ in range(PAGES):
            page = self.account.helix(f"subscriptions?broadcaster_id={me}&first=100" + (f"&after={after}" if after else ""))
            found += [{"name": str(s.get("user_name") or s.get("user_login") or "")[:40], "gift": s.get("is_gift") is True}
                      for s in page.get("data") or [] if s.get("tier") == "3000" and s.get("user_id") != me]
            after = str((page.get("pagination") or {}).get("cursor") or "")
            if not after or not page.get("data"):
                break
        return sorted(found, key=lambda person: person["name"].lower())

    def roster(self):
        if not self.account.saved():
            self.people, self.problem = None, ""
            self.due = self.clock() + SOON
        else:
            try:
                self.people, self.problem, self.due = self.tier3(), "", self.clock() + ROSTER_EVERY
            except (TwitchError, ValueError, AttributeError, TypeError) as error:
                detail = str(getattr(error, "detail", "") or error)
                self.problem = SIGN_IN_AGAIN if "scope" in detail.lower() else f"The subscriber list could not be read. {error}"[:300]
                self.due = self.clock() + ROSTER_RETRY             # the last list known is kept meanwhile
        self.tell()

    def music(self):
        bars = [ident for ident in self.of("unified-bar") if self.hub.open_counts().get(ident)]
        open_now = self.hub.open_counts()
        live = [ident for ident in self.of("live-bar") if open_now.get(ident) and self.shows(ident, "music")]
        if not (bars or live) or not self.songs.signed_in_to_spotify():
            return
        try:
            found = self.songs.now_playing() or {}
        except ValueError:
            return
        item = found.get("item") or {}
        playing = bool(found.get("is_playing") and item.get("name"))
        said = {"playing": playing, "title": str(item.get("name") or "")[:200] if playing else "",
                "artist": ", ".join(str(a.get("name", "")) for a in item.get("artists") or [])[:200] if playing else "",
                "at": (found.get("progress_ms") or 0) / 1000, "length": (item.get("duration_ms") or 0) / 1000}
        if live:
            self.dataset.put("bar-music", said)
        for ident in bars:
            self.hub.stand(ident, {"t": "event", "listener": "bar-music", "event": said})

    def wants_queue(self, ident):
        """Whether this bar has a queue card, in its settings or added from chat. Spotify is only asked about the queue
        for a bar that shows it."""
        settings = (self.instances().get(ident) or {}).get("settings") or {}
        lists = [str(settings.get(f"slot{n}") or "").split(",") for n in range(1, 7)]
        saved = self.kept("unifiedbar_v1" + ("" if ident == "unified-bar" else "_" + ident))
        if isinstance(saved, dict) and isinstance(saved.get("slots"), list):
            lists += [part for part in saved["slots"] if isinstance(part, list)]
        return any("".join(str(word).lower().replace("_", " ").replace("-", " ").split()) in QUEUE_NAMES for part in lists for word in part)

    def queue(self):
        bars = [ident for ident in self.of("unified-bar") if self.hub.open_counts().get(ident) and self.wants_queue(ident)]
        open_now = self.hub.open_counts()
        live = [ident for ident in self.of("live-bar") if open_now.get(ident) and self.shows(ident, "queue")]
        if not (bars or live):
            return
        found = self.songs.feed() or {}
        waiting = [{"title": str(s.get("title") or "")[:200], "artist": str(s.get("artist") or "")[:200], "by": str(s.get("requested_by") or "")[:40]}
                   for s in found.get("queue") or [] if isinstance(s, dict) and s.get("title")][:QUEUE_KEPT]
        if live:
            self.dataset.put("bar-queue", {"songs": waiting})
        for ident in bars:
            self.hub.stand(ident, {"t": "event", "listener": "bar-queue", "event": {"songs": waiting}})

    def tick(self):
        self.dataset.tick()
        if self.clock() >= self.due and self.of(*ROSTER, "live-bar"):
            self.roster()
        if self.clock() - self.heard >= MUSIC_EVERY:
            self.heard = self.clock()
            self.music()
            self.queue()

    def start(self):
        def run():
            while not self.stopped.wait(1):
                try:
                    self.tick()
                except Exception as error:                    # one bad answer must not end the telling for good
                    self.problem = f"Telling the overlays went wrong: {error}"[:300]
                    self.due = self.clock() + ROSTER_RETRY
        threading.Thread(target=run, daemon=True).start()
