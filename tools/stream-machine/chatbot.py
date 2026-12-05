"""The chat bot's basics: commands with their own replies and counters, messages on a timer, and shoutouts for raiders. It
speaks as the signed-in channel, through Twitch's own API, and everything it can do is off until it is set up."""
import collections
import re
import threading
import time
import urllib.parse

from twitch import TwitchError

ACCESS = ("everyone", "subscriber", "vip", "mod", "broadcaster")
NAME = re.compile(r"^![a-z0-9_]{1,30}$")
LONGEST = 450
SPACING = 1.5                     # seconds between two messages, so a busy moment never runs into Twitch's limits
SHOUTOUT = "Go and show {name} some love at https://twitch.tv/{login}"
DEFAULTS = {"commands": [], "timers": [], "liveOnly": True,
            "shoutout": {"raid": False, "minViewers": 2, "message": SHOUTOUT, "official": True, "command": False}}


def fill(template, **values):
    """A reply with its blanks filled in. Only the names given are replaced, and the result never starts like a command,
    so nobody can have the bot run one by putting it in their own words."""
    for key, value in values.items():
        template = template.replace("{" + key + "}", str(value))
    return " ".join(template.split()).lstrip("!/.\\ ")[:LONGEST]


def number(value, low, high, fallback):
    return value if isinstance(value, int) and not isinstance(value, bool) and low <= value <= high else fallback


def tidy(sent):
    """The settings as they will be kept, or a ValueError saying what is wrong with them."""
    if not isinstance(sent, dict):
        raise ValueError("Those are not the bot's settings.")
    commands, seen = [], set()
    for row in sent.get("commands") or []:
        name = str(row.get("name", "")).strip().lower()
        reply = str(row.get("reply", "")).strip()[:LONGEST]
        if not NAME.match(name):
            raise ValueError(f"{name or 'A command'}: use ! followed by letters, numbers or underscores.")
        if name in seen:
            raise ValueError(f"{name} is there twice.")
        if not reply:
            raise ValueError(f"{name} needs something to say.")
        seen.add(name)
        access = row.get("access", "everyone")
        commands.append({"name": name, "reply": reply, "access": access if access in ACCESS else "everyone",
                         "cooldown": number(row.get("cooldown"), 0, 3600, 10), "on": row.get("on") is not False})
    timers = []
    for row in sent.get("timers") or []:
        text = str(row.get("text", "")).strip()[:LONGEST]
        if not text:
            continue
        timers.append({"text": text, "minutes": number(row.get("minutes"), 5, 720, 20),
                       "lines": number(row.get("lines"), 0, 1000, 5), "on": row.get("on") is not False})
    if len(commands) > 200 or len(timers) > 30:
        raise ValueError("That is more than the bot can look after.")
    given = sent.get("shoutout") if isinstance(sent.get("shoutout"), dict) else {}
    shout = dict(DEFAULTS["shoutout"])
    shout.update(raid=given.get("raid") is True, official=given.get("official") is not False,
                 command=given.get("command") is True, minViewers=number(given.get("minViewers"), 0, 100000, 2),
                 message=str(given.get("message", SHOUTOUT)).strip()[:LONGEST])
    return {"commands": commands, "timers": timers, "liveOnly": sent.get("liveOnly") is not False, "shoutout": shout}


class ChatBot:
    def __init__(self, account, settings, live, clock=time.time):
        self.account, self.settings, self.live, self.clock = account, settings, live, clock
        self.outbox = collections.deque(maxlen=20)
        self.waiting, self.stopped = threading.Event(), threading.Event()
        self.used, self.sent = {}, collections.deque(maxlen=50)
        self.lines = 0
        self.timed = {}                # the text of a timer -> (when it last spoke, chat lines seen by then)
        self.problem = ""

    def config(self):
        return dict(DEFAULTS, **self.settings.get("chatbot", {}))

    def save(self, sent):
        self.settings.set("chatbot", tidy(sent))

    def on(self):
        return self.settings.get("chatbot_on", True) is not False

    def turn(self, on):
        self.settings.set("chatbot_on", bool(on))
        self.timed = {}                            # timers start their wait again, so nothing arrives the moment it is back

    def counts(self):
        return self.settings.get("chatbot_counts", {})

    def reset_count(self, name):
        counts = dict(self.counts())
        counts.pop(name, None)
        self.settings.set("chatbot_counts", counts)

    def status(self):
        return {"on": self.on(), "settings": self.config(), "counts": self.counts(), "problem": self.problem, "access": list(ACCESS)}

    # ---- saying things -------------------------------------------------------------------------------------------

    def say(self, text):
        if text:
            self.outbox.append(("say", text))
            self.waiting.set()

    def deliver(self, kind, what):
        """Send one queued thing to Twitch."""
        user = self.account.saved().get("user_id", "")
        try:
            if kind == "say":
                answer = self.account.helix("chat/messages", "POST",
                                            {"broadcaster_id": user, "sender_id": user, "message": what})
                row = (answer.get("data") or [{}])[0]
                self.sent.append(row.get("message_id"))
                if row.get("is_sent") is False:
                    raise TwitchError(str((row.get("drop_reason") or {}).get("message") or "Twitch dropped the message."))
            else:
                query = urllib.parse.urlencode({"from_broadcaster_id": user, "to_broadcaster_id": what, "moderator_id": user})
                self.account.helix("chat/shoutouts?" + query, "POST")
            self.problem = ""
        except TwitchError as error:
            self.problem = ("Sign out of Twitch and sign in again, so the bot is allowed to do that."
                            if "scope" in error.detail.lower() else str(error))

    def send_waiting(self):
        while self.outbox and not self.stopped.is_set():
            self.deliver(*self.outbox.popleft())
            self.stopped.wait(SPACING)

    # ---- hearing things ------------------------------------------------------------------------------------------

    def chat(self, event):
        """A chat message, as Twitch sends it."""
        source = event.get("source_broadcaster_user_id")
        if (source and source != event.get("broadcaster_user_id")) or event.get("message_id") in self.sent:
            return
        self.lines += 1
        if not self.on():
            return
        text = str((event.get("message") or {}).get("text", "")).strip()
        word, _, rest = text.partition(" ")
        word, rest = word.lower(), rest.strip()
        if not word.startswith("!"):
            return
        badges = {str(b.get("set_id")) for b in event.get("badges") or []}
        if event.get("chatter_user_id") == event.get("broadcaster_user_id"):
            badges.add("broadcaster")
        config = self.config()
        if word == "!so" and config["shoutout"]["command"] and badges & {"broadcaster", "moderator"} and rest:
            return self.shout(rest.split()[0].lstrip("@"))
        for row in config["commands"]:
            if row["name"] == word and row["on"] and self.may(badges, row["access"]):
                now, staff = self.clock(), badges & {"broadcaster", "moderator"}
                if not staff and now - self.used.get(word, -1e12) < row["cooldown"]:
                    return
                self.used[word] = now
                count = ""
                if "{count}" in row["reply"]:
                    counts = dict(self.counts())
                    count = counts[word] = counts.get(word, 0) + 1
                    self.settings.set("chatbot_counts", counts)
                self.say(fill(row["reply"], user=event.get("chatter_user_name", ""), arg=rest[:100], count=count))
                return

    @staticmethod
    def may(badges, level):
        ranks = {"everyone": None, "subscriber": {"subscriber", "founder", "vip", "moderator", "broadcaster"},
                 "vip": {"vip", "moderator", "broadcaster"}, "mod": {"moderator", "broadcaster"},
                 "broadcaster": {"broadcaster"}}
        return ranks[level] is None or bool(badges & ranks[level])

    def raid(self, event):
        shout = self.config()["shoutout"]
        if self.on() and shout["raid"] and int(event.get("viewers") or 0) >= shout["minViewers"]:
            self.shout(str(event.get("from_broadcaster_user_login", "")), viewers=event.get("viewers"))

    def shout(self, login, viewers=""):
        if not re.match(r"^\w{2,25}$", login):
            return
        try:
            found = (self.account.helix("users?login=" + login.lower()).get("data") or [None])[0]
        except TwitchError as error:
            self.problem = str(error)
            return
        if not found:
            return
        shout = self.config()["shoutout"]
        self.say(fill(shout["message"], name=found.get("display_name", login), login=found.get("login", login),
                      viewers=viewers))
        if shout["official"]:
            self.outbox.append(("shoutout", found.get("id", "")))
            self.waiting.set()

    # ---- on a timer ----------------------------------------------------------------------------------------------

    def tick(self):
        config = self.config()
        if not self.on() or not self.account.saved() or (config["liveOnly"] and not self.live()):
            self.timed = {}
            return
        now = self.clock()
        for row in config["timers"]:
            if not row["on"]:
                continue
            at, lines = self.timed.setdefault(row["text"], (now, self.lines))
            if now - at >= row["minutes"] * 60 and self.lines - lines >= row["lines"]:
                self.timed[row["text"]] = (now, self.lines)
                self.say(fill(row["text"]))
                return                  # one at a time, so two that fall due together do not arrive as a wall

    def start(self):
        def sender():
            while not self.stopped.is_set():
                self.waiting.wait(5)
                self.waiting.clear()
                self.send_waiting()

        def timer():
            while not self.stopped.wait(15):
                self.tick()
        threading.Thread(target=sender, daemon=True).start()
        threading.Thread(target=timer, daemon=True).start()
