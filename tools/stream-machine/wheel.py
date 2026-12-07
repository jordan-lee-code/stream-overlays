"""The Giveaway Wheel's giveaway, run by the app itself: who has asked to join, whether Twitch says they may, the one list
the overlay draws from, and what is said in chat about it.

It is the app's own, and shares nothing with the wheel service that can be hosted separately: neither one has to change
when the other does.

Nothing here waits or talks to the network on its own. Time, Twitch, chat and chance are all handed in."""
import copy
import datetime
import heapq
import json
import math
import re
import threading
from pathlib import Path

from store import save_json

AT_ONCE = 4
RETRY_MS = (5000, 15000, 60000, 300000)     # how long to leave a check that failed; the last one repeats
RECHECK_MS = 30000                          # someone turned away can try again after this, in case they have just followed
REPLY_AGAIN_MS = 600000                     # nobody is told the same thing twice within this
REPLY_GAP_MS = 2000
REPLY_GATHER_MS = 1500                      # people turned away together share a message
REPLY_LENGTH = 450
TOGETHER_WAIT_MS = 10000                    # several people entered at once are answered together, but not for longer
DRAWS_KEPT = 20
OVERLAY_LAG_MS = 1000                       # the overlay starts a spin about this long after the draw
SETTLE_MS = 2000
WINNER_AFTER_MS = 3000
OWED_FOR_MS = 120000                        # a winner's message later than this would only confuse chat
OWED_RETRY_MS = 5000
MISSED_AGAIN_MS = 300000
REMEMBERED = 500
CHATTERS_KEPT = 5000

MESSAGES = {
    "missed": "I lost touch with chat for a bit. If you tried to enter and aren't on the wheel, please type {join} again.",
    "entered": "{names} you're in the giveaway, good luck!",
    "notFollowing": "{names} sorry, you need to be following to enter this giveaway.",
    "tooLate": "{names} sorry, you need to have followed on or before {date} to enter this giveaway.",
    "notSubscriber": "{names} sorry, this giveaway is for subscribers.",
    "winner": "Congratulations {names}, you won the giveaway! \U0001F389",
    "followDate": "To enter the giveaway you now need to have followed on or before {date}.",
    "followOff": "The giveaway no longer has a follow date.",
}
WHO = ("anyone", "followers", "subscribers")
MONTHS = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
LOGIN = re.compile(r"[a-z0-9_]{1,25}")
# Some chat tools add a character nobody can see when the same thing is typed twice. Left in, "!giveaway spin" becomes unknown.
HIDDEN = re.compile(r"[\u034f\u200b-\u200f\u2060\ufeff\U000e0000-\U000e007f]")


def is_login(name):
    return bool(LOGIN.fullmatch(name))


def rules(given=None):
    """The rules as the giveaway uses them, from what the Games page keeps."""
    given = given or {}
    return {"who": given.get("who", "followers"), "followedBy": given.get("followedBy", ""),
            "command": str(given.get("command", "!giveaway")).lower() or "!giveaway",
            "joinWords": [w for w in re.split(r"[\s,]+", str(given.get("joinWords", "!enter, !join")).lower()) if w] or ["!enter", "!join"],
            "whoCanSpin": given.get("whoCanSpin", "mods"), "confirm": given.get("confirm", True) is not False,
            "removeWinner": given.get("removeWinner", True) is not False, "subWeight": given.get("subWeight", 1),
            "vipWeight": given.get("vipWeight", 1), "maxEntries": given.get("maxEntries", 0), "startOpen": given.get("startOpen") is True,
            "spinMs": given.get("spinSeconds", 6) * 1000, "cardMs": given.get("cardSeconds", 6) * 1000,
            "messages": dict(MESSAGES, **given.get("messages", {}))}


def deadline(day):
    """The first moment that is too late: midnight at the end of the day, on this computer's clock. In milliseconds."""
    found = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", str(day))
    if not found:
        return None
    try:
        at = datetime.datetime(int(found[1]), int(found[2]), int(found[3]))
    except ValueError:
        return None
    return int((at + datetime.timedelta(days=1)).timestamp() * 1000)


def day_in_words(day):
    found = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", str(day))
    return f"{int(found[3])} {MONTHS[int(found[2]) - 1]} {found[1]}" if found else str(day)


def chat_message(event):
    """A chat message as Twitch's EventSub sends it, as the giveaway reads it."""
    badges = {str(b.get("set_id")) for b in event.get("badges") or []}
    raw = str((event.get("message") or {}).get("text", ""))
    colour = str(event.get("color") or "")
    ident = str(event.get("chatter_user_id") or "")
    login = str(event.get("chatter_user_login") or "").lower()
    owner = "broadcaster" in badges or (bool(ident) and ident == event.get("broadcaster_user_id"))
    return {"id": str(event.get("message_id") or ""), "userId": ident, "login": login,
            "name": str(event.get("chatter_user_name") or login), "color": colour if re.fullmatch(r"#[0-9a-fA-F]{6}", colour) else "",
            "text": HIDDEN.sub("", raw).strip(), "broadcaster": owner, "mod": bool(badges & {"moderator", "lead_moderator"}),
            "sub": bool(badges & {"subscriber", "founder"}), "vip": "vip" in badges}


class Timers:
    """Things to be done later. `run` does whatever has come due, in order."""

    def __init__(self, clock):
        self.clock, self.due, self.next_id, self.live = clock, [], 0, {}
        self.lock = threading.Lock()

    def set(self, work, delay):
        with self.lock:
            self.next_id += 1
            ident, at = self.next_id, self.clock() + max(0, delay)
            self.live[ident] = work
            heapq.heappush(self.due, (at, ident))
            return ident

    def clear(self, ident):
        with self.lock:
            self.live.pop(ident, None)

    def take(self, until):
        """The next thing due by then, as (when, work), or None."""
        with self.lock:
            while self.due and self.due[0][0] <= until:
                at, ident = heapq.heappop(self.due)
                work = self.live.pop(ident, None)
                if work:
                    return at, work
            return None

    def run(self):
        while True:
            found = self.take(self.clock())
            if not found:
                return
            found[1]()


class Replies:
    """What the bot says, gathered and paced so that a busy giveaway never fills chat."""

    def __init__(self, wheel):
        self.wheel = wheel
        self.waiting, self.urgent, self.told = [], [], {}
        self.timer, self.last_sent = None, -1e15

    @property
    def cfg(self):
        return self.wheel.cfg

    def fill(self, reason, names, day):
        text = self.cfg["messages"][reason]
        text = re.sub(r"\{names?\}", lambda _: " ".join("@" + n for n in names), text)
        return text.replace("{date}", day_in_words(day) if day else "")

    def add(self, reason, user, day=""):
        key, now = f"{reason}:{user['userId']}", self.wheel.now()
        # Getting in is news each time, so only refusals are held back from being said again.
        if not self.cfg["messages"].get(reason) or (reason != "entered" and key in self.told and now - self.told[key] < REPLY_AGAIN_MS):
            return
        if reason != "entered":
            self.told[key] = now
        if len(self.told) > 5000:
            del self.told[next(iter(self.told))]
        if len(self.waiting) >= 200:
            self.waiting.pop(0)
        self.waiting.append({"reason": reason, "name": user["name"], "userId": user["userId"], "day": day})
        self.schedule()

    def compose(self):
        reason, day, names, at = self.waiting[0]["reason"], self.waiting[0]["day"], [], 0
        while at < len(self.waiting):
            row = self.waiting[at]
            if row["reason"] != reason:
                at += 1
                continue
            if names and len(self.fill(reason, names + [row["name"]], day)) > REPLY_LENGTH:
                break
            names.append(self.waiting.pop(at)["name"])
        return self.fill(reason, names, day)[:500]

    def say_now(self, message, winner=False, tried=None):
        """Things only worth saying at their moment go ahead of other replies. A command typed over and over while the bot
        catches up is answered once."""
        text = str(message or "")[:500]
        if not text or not self.wheel.can_speak() or (not winner and any(u["text"] == text for u in self.urgent)):
            return False
        row = {"text": text, "winner": winner, "tried": tried}
        if winner:
            self.urgent.insert(0, row)
        else:
            self.urgent.append(row)
        self.wheel.timers.clear(self.timer)
        self.timer = None
        self.schedule()
        return True

    def still_to_say(self, text):
        return any(u["text"] == text for u in self.urgent)

    def congratulate(self, name, tried):
        return self.say_now(re.sub(r"\{names?\}", lambda _: "@" + name, self.cfg["messages"]["winner"]), True, tried)

    def confirm(self, message):
        """Answers to what the streamer or a moderator typed. Viewers joining get none."""
        if self.cfg["confirm"]:
            self.say_now(message)

    def schedule(self):
        if self.timer or not self.wheel.can_speak() or not (self.urgent or self.waiting):
            return
        delay = max(0 if self.urgent else REPLY_GATHER_MS, self.last_sent + REPLY_GAP_MS - self.wheel.now())
        self.timer = self.wheel.later(self.send, delay)

    def send(self):
        self.timer = None
        if not (self.urgent or self.waiting):
            return
        row = self.urgent.pop(0) if self.urgent else {"text": self.compose()}
        # From here it may reach chat whatever happens next, so it is never owed again.
        if row.get("tried"):
            row["tried"]()
        self.last_sent = self.wheel.now()
        self.wheel.say(row["text"])
        self.schedule()

    def withdraw(self, user):
        """Someone taken off before the bot got round to it is not then told they're in."""
        self.waiting = [w for w in self.waiting if not (w["reason"] == "entered" and w["userId"] == user["userId"])]

    def new_rule(self):
        about = ("tooLate", "notFollowing", "notSubscriber")
        self.waiting = [w for w in self.waiting if w["reason"] not in about]
        for key in [k for k in self.told if k.split(":")[0] in about]:
            del self.told[key]

    def forget(self):
        self.waiting, self.told = [], {}
        self.urgent = [u for u in self.urgent if u["winner"]]


class Wheel:
    """`twitch` answers two questions: followed_at(user_id), in milliseconds or None, and user(login), giving (id, display
    name) or None. Both may raise; a raised error with `wait` set asks to be left alone for that many milliseconds."""

    def __init__(self, path, settings, channel, twitch, say, can_speak, clock, random, spawn=None, log=lambda text: None):
        self.path, self.cfg, self.channel, self.twitch = Path(path), rules(settings), channel, twitch
        self.say, self.can_speak, self.now, self.random, self.log = say, can_speak, clock, random, log
        self.timers = Timers(clock)
        self.lock = threading.RLock()
        # Asking Twitch can take a while, so it is done elsewhere and the answer brought back.
        self.spawn = spawn or self.inline
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            if not isinstance(data, dict):
                raise ValueError
        except FileNotFoundError:
            data = None
        except (OSError, ValueError):
            self.path.replace(self.path.with_name(self.path.name + ".unreadable"))
            data = None
        data = data or {"open": self.cfg["startOpen"], "people": {}, "draws": [], "drawId": 0, "notice": None, "noticeId": 0}
        for key, empty in (("owed", []), ("batches", {}), ("batchId", 0), ("bans", [])):
            data.setdefault(key, empty)
        self.data = data
        self.busy, self.seen, self.chatters = set(), [], {}
        self.showing_until, self.paused_until, self.wake = 0, 0, None
        self.problem, self.asked_again = "", -1e15
        self.waiting_spin, self.spin_timer, self.owing = None, None, {}
        self.order = max([p.get("order", 0) for p in self.people()] or [0])
        self.replies = Replies(self)
        for owed in list(self.data["owed"]):
            self.arm(owed)
        self.pump()

    # ---- keeping time ------------------------------------------------------------------------------------------------

    def later(self, work, delay):
        def locked():
            with self.lock:
                work()
        return self.timers.set(locked, delay)

    def inline(self, work, done):
        def run():
            try:
                done(work(), None)
            except Exception as error:
                done(None, error)
        self.later(run, 0)

    def save(self):
        save_json(self.path, self.data)

    # ---- the people --------------------------------------------------------------------------------------------------

    def people(self):
        """Everyone known, Twitch ids in number order and then the rest as they came, as the list has always been read."""
        held = self.data["people"]
        numbered = sorted((k for k in held if k.isdigit() and str(int(k)) == k and int(k) < 2 ** 32 - 1), key=int)
        first = set(numbered)
        return [held[k] for k in numbered] + [held[k] for k in held if k not in first]

    def entered(self):
        return sorted((p for p in self.people() if p["status"] == "in"), key=lambda p: p["order"])

    @staticmethod
    def pending(p):
        # Someone being checked again after the follow date changed stays on the wheel until Twitch answers.
        return p["status"] == "checking" or (p["status"] == "in" and bool(p.get("recheck")))

    def checking(self):
        return sorted((p for p in self.people() if self.pending(p)), key=lambda p: p["order"])

    def follow_day(self):
        # A date set from chat is saved with the list and wins over the page. An empty one means no date.
        return self.data["followedBy"] if isinstance(self.data.get("followedBy"), str) else self.cfg["followedBy"]

    def who(self):
        return self.data["who"] if self.data.get("who") in WHO else self.cfg["who"]

    def notice(self, text):
        self.data["noticeId"] += 1
        self.data["notice"] = {"id": self.data["noticeId"], "text": text, "at": self.now()}

    def answer(self, text):
        """For answers that belong on the wheel and in chat alike."""
        self.notice(text)
        self.replies.confirm(text if re.search(r"[.!?]$", text) else text + ".")

    def needs_lookup(self, p):
        if p.get("broadcaster"):
            return False
        return True if self.follow_day() else self.who() == "followers" and not p.get("sub")

    def together(self, p):
        return str(p.get("batch")) in self.data["batches"]

    def report(self, batch, kind, name):
        self.data["batches"][str(batch)].append({"kind": kind, "name": name})

    def accept(self, p):
        if self.cfg["maxEntries"] and len(self.entered()) >= self.cfg["maxEntries"]:
            if self.together(p):
                self.report(p["batch"], "full", p["name"])
            elif p.get("behalf"):
                self.replies.confirm(f"The wheel is full, so {p['name']} wasn't added.")
            self.data["people"].pop(p["userId"], None)
            return
        if self.together(p):
            self.report(p["batch"], "in", p["name"])
            p.pop("behalf", None)
            p.pop("batch", None)
        elif p.get("behalf"):
            self.replies.confirm(f"{p['name']} is on the wheel.")
            p.pop("behalf", None)
        if p.get("asked"):
            self.replies.add("entered", p)
            p.pop("asked", None)
        p["status"] = "in"
        for key in ("reason", "tries", "retryAt", "recheck"):
            p.pop(key, None)
        p["weight"] = max(1, self.cfg["subWeight"] if p.get("sub") else 1, self.cfg["vipWeight"] if p.get("vip") else 1)

    def reject(self, p, reason):
        p.update(status="out", reason=reason, checkedAt=self.now())
        for key in ("tries", "retryAt", "recheck", "asked"):
            p.pop(key, None)
        self.replies.withdraw(p)
        # Badges only arrive with someone's own messages. Where a subscription could have let in someone never heard from,
        # they are not told they don't qualify, because it can't be known.
        unsure = bool(p.get("unseen")) and (reason == "notSubscriber" or (reason == "notFollowing" and not self.follow_day()))
        if p.get("behalf"):
            text = f"{p['name']} wasn't added" + (". If they subscribe, ask them to chat and try again" if unsure else "")
            if unsure and not self.together(p):
                self.answer(text)
            else:
                self.notice(text)
        if self.together(p):
            self.report(p["batch"], "unsure" if unsure else reason, p["name"])
            p.pop("batch", None)
        elif not unsure:
            self.replies.add(reason, p, self.follow_day())

    def record(self, who, **extra):
        self.order += 1
        row = {key: who.get(key) for key in ("userId", "login", "name", "color", "sub", "vip", "broadcaster")}
        row.update(status="checking", order=self.order, at=self.now())
        row.update(extra)
        return row

    def decide(self, p):
        if self.who() == "subscribers" and not (p.get("sub") or p.get("broadcaster")):
            self.reject(p, "notSubscriber")
        elif not self.needs_lookup(p):
            self.accept(p)

    @staticmethod
    def twitch_id(ident):
        return ident if ident and not re.match(r"(login|added):", ident) else ""

    def banned_for(self, who):
        """A ban goes by Twitch's own id as soon as that is known, so a changed username does not get round it."""
        ident, login = self.twitch_id(who.get("userId")), str(who.get("login") or "").lower()
        ban = next((b for b in self.data["bans"] if (ident and b.get("userId") == ident) or (login and b.get("login") == login)), None)
        if ban and ident and not ban.get("userId"):
            ban["userId"] = ident
            self.save()
        return ban

    def join(self, m):
        if not self.data["open"] or not m["userId"]:
            return
        if self.banned_for(m):                        # nothing is said, so that trying again and again gets no attention
            return
        was = self.data["people"].get(m["userId"])
        if was and not self.can_ask(was):
            return
        if was and was["status"] == "out" and self.now() - was["checkedAt"] < RECHECK_MS:
            return
        row = self.data["people"][m["userId"]] = self.record(m, asked=True)
        self.decide(row)
        self.save()
        self.pump()

    @staticmethod
    def can_ask(p):
        return p["status"] == "out" or (p["status"] == "won" and bool(p.get("released")))

    def already(self, p, batch):
        kind = "won" if p["status"] == "won" else "on" if p["status"] == "in" else "busy"
        text = p["name"] + (" has already won" if kind == "won" else " is already on the wheel" if kind == "on" else " is already being checked")
        if str(batch) in self.data["batches"]:
            self.notice(text)
            self.report(batch, kind, p["name"])
        else:
            self.answer(text)

    def summary(self, results, still):
        def names(kind):
            return [r["name"] for r in results if r["kind"] == kind]

        def at(found):
            return " ".join("@" + n for n in found)

        def say(kind, words):
            found = names(kind)
            return words(found) if found else ""
        out = [say("in", lambda n: at(n) + (" are" if len(n) > 1 else " is") + " on the wheel."),
               say("on", lambda n: "Already on the wheel: " + ", ".join(n) + "."),
               say("won", lambda n: "Already won: " + ", ".join(n) + "."),
               say("notFollowing", lambda n: "Not following: " + at(n) + "."),
               say("tooLate", lambda n: f"Followed after {day_in_words(self.follow_day())}: {at(n)}."),
               say("notSubscriber", lambda n: "Not subscribed: " + at(n) + "."),
               say("unsure", lambda n: "Ask these to chat and try again if they subscribe: " + ", ".join(n) + "."),
               say("unknown", lambda n: "No Twitch account called " + ", ".join(n) + "."),
               say("full", lambda n: "The wheel is full, so these weren't added: " + ", ".join(n) + "."),
               say("busy", lambda n: "Already being checked: " + ", ".join(n) + "."),
               say("banned", lambda n: "Banned, so not added: " + ", ".join(n) + "."),
               "Still checking: " + ", ".join(still) + "." if still else ""]
        return [s for s in out if s]

    def say_together(self, sentences):
        message = ""
        for sentence in sentences:
            if message and len(message + " " + sentence) > REPLY_LENGTH:
                self.replies.confirm(message)
                message = ""
            message += (" " if message else "") + sentence
        if message:
            self.replies.confirm(message)

    def answer_together(self, batch, waited=False):
        results = self.data["batches"].get(str(batch))
        if results is None:
            return
        left = [p["name"] for p in self.people() if str(p.get("batch")) == str(batch) and self.pending(p)]
        if left and not waited:
            return
        taken = results[:]
        results.clear()
        self.say_together(self.summary(taken, left))
        if not left:
            del self.data["batches"][str(batch)]
        self.save()

    def answer_finished(self):
        for batch in list(self.data["batches"]):
            self.answer_together(batch)

    def enter_for(self, logins):
        """The streamer or a moderator entering someone else. They have to qualify like anyone."""
        if not self.data["open"]:
            self.answer("Entries are closed")
            self.save()
            return
        batch = 0
        if len(logins) > 1 and self.cfg["confirm"]:
            self.data["batchId"] += 1
            batch = self.data["batchId"]
            self.data["batches"][str(batch)] = []
        for login in logins:
            known = self.chatters.get(login)
            ban = self.banned_for(known or {"login": login})
            if ban:
                if batch:
                    self.report(batch, "banned", ban["name"])
                else:
                    self.replies.confirm(f"Banned, so not added: {ban['name']}.")
                continue
            was = self.by_name(login)
            if was and not self.can_ask(was):
                self.already(was, batch)
                continue
            extra = {"behalf": True, "batch": batch} if batch else {"behalf": True}
            if known:
                row = self.data["people"][known["userId"]] = self.record(known, **extra)
                self.decide(row)
                continue
            # Not heard from yet, so Twitch has to be asked who they are. They wait on the list, which holds the draw.
            ident = "login:" + login
            self.data["people"][ident] = self.record({"userId": ident, "login": login, "name": login, "color": "", "sub": False, "vip": False,
                                                      "broadcaster": login == self.channel()}, unseen=True, unresolved=True, **extra)
        if batch:
            self.answer_together(batch)
            if str(batch) in self.data["batches"]:
                self.later(lambda: self.answer_together(batch, True), TOGETHER_WAIT_MS)
        self.save()
        self.pump()

    # ---- asking Twitch -----------------------------------------------------------------------------------------------

    def check(self, p):
        keys = [p["userId"]]
        self.busy.add(keys[0])

        def still():
            return self.data["people"].get(p["userId"]) is p and self.pending(p)

        def finish():
            self.busy.difference_update(keys)
            self.answer_finished()
            self.save()
            self.pump()

        def failed(error):
            # No answer is not a "no". They stay on the list as waiting, and are asked about again.
            self.problem = str(error)
            self.log(str(error))
            if not still():
                return
            wait = getattr(error, "wait", None)
            if wait:
                self.paused_until = max(self.paused_until, self.now() + wait)
            else:
                p["tries"] = p.get("tries", 0) + 1
                p["retryAt"] = self.now() + RETRY_MS[min(p["tries"], len(RETRY_MS)) - 1]

        def followed(since, error):
            with self.lock:
                if error:
                    failed(error)
                else:
                    self.problem = ""
                    if still():
                        day = self.follow_day()
                        if since is None:
                            self.reject(p, "notFollowing")
                        elif day and not since < deadline(day):
                            self.reject(p, "tooLate")
                        else:
                            p["followedAt"] = since
                            if p["status"] == "in":             # checked again, so they already have their place
                                for name in ("recheck", "tries", "retryAt"):
                                    p.pop(name, None)
                            else:
                                self.accept(p)
                finish()

        def ask():
            ident = p["userId"]
            self.spawn(lambda: self.twitch.followed_at(ident), followed)

        def found(user, error):
            with self.lock:
                if error:
                    failed(error)
                    finish()
                elif self.resolve(p, user, still):
                    keys.append(p["userId"])               # now known by their Twitch id, and still being checked
                    self.busy.add(p["userId"])
                    ask()
                else:
                    finish()

        if p.get("unresolved"):
            self.spawn(lambda: self.twitch.user(p["login"]), found)
        else:
            ask()

    def resolve(self, p, user, still):
        """Put a real Twitch account in place of a name a moderator typed. False when there is nothing more to check."""
        if not still():
            return False
        self.data["people"].pop(p["userId"], None)
        if not user:
            text = f"There's no Twitch account called {p['login']}"
            if self.together(p):
                self.notice(text)
                self.report(p["batch"], "unknown", p["login"])
            else:
                self.answer(text)
            return False
        ident, shown = str(user[0]), user[1]
        ban = self.banned_for({"userId": ident, "login": p["login"]})      # someone banned under an earlier name
        if ban:
            if self.together(p):
                self.report(p["batch"], "banned", ban["name"])
            else:
                self.replies.confirm(f"Banned, so not added: {ban['name']}.")
            return False
        was = self.data["people"].get(ident)
        if was and not self.can_ask(was):
            self.already(was, p.get("batch"))
            return False
        p["userId"], p["name"] = ident, shown or p["login"]
        p.pop("unresolved", None)
        self.data["people"][ident] = p
        self.decide(p)
        return p["status"] == "checking"

    def pump(self):
        self.timers.clear(self.wake)
        self.wake = None
        following = math.inf
        if self.now() < self.paused_until:
            following = self.paused_until
        else:
            for p in self.checking():
                if p["userId"] in self.busy:
                    continue
                if p.get("retryAt", 0) > self.now():
                    following = min(following, p["retryAt"])
                    continue
                if len(self.busy) >= AT_ONCE:
                    break
                self.check(p)
        if following != math.inf:
            self.wake = self.later(self.pump, max(50, following - self.now()))

    # ---- drawing -----------------------------------------------------------------------------------------------------

    def pick(self, pool):
        at = self.random() * sum(p["weight"] for p in pool)
        for p in pool:
            at -= p["weight"]
            if at < 0:
                return p
        return pool[-1]

    @staticmethod
    def slice(p):
        return {"id": p["userId"], "name": p["name"], "color": p.get("color", ""), "weight": p["weight"]}

    def still_showing(self):
        return self.now() < self.showing_until + SETTLE_MS

    def drop_spin(self):
        self.timers.clear(self.spin_timer)
        self.spin_timer = self.waiting_spin = None

    def hold_spin(self, run):
        """A spin asked for while the last is on screen waits its turn. Only one waits, so typing twice never draws twice."""
        self.waiting_spin = run
        self.answer(f"A {self.cfg['command']} spin is in the queue, one moment")
        if self.spin_timer:
            return

        def go():
            following = self.waiting_spin
            self.drop_spin()
            if following:
                following()
                self.answer_finished()
                self.save()
                self.pump()
        self.spin_timer = self.later(go, self.showing_until + SETTLE_MS - self.now())

    # Each winner is owed a message a few seconds after the overlay shows them, and not when they are picked, which is before
    # the wheel has moved. What is owed is saved with the list, so that a restart does not lose it.
    def settle(self, owed):
        self.timers.clear(self.owing.pop(owed["key"], None))
        if owed in self.data["owed"]:
            self.data["owed"].remove(owed)
            self.save()

    def arm(self, owed, wait=None):
        self.timers.clear(self.owing.get(owed["key"]))
        self.owing[owed["key"]] = self.later(lambda: self.pay(owed), max(0, owed["at"] - self.now()) if wait is None else wait)

    def pay(self, owed):
        if owed not in self.data["owed"]:
            return
        if self.now() > owed["at"] + OWED_FOR_MS:
            self.log(f"Not congratulating {owed['name']}, because it is too long after their draw.")
            self.settle(owed)
        elif not self.replies.congratulate(owed["name"], lambda: self.settle(owed)):
            self.arm(owed, OWED_RETRY_MS)

    def cancel_unshown(self):
        for owed in list(self.data["owed"]):
            if self.now() < owed["shownAt"]:
                self.settle(owed)

    def announce(self, winners):
        each = self.cfg["spinMs"] + self.cfg["cardMs"]
        self.showing_until = self.now() + OVERLAY_LAG_MS + len(winners) * each
        if not self.cfg["messages"]["winner"]:
            return
        for index, p in enumerate(winners):
            shown = self.now() + OVERLAY_LAG_MS + index * each + self.cfg["spinMs"]
            owed = {"key": f"{self.data['drawId']}.{index}.{self.now()}", "name": p["login"], "shownAt": shown, "at": shown + WINNER_AFTER_MS}
            self.data["owed"].append(owed)
            self.arm(owed)

    def missed(self):
        """Chat was out of reach, so someone may have typed a join word that nothing heard."""
        with self.lock:
            text = self.cfg["messages"]["missed"]
            if not self.data["open"] or not text or self.now() - self.asked_again < MISSED_AGAIN_MS:
                return
            if self.replies.say_now(text.replace("{join}", self.cfg["joinWords"][0])):
                self.asked_again = self.now()

    def refused_as_locked(self):
        if self.data.get("locked"):
            self.answer(f"The wheel is locked. Type {self.cfg['command']} unlock first")
        return bool(self.data.get("locked"))

    def draw(self, count):
        if self.refused_as_locked():
            return
        if self.still_showing():                 # the overlay cannot show a second draw while the first is on screen
            return self.hold_spin(lambda: self.draw(count))
        waiting = len(self.checking())
        if waiting:
            return self.answer(f"Can't spin yet, still checking {waiting}")
        pool = self.entered()
        if not pool:
            return self.answer("There is nobody on the wheel yet")
        total = min(max(1, count), len(pool))
        turns, removed, winners = [], [], []
        for _ in range(total):
            winner = self.pick(pool)
            turns.append({"pool": [self.slice(p) for p in pool], "winner": winner["userId"]})
            winners.append(winner)
            if self.cfg["removeWinner"] or total > 1:       # several winners are always different people
                pool = [p for p in pool if p is not winner]
                if self.cfg["removeWinner"]:
                    removed.append(winner)
                    winner["status"] = "won"
                    winner.pop("released", None)
        self.data["drawId"] += 1
        self.data["draws"].append({"id": self.data["drawId"], "at": self.now(), "rounds": turns, "removed": [p["userId"] for p in removed]})
        del self.data["draws"][:-DRAWS_KEPT]
        self.log(f"Draw {self.data['drawId']}: {', '.join(p['name'] for p in winners)}")
        self.announce(winners)

    def reroll(self):
        if self.refused_as_locked():
            return
        if self.still_showing():
            return self.hold_spin(self.reroll)
        waiting = len(self.checking())
        if waiting:
            return self.answer(f"Can't spin yet, still checking {waiting}")
        if not self.data["draws"]:
            return self.answer("There has been no draw yet")
        winner = self.data["people"].get(self.data["draws"][-1]["rounds"][-1]["winner"])
        if winner and winner["status"] == "won":
            winner["status"] = "in"
            if winner.get("stale"):
                self.hold_to_rules(winner, True)
            winner.pop("stale", None)
        self.draw(1)

    # ---- managing it from chat ---------------------------------------------------------------------------------------

    def by_name(self, name):
        key = re.sub(r"^@", "", str(name)).lower()
        return next((p for p in self.people() if p.get("login") == key or p["name"].lower() == key), None)

    def follow_rule(self):
        return "Followed on or before " + day_in_words(self.follow_day()) if self.follow_day() else "No follow date is set"

    def since(self):
        return "followed on or before " + day_in_words(self.follow_day()) if self.follow_day() else ""

    def who_rule(self):
        if self.who() == "subscribers":
            return "Subscribers who " + self.since() if self.since() else "Only subscribers can enter"
        if self.since():
            return self.follow_rule()
        return "Followers and subscribers can enter" if self.who() == "followers" else "Anyone can enter"

    def rule_sentence(self):
        if self.who() == "subscribers":
            return f"Only subscribers who {self.since()} can enter." if self.since() else "Only subscribers can enter."
        if self.since():
            return f"To enter, you need to have {self.since()}."
        return "Followers and subscribers can enter." if self.who() == "followers" else "Anyone can enter."

    def hold_to_rules(self, p, stricter):
        """Everyone is held to new rules, apart from winners and people added by hand."""
        if p.get("byHand") or p["userId"].startswith("added:"):
            return
        latest = self.chatters.get(p.get("login"))
        if latest:
            p["sub"], p["vip"] = latest["sub"], latest["vip"]
            p.pop("unseen", None)
        if p["status"] == "checking":
            if not p.get("unresolved"):
                self.decide(p)
            return
        p.pop("behalf", None)
        if self.who() == "subscribers" and not (p.get("sub") or p.get("broadcaster")):
            self.reject(p, "notSubscriber")
        elif (stricter or p.get("recheck")) and self.needs_lookup(p):
            p["recheck"] = True
        else:
            p.pop("recheck", None)

    def change_rules(self, change, stricter):
        change()
        self.replies.new_rule()
        for p in self.people():
            p.pop("tries", None)
            p.pop("retryAt", None)
            if p["status"] == "out":
                p["checkedAt"] = 0
            elif p["status"] == "won":
                if stricter:
                    p["stale"] = True
            else:
                self.hold_to_rules(p, stricter)

    def follows(self, arg):
        typed = arg.strip().lower()
        if not typed:
            self.notice(self.follow_rule())
            self.replies.confirm(f"The follow date is {day_in_words(self.follow_day())}." if self.follow_day() else "There's no follow date.")
            return
        found = re.fullmatch(r"(\d{4})(\d{2})(\d{2})", typed) or re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", typed)
        day = "" if typed == "off" else f"{found[1]}-{found[2]}-{found[3]}" if found else None
        if day is None or (day and deadline(day) is None):
            return self.answer(f"That isn't a date. Try {self.cfg['command']} set follows 20261128, or off")
        if day != self.follow_day():
            self.change_rules(lambda: self.data.__setitem__("followedBy", day), bool(day))
        self.notice(self.follow_rule() if day else "Follow date removed")
        self.replies.confirm(self.cfg["messages"]["followDate"].replace("{date}", day_in_words(day)) if day else self.cfg["messages"]["followOff"])

    def set_who(self, arg):
        typed = arg.strip().lower()
        if not typed:
            self.notice(self.who_rule())
            self.replies.confirm(self.rule_sentence())
            return
        if typed not in WHO:
            return self.answer(f"Try {self.cfg['command']} set who followers, subscribers or anyone")
        was = self.who()
        if typed != was:
            self.change_rules(lambda: self.data.__setitem__("who", typed), typed == "subscribers" or (typed == "followers" and was == "anyone"))
        self.data["who"] = typed
        self.notice(self.who_rule())
        self.replies.confirm(self.rule_sentence())

    def list_entries(self):
        names = [p["name"].replace("@", "") for p in self.entered()]
        waiting = len(self.checking())
        still = f"{waiting} still being checked" if waiting else ""
        self.notice(f"{len(names)} on the wheel" + (", " + still if still else ""))
        if not names:
            self.replies.confirm("Nobody is on the wheel yet" + (", with " + still if still else "") + ".")
            return
        messages, message = [], f"On the wheel ({len(names)}{', plus ' + still if still else ''}): {names[0]}"
        for name in names[1:]:
            if len(message + ", " + name) > REPLY_LENGTH:
                messages.append(message)
                message = "Also on the wheel: " + name
            else:
                message += ", " + name
        messages.append(message)
        if not self.replies.still_to_say(message):
            for m in messages:
                self.replies.confirm(m)

    def empty(self):
        self.data["people"], self.data["batches"] = {}, {}
        self.replies.forget()
        self.cancel_unshown()
        self.drop_spin()

    def add_by_hand(self, arg):
        names = [n for n in (re.sub(r"^@", "", n.strip()) for n in arg.split(",")) if n]
        added, refused = [], []
        for name in names:
            p = self.by_name(name)
            ban = self.banned_for(p or self.chatters.get(name.lower()) or {"login": name.lower()})
            if ban:
                refused.append(ban["name"])
                continue
            if p:
                p["byHand"] = True
                for key in ("recheck", "stale", "behalf", "asked", "batch"):
                    p.pop(key, None)
                if p["status"] != "in":
                    self.accept(p)
            else:
                ident = "added:" + name.lower()
                self.order += 1
                p = self.data["people"][ident] = {"userId": ident, "login": name.lower(), "name": name, "color": "", "order": self.order,
                                                  "at": self.now(), "status": "checking"}
                self.accept(p)
            if self.data["people"].get(p["userId"]) is p:
                added.append(p["name"])
        if not names:
            return
        wanted, said = len(names) - len(refused), []
        if wanted:
            said.append("Added " + ", ".join(added) + " to the wheel." + (" The wheel is full, so the rest weren't added." if len(added) < wanted else "")
                        if added else "The wheel is full, so nobody was added.")
        if refused:
            said.append(f"Banned, so not added: {', '.join(refused)}. Lift a ban with {self.cfg['command']} unban first.")
        self.replies.confirm(" ".join(said))

    @staticmethod
    def names_in(arg, whole):
        """Somebody added by hand can have spaces in their name, so the whole of what was typed is tried first."""
        found = [re.sub(r"^@", "", n.strip()) for n in ([arg] if whole(arg) else re.split(r"[\s,]+", arg))]
        return list(dict.fromkeys(n for n in found if n))

    def banned_by_name(self, name):
        key = re.sub(r"^@", "", str(name)).lower()
        return next((b for b in self.data["bans"] if b.get("login") == key or b["name"].lower() == key), None)

    def ban(self, arg):
        done, before, unreadable, channel = [], [], [], False
        for name in self.names_in(arg, self.by_name):
            known = self.by_name(name) or self.chatters.get(name.lower())
            login = known["login"] if known else name.lower()
            if not known and not is_login(login):
                unreadable.append(name)
                continue
            if login == self.channel():
                channel = True
                continue
            who = {"userId": self.twitch_id(known and known.get("userId")), "login": login}
            old = self.banned_for(who) or self.banned_by_name(name)
            if old:
                before.append(old["name"])
                continue
            self.data["bans"].append({"userId": who["userId"], "login": login, "name": known["name"] if known else name, "at": self.now()})
            done.append(known["name"] if known else name)
        for p in [p for p in self.people() if self.banned_for(p)]:
            self.data["people"].pop(p["userId"], None)
            self.replies.withdraw(p)
        self.replies.confirm(" ".join(s for s in (
            f"Banned {', '.join(done)} from the giveaway." if done else "", f"Already banned: {', '.join(before)}." if before else "",
            "The channel itself can't be banned." if channel else "",
            f"Not a Twitch name, so not banned: {', '.join(unreadable)}." if unreadable else "") if s))

    def unban(self, arg):
        done, unknown = [], []
        for name in self.names_in(arg, self.banned_by_name):
            old = self.banned_by_name(name) or self.banned_for(self.chatters.get(name.lower()) or {"login": name.lower()})
            if not old:
                unknown.append(name)
                continue
            self.data["bans"].remove(old)
            done.append(old["name"])
        self.replies.confirm(" ".join(s for s in (f"Unbanned {', '.join(done)}. They can enter again." if done else "",
                                                  f"Not banned: {', '.join(unknown)}." if unknown else "") if s))

    @staticmethod
    def asked(action, rest):
        """Chat writes !giveaway, an action, then what it acts on. What that asks for inside, or None for anything else."""
        words = rest.split(" ")
        what, more = words[0].lower(), " ".join(words[1:])
        if action == "spin":
            return (rest, "") if re.fullmatch(r"\d*", rest) else None
        if action == "show":
            return (what, "") if not more and what in ("entries", "winner", "who", "follows") else None
        if action == "set":
            return (what, more) if more and what in ("who", "follows") else None
        return (action, rest) if action in ("open", "close", "lock", "unlock", "clear", "wipe", "remove", "ban", "unban", "add", "reroll") else None

    def manage(self, verb, arg):
        command = self.cfg["command"]
        if re.fullmatch(r"\d*", verb) and not arg:
            self.draw(int(verb[:6] or 1) or 1)
        elif verb == "open":
            self.data["open"] = True
            for p in self.people():
                if p["status"] == "won":
                    p["released"] = True
            if self.data.get("who") or self.follow_day():
                self.notice(self.who_rule() if self.data.get("who") else self.follow_rule())
            self.replies.confirm(f"Giveaway entries are open, type {self.cfg['joinWords'][0]} to join. {self.rule_sentence()}")
        elif verb == "entries" and not arg:
            self.list_entries()
        elif verb == "lock" and not arg:
            dropped = " The spin that was waiting has been dropped." if self.waiting_spin else ""
            self.drop_spin()
            self.data["locked"] = True
            self.notice("The wheel is locked")
            self.replies.confirm("The wheel is locked, and nothing can be drawn until it's unlocked." + dropped)
        elif verb == "unlock" and not arg:
            self.data.pop("locked", None)
            self.notice("The wheel is unlocked")
            self.replies.confirm("The wheel is unlocked, and can be spun again.")
        elif verb == "follows":
            self.follows(arg)
        elif verb == "who":
            self.set_who(arg)
        elif verb == "close":
            self.data["open"] = False
            waiting = sum(1 for p in self.people() if p["status"] == "checking")
            self.replies.confirm(f"Giveaway entries are closed, with {len(self.entered())} on the wheel"
                                 + (f" and {waiting} still being checked" if waiting else "") + ".")
        elif verb == "clear":
            self.empty()
            self.replies.confirm("The wheel has been cleared. Entries are " + ("open." if self.data["open"] else "closed."))
        elif verb == "wipe" and not arg:          # only the bare word, since there is no undoing it
            self.empty()
            self.data["draws"] = []
            self.data.pop("replay", None)
            self.data["notice"] = None
            self.chatters.clear()
            self.replies.confirm("The giveaway has been reset, and its draw history removed.")
        # Names are said without an @, and a reply never begins with what was typed, because the bot speaks as the channel
        # and a message starting with a command would be obeyed.
        elif verb == "remove" and arg:
            p = self.by_name(arg)
            if p:
                self.data["people"].pop(p["userId"], None)
                self.replies.withdraw(p)
            self.replies.confirm(f"Removed {p['name']} from the giveaway." if p else f"Nobody called {re.sub(r'^@', '', arg)} is in the giveaway.")
        elif verb == "ban" and arg:
            self.ban(arg)
        elif verb == "unban" and arg:
            self.unban(arg)
        elif verb == "add":
            self.add_by_hand(arg)
        elif verb == "reroll":
            self.reroll()
        elif verb == "winner":
            if self.data["draws"]:
                self.data["replay"] = {"id": (self.data.get("replay") or {}).get("id", 0) + 1, "draw": self.data["draws"][-1]["id"], "at": self.now()}
            else:
                self.answer("There has been no draw yet")
        else:
            return
        self.answer_finished()
        self.save()
        self.pump()

    def message(self, m):
        with self.lock:
            if m["id"]:
                if m["id"] in self.seen:
                    return
                self.seen.append(m["id"])
                del self.seen[:-REMEMBERED]
            if m["userId"] and m["login"]:
                self.chatters.pop(m["login"], None)
                self.chatters[m["login"]] = {k: m[k] for k in ("userId", "login", "name", "color", "sub", "vip", "broadcaster")}
                if len(self.chatters) > CHATTERS_KEPT:
                    del self.chatters[next(iter(self.chatters))]
            parts = m["text"].split()
            first = parts[0].lower() if parts else ""
            if first == self.cfg["command"]:
                if not (m["broadcaster"] or (self.cfg["whoCanSpin"] == "mods" and m["mod"])):
                    return
                self.log("Command: " + m["text"])
                wanted = self.asked(parts[1].lower() if len(parts) > 1 else "", " ".join(parts[2:]))
                if wanted:
                    self.manage(*wanted)
            elif first in self.cfg["joinWords"]:
                # Only names written with an @ count, so "!enter please" still enters whoever typed it.
                others = [re.sub(r"[@,]", "", w).lower() for w in parts[1:] if re.fullmatch(r"@[A-Za-z0-9_]{1,25},?", w)]
                if others and (m["broadcaster"] or m["mod"]):
                    self.enter_for(list(dict.fromkeys(others)))
                else:
                    self.join(m)

    def configure(self, settings):
        """New rules from the Games page. Who may enter and the follow date are held to at once, as when chat changes them."""
        with self.lock:
            new = rules(settings)
            was, day = self.who(), self.follow_day()
            changed = new["who"] != self.cfg["who"] or new["followedBy"] != self.cfg["followedBy"]
            if not changed:
                self.cfg = new
                return

            def change():
                self.cfg = new
                self.data.pop("who", None)
                self.data.pop("followedBy", None)
            stricter = (new["followedBy"] != day and bool(new["followedBy"])) or (
                new["who"] != was and (new["who"] == "subscribers" or (new["who"] == "followers" and was == "anyone")))
            self.change_rules(change, stricter)
            self.answer_finished()
            self.save()
            self.pump()

    def state(self):
        """What the overlay reads. Everything here is already public in chat; why someone was turned away is not sent."""
        with self.lock:
            last = self.data["draws"][-1] if self.data["draws"] else None
            replay = self.data.get("replay")
            replayed = replay and next((d for d in self.data["draws"] if d["id"] == replay["draw"]), None)
            return copy.deepcopy({
                "now": self.now(), "open": self.data["open"], "locked": bool(self.data.get("locked")), "join": self.cfg["joinWords"][0],
                "checking": len(self.checking()), "entries": [self.slice(p) for p in self.entered()],
                "draw": {"id": last["id"], "at": last["at"], "rounds": last["rounds"]} if last else None,
                "timings": {"spin": self.cfg["spinMs"], "card": self.cfg["cardMs"]},
                "replay": {"id": replay["id"], "at": replay["at"], "winner": replayed["rounds"][-1]} if replayed else None,
                "notice": self.data["notice"]})

    def counts(self):
        with self.lock:
            return {"entries": len(self.entered()), "checking": len(self.checking()),
                    "turnedAway": sum(1 for p in self.people() if p["status"] == "out")}

    def tick(self):
        self.timers.run()
