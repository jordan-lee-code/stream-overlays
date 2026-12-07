"""Which chat messages are votes in a Chat Poll that is open, so that the central record can keep those and nothing else of
what chat says. The poll itself is still counted by the overlay, played those votes back; this only decides what to keep.

A message is kept when a poll is open and it is one of the ways of voting: an option's words, its number or its letter. A
little time is allowed after the clock runs out, so that a poll which is extended or taken back is still whole."""
import re
import threading
import time

LETTERS = "abcdefgh"
AFTER = 60               # seconds votes are still kept once a poll's clock has run out
DEMO = ["Truth A", "Truth B", "The lie"]
LONGEST = 600


def plain(text):
    return " ".join(str(text or "").lower().split())


def start(rest, duration):
    """The options and length a line after the command asks for, or None when it does not start a poll."""
    lead = re.match(r"^(\d{1,3})s\b\s*", rest, re.IGNORECASE)
    if lead:
        duration, rest = max(5, min(LONGEST, int(lead.group(1)))), rest[lead.end():]
    labels = []
    for part in rest.split(","):
        label = plain(part)
        if label and label not in labels and len(labels) < len(LETTERS):
            labels.append(label)
    return (labels, duration) if len(labels) >= 2 else None


def matches(text, labels, anywhere):
    said = plain(text)
    choices = [str(n + 1) for n in range(len(labels))]
    if said in labels or said in choices or said in ["#" + n for n in choices] or said in list(LETTERS[:len(labels)]):
        return True
    return anywhere and any(re.search(r"(^|\s)" + re.escape(label) + r"($|\s|[.,!?])", said) for label in labels)


class Ballot:
    def __init__(self, polls, clock=time.time):
        self.polls, self.clock = polls, clock      # polls(): {instance: {"command", "duration", "anywhere", "mods", "lie"}}
        self.lock = threading.RLock()
        self.open = {}                             # instance -> {"labels", "duration", "until", "anywhere"}

    def begin(self, ident, labels, duration, anywhere, now):
        self.open[ident] = {"labels": [plain(label) for label in labels], "duration": duration, "until": now + duration + AFTER, "anywhere": anywhere}

    def hear(self, listener, event, to=None, at=None):
        """Follows polls being run, and says whether this message is a vote to keep."""
        now = self.clock() if at is None else at
        with self.lock:
            if listener == "lie-state":
                self.shown(event, now)
                return False
            if listener == "widget-button":
                self.pressed(to, str(event.get("field", "")), now)
                return False
            data = event.get("data") or {}
            words = str(data.get("text") or "").split()
            if not words:
                return False
            if words[0].startswith("!"):
                self.command(data, words, now)
                return False                       # commands are kept anyway
            return any(now < poll["until"] and matches(data.get("text"), poll["labels"], poll["anywhere"]) for poll in self.open.values())

    def command(self, data, words, now):
        badges = {str(b.get("type", "")).lower() for b in data.get("badges") or [] if isinstance(b, dict)}
        mod = "moderator" in badges or str((data.get("tags") or {}).get("mod")) == "1"
        for ident, found in self.polls().items():
            if words[0].lower() != found["command"] or not ("broadcaster" in badges or (found["mods"] and mod)):
                continue
            rest = " ".join(words[1:])
            verb = rest.lower()
            extend = re.fullmatch(r"extend(?:\s+(\d+))?", verb)
            held = self.open.get(ident)
            if verb in ("end", "cancel", "results", "hide"):
                continue                           # left to run out, in case it is taken back
            if extend:
                if held:
                    held["until"] += min(LONGEST, int(extend.group(1) or 15))
            elif verb in ("restart", "undo"):
                if held:
                    held["until"] = now + held["duration"] + AFTER
            else:
                made = start(rest, found["duration"])
                if not made and found.get("lie") and re.fullmatch(r"(\d{1,3}s)?", verb):
                    made = (list(LETTERS[:3]), start(verb + " a, b", found["duration"])[1])     # three statements read aloud
                if made:
                    self.begin(ident, made[0], made[1], found["anywhere"], now)

    def shown(self, state, now):
        """Two Truths putting somebody's three statements up opens a vote on them."""
        answers = state.get("answers") or []
        if len(answers) != 3 or state.get("letter") or state.get("back"):
            return
        for ident, found in self.polls().items():
            if found.get("lie"):
                self.begin(ident, answers, found["duration"], found["anywhere"], now)

    def pressed(self, ident, field, now):
        found = self.polls().get(ident)
        if not found:
            return
        held = self.open.get(ident)
        if field == "btnDemo":
            self.begin(ident, DEMO, found["duration"], found["anywhere"], now)
        elif held and field in ("btnRestart", "btnUndo"):
            held["until"] = now + held["duration"] + AFTER
        elif held and field == "btnExtend":
            held["until"] += 15
