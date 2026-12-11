"""The chat bot's basics: commands with their own replies and counters, messages on a timer, and shoutouts for raiders. It
speaks as the signed-in channel, through Twitch's own API, and everything it can do is off until it is set up."""
import collections
import datetime
import re
import threading
import time
import urllib.parse

import expressions
import quotes as quotebook
import readymade
import shoutouts
import teams
import soundboard
from twitch import TwitchError

ACCESS = ("everyone", "subscriber", "vip", "mod", "broadcaster")
# How an answer reaches chat: said to everybody, with the asker's name on the front, as a reply to their message, or privately.
HOW = ("say", "mention", "reply", "whisper")
NO_WHISPER = ("Twitch would not send a whisper. It needs signing in again, a verified phone number on the account, and it limits "
              "how many new people can be whispered in a day.")
NAME = re.compile(r"^![a-z0-9_]{1,30}$")
GROUP = "Your own"
ASKED_EVERY = 30                  # seconds what Twitch says about the stream is remembered for
LONGEST = 450
ALLOW = "Sign out of Twitch and sign in again, so the bot is allowed to do that."
SPACING = 1.5                     # seconds between two messages, so a busy moment never runs into Twitch's limits
DEFAULTS = {"commands": [], "timers": [], "liveOnly": True, "builtinHow": "reply",
            "shoutout": dict(shoutouts.defaults(), raid=False, minViewers=2, command=False, first=False, people=[], team=False, skipTeams=[], teamMessage="")}
LOGIN = re.compile(r"^[a-z0-9_]{2,25}$")
MOST_PEOPLE = 300


def fill(template, **values):
    """A reply with its blanks filled in. Only the names given are replaced, and the result never starts like a command,
    so nobody can have the bot run one by putting it in their own words."""
    for key, value in values.items():
        template = template.replace("{" + key + "}", str(value))
    return " ".join(template.split()).lstrip("!/.\\ ")[:LONGEST]


def addressed(how, text, name):
    """The words as they go out. A reply already shows who it is to, so a name leading it is dropped; a mention makes sure
    the name is there, once, as one Twitch will light up."""
    if not name:
        return text
    lead = re.match(rf"@?{re.escape(name)}\s*[,:]\s*", text, re.I)
    if how == "reply" or how == "whisper":
        rest = text[lead.end():] if lead else text
        return rest[:1].upper() + rest[1:] if lead else rest
    if how == "mention":
        if f"@{name.lower()}" in text.lower():
            return text
        if lead:
            return f"@{name}, {text[lead.end():]}"[:LONGEST]
        return f"@{name} {text}"[:LONGEST]
    return text


def number(value, low, high, fallback):
    return value if isinstance(value, int) and not isinstance(value, bool) and low <= value <= high else fallback


def spoken(seconds):
    """A length of time as somebody would say it, to its two largest parts."""
    minutes = int(max(0, seconds) // 60)
    parts = []
    for size, word in ((525600, "year"), (43200, "month"), (1440, "day"), (60, "hour"), (1, "minute")):
        many, minutes = divmod(minutes, size)
        if many:
            parts.append(f"{many} {word}{'' if many == 1 else 's'}")
    return " and ".join(parts[:2]) or "less than a minute"


def people(given):
    """The people to shout out as they arrive, each with a message of their own or none. Names can also be given alone, in a
    list or typed with spaces or commas."""
    found, seen = [], set()
    rows = re.split(r"[\s,]+", given) if isinstance(given, str) else given if isinstance(given, list) else []
    for row in rows:
        row = row if isinstance(row, dict) else {"login": row}
        login = str(row.get("login") or "").strip().lstrip("@").lower()
        message = str(row.get("message") or "").strip()
        if not login:
            if message:
                raise ValueError("Give each person their Twitch name.")
            continue
        if not LOGIN.match(login):
            raise ValueError(f"{login[:40]} is not a Twitch name.")
        if login not in seen:
            seen.add(login)
            found.append({"login": login, "message": shoutouts.fixed(message, login)["message"]})
    if len(found) > MOST_PEOPLE:
        raise ValueError(f"Up to {MOST_PEOPLE} people can be shouted out as they arrive.")
    return found


def tidy_shoutout(given):
    """The shoutout settings as they will be saved."""
    given = given if isinstance(given, dict) else {}
    skipped = given.get("skipTeams") if isinstance(given.get("skipTeams"), list) else []
    return dict(shoutouts.tidy(given), raid=given.get("raid") is True, command=given.get("command") is True,
                minViewers=number(given.get("minViewers"), 0, 100000, 2), first=given.get("first") is True, people=people(given.get("people")),
                team=given.get("team") is True, skipTeams=[str(name).lower()[:100] for name in skipped[:50]], teamMessage=shoutouts.fixed(given.get("teamMessage"), "The team message")["message"])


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
        sound = soundboard.source(row.get("sound"))
        if not reply and not sound:
            raise ValueError(f"{name} needs something to say, or a sound to play.")
        trouble = expressions.problem(reply)
        if trouble:
            raise ValueError(f"{name}: {trouble}")
        if row.get("on") is not False and any(mark in reply for mark in readymade.UNFILLED):
            raise ValueError(f"{name} still has a part in square brackets for you to fill in. Fill it in, or leave it off.")
        seen.add(name)
        access = row.get("access", "everyone")
        commands.append({"name": name, "reply": reply, "access": access if access in ACCESS else "everyone",
                         "cooldown": number(row.get("cooldown"), 0, 3600, 10), "on": row.get("on") is not False,
                         "group": str(row.get("group") or GROUP)[:40]})
        commands[-1]["how"] = row.get("how") if row.get("how") in HOW else "say"
        if sound:
            commands[-1].update(sound=sound, volume=number(row.get("volume"), 0, 100, 70))
        if number(row.get("cost"), 1, 10 ** 9, 0):
            commands[-1]["cost"] = row["cost"]
    timers = []
    for row in sent.get("timers") or []:
        text = str(row.get("text", "")).strip()[:LONGEST]
        if not text:
            continue
        timers.append({"text": text, "minutes": number(row.get("minutes"), 5, 720, 20),
                       "lines": number(row.get("lines"), 0, 1000, 5), "on": row.get("on") is not False})
    if len(commands) > 300 or len(timers) > 30:
        raise ValueError("That is more than the bot can look after.")
    shout = tidy_shoutout(sent.get("shoutout"))
    builtin = sent.get("builtinHow", "reply")
    return {"builtinHow": builtin if builtin in HOW else "reply", "commands": commands, "timers": timers, "liveOnly": sent.get("liveOnly") is not False, "shoutout": shout}


class ChatBot:
    def __init__(self, account, settings, live, clock=time.time):
        self.account, self.settings, self.live, self.clock = account, settings, live, clock
        self.outbox = collections.deque(maxlen=20)
        self.waiting, self.stopped = threading.Event(), threading.Event()
        self.used, self.sent = {}, collections.deque(maxlen=50)
        self.lines = 0
        self.timed = {}                # the text of a timer -> (when it last spoke, chat lines seen by then)
        self.problem = ""
        self.points = None             # loyalty points, when the app gives the bot them
        self.tally = None              # who has given how many subs and bits, likewise
        self.hypetrain = None          # how the Hype Train stands
        self.sounds = None             # what plays a command's sound
        self.stream = lambda: "live" if self.live() else ""       # something that names this stream, or nothing while off air
        self.shouting = threading.RLock()
        self.teams = teams.Teams(account, clock)
        self.redeems = None            # what viewers spend points on, likewise
        self.bit_control = None        # skips, holds and releases bit alerts, when there are any
        self.voices = None             # text to speech, for `!tts voice`
        self.shouted = None            # told of each shoutout, so a clip can be shown
        self.lobby = None              # the viewer queue
        self.moves = None              # scene moves in OBS
        self.clash = lambda words: None    # refuses a word something else already answers to
        self.asked = {}                # what Twitch last said about the stream, and when
        had = int(self.settings.get("chatbot_stocked", 0))
        if had < readymade.VERSION:
            self.stock(newer_than=had)
            self.settings.set("chatbot_stocked", readymade.VERSION)

    SHARED = ("name", "reply", "access", "cooldown", "group", "how", "cost")

    def share(self):
        """The commands as something to give to somebody else. What a command plays is a file on this computer, so it is
        left out, and so is a command that only plays something."""
        return {"streamMachineCommands": 1, "commands": [{k: row[k] for k in self.SHARED if k in row} for row in self.config()["commands"] if row.get("reply")]}

    def take(self, shared, check):
        """Adds somebody else's commands, switched off until they have been looked over. One whose word is taken, or that
        is not a sound command, is left out and named with why."""
        if not isinstance(shared, dict) or shared.get("streamMachineCommands") != 1 or not isinstance(shared.get("commands"), list):
            raise ValueError("That is not a file of commands from Stream Machine.")
        added, left = [], []
        for given in shared["commands"][:300]:
            row = {k: given[k] for k in self.SHARED if isinstance(given, dict) and k in given}
            row["on"] = False
            name = str(row.get("name", "")).strip().lower()
            try:
                check([name])
                config = self.config()
                self.save(dict(config, commands=config["commands"] + [row]))
                added.append(name)
            except (ValueError, TypeError, AttributeError) as error:
                left.append({"name": name or "a command", "why": str(error)})
        return {"added": added, "left": left}

    def stock(self, newer_than=0):
        """Add the ready-made commands that are not there. One you already have by the same word is left as yours, and
        when new ones arrive with an update only those are added, so that what you removed stays removed. Returns how
        many were added."""
        config = dict(DEFAULTS, **self.settings.get("chatbot", {}))
        have = {row["name"] for row in config["commands"]}
        added = [{k: v for k, v in row.items() if k != "since"} for row in readymade.COMMANDS
                 if row["name"] not in have and row["since"] > newer_than]
        config["commands"] = (list(config["commands"]) + added)[:300]
        self.settings.set("chatbot", config)
        return len(added)

    def config(self):
        found = dict(DEFAULTS, **self.settings.get("chatbot", {}))
        saved = found["shoutout"] or {}
        found["shoutout"] = dict(DEFAULTS["shoutout"], **saved)
        found["shoutout"].update(shoutouts.kept(saved))
        return found

    def save(self, sent):
        if isinstance(sent, dict) and isinstance(sent.get("commands"), list):
            had = {row["name"] for row in self.config()["commands"]}
            self.clash({str(row.get("name", "")).strip().lower() for row in sent["commands"] if isinstance(row, dict)} - had)
        if isinstance(sent, dict) and "shoutout" not in sent:          # they have a page of their own, and stay as they are
            sent = dict(sent, shoutout=self.config()["shoutout"])
        self.settings.set("chatbot", tidy(sent))

    def on(self):
        return self.settings.get("chatbot_on", True) is not False

    def turn(self, on):
        self.settings.set("chatbot_on", bool(on))
        self.timed = {}                            # timers start their wait again, so nothing arrives the moment it is back

    def quotes(self, kept=True):
        """The quote book. With `kept` false it is a copy to try things on."""
        me = self.account.saved().get("user_id", "")

        def game():
            found = self.ask("channels?broadcaster_id=" + me) if me else []
            return found[0].get("game_name", "") if found else ""
        changed = (lambda held: self.settings.set("quotes", held)) if kept else (lambda held: None)
        return quotebook.Quotes(self.settings.get("quotes", {}), changed, game, self.clock,
                                lambda login: self.twitch_user(login) or None)

    def twitch_user(self, login):
        """Who a name belongs to, {} when Twitch has nobody by it, or None when it could not be asked."""
        try:
            found = (self.account.helix("users?login=" + login).get("data") or [None])[0]
        except TwitchError:
            return None
        return {"login": login, "name": str(found.get("display_name") or login), "id": str(found.get("id", ""))} if found else {}

    def add_quote(self, text, by=""):
        """Keep a quote from chat or the page. Returns what to say about it, and its number or nothing."""
        words, named = quotebook.split(text)
        login = str(by).strip().lstrip("@").lower() or named
        if not words:
            return "Type the quote after !quote add, such as !quote add \"Hello there\" - @name", ""
        if login and (not re.fullmatch(r"[a-z0-9_]{1,25}", login) or self.twitch_user(login) == {}):
            return f"There is nobody on Twitch called {login[:25]}, so nothing was saved.", ""
        number = self.quotes().add(words, login)
        return (f"Saved as quote number {number}." if number else "The quote book is full."), number

    def quote_command(self, rest, badges):
        """!quote add and !quote remove, for you and your moderators. What to say, or None for anything else."""
        action, _, more = rest.partition(" ")
        action, more = action.lower(), more.strip()
        if not badges & {"broadcaster", "moderator"} or not more:
            return None
        if action == "add":
            return self.add_quote(more)[0]
        if action == "remove" and more.lstrip("#").isdigit():
            return "Quote removed." if self.quotes().remove(more) else f"There is no quote number {more.lstrip('#')}."
        return None

    def variables(self):
        return expressions.Variables(self.settings.get("chatbot_variables", {}),
                                     lambda held: self.settings.set("chatbot_variables", held))

    def set_variable(self, name, value):
        """Change a variable by hand. An empty value removes it."""
        if not expressions.Variables.name(name):
            raise ValueError("A variable's name is letters, numbers and _, up to 30 of them.")
        if not self.variables().set(name, value):
            raise ValueError("That is as many variables as can be kept.")

    def counts(self):
        return self.settings.get("chatbot_counts", {})

    def reset_count(self, name):
        counts = dict(self.counts())
        counts.pop(name, None)
        self.settings.set("chatbot_counts", counts)

    def status(self):
        return {"on": self.on(), "quotes": self.settings.get("quotes", {}).get("rows", []), "variables": self.settings.get("chatbot_variables", {}), "settings": self.config(), "blanks": expressions.BLANKS, "functions": expressions.FUNCTIONS, "counts": self.counts(), "problem": self.problem, "access": list(ACCESS), "how": list(HOW)}

    # ---- saying things -------------------------------------------------------------------------------------------

    def say(self, text):
        if text:
            self.outbox.append(("say", text))
            self.waiting.set()

    def announce(self, text):
        """Put something in chat as an announcement, or as an ordinary message if Twitch will not announce it."""
        if text:
            self.outbox.append(("announce", text))
            self.waiting.set()

    def answer(self, how, text, event):
        """An answer to somebody's message, sent the way asked."""
        if not text:
            return
        ident, name = str(event.get("chatter_user_id") or ""), str(event.get("chatter_user_name") or "")
        if how == "whisper" and ident == str(event.get("broadcaster_user_id") or ""):
            how = "reply"                                # Twitch will not let an account whisper itself
        said = addressed(how, text, name)
        if how == "reply" and event.get("message_id"):
            self.outbox.append(("reply", (said, str(event["message_id"]), addressed("mention", said, name))))
        elif how == "whisper" and ident:
            self.outbox.append(("whisper", (ident, said)))
        else:
            self.outbox.append(("say", addressed("mention", text, name) if how in ("mention", "reply") else said))
        self.waiting.set()

    def deliver(self, kind, what):
        """Send one queued thing to Twitch."""
        user = self.account.saved().get("user_id", "")
        try:
            if kind == "say":
                self.message(user, what)
            elif kind == "reply":
                text, parent, otherwise = what
                try:
                    self.message(user, text, parent)
                except TwitchError:
                    self.message(user, otherwise)          # the message replied to may be gone: name them instead
            elif kind == "whisper":
                ident, text = what
                query = urllib.parse.urlencode({"from_user_id": user, "to_user_id": ident})
                try:
                    self.account.helix("whispers?" + query, "POST", {"message": text})
                except TwitchError as error:
                    # What was meant privately is never put in chat instead.
                    self.problem = f"{NO_WHISPER} {error.detail}".strip()[:400]
                    return
            elif kind == "announce":
                try:
                    query = urllib.parse.urlencode({"broadcaster_id": user, "moderator_id": user})
                    self.account.helix("chat/announcements?" + query, "POST", {"message": what, "color": "primary"})
                except TwitchError as error:
                    # The words still reach chat, as an ordinary message, and what stopped the announcement is said.
                    self.message(user, what)
                    raise error
            else:
                query = urllib.parse.urlencode({"from_broadcaster_id": user, "to_broadcaster_id": what, "moderator_id": user})
                try:
                    self.account.helix("chat/shoutouts?" + query, "POST")
                except TwitchError as error:
                    if self.refused(error):
                        raise
                    return                  # offline, too soon after another, and the like: the announcement stands alone
            self.problem = ""
        except TwitchError as error:
            self.problem = ALLOW if self.refused(error) else str(error)

    @staticmethod
    def refused(error):
        return "scope" in error.detail.lower()

    def message(self, user, text, parent=""):
        body = {"broadcaster_id": user, "sender_id": user, "message": text}
        if parent:
            body["reply_parent_message_id"] = parent
        answer = self.account.helix("chat/messages", "POST", body)
        row = (answer.get("data") or [{}])[0]
        self.sent.append(row.get("message_id"))
        if row.get("is_sent") is False:
            raise TwitchError(str((row.get("drop_reason") or {}).get("message") or "Twitch dropped the message."))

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
        if self.voices:
            self.voices.met(event.get("chatter_user_name"), event.get("chatter_user_login"))
        if not self.on():
            return
        self.arrived(event)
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
        if word == "!quote":
            said = self.quote_command(rest, badges)
            if said is not None:
                return self.answer(config["builtinHow"], said, event)
        if (word == "!bits" and rest.lower() in ("skip", "hold", "release") and badges & {"broadcaster", "moderator"}
                and self.bit_control and self.bit_control(rest.lower())):
            return None
        if self.moves:
            said = self.moves.chat(word, rest, badges)
            if said is not None:
                return self.answer(config["builtinHow"], said, event) if said else None
        if self.lobby:
            said = self.lobby.chat(word, rest, str(event.get("chatter_user_id", "")), str(event.get("chatter_user_name", "")), badges)
            if said is not None:
                return self.answer(config["builtinHow"], said, event) if said else None
        if word == "!tts" and self.voices:
            said = self.voices.command(rest, str(event.get("chatter_user_name", "")))
            if said is not None:
                return self.answer(config["builtinHow"], said, event) if said else None
        mine = any(row["name"] == word and row["on"] for row in config["commands"])
        if self.tally and not mine:
            said = self.tally.command(word, rest, str(event.get("chatter_user_name", "")), badges)
            if said is not None:
                return self.answer(config["builtinHow"], fill(said), event) if said else None
        if self.redeems and not mine:
            said = self.redeems.chat(word, rest, str(event.get("chatter_user_id", "")), str(event.get("chatter_user_name", "")), badges)
            if said is not None:
                return self.answer(config["builtinHow"], said, event) if said else None
        if self.points and not mine:               # a command of your own by the same word comes first
            said = self.points.command(word, rest, str(event.get("chatter_user_id", "")), str(event.get("chatter_user_name", "")), badges)
            if said is not None:
                return self.answer(config["builtinHow"], fill(said), event) if said else None
        if word == "!hypetrain" and self.hypetrain and not mine:
            if badges & {"broadcaster", "moderator"} or self.clock() - self.used.get(word, -1e12) >= 15:
                self.used[word] = self.clock()
                self.answer(config["builtinHow"], fill(self.hypetrain.words()), event)
            return
        for row in config["commands"]:
            if row["name"] == word and row["on"] and self.may(badges, row["access"]):
                now, staff = self.clock(), badges & {"broadcaster", "moderator"}
                if not staff and now - self.used.get(word, -1e12) < row["cooldown"]:
                    return
                sound = row.get("sound") if self.sounds else ""
                if sound and not self.sounds.ready(bool(staff)):
                    if not row["reply"]:
                        return                          # nothing would come of it, so nothing is charged for it
                    sound = ""
                if row.get("cost") and self.points and self.points.on() and "broadcaster" not in badges:
                    if not self.points.spend(event.get("chatter_user_id", ""), row["cost"]):
                        return self.answer("reply", self.points.short(str(event.get("chatter_user_name", "")), word, row["cost"]), event)
                self.used[word] = now
                if sound:
                    self.sounds.play(sound, row.get("volume", 70))
                counted = []

                def count():
                    if not counted:                    # once a use, however often the reply mentions it
                        counts = dict(self.counts())
                        counts[word] = counts.get(word, 0) + 1
                        self.settings.set("chatbot_counts", counts)
                        counted.append(counts[word])
                    return counted[0]
                self.answer(row.get("how", "say"), expressions.evaluate(row["reply"], self.values(
                    str(event.get("chatter_user_name", "")), str(event.get("chatter_user_id", "")), rest[:100], count),
                    variables=self.variables(), quotes=self.quotes()), event)
                return

    # ---- what fills the blanks -----------------------------------------------------------------------------------

    def ask(self, path):
        """Something Twitch knows about the stream, asked for no more than twice a minute."""
        now = self.clock()
        kept = self.asked.get(path)
        if kept and now - kept[0] < ASKED_EVERY:
            return kept[1]
        try:
            found = self.account.helix(path).get("data") or []
        except TwitchError:
            found = []
        if len(self.asked) > 500:
            self.asked.clear()
        self.asked[path] = (now, found)
        return found

    def values(self, user, user_id, arg, count):
        """What each blank in a reply stands for, worked out only when the reply asks for it."""
        saved = self.account.saved()
        me = saved.get("user_id", "")

        def stream(key):
            found = self.ask("streams?user_id=" + me) if me else []
            return found[0].get(key, "") if found else ""

        def channel(key):
            found = self.ask("channels?broadcaster_id=" + me) if me else []
            return found[0].get(key, "") if found else ""

        def since(text):
            try:
                began = datetime.datetime.strptime(str(text), "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=datetime.timezone.utc)
            except ValueError:
                return ""
            return spoken(self.clock() - began.timestamp())

        def followed():
            found = self.ask(f"channels/followers?broadcaster_id={me}&user_id={user_id}") if me and user_id else []
            return since(found[0].get("followed_at", "")) if found else ""

        def anyone():
            names = [r["name"] for r in self.config()["commands"] if r["on"] and r["access"] == "everyone" and r["name"] != "!commands"]
            return " ".join(names)
        named = arg.split()[0].lstrip("@") if arg.split() else ""
        answers = {"user": lambda: user, "arg": lambda: arg, "target": lambda: named or "chat", "count": count,
                   "channel": lambda: saved.get("name") or saved.get("login") or "the streamer",
                   "uptime": lambda: since(stream("started_at")), "viewers": lambda: stream("viewer_count"),
                   "game": lambda: channel("game_name"), "title": lambda: channel("title"), "followage": followed,
                   "time": lambda: time.strftime("%H:%M", time.localtime(self.clock())),
                   "date": lambda: time.strftime("%A %d %B", time.localtime(self.clock())), "commands": anyone}
        return lambda name: answers[name]() if name in answers else ""

    def preview(self, reply, user="Alice", arg=""):
        """A reply as it would be said just now, without saying it or counting it."""
        trouble = expressions.problem(reply)
        if trouble:
            return {"said": "", "problem": trouble}
        user = str(user)[:40] or "Alice"
        trial = expressions.Variables(self.settings.get("chatbot_variables", {}))          # a copy: nothing is changed
        said = expressions.evaluate(str(reply)[:LONGEST], self.values(user, "", str(arg)[:100], lambda: 7), variables=trial,
                                    quotes=self.quotes(kept=False))
        return {"said": said, "problem": ""}

    @staticmethod
    def may(badges, level):
        ranks = {"everyone": None, "subscriber": {"subscriber", "founder", "vip", "moderator", "broadcaster"},
                 "vip": {"vip", "moderator", "broadcaster"}, "mod": {"moderator", "broadcaster"},
                 "broadcaster": {"broadcaster"}}
        return ranks[level] is None or bool(badges & ranks[level])

    def arrived(self, event, background=True):
        """Somebody on the list, or in your stream team, saying their first thing in a stream is shouted out, as a raider
        would be."""
        login = str(event.get("chatter_user_login") or "").lower()
        if not login or event.get("chatter_user_id") == event.get("broadcaster_user_id"):
            return
        shout = self.config()["shoutout"]
        named = shout["first"] and any(row["login"] == login for row in shout["people"])
        skip = shout["skipTeams"]
        if not named and not (shout["team"] and (self.teams.stale() or self.teams.held(login, skip))):
            return
        if not self.stream() or self.had(login):
            return

        def greet():
            if named or self.teams.has(login, skip):
                self.welcome(login)
        if background:                           # Twitch's events must not wait while Twitch is asked
            threading.Thread(target=greet, daemon=True).start()
        else:
            greet()

    def had(self, login):
        """Whether somebody has had a shoutout in the stream that is on."""
        kept = self.settings.get("shouted", {})
        return kept.get("stream") == self.stream() and login in kept.get("logins", [])

    def claim(self, login):
        """Note that somebody has had a shoutout this stream. False when they already had. Off air nothing is noted."""
        with self.shouting:
            stream = self.stream()
            if not stream:
                return True
            kept = self.settings.get("shouted", {})
            had = kept.get("logins", []) if kept.get("stream") == stream else []
            if login in had:
                return False
            self.settings.set("shouted", {"stream": stream, "logins": (had + [login])[-1000:]})
            return True

    def unclaim(self, login):
        with self.shouting:
            kept = self.settings.get("shouted", {})
            if login in kept.get("logins", []):
                self.settings.set("shouted", dict(kept, logins=[one for one in kept["logins"] if one != login]))

    def welcome(self, login):
        """A shoutout for somebody arriving: once a stream."""
        login = str(login).lower()
        if self.claim(login) and not self.shout(login, arriving=True):
            self.unclaim(login)                  # Twitch could not be asked, so their next message tries again

    def save_shoutouts(self, given):
        """Changes the shoutouts and nothing else of the bot's."""
        shout = tidy_shoutout(given)
        self.settings.set("chatbot", dict(self.settings.get("chatbot", {}), shoutout=shout))

    def shoutout_status(self):
        found = self.teams.refresh()
        return {"shoutout": self.config()["shoutout"], "on": self.on(), "problem": self.problem, "signedIn": bool(self.account.saved().get("user_id")),
                "teams": [{"name": t["name"], "display": t["display"], "members": len(t["logins"])} for t in found], "teamProblem": self.teams.problem, "teamDefault": shoutouts.TEAM,
                "blanks": shoutouts.PARTS, "variables": self.settings.get("chatbot_variables", {})}

    def raid(self, event):
        shout = self.config()["shoutout"]
        if self.on() and shout["raid"] and int(event.get("viewers") or 0) >= shout["minViewers"]:
            self.shout(str(event.get("from_broadcaster_user_login", "")), viewers=event.get("viewers"))

    def shout(self, login, viewers="", arriving=False):
        """A shoutout. Somebody arriving by chatting gets the words written for them, or the team's if they are a teammate;
        a raid or !so gets the usual ones."""
        if not re.match(r"^\w{2,25}$", login):
            return
        try:
            found = (self.account.helix("users?login=" + login.lower()).get("data") or [None])[0]
        except TwitchError as error:
            self.problem = str(error)
            return
        if not found:
            return
        self.claim(login.lower())                # so that arriving afterwards does not shout them out a second time
        # Both: an announcement in your own words, and Twitch's shoutout, which only works while live and not too often.
        own, team = self.arrival_words(login.lower()) if arriving else (None, "")
        words = self.shout_words(found, viewers, own, team=team)
        if words:
            self.outbox.append(("announce", words))
        self.outbox.append(("shoutout", found.get("id", "")))
        self.waiting.set()
        if self.shouted:
            self.shouted(login.lower(), arriving)
        return True

    def arrival_words(self, login):
        """What is said for somebody arriving, besides the usual: their own message first, then the team's, with the name
        of the team they are in. Nothing when the usual words are to be used."""
        shout = self.config()["shoutout"]
        mine = next((row["message"] for row in shout["people"] if shout["first"] and row["login"] == login), "")
        team = self.teams.team_of(login, shout["skipTeams"]) if shout["team"] else None
        name = team["display"] if team else ""
        if mine:
            return shoutouts.fixed(mine, login), name
        if team:
            return shoutouts.fixed(shout["teamMessage"] or shoutouts.TEAM, "The team message"), name
        return None, ""

    def last_doing(self, ident):
        """What a channel was last streaming: its category and title. Both empty when Twitch will not say."""
        try:
            found = (self.account.helix("channels?broadcaster_id=" + str(ident)).get("data") or [{}])[0]
        except TwitchError:
            return "", ""
        return str(found.get("game_name", "")), str(found.get("title", ""))

    def shout_words(self, found, viewers="", words=None, game=None, team=""):
        title = ""
        if game is None:
            game, title = self.last_doing(found.get("id", ""))
        login = str(found.get("login", ""))
        about = {"name": str(found.get("display_name") or login), "login": login, "game": game, "title": title,
                 "viewers": str(viewers or ""), "team": team}
        own = self.with_last(self.values(about["name"], "", "", lambda: ""), found.get("id", ""), game)
        return shoutouts.say(words or self.config()["shoutout"], about, own, variables=self.variables())

    def with_last(self, other, ident, game):
        """The blanks, with {lastcategory} found only if a message asks for it."""
        return lambda name: (game or self.clip_category(ident)) if name == "lastcategory" else other(name)

    def clip_category(self, ident):
        """For a channel showing no category: the one its newest clip was made in, or nothing. Twitch lists clips by how
        often they were watched, so the newest is picked from those."""
        if not str(ident).isdigit():
            return ""
        try:
            clips = self.account.helix(f"clips?broadcaster_id={ident}&first=100").get("data") or []
            newest = max((c for c in clips if str(c.get("game_id", "")).isdigit()), key=lambda c: str(c.get("created_at", "")), default=None)
            if not newest:
                return ""
            return str((self.account.helix("games?id=" + str(newest["game_id"])).get("data") or [{}])[0].get("name", ""))
        except TwitchError:
            return ""

    def try_shoutout(self, words, login="", game="", team="", message=""):
        """What a shoutout would say, with the words as they are being edited. Nothing is sent. A real channel is looked
        up when one is named without a category to pretend."""
        words = shoutouts.fixed(message, "That message") if str(message or "").strip() else shoutouts.tidy(words)
        login = str(login).strip().lstrip("@").lower()
        found = {"login": login or "alice", "display_name": login or "Alice", "id": ""}
        real = False
        if re.match(r"^\w{2,25}$", login) and not game and self.account.saved():
            try:
                seen = (self.account.helix("users?login=" + login).get("data") or [None])[0]
            except TwitchError:
                seen = None
            if seen:
                found, real = seen, True
        trial = expressions.Variables(self.settings.get("chatbot_variables", {}))
        title = ""
        if real:
            game, title = self.last_doing(found["id"])
        about = {"name": str(found.get("display_name") or found["login"]), "login": found["login"], "game": str(game),
                 "title": title, "viewers": "12", "team": str(team)[:100]}
        own = self.with_last(self.values(about["name"], "", "", lambda: ""), found.get("id", ""), str(game))
        return {"said": shoutouts.say(words, about, own, variables=trial), "game": str(game), "real": real}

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
