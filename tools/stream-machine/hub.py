"""Passes events on to the overlays that are open, and keeps the recent ones for those that are not.

An overlay only counts what reaches it while its browser source is loaded. So each sub, gift, cheer, tip, raid, follow
and redemption is written down with a number, and each overlay set up here remembers the last number it has dealt with.
When its browser source comes back, whether OBS was closed or the source was hidden, it is given what it missed. Chat is
never kept or replayed, so an old command can never run twice."""
import json
import queue
import threading
import time
import uuid

import events as translate
from ws import Closed

KEEP = 600                       # events kept
CATCH_UP_SECONDS = 12 * 3600     # how old an event can be and still be worth catching up on: the length of a long stream
SEEN = 2000


class Client:
    """One open browser source. It has its own queue and thread, so a slow one never holds the others up."""

    def __init__(self, socket, instance, catch_up=None):
        self.socket, self.instance = socket, instance
        self.catch_up = CATCH_UP_SECONDS if catch_up is None else catch_up
        self.ready = False
        self.events = True                    # a live overlay is told how things stand, and is sent no events at all
        self.replay = None                    # or, for one played the central record, what gives it its part of that
        self.outbox = queue.Queue(maxsize=2000)
        self.thread = threading.Thread(target=self._drain, daemon=True)
        self.thread.start()

    def _drain(self):
        while True:
            message = self.outbox.get()
            if message is None:
                return
            try:
                self.socket.send(message)
            except Closed:
                return

    def send(self, message):
        try:
            self.outbox.put_nowait(json.dumps(message, ensure_ascii=False))
        except queue.Full:
            self.socket.close()

    def stop(self):
        try:
            self.outbox.put_nowait(None)
        except queue.Full:
            pass


class Hub:
    def __init__(self, data, clock=time.time):
        self.data, self.clock = data, clock
        self.lock = threading.RLock()
        self.clients = []
        self.ledger = None              # the central record, written as things are published
        self.quiet = lambda instance, listener, event: False     # what an overlay is to be spared, because another shows it
        self.watchers = []              # other parts of the app that want to hear of what happens
        self.dressers = []              # those that add to an event before anybody is told of it
        self.standing = {}               # what an overlay is told whenever it is ready, as it stands now, by listener
        saved = data.events
        self.log = saved.get("log", [])
        self.seq = saved.get("seq", 0)
        self.cursors = saved.get("cursors", {})
        self.seen = saved.get("seen", [])
        self.known = set(self.seen)

    def _save(self):
        self.data.events.data.update(log=self.log, seq=self.seq, cursors=self.cursors, seen=self.seen)
        self.data.events.set("seq", self.seq)

    def fresh(self, ident):
        """Whether this is the first time something with this id has arrived. The services can send a thing twice."""
        if not ident:
            return True
        with self.lock:
            if ident in self.known:
                return False
            self.known.add(ident)
            self.seen.append(ident)
            while len(self.seen) > SEEN:
                self.known.discard(self.seen.pop(0))
            return True

    def publish(self, listener, event):
        for dress in self.dressers:
            try:
                if dress(listener, event) is False:
                    return                      # not for showing at all
            except Exception:                  # what it would have added is not worth losing the event for
                pass
        who = event.pop("_who", None)           # a name for the app's own pages, never sent to anything on stream
        with self.lock:
            number = self.ledger.record(listener, event) if self.ledger else None
            message = {"t": "event", "listener": listener, "event": event}
            if listener not in translate.CHAT:
                self.seq += 1
                message["seq"] = self.seq
                self.log.append({"seq": self.seq, "at": self.clock(), "id": uuid.uuid4().hex,
                                 "listener": listener, "event": event, **({"who": who} if who else {})})
                del self.log[:-KEEP]
                self._save()
            for client in self.clients:
                if client.ready and client.events and not self.quiet(client.instance, listener, event):   # one still loading catches up when it says it is ready
                    client.send(message if not client.replay or number is None else dict(message, n=number))
        for watch in self.watchers:
            try:
                watch(listener, event)
            except Exception:                  # a sum gone wrong in one place must never stop an alert in another
                pass

    def publish_all(self, pairs, ident=""):
        with self.lock:
            if pairs and self.fresh(ident):
                for listener, event in pairs:
                    self.publish(listener, event)
                if ident:
                    self._save()

    def recent(self, count=60):
        with self.lock:
            return [dict(entry) for entry in self.log[-count:]][::-1]

    def join(self, socket, instance, catch_up=None):
        with self.lock:
            client = Client(socket, instance, catch_up)
            if instance not in self.cursors:
                self.cursors[instance] = self.seq          # a new overlay starts from now, not from history
                self._save()
            self.clients.append(client)
            return client

    def ready(self, client):
        """The overlay has loaded and restored what it keeps. Give it what it missed, then everything as it comes."""
        with self.lock:
            if client.ready or client not in self.clients:
                return 0
            others = any(c.ready and c.instance == client.instance for c in self.clients)
            since = self.cursors.get(client.instance, self.seq)
            missed = [] if others or not client.events or client.replay else [e for e in self.log
                                        if e["seq"] > since and self.clock() - e["at"] <= client.catch_up
                                        and not self.quiet(client.instance, e["listener"], e["event"])]
            for message in self.standing.get(client.instance, {}).values():   # first, since it can change what the missed events mean
                client.send(message)
            if client.replay:
                client.send({"t": "ledger", "facts": client.replay()})
            for entry in missed:
                client.send({"t": "event", "listener": entry["listener"], "event": entry["event"], "seq": entry["seq"],
                             "missed": True})
            client.ready = True
            return len(missed)

    def done(self, client, seq):
        with self.lock:
            if isinstance(seq, int) and self.cursors.get(client.instance, 0) < seq <= self.seq:
                self.cursors[client.instance] = seq
                self._save()

    def leave(self, client):
        with self.lock:
            if client in self.clients:
                self.clients.remove(client)
        client.stop()

    def stand(self, instance, message, keep=True):
        """Something that is true now, and not something that happened: told to the overlay's open sources, and again to any
        that load later, so it is never written down or caught up on."""
        with self.lock:
            kept = self.standing.setdefault(instance, {})
            if keep:
                kept[message.get("listener")] = message
            else:
                kept.pop(message.get("listener"), None)
            if not kept:
                del self.standing[instance]
            for client in self.clients:
                if client.ready and client.instance == instance:
                    client.send(message)

    def direct(self, instance, listener, event):
        """Something done to one live version alone, such as a button of its own: written down for it, and told to it."""
        with self.lock:
            number = self.ledger.record(listener, event, to=instance) if self.ledger else None
            for client in self.clients:
                if client.ready and client.instance == instance:
                    client.send({"t": "event", "listener": listener, "event": event, "n": number or 0})

    def note(self, listener, event):
        """Something the app did that overlays fed from the record follow, such as a lie being revealed: written down and
        told to them alone, so it is no part of the activity list."""
        with self.lock:
            number = self.ledger.record(listener, event) if self.ledger else None
            for client in self.clients:
                if client.ready and client.replay:
                    client.send({"t": "event", "listener": listener, "event": event, "n": number or 0})

    def forget(self, instance):
        with self.lock:
            self.standing.pop(instance, None)
            if self.cursors.pop(instance, None) is not None:
                self._save()

    def tell(self, message, instance=None, but=None):
        with self.lock:
            for client in self.clients:
                if client is not but and (instance is None or client.instance == instance):
                    client.send(message)

    def open_counts(self):
        with self.lock:
            counts = {}
            for client in self.clients:
                counts[client.instance] = counts.get(client.instance, 0) + 1
            return counts
