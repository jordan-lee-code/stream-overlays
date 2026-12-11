"""The Giveaway Wheel and Two Truths and a Lie, run inside the app. The games themselves are in wheel.py and lie.py; this
keeps their settings, hands them chat, Twitch and the time, and answers the overlays. Nothing else has to be installed or
hosted: an overlay in the app is always pointed at the app."""
import csv
import datetime
import hmac
import io
import json
import random
import re
import secrets
import threading
import time
from pathlib import Path

import lie as truths
import wheel as giveaway
from store import save_json
from twitch import TwitchError

GAMES = {"wheel": {"overlay": "giveaway-wheel", "title": "Giveaway Wheel"},
         "lie": {"overlay": "spot-the-lie", "title": "Two Truths and a Lie"}}
LIE_COMMANDS = {"!lie next": "step", "!lie back": "prev", "!lie skip": "next", "!lie reset": "reset", "!lie reload": "refresh"}
# The wheel's rules as the Games page keeps them: name -> (kind, usual)
WHEEL = {"who": (("anyone", "followers", "subscribers"), "followers"), "whoCanSpin": (("mods", "broadcaster"), "mods"),
         "followedBy": ("day", ""), "command": ("word", "!giveaway"), "joinWords": ("words", "!enter, !join"),
         "confirm": (bool, True), "removeWinner": (bool, True), "subWeight": ((1, 100), 1), "vipWeight": ((1, 100), 1),
         "maxEntries": ((0, 100000), 0)}
MISSED_AFTER_MS = 5000          # chat out of reach for this long is worth asking people to enter again
ALIVE_EVERY_MS = 30000


def tidy_wheel(sent, before):
    kept = dict({key: spec[1] for key, spec in WHEEL.items()}, **before)
    for key, (kind, _usual) in WHEEL.items():
        if key not in sent:
            continue
        value = sent[key]
        if kind is bool:
            kept[key] = value is True
            continue
        if isinstance(kind, tuple) and isinstance(kind[0], int):
            if not isinstance(value, int) or isinstance(value, bool) or not kind[0] <= value <= kind[1]:
                raise ValueError(f"{key}: give a whole number from {kind[0]} to {kind[1]}.")
        else:
            value = " ".join(str(value).split()).lower()[:100]
            if isinstance(kind, tuple) and value not in kind:
                raise ValueError(f"{key}: choose one of {', '.join(kind)}.")
            if kind == "word" and not re.match(r"^![a-z0-9_]{1,30}$", value):
                raise ValueError("The wheel's command is ! followed by letters or numbers.")
            if kind == "words" and not re.match(r"^![a-z0-9_]{1,30}([ ,]+![a-z0-9_]{1,30})*$", value):
                raise ValueError("The words for joining each start with !, with commas between.")
            if kind == "day" and value:
                try:
                    time.strptime(value, "%Y-%m-%d")
                except ValueError:
                    raise ValueError("Write the follow date as year-month-day, such as 2026-11-28.") from None
        kept[key] = value
    return kept


COLUMNS = ("Twitch Username", "Truth 1", "Truth 2", "Lie")
LETTERS = "ABC"


def lie_places(count, rand):
    """Which letter each person's lie goes under. The three letters come up as evenly as the number of people allows, the
    same one is never there three times running, they never read A, B, C straight through as though nothing had been
    shuffled, and a run of all three never repeats itself straight away."""
    for _ in range(1000):
        left = {letter: count // 3 for letter in LETTERS}
        for letter in rand.sample(LETTERS, count % 3):
            left[letter] += 1
        found = []
        while len(found) < count:
            fits = [c for c in LETTERS if left[c] and found[-2:] != [c, c] and not (c == "C" and found[-2:] == ["A", "B"])
                    and not (len(found) >= 5 and found[-5:-2] == found[-2:] + [c] and len(set(found[-5:-2])) == 3)]
            if not fits:
                break                      # painted into a corner right at the end: deal again
            letter = rand.choices(fits, [left[c] for c in fits])[0]
            left[letter] -= 1
            found.append(letter)
        if len(found) == count:
            return found
    raise ValueError("The answers could not be shuffled. Please try the import again.")


def read_csv(text, rand):
    """A spreadsheet saved as CSV, with the columns Twitch Username, Truth 1, Truth 2 and Lie, as a running order. People
    keep the order they are in. Where each lie sits among its person's three statements is shuffled."""
    text = str(text).lstrip("\ufeff")
    first = text.split("\n", 1)[0]
    delimiter = max(",;\t", key=first.count)
    try:
        table = [[" ".join(cell.split()) for cell in row] for row in csv.reader(io.StringIO(text, newline=""), delimiter=delimiter)]
    except csv.Error:
        raise ValueError("That file could not be read as CSV.") from None
    header = [cell.lower() for cell in table[0]] if table else []
    missing = [name for name in COLUMNS if name.lower() not in header]
    if missing:
        raise ValueError(f"The first row needs these column names: {', '.join(COLUMNS)}. Missing: {', '.join(missing)}.")
    twice = [name for name in COLUMNS if header.count(name.lower()) > 1]
    if twice:
        raise ValueError(f"There is more than one column called {twice[0]}.")
    places = [header.index(name.lower()) for name in COLUMNS]
    people = []
    for line, row in enumerate(table[1:], 2):
        values = [row[i] if i < len(row) else "" for i in places]
        if not any(values):
            continue
        for name, value in zip(COLUMNS, values):
            if not value:
                raise ValueError(f"Row {line} has nothing under {name}. Nothing was imported.")
            if len(value) > 200:
                raise ValueError(f"Row {line}: {name} is longer than 200 characters. Nothing was imported.")
        people.append(values)
    if not people:
        raise ValueError("There is nobody in that file.")
    if len(people) > 1000:
        raise ValueError("That is more than 1000 people.")
    rows = []
    for number, ((username, one, two, lie), letter) in enumerate(zip(people, lie_places(len(people), rand)), 1):
        truths = rand.sample([one, two], 2)
        truths.insert(LETTERS.index(letter), lie)
        rows.append({"number": number, "username": username.lstrip("@"), "a": truths[0], "b": truths[1], "c": truths[2],
                     "letter": letter, "lie": lie})
    return rows


def tidy_order(rows):
    if not isinstance(rows, list) or len(rows) > 1000:
        raise ValueError("That is not a running order.")
    kept, seen = [], set()
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("That is not a running order.")
        text = {k: " ".join(str(row.get(k, "")).split())[:200] for k in ("username", "letter", "lie", "a", "b", "c")}
        if not any(text.values()):
            continue
        number = row.get("number")
        if not isinstance(number, int) or not 0 < number < 100000 or number in seen:
            raise ValueError("Give each person a number of their own.")
        seen.add(number)
        text["letter"] = text["letter"].upper()
        if not text["username"]:
            raise ValueError(f"Number {number} needs a name.")
        if text["letter"] in ("A", "B", "C") and text[text["letter"].lower()]:
            text["lie"] = text[text["letter"].lower()]
        if not text["lie"]:
            raise ValueError(f"Number {number}: say which statement is the lie.")
        kept.append(dict({k: v for k, v in text.items() if v}, number=number))
    return sorted(kept, key=lambda r: r["number"])


class Twitch:
    """The two things the wheel asks of Twitch, with the app's own sign-in."""

    def __init__(self, account):
        self.account, self.seen = account, False

    def ask(self, path):
        try:
            return self.account.helix(path)
        except TwitchError as error:
            if error.status == 429:
                error.wait = 10000
            raise

    def followed_at(self, ident):
        me = self.account.saved().get("user_id", "")
        if not self.seen:
            # Without permission Twitch still answers, with a total and an empty list, which would look like nobody follows.
            first = self.ask(f"channels/followers?broadcaster_id={me}&first=1")
            if first.get("total", 0) > 0 and not first.get("data"):
                raise TwitchError("Sign out of Twitch and sign in again, so the wheel may see who follows.")
            self.seen = True
        found = self.ask(f"channels/followers?broadcaster_id={me}&user_id={ident}").get("data") or []
        if not found:
            return None
        when = re.sub(r"\.\d+", "", str(found[0].get("followed_at", ""))).replace("Z", "+00:00")
        return int(datetime.datetime.fromisoformat(when).timestamp() * 1000)

    def user(self, login):
        found = self.ask("users?login=" + login).get("data") or []
        return (found[0]["id"], found[0].get("display_name") or login) if found else None


def milliseconds():
    return int(time.time() * 1000)


def background(work, done):
    def run():
        try:
            found = work()
        except Exception as error:
            return done(None, error)
        done(found, None)
    threading.Thread(target=run, daemon=True).start()


class Games:
    def __init__(self, folder, settings, logins, account, connected, say, reload=lambda overlay: None, timings=lambda: None,
                 clock=milliseconds, spawn=background):
        self.folder = Path(folder) / "services"
        self.settings, self.logins, self.account = settings, logins, account
        self.connected, self.say, self.reload, self.clock = connected, say, reload, clock
        self.lock = threading.RLock()
        self.stopped = threading.Event()
        self.lie = truths.Lie(self.folder / "lie")
        self.wheel = giveaway.Wheel(self.folder / "wheel" / "wheel-state.json", self.rules(),
                                    lambda: self.account.saved().get("login", ""), Twitch(account), self.speak, self.can_speak,
                                    clock, random.SystemRandom().random, spawn)
        # When chat was last heard from, kept so that opening the app again knows how long it was away.
        self.alive_file = self.folder / "wheel" / "wheel-alive.json"
        try:
            at = json.loads(self.alive_file.read_text())["at"]
            self.lost_at = at if isinstance(at, (int, float)) else None
        except (OSError, ValueError, KeyError, TypeError):
            self.lost_at = None
        self.chat_up, self.noted = False, 0
        self.timings = timings
        self.clash = lambda words: None          # refuses a word something else already answers to
        self.retime()

    # ---- what is set -------------------------------------------------------------------------------------------------

    def config(self, game):
        return dict({"on": False}, **self.settings.get("games", {}).get(game, {}))

    def keep(self, game, config):
        games = self.settings.get("games", {})
        games[game] = config
        self.settings.set("games", games)

    def rules(self):
        return tidy_wheel({}, self.config("wheel").get("rules", {}))

    def address(self, game, port):
        return f"http://127.0.0.1:{port}/games/{game}"

    def secret(self):
        """The key that lets whoever holds it read the answers to Two Truths and a Lie."""
        found = self.logins.get("lie", {}).get("secret")
        if not found:
            found = secrets.token_urlsafe(18)
            self.logins.set("lie", {"secret": found})
        return found

    def turn(self, game, on):
        if game not in GAMES:
            raise KeyError(game)
        if on and game == "wheel" and not self.account.saved():
            raise ValueError("Sign in to Twitch first, so the wheel can read chat.")
        self.keep(game, dict(self.config(game), on=bool(on)))
        if game == "wheel" and not on:
            with self.wheel.lock:
                self.wheel.drop_spin()
                self.wheel.replies.forget()
        self.reload(GAMES[game]["overlay"])

    def save_rules(self, sent):
        config = self.config("wheel")
        had = self.rules()
        config["rules"] = tidy_wheel(sent, config.get("rules", {}))
        words = lambda rules: set(str(rules["command"]).lower().split()) | set(str(rules["joinWords"]).lower().replace(",", " ").split())
        self.clash(words(config["rules"]) - words(had))
        self.keep("wheel", config)
        self.wheel.configure(config["rules"])
        self.retime()

    def retime(self):
        """How long the overlay takes to spin and to show a winner, read from its own settings, so that chat is told who
        won just after the wheel has shown it, with nothing to keep matching by hand."""
        found = self.timings()
        if found:
            with self.wheel.lock:
                self.wheel.cfg["spinMs"], self.wheel.cfg["cardMs"] = found

    # ---- chat --------------------------------------------------------------------------------------------------------

    def can_speak(self):
        return self.config("wheel")["on"] and bool(self.account.saved())

    def speak(self, message):
        message = " ".join(str(message).split()).lstrip("/.\\ ")[:500]
        if message:
            self.say(message)

    def chat(self, event):
        """A chat message from Twitch. Each game that is switched on hears it."""
        source = event.get("source_broadcaster_user_id")
        if source and source != event.get("broadcaster_user_id"):
            return                                       # said in somebody else's chat, shared with this one
        if self.config("wheel")["on"]:
            self.wheel.message(giveaway.chat_message(event))
        if not self.config("lie")["on"]:
            return
        word = " ".join(str((event.get("message") or {}).get("text", "")).lower().split())
        staff = event.get("chatter_user_id") == event.get("broadcaster_user_id") or \
            any(str(b.get("set_id")) in ("moderator", "broadcaster") for b in event.get("badges") or [])
        if word in LIE_COMMANDS and staff:
            # The overlay may send the same command under the same id, and it only runs once.
            self.speak(self.lie.command(LIE_COMMANDS[word], str(event.get("message_id", ""))))

    # ---- what the overlays ask ---------------------------------------------------------------------------------------

    def lie_asks(self, query, key, ident=""):
        if not hmac.compare_digest(str(key).encode(), self.secret().encode()):
            return "Sorry, that link is missing its key."
        if not self.config("lie")["on"]:
            return "Two Truths and a Lie is switched off in Stream Machine."
        return self.lie.command(query, ident)

    def lie_command(self, what):
        """A button on the Games page."""
        return self.lie.command(what)

    # ---- the running order -------------------------------------------------------------------------------------------

    def order_file(self):
        return self.lie.order_file

    def order(self):
        found = self.lie.read(self.order_file())
        return found if isinstance(found, list) else []

    def save_order(self, rows):
        save_json(self.order_file(), tidy_order(rows))
        self.lie.load()

    def import_order(self, text, rand=None):
        """Replace the running order with one from a CSV file, and start the game from the top. Returns how many people,
        and nothing about where their lies are, so that whoever imports it can still play."""
        kept = tidy_order(read_csv(text, rand or random.SystemRandom()))
        with self.lie.lock:
            save_json(self.order_file(), kept)
            # The count of changes carries on, so that an overlay already open notices this one.
            state = self.lie.where()
            save_json(self.lie.state_file, {"current": 1, "stage": 0, "rev": state["rev"] + 1, "shown": None, "history": []})
            self.lie.heard.clear()
            self.lie.load()
        self.lie.moved(self.lie.public())
        return len(kept)

    # ---- time --------------------------------------------------------------------------------------------------------

    def tick(self):
        now = self.clock()
        up = self.config("wheel")["on"] and bool(self.connected())
        if up and not self.chat_up:
            if self.lost_at is not None and now - self.lost_at >= MISSED_AFTER_MS:
                self.wheel.missed()
            self.lost_at, self.noted = None, 0
        elif not up and self.chat_up:
            self.lost_at = now
        self.chat_up = up
        if up and now - self.noted >= ALIVE_EVERY_MS:
            self.note(now)
        self.wheel.tick()

    def note(self, now):
        self.noted = now
        try:
            save_json(self.alive_file, {"at": now})
        except OSError:
            pass

    def begin(self):
        def run():
            while not self.stopped.wait(0.1):
                try:
                    self.tick()
                except Exception as error:               # one thing going wrong must not stop the wheel keeping time
                    self.wheel.problem = f"Something went wrong: {error}"
        threading.Thread(target=run, daemon=True).start()

    def close(self):
        self.stopped.set()
        if self.chat_up:
            self.note(self.clock())

    def status(self):
        counts = self.wheel.counts()
        words = (self.wheel.problem or ("Listening to chat. " if self.connected() else "Waiting for Twitch. ")
                 + f"{counts['entries']} on the wheel" + (f", {counts['checking']} being checked" if counts["checking"] else "") + ".")
        lie = f"{len(self.lie.rows)} people in the running order."
        return {"wheel": {"title": GAMES["wheel"]["title"], "on": self.config("wheel")["on"], "health": words, "rules": self.rules()},
                "lie": {"title": GAMES["lie"]["title"], "on": self.config("lie")["on"], "health": lie}}
