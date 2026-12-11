"""The app's side of the live overlays: telling their browser sources how the dataset stands, and the chat commands that
move their cards about.

A live overlay is only ever sent the whole picture, and only when it has changed, so there is nothing for it to catch up on
and nothing for it to remember."""
import json
import threading

SLOTS = 6
CARDS = ("hype", "goal", "bitgoal", "subgoal", "topbits", "topgifter", "latest", "tier3", "music", "queue", "clock", "message")
ALIASES = {"hypetrain": "hype", "goals": "goal", "bits": "bitgoal", "subs": "subgoal", "top": "topbits", "gifter": "topgifter", "last": "latest",
           "spotify": "music", "nowplaying": "music", "songqueue": "queue", "songs": "queue", "nextsong": "queue", "time": "clock"}


def card_name(word):
    word = str(word).strip().lower()
    if word.startswith("overlay:"):
        ident = word[8:].strip()
        return "overlay:" + ident if ident and all(c.isalnum() or c == "-" for c in ident) else ""
    word = "".join(word.replace("_", " ").replace("-", " ").split())
    word = ALIASES.get(word, word)
    return word if word in CARDS else ""


def slot_lists(values):
    """The cards in each of the six parts, out of a bar's settings."""
    return [[name for name in (card_name(w) for w in str(values.get(f"slot{n}") or "").split(",")) if name] for n in range(1, SLOTS + 1)]


class Live:
    def __init__(self, app):
        self.app = app
        self.lock = threading.RLock()
        self.sent = {}                       # instance -> what it was last told

    def instances(self):
        return {ident: found for ident, found in list(self.app.instances().items())
                if self.app.library.native(found.get("overlay")) and not self.app.library.replayed(found.get("overlay"))
                and not self.app.library.native(found.get("overlay")).get("own")}

    def push(self):
        """Tells every live overlay how things stand, where that differs from what it was last told."""
        # The hub's lock first, always: some events are counted, and so told, while it is already held.
        with self.app.hub.lock, self.lock:
            found = self.instances()
            self.sent = {ident: said for ident, said in self.sent.items() if ident in found}
            if not found:
                return
            data = self.app.dataset.snapshot()
            for ident, one in found.items():
                message = {"t": "data", "listener": "data", "data": data, "bar": {"hidden": one.get("hidden") is True}}
                said = json.dumps(message, sort_keys=True)
                if self.sent.get(ident) != said:
                    self.sent[ident] = said
                    self.app.hub.stand(ident, message)

    def shows(self, ident, card):
        found = self.app.instances().get(ident)
        return bool(found) and any(card in cards for cards in slot_lists(self.app.field_data(dict(found, id=ident))))

    # ---- from chat -----------------------------------------------------------------------------------------------

    def event(self, listener, event):
        if listener != "message":
            return
        data = event.get("data") or {}
        words = str(data.get("text") or "").split()
        if not words:
            return
        badges = {str(b.get("type")) for b in data.get("badges") or [] if isinstance(b, dict)}
        for ident, found in self.instances().items():
            values = self.app.field_data(dict(found, id=ident))
            if words[0].lower() != str(values.get("command") or "!bar").strip().lower():
                continue
            allowed = "broadcaster" in badges or (values.get("whoCanManage") != "broadcaster"
                                                  and ("moderator" in badges or str((data.get("tags") or {}).get("mod")) == "1"))
            if allowed:
                self.command(ident, found, values, words[1:])

    def run(self, ident, text):
        """A command typed in the dock, for one live overlay."""
        found = self.instances()[ident]
        values = self.app.field_data(dict(found, id=ident))
        words = str(text).split()
        if words[0].lower() != str(values.get("command") or "!bar").strip().lower():
            raise ValueError(f"This one answers to {values.get('command') or '!bar'}, and to !totals.")
        self.command(ident, found, values, words[1:])

    def command(self, ident, found, values, words):
        """!bar, an action, then what it acts on and where."""
        verb = words[0].lower() if words else ""
        rest = words[1:]
        if verb == "hide":
            self.hide(ident, True)
        elif verb == "show" and not rest:
            self.hide(ident, False)
        elif verb == "next":
            self.app.hub.tell({"t": "do", "verb": "next"}, instance=ident)
        elif verb == "show":
            card = card_name("".join(rest))
            if card:
                self.app.hub.tell({"t": "do", "verb": "show", "card": card}, instance=ident)
        elif verb in ("add", "remove", "clear"):
            numbered = bool(rest) and rest[-1].isdigit()
            number = int(rest[-1]) if numbered else 0
            named = rest[:-1] if numbered else rest
            card = card_name("".join(named))
            if number > SLOTS or (numbered and not number):
                return
            if (verb == "add" and not (card and number)) or (verb == "remove" and not card) or (verb == "clear" and (named or not number)):
                return
            lists = slot_lists(values)
            for index, cards in enumerate(lists, 1):
                if number and index != number:
                    continue
                if verb == "add":
                    if card not in cards:
                        cards.append(card)
                else:
                    cards[:] = [c for c in cards if verb == "remove" and c != card]
            # Kept in the overlay's own settings, so the change can be seen and undone on its Cards board.
            self.app.change(ident, settings=dict(found.get("settings") or {}, **{f"slot{n}": ", ".join(cards) for n, cards in enumerate(lists, 1)}))
        elif verb == "reset" and not rest:
            kept = {k: v for k, v in (found.get("settings") or {}).items() if not k.startswith("slot")}
            self.app.change(ident, settings=kept)
            self.hide(ident, False)

    def hide(self, ident, hidden):
        with self.app.lock:
            every = self.app.instances()
            if ident not in every:
                return
            every[ident]["hidden"] = hidden
            self.app._keep(every)
        self.push()
