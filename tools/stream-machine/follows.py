"""What happens when somebody follows: thanked by name, or welcomed without being named.

Unnamed, the stream sees a stand-in such as "A new friend" in every alert and overlay, and chat gets one general thank you,
while the app's own Activity still shows who it was. That suits anyone who would rather not have names, including the ones
follow bots choose, read out on their stream.

A chat thank you waits a few seconds for others to arrive and thanks them together, and there is never more than one in
half a minute, so a rush of follows cannot fill the chat."""
import threading
import time

DEFAULTS = {"anonymous": False, "standIn": "A new friend", "chat": False, "named": "Thanks for the follow, {user}!",
            "general": "Thank you for the follow, and welcome in!"}
GATHER = 6               # seconds a thank you waits for more followers
APART = 30               # seconds at least between two of them
AGAIN = 6 * 3600         # following again within this long is not news
NAMES = 5                # how many are named before the rest become a number
MOST = 5000


def listed(names):
    """"a", "a and b", "a, b and c", or the first few and how many more."""
    if len(names) > NAMES:
        return ", ".join(names[:NAMES]) + f" and {len(names) - NAMES} others"
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


class Follows:
    def __init__(self, settings, say, clock=time.monotonic, later=None):
        self.settings, self.say, self.clock = settings, say, clock
        self.later = later or self.timer
        self.lock = threading.Lock()
        self.seen = {}                      # name -> when they followed
        self.waiting = []                   # who is still to be thanked
        self.due = False
        self.last = -1e9

    @staticmethod
    def timer(seconds, work):
        made = threading.Timer(seconds, work)
        made.daemon = True
        made.start()

    def config(self):
        return dict(DEFAULTS, **self.settings.get("follows", {}))

    def save(self, sent):
        kept = self.config()
        for key in ("anonymous", "chat"):
            if key in sent:
                kept[key] = sent[key] is True
        for key, longest in (("standIn", 40), ("named", 400), ("general", 400)):
            if key in sent:
                value = " ".join(str(sent[key]).split())[:longest]
                if value.startswith(("/", ".")):
                    raise ValueError("A thank you cannot begin with / or a full stop, which Twitch reads as a command.")
                kept[key] = value or DEFAULTS[key]
        self.settings.set("follows", kept)

    def dress(self, listener, event):
        """Before anything is told of a follow: thank for it, and leave the name off if that is wanted."""
        if listener != "follower-latest":
            return True
        config = self.config()
        name = str(event.get("name", ""))
        now = self.clock()
        with self.lock:
            again = now - self.seen.get(name.lower(), -1e9) < AGAIN
            self.seen[name.lower()] = now
            while len(self.seen) > MOST:
                self.seen.pop(next(iter(self.seen)))
        if again:
            return False
        if config["chat"] and name:
            self.thank(name)
        if config["anonymous"]:
            event["_who"] = name                     # for the app's own eyes: the hub keeps it off everything else
            event["name"] = config["standIn"]
            event["anonymous"] = True
        return True

    def thank(self, name):
        with self.lock:
            self.waiting.append(name)
            del self.waiting[:-200]
            if self.due:
                return
            self.due = True
            wait = max(GATHER, self.last + APART - self.clock())
        self.later(wait, self.send)

    def send(self):
        config = self.config()
        with self.lock:
            names, self.waiting, self.due = self.waiting, [], False
            if not names or not config["chat"]:
                return
            self.last = self.clock()
        self.say(config["general"] if config["anonymous"] else config["named"].replace("{user}", listed(names)))
