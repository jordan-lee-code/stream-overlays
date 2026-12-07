"""A queue for playing with viewers: people ask to join in chat, the streamer or a moderator takes the next few, and an
overlay shows who is playing and who is up.

    !lobby join, !lobby leave, !lobby         anyone: join, leave, or ask where you are
    !lobby open, close, next [how many], remove <name>, clear      the streamer and moderators

The word can be changed. It is not !queue, which is the song queue's, or !join, which enters a giveaway."""
import re
import threading

DEFAULTS = {"on": False, "open": False, "word": "!lobby", "title": "Play with me", "take": 1, "subsFirst": False}
WORD = re.compile(r"^![a-z0-9_]{1,24}$")
MOST = 200
STAFF = {"broadcaster", "moderator"}
SUBS = {"subscriber", "founder"}


class Lobby:
    def __init__(self, settings, changed=lambda: None):
        self.settings, self.changed = settings, changed
        self.lock = threading.RLock()

    def config(self):
        return dict(DEFAULTS, **self.settings.get("lobby", {}))

    def people(self):
        found = self.settings.get("lobby_people", {})
        return {"waiting": list(found.get("waiting", [])), "playing": list(found.get("playing", []))}

    def state(self):
        """What the overlay and the pages are told. Nobody's account number goes with it."""
        config, people = self.config(), self.people()
        return {"on": config["on"], "open": config["open"], "word": config["word"], "title": config["title"],
                "waiting": [row["name"] for row in people["waiting"]], "playing": [row["name"] for row in people["playing"]]}

    def save(self, sent, check=lambda words: None):
        with self.lock:
            kept = self.config()
            for key in ("on", "open", "subsFirst"):
                if key in sent:
                    kept[key] = sent[key] is True
            if "word" in sent:
                word = str(sent["word"]).strip().lower()
                if not WORD.match(word):
                    raise ValueError("The word is ! followed by letters, numbers or underscores.")
                if word != kept["word"] or (kept["on"] and not self.config()["on"]):
                    check([word])
                kept["word"] = word
            if "title" in sent:
                kept["title"] = " ".join(str(sent["title"]).split())[:40]
            if "take" in sent:
                if not isinstance(sent["take"], int) or isinstance(sent["take"], bool) or not 1 <= sent["take"] <= 20:
                    raise ValueError("Take from 1 to 20 at a time.")
                kept["take"] = sent["take"]
            self.settings.set("lobby", kept)
        self.changed()

    def keep(self, people):
        self.settings.set("lobby_people", people)
        self.changed()

    # ---- what can be done ------------------------------------------------------------------------------------------

    def join(self, ident, name, sub=False):
        """Where they now are in the queue, counting from 1, and whether they were already in it."""
        with self.lock:
            people = self.people()
            waiting = people["waiting"]
            for place, row in enumerate(waiting, 1):
                if row["id"] == ident:
                    return place, True
            if len(waiting) >= MOST:
                raise ValueError("The queue is full.")
            row = {"id": ident, "name": name, "sub": bool(sub)}
            at = len(waiting)
            if sub and self.config()["subsFirst"]:
                at = next((i for i, other in enumerate(waiting) if not other.get("sub")), len(waiting))
            waiting.insert(at, row)
            self.keep(people)
            return at + 1, False

    def remove(self, who):
        """Takes somebody out, by account or name, from the queue or from those playing."""
        who = str(who).lstrip("@").lower()
        with self.lock:
            people = self.people()
            found = None
            for key in ("waiting", "playing"):
                for row in list(people[key]):
                    if row["id"] == who or row["name"].lower() == who:
                        people[key].remove(row)
                        found = row["name"]
            if found:
                self.keep(people)
            return found

    def next(self, count=None):
        """The next few start playing, in place of those who were."""
        with self.lock:
            people = self.people()
            count = max(1, min(20, count or self.config()["take"]))
            people["playing"], people["waiting"] = people["waiting"][:count], people["waiting"][count:]
            self.keep(people)
            return [row["name"] for row in people["playing"]]

    def clear(self):
        with self.lock:
            self.keep({"waiting": [], "playing": []})

    # ---- chat ----------------------------------------------------------------------------------------------------------

    def chat(self, word, rest, ident, name, badges):
        """What to answer, "" for nothing, or None when the message is not for the lobby."""
        config = self.config()
        if not config["on"] or word != config["word"]:
            return None
        parts = rest.split()
        verb = parts[0].lower() if parts else ""
        staff = bool(badges & STAFF)
        if verb == "join":
            if not config["open"]:
                return f"@{name} the lobby is closed at the moment."
            try:
                place, there = self.join(ident, name, bool(badges & SUBS))
            except ValueError as error:
                return f"@{name} {error}"
            return f"@{name} you are {'already ' if there else ''}number {place} in the lobby."
        if verb == "leave":
            return f"@{name} you have left the lobby." if self.remove(ident) else ""
        if staff and verb in ("open", "close"):
            self.save({"open": verb == "open"})
            return f"The lobby is open. Type {word} join to play." if verb == "open" else "The lobby is now closed."
        if staff and verb == "next":
            chosen = self.next(int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else None)
            return "Up now: " + ", ".join("@" + n for n in chosen) + "." if chosen else "Nobody is waiting."
        if staff and verb == "remove" and len(parts) > 1:
            found = self.remove(parts[1])
            return f"{found} has been taken out of the lobby." if found else ""
        if staff and verb == "clear":
            self.clear()
            return "The lobby is empty."
        if not verb:
            waiting = self.people()["waiting"]
            place = next((i for i, row in enumerate(waiting, 1) if row["id"] == ident), None)
            if place:
                return f"@{name} you are number {place} of {len(waiting)}."
            return f"{len(waiting)} waiting. Type {word} join to play." if config["open"] else "The lobby is closed at the moment."
        return ""
