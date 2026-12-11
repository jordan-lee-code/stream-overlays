"""Bits spent through Blerp and Tangia. Both take bits through a Twitch extension, and Twitch leaves extension bits out
of what it tells an app, so each is learned about another way: Blerp from what it says in chat, and Tangia from an alert
that opens an address of this app's with what was bought on the end of it.

Either way it becomes an ordinary cheer for the overlays, so every one that counts bits counts these too."""
import hmac
import re
import secrets
import threading
import time
from urllib.parse import parse_qsl

import events as translate

# "Borgdorf shared 33 Max Verstappen for 100 bits (sound)": the viewer, and the bits it names after "for".
BLERP = re.compile(r"^(?:blerp:\s*)?(?:@?(?P<who>\w{2,25})\s+shared\b)?.*\bfor\s+(?P<bits>\d[\d,]*)\s+bits?\b", re.I | re.S)
# The names a price and a viewer are likely to have in what Tangia adds to the address, tried in this order. Tangia does not
# publish them, so what actually arrives is shown on the dashboard.
AMOUNTS = ("bits", "bit", "amount", "price", "cost", "value", "total")
WHO = ("displayname", "username", "user", "viewer", "sender", "buyer", "name")
TWICE = 3.0                     # the same alert opened twice, as by two copies of a browser source, within this many seconds


def cheer(name, amount, source, message=""):
    return ("cheer-latest", {"type": "cheer", "name": str(name)[:50], "amount": amount, "message": message[:500],
                             "source": source})


class Extensions:
    def __init__(self, settings, logins, hub, clock=time.time):
        self.settings, self.logins, self.hub, self.clock = settings, logins, hub, clock
        self.lock = threading.Lock()
        self.recent = {}
        self.last = {"blerp": "", "tangia": ""}

    # ---- Blerp ---------------------------------------------------------------------------------------------------------

    def blerp_settings(self):
        saved = self.settings.get("blerp", {})
        return {"on": saved.get("on", True) is not False, "name": str(saved.get("name") or "blerp")}

    def set_blerp(self, on, name):
        name = str(name or "blerp").strip().lstrip("@").lower()
        if not re.match(r"^\w{2,25}$", name):
            raise ValueError("That is not a Twitch account name.")
        self.settings.set("blerp", {"on": bool(on), "name": name})

    def from_chat(self, event):
        """A chat message as Twitch sends it. Returns the cheer it stands for, when it is Blerp saying bits were spent.
        Only Blerp's own account counts, so a viewer typing the same words adds nothing, and so does another channel's
        Blerp in a shared chat."""
        saved = self.blerp_settings()
        source = event.get("source_broadcaster_user_id")
        if (not saved["on"] or str(event.get("chatter_user_login", "")).lower() != saved["name"]
                or (source and source != event.get("broadcaster_user_id"))):
            return []
        text = str((event.get("message") or {}).get("text", ""))
        found = BLERP.search(text)
        amount = translate.whole(found.group("bits").replace(",", "")) if found else 0
        if not 0 < amount <= 1000000:
            return []
        who = found.group("who") or "Blerp"
        self.last["blerp"] = f"{who}, {amount} bits"
        return [cheer(who, amount, "blerp", text)]

    # ---- Tangia --------------------------------------------------------------------------------------------------------

    def tangia_key(self):
        """The part of the address that is a secret, so that no other website can add bits that were never spent."""
        with self.lock:
            key = self.logins.get("tangia", {}).get("key", "")
            if not key:
                key = secrets.token_urlsafe(18)
                self.logins.set("tangia", {"key": key})
            return key

    def tangia(self, key, query):
        """What an alert's address was opened with. Returns (status, a line saying what was made of it)."""
        if not hmac.compare_digest(str(key).encode(), self.tangia_key().encode()):
            return 403, "That is not this app's Tangia address."
        given = parse_qsl(query[:4000])
        named = {k.lower().split(".")[-1]: v for k, v in given if k.lower() != "debug"}
        amount = next((translate.money(named[k]) for k in AMOUNTS if translate.money(named.get(k, ""))), 0)
        if not amount or amount != int(amount) or amount > 1000000:
            seen = ", ".join(f"{k}={v[:30]}" for k, v in given if k.lower() != "debug")[:300]
            self.last["tangia"] = f"Tangia called, but no whole number of bits was found. It sent: {seen or 'nothing'}"
            return 200, self.last["tangia"]
        who = next((named[k] for k in WHO if named.get(k)), "Tangia")
        with self.lock:
            now = self.clock()
            self.recent = {q: at for q, at in self.recent.items() if now - at < TWICE}
            again = query in self.recent
            self.recent[query] = now
        if again:
            return 200, "The same alert again a moment later, so it was counted once."
        self.hub.publish(*cheer(who, int(amount), "tangia"))
        self.last["tangia"] = f"{who[:50]}, {int(amount)} bits. It sent: {', '.join(k for k, _ in given if k != 'debug')[:200]}"
        return 200, self.last["tangia"]
