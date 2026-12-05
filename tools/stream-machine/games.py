"""The Giveaway Wheel and Two Truths and a Lie, each of which needs a small service running beside it. The app runs the very
same services the overlays have always had, with Node, so there is one copy of each to look after.

The wheel's service is handed the app's own Twitch sign-in a token at a time, and speaks in chat through the app, so there
is nothing to sign in to twice. Both listen only on this computer, and both stop when the app does."""
import collections
import csv
import hmac
import io
import json
import os
import random
import secrets
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from store import save_json

PORTS = {"wheel": 8923, "lie": 8924}
GAMES = {"wheel": {"overlay": "giveaway-wheel", "program": "wheel-server.js", "title": "Giveaway Wheel"},
         "lie": {"overlay": "spot-the-lie", "program": "lie-server.js", "title": "Two Truths and a Lie"}}
LIE_COMMANDS = {"!lie": "step", "!lieprev": "prev", "!lienext": "next", "!liereset": "reset", "!lierefresh": "refresh"}
# The wheel's rules, as its service reads them from its surroundings: name -> (variable, kind, usual)
WHEEL = {"who": ("WHEEL_WHO", ("anyone", "followers", "subscribers"), "followers"),
         "whoCanSpin": ("WHEEL_WHO_CAN_SPIN", ("mods", "broadcaster"), "mods"),
         "followedBy": ("WHEEL_FOLLOWED_BY", "day", ""), "command": ("WHEEL_COMMAND", "word", "!spin"),
         "joinWords": ("WHEEL_JOIN_WORDS", "words", "!enter, !join"), "confirm": ("WHEEL_CONFIRM", bool, True),
         "removeWinner": ("WHEEL_REMOVE_WINNER", bool, True), "subWeight": ("WHEEL_SUB_WEIGHT", (1, 100), 1),
         "vipWeight": ("WHEEL_VIP_WEIGHT", (1, 100), 1), "maxEntries": ("WHEEL_MAX_ENTRIES", (0, 100000), 0),
         "spinSeconds": ("WHEEL_SPIN_SECONDS", (1, 60), 6), "cardSeconds": ("WHEEL_CARD_SECONDS", (1, 60), 6)}
HOW = {"win32": "In a terminal, run: winget install OpenJS.NodeJS.LTS", "darwin": "In Terminal, run: brew install node",
       "linux": "Install Node.js 18 or newer from your package manager or nodejs.org"}


def find_node(here, which=shutil.which, env=None):
    env = os.environ if env is None else env
    name = "node.exe" if os.name == "nt" else "node"
    places = [Path(here) / "node" / name, which("node"), which("nodejs")]
    places += [Path(env[key]) / "nodejs" / name for key in ("ProgramFiles",) if env.get(key)]
    places += [Path(p) / name for p in ("/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/home/linuxbrew/.linuxbrew/bin")]
    return next((str(p) for p in places if p and Path(p).is_file()), None)


def tidy_wheel(sent, before):
    import re
    kept = dict({key: spec[2] for key, spec in WHEEL.items()}, **before)
    for key, (_, kind, _usual) in WHEEL.items():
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


class Games:
    def __init__(self, here, folder, library, settings, logins, account, app_port, say, reload=lambda overlay: None,
                 find=find_node, run=subprocess.Popen, clock=time.time):
        self.here, self.folder, self.library = Path(here), Path(folder) / "services", library
        self.settings, self.logins, self.account = settings, logins, account
        self.app_port, self.say, self.reload = app_port, say, reload
        self.find, self.run, self.clock = find, run, clock
        self.lock = threading.RLock()
        self.processes, self.lines, self.started, self.problems = {}, {}, {}, {}
        self.key = secrets.token_urlsafe(24)           # what a service shows to be given anything; new each time
        self.stopped = threading.Event()

    # ---- what is set -------------------------------------------------------------------------------------------------

    def config(self, game):
        return dict({"on": False}, **self.settings.get("games", {}).get(game, {}))

    def keep(self, game, config):
        games = self.settings.get("games", {})
        games[game] = config
        self.settings.set("games", games)

    def port(self, game):
        ports = self.settings.get("ports", {})
        return ports.get(game, PORTS[game])

    def address(self, game):
        return f"http://127.0.0.1:{self.port(game)}"

    def secret(self):
        """The key that lets whoever holds it read the answers to Two Truths and a Lie."""
        found = self.logins.get("lie", {}).get("secret")
        if not found:
            found = secrets.token_urlsafe(18)
            self.logins.set("lie", {"secret": found})
        return found

    def program(self, game):
        return Path(self.library.folder) / GAMES[game]["overlay"] / "server" / GAMES[game]["program"]

    def order_file(self):
        return self.folder / "lie" / "running-order.json"

    def order(self):
        try:
            found = json.loads(self.order_file().read_text(encoding="utf-8-sig"))
        except (OSError, ValueError):
            return []
        return found if isinstance(found, list) else []

    def surroundings(self, game):
        data = self.folder / game
        env = {k: v for k, v in os.environ.items() if not k.startswith(("WHEEL_", "LIE_", "NODE_OPTIONS"))}
        if game == "lie":
            env.update(LIE_SECRET=self.secret(), LIE_PORT=str(self.port(game)), LIE_HOST="127.0.0.1", LIE_DATA=str(data),
                       LIE_SOURCE_URL=self.config(game).get("source", ""), LIE_APP="1")
            return env
        who = self.account.saved()
        if not who:
            raise ValueError("Sign in to Twitch first, so the wheel can read chat.")
        env.update(WHEEL_PORT=str(self.port(game)), WHEEL_HOST="127.0.0.1", WHEEL_DATA=str(data),
                   WHEEL_CHANNEL=who.get("login", ""), WHEEL_TWITCH_CLIENT_ID=who.get("client_id", ""),
                   WHEEL_APP_URL=f"http://127.0.0.1:{self.app_port()}/service", WHEEL_APP_KEY=self.key)
        for key, value in tidy_wheel({}, self.config(game).get("rules", {})).items():
            env[WHEEL[key][0]] = ("1" if value else "0") if isinstance(value, bool) else str(value)
        return env

    # ---- running them ------------------------------------------------------------------------------------------------

    def running(self, game):
        process = self.processes.get(game)
        return bool(process and process.poll() is None)

    def start(self, game):
        with self.lock:
            if self.running(game):
                return
            node = self.find(self.here)
            if not node:
                raise ValueError("The games need Node.js. " + HOW.get("win32" if os.name == "nt" else sys.platform, HOW["linux"]))
            if not self.program(game).is_file():
                raise ValueError("The service for that game is missing from this copy of Stream Machine.")
            (self.folder / game).mkdir(parents=True, exist_ok=True)
            if game == "lie" and not self.order_file().is_file():
                save_json(self.order_file(), [])
            env = self.surroundings(game)
            try:
                process = self.run([node, str(self.program(game))], env=env, cwd=str(self.folder / game),
                                   stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            except OSError as error:
                raise ValueError(f"The service would not start. {error.strerror or error}") from None
            self.processes[game], self.started[game] = process, self.clock()
            self.lines[game] = collections.deque(maxlen=30)
            self.problems.pop(game, None)
            threading.Thread(target=self.read, args=(process, self.lines[game]), daemon=True).start()

    @staticmethod
    def read(process, lines):
        if process.stdout:
            for line in iter(process.stdout.readline, b""):
                lines.append(line.decode("utf-8", "replace").rstrip()[:300])

    def stop(self, game):
        with self.lock:
            process = self.processes.pop(game, None)
        if process and process.poll() is None:
            process.terminate()
            try:
                process.wait(5)
            except subprocess.TimeoutExpired:
                process.kill()

    def turn(self, game, on):
        if game not in GAMES:
            raise KeyError(game)
        if on:
            self.start(game)                     # first, so that one that cannot start is not left switched on
        else:
            self.stop(game)
        self.keep(game, dict(self.config(game), on=bool(on)))
        self.reload(GAMES[game]["overlay"])

    def restart(self, game):
        if self.running(game):
            self.stop(game)
            self.start(game)

    def look(self):
        """Start whatever is switched on and not running, giving one that has just fallen over a minute first."""
        for game in GAMES:
            if self.config(game)["on"] and not self.running(game) and self.clock() - self.started.get(game, -1e12) >= 60:
                try:
                    self.start(game)
                except ValueError as error:
                    self.problems[game], self.started[game] = str(error), self.clock()

    def begin(self):
        def watch():
            wait = 1
            while not self.stopped.wait(wait):
                self.look()
                wait = 10
        threading.Thread(target=watch, daemon=True).start()

    def close(self):
        self.stopped.set()
        for game in list(self.processes):
            self.stop(game)

    # ---- what the services ask of the app ---------------------------------------------------------------------------

    def allowed(self, key):
        return hmac.compare_digest(str(key).encode(), self.key.encode())

    def token(self, stale=""):
        saved = self.account.saved()
        if not saved:
            raise ValueError("Not signed in to Twitch.")
        access = self.account.refresh(stale) if stale and stale == saved.get("access") else saved.get("access", "")
        return {"access": access, "clientId": saved.get("client_id", "")}

    def speak(self, message):
        message = " ".join(str(message).split()).lstrip("/.\\ ")[:500]
        if message:
            self.say(message)

    # ---- Two Truths and a Lie ---------------------------------------------------------------------------------------

    def get(self, game, path):
        try:
            with urllib.request.urlopen(self.address(game) + path, timeout=5) as answer:
                return answer.read(100000).decode("utf-8", "replace")
        except (urllib.error.URLError, OSError):
            return ""

    def lie_command(self, what, ident=""):
        """One of the five commands, as a reply for chat."""
        query = urllib.parse.urlencode({"q": what, "key": self.secret(), "id": ident})
        return self.get("lie", "/?" + query).strip()[:450]

    def chat(self, event):
        """A moderator's !lie in chat gets its reply in chat. The overlay may send the same one, under the same id, and the
        service only runs it once."""
        if not self.config("lie")["on"] or not self.running("lie"):
            return False
        word = str((event.get("message") or {}).get("text", "")).strip().lower()
        staff = event.get("chatter_user_id") == event.get("broadcaster_user_id") or \
            any(str(b.get("set_id")) in ("moderator", "broadcaster") for b in event.get("badges") or [])
        if word not in LIE_COMMANDS or not staff:
            return False

        def work():
            reply = self.lie_command(LIE_COMMANDS[word], str(event.get("message_id", "")))
            if reply:
                self.speak(reply)
        threading.Thread(target=work, daemon=True).start()
        return True

    def save_order(self, rows):
        kept = tidy_order(rows)
        self.order_file().parent.mkdir(parents=True, exist_ok=True)
        save_json(self.order_file(), kept)
        if self.running("lie"):
            # With a source set, "refresh" would fetch over what was just typed, so the service is started afresh instead.
            self.restart("lie")

    def import_order(self, text, rand=None):
        """Replace the running order with one from a CSV file, and start the game from the top. Returns how many people,
        and nothing about where their lies are, so that whoever imports it can still play."""
        kept = tidy_order(read_csv(text, rand or random.SystemRandom()))
        with self.lock:
            running = self.running("lie")
            if running:
                self.stop("lie")
            self.order_file().parent.mkdir(parents=True, exist_ok=True)
            save_json(self.order_file(), kept)
            (self.folder / "lie" / "state.json").unlink(missing_ok=True)
            if running:
                self.start("lie")
        return len(kept)

    def save(self, game, sent):
        config = self.config(game)
        if game == "wheel":
            config["rules"] = tidy_wheel(sent, config.get("rules", {}))
        elif game == "lie":
            source = str(sent.get("source", "")).strip()[:500]
            if source and not source.startswith("https://"):
                raise ValueError("The source has to be an https address.")
            config["source"] = source
        else:
            raise KeyError(game)
        self.keep(game, config)
        self.restart(game)

    def status(self):
        found = {}
        for game, about in GAMES.items():
            running = self.running(game)
            health = self.get(game, "/health") if running else ""
            if game == "wheel" and health:
                try:
                    health = json.loads(health)
                except ValueError:
                    health = ""
            lines = list(self.lines.get(game, []))
            found[game] = {"title": about["title"], "on": self.config(game)["on"], "running": running, "health": health,
                           "address": self.address(game), "problem": self.problems.get(game, ""), "log": lines[-8:]}
        found["wheel"]["rules"] = tidy_wheel({}, self.config("wheel").get("rules", {}))
        found["lie"]["source"] = self.config("lie").get("source", "")
        found["node"] = bool(self.find(self.here))
        found["how"] = HOW.get("win32" if os.name == "nt" else sys.platform, HOW["linux"])
        return found
