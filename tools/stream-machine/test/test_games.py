"""The two games inside the app. Where Node is installed, random evenings are also played to the standalone services the
overlays have always had, and the app has to say and show exactly what they do."""
import datetime
import json
import random
import shutil
import socket
import subprocess
import time
import unittest
import urllib.parse
import urllib.request
from pathlib import Path

import games
import helpers
import lie
import modaccess
import server
import wheel
from test_app import AppCase

HERE = Path(__file__).resolve().parent
OVERLAYS = HERE.parents[2] / "overlays"
START = int(datetime.datetime(2026, 12, 10, 12).timestamp() * 1000)


def iso(*when):
    return datetime.datetime(*when).astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


FOLLOWERS = {str(n): iso(2025, 3, 1) if n % 3 else iso(2026, 11, 2) for n in range(1, 80) if n % 4}
FOLLOWERS["2"] = iso(2026, 11, 1, 23, 59)
CHANCE = [0.0, 0.5, 0.999, 0.31, 0.77, 0.12, 0.64]


def millis(text):
    return int(datetime.datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp() * 1000)


class Pretend:
    def __init__(self):
        self.asked, self.error = [], None

    def followed_at(self, ident):
        self.asked.append(ident)
        if self.error:
            raise self.error
        return millis(FOLLOWERS[ident]) if ident in FOLLOWERS else None

    def user(self, login):
        number = login[4:] if login.startswith("user") and login[4:].isdigit() else ""
        return (number, "User" + number) if number else None


class World:
    def __init__(self, folder, rules=None):
        self.now, self.said, self.n, self.turn = START + 10, [], 0, 0
        self.twitch = Pretend()
        self.wheel = wheel.Wheel(Path(folder) / "wheel-state.json", rules or {}, lambda: "streamer", self.twitch, self.said.append,
                                 lambda: True, lambda: self.now, self.chance)

    def chance(self):
        self.turn += 1
        return CHANCE[(self.turn - 1) % len(CHANCE)]

    def advance(self, ms):
        target = self.now + ms
        while True:
            found = self.wheel.timers.take(target)
            if not found:
                break
            self.now = max(self.now, found[0])
            found[1]()
        self.now = target

    def chat(self, who, text, roles):
        self.n += 1
        self.wheel.message({"id": f"m{self.n}", "userId": who["id"], "login": who["login"], "name": who["name"], "color": "#FF0000",
                            "text": text, "broadcaster": bool(roles.get("broadcaster")), "mod": bool(roles.get("moderator")),
                            "sub": bool(roles.get("subscriber")), "vip": bool(roles.get("vip"))})
        self.advance(2)

    def play(self, steps):
        seen = []
        for step in steps:
            if step[0] == "advance":
                self.advance(step[1])
            else:
                self.chat(*step[1:])
            state = self.wheel.state()
            del state["now"]
            seen.append({"said": self.said[:], "state": state})
            self.said.clear()
        return seen


def person(number):
    return {"id": str(number), "login": f"user{number}", "name": f"User{number}"}


STREAMER = {"id": "900", "login": "streamer", "name": "streamer"}
MOD = {"id": "901", "login": "moddy", "name": "Moddy"}


def evening(seed, length=90):
    """A random evening of a giveaway: people asking to join, and the streamer and a moderator doing everything they can."""
    pick = random.Random(seed)
    crowd = 70 if seed % 5 == 0 else 14
    steps = [["chat", STREAMER, "!spin open", {"broadcaster": True}]]
    for _ in range(length):
        roll = pick.random()
        if roll < 0.40:
            who = person(pick.randint(1, crowd))
            roles = {"subscriber": pick.random() < 0.2, "vip": pick.random() < 0.1}
            steps.append(["chat", who, pick.choice(["!enter", "!join", "!enter please", "hello", "!spin"]), roles])
        elif roll < 0.58:
            steps.append(["advance", pick.choice([1, 100, 1500, 2100, 6000, 16000, 31000, 125000, 700000])])
        else:
            names = [f"user{pick.randint(1, crowd + 6)}" for _ in range(pick.randint(1, 3))]
            one = names[0]
            command = pick.choice(["!spin", "!spin", "!spin 3", "!spin reroll", "!spin winner", "!spin open", "!spin close", "!spin entries",
                                   "!spin lock", "!spin unlock", "!spin clear", "!spin wipe", "!spin wipe now", "!spin follows",
                                   "!spin follows 20261101", "!spin follows off", "!spin follows soon", "!spin who", "!spin who subscribers",
                                   "!spin who followers", "!spin who anyone", "!spin who cats", f"!spin remove @{one}", f"!spin ban {' '.join('@' + n for n in names)}",
                                   f"!spin unban {one}", f"!spin add {one}, Some One", "!spin ban Some One", "!spin ban streamer", "!spin add",
                                   "!enter " + " ".join("@" + n for n in names), f"!enter @nobody @{one}", "!spin nonsense"])
            boss = pick.random() < 0.6
            steps.append(["chat", STREAMER if boss else MOD, command, {"broadcaster": boss, "moderator": not boss}])
        if pick.random() < 0.3:
            steps.append(["advance", pick.choice([1600, 2500, 14000])])
    steps.append(["advance", 200000])
    return steps


@unittest.skipUnless(shutil.which("node") and (OVERLAYS / "giveaway-wheel" / "server" / "wheel-server.js").is_file(), "needs Node and the whole project")
class SameAsTheStandaloneServices(helpers.Case):
    def replay(self, env, rules, scenarios):
        job = {"env": env, "start": START, "followers": FOLLOWERS, "chance": CHANCE, "scenarios": scenarios}
        done = subprocess.run(["node", str(HERE / "wheel_replay.js")], input=json.dumps(job), capture_output=True, text=True, timeout=100)
        self.assertEqual(done.returncode, 0, done.stderr[-2000:])
        for number, (theirs, steps) in enumerate(zip(json.loads(done.stdout), scenarios)):
            ours = World(self.folder(), rules).play(steps)
            for at, (mine, other) in enumerate(zip(ours, theirs)):
                self.assertEqual(json.loads(json.dumps(mine)), other, f"evening {number}, step {at}: {steps[at]}")

    def test_the_wheel_says_and_shows_what_the_service_does(self):
        self.replay({"WHEEL_CHANNEL": "streamer", "WHEEL_TWITCH_CLIENT_ID": "c", "WHEEL_SE_TOKEN": "t"}, {}, [evening(n) for n in range(40)])

    def test_and_under_other_rules(self):
        env = {"WHEEL_CHANNEL": "streamer", "WHEEL_TWITCH_CLIENT_ID": "c", "WHEEL_SE_TOKEN": "t", "WHEEL_WHO": "anyone", "WHEEL_START_OPEN": "1",
               "WHEEL_CONFIRM": "0", "WHEEL_REMOVE_WINNER": "0", "WHEEL_SUB_WEIGHT": "3", "WHEEL_VIP_WEIGHT": "2", "WHEEL_MAX_ENTRIES": "6",
               "WHEEL_WHO_CAN_SPIN": "broadcaster", "WHEEL_SPIN_SECONDS": "2", "WHEEL_CARD_SECONDS": "1"}
        rules = {"who": "anyone", "startOpen": True, "confirm": False, "removeWinner": False, "subWeight": 3, "vipWeight": 2, "maxEntries": 6,
                 "whoCanSpin": "broadcaster", "spinSeconds": 2, "cardSeconds": 1}
        self.replay(env, rules, [evening(1000 + n) for n in range(25)])
        self.replay(dict(env, WHEEL_CONFIRM="1"), dict(rules, confirm=True), [evening(2000 + n) for n in range(15)])

    def test_two_truths_walks_a_round_as_the_server_does(self):
        rows = [{"number": n, "username": f"v{n}", "letter": "ABC"[n % 3], "a": "one", "b": "two", "c": "three"} for n in (1, 2, 4)]
        rows.append({"number": 5, "username": "short", "letter": "B", "lie": "only this"})
        with socket.socket() as spare:
            spare.bind(("127.0.0.1", 0))
            port = spare.getsockname()[1]
        theirs, ours = self.folder(), self.folder()
        for folder in (theirs, ours):
            (folder / "running-order.json").write_text(json.dumps(rows))
        process = subprocess.Popen([shutil.which("node"), str(OVERLAYS / "spot-the-lie" / "server" / "lie-server.js")], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   env={"PATH": "/usr/bin:/bin", "LIE_SECRET": "a-long-enough-key", "LIE_PORT": str(port), "LIE_DATA": str(theirs)})
        self.addCleanup(process.wait)
        self.addCleanup(process.terminate)

        def get(path):
            with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=5) as answer:
                return answer.read().decode()
        for _ in range(100):
            try:
                get("/health")
                break
            except OSError:
                time.sleep(0.05)
        mine, pick = lie.Lie(ours), random.Random(7)
        for turn in range(250):
            what = pick.choice(["step", "step", "step", "prev", "next", "reset", "refresh", "who 2", "lie 4", "2", "9", "", "answer", "name 5"])
            said = get("/?" + urllib.parse.urlencode({"q": what, "key": "a-long-enough-key", "id": f"i{turn // 2 * 2 if turn % 9 == 1 else turn}"}))
            self.assertEqual(mine.command(what, f"i{turn // 2 * 2 if turn % 9 == 1 else turn}"), said, f"{turn}: {what}")
            self.assertEqual(mine.public(), json.loads(get("/state")), f"{turn}: {what}")


class TheWheel(helpers.Case):
    def test_an_evening_with_nothing_else_to_compare_with(self):
        world = World(self.folder(), {"who": "anyone"})
        world.play(evening(3, 5)[:1])
        world.chat(person(1), "!enter", {})
        world.chat(STREAMER, "!spin", {"broadcaster": True})
        world.advance(20000)
        self.assertTrue(any("Congratulations @user1" in said for said in world.said), world.said)

    def test_no_answer_from_twitch_is_not_a_no_and_the_list_survives_being_closed(self):
        folder = self.folder()
        world = World(folder)
        world.chat(STREAMER, "!spin open", {"broadcaster": True})
        world.twitch.error = OSError("down")
        world.chat(person(1), "!enter", {})
        self.assertEqual(world.wheel.state()["checking"], 1)
        world.twitch.error = None
        world.advance(6000)
        self.assertEqual([e["name"] for e in world.wheel.state()["entries"]], ["User1"])
        self.assertEqual([e["name"] for e in World(folder).wheel.state()["entries"]], ["User1"])

    def test_rules_changed_on_the_page_apply_to_those_already_on_it(self):
        world = World(self.folder(), {"who": "anyone"})
        world.chat(STREAMER, "!spin open", {"broadcaster": True})
        world.chat(person(4), "!enter", {})
        world.chat(person(1), "!enter", {})
        world.wheel.configure({"who": "followers"})
        world.advance(100)
        self.assertEqual([e["name"] for e in world.wheel.state()["entries"]], ["User1"])

    def test_a_chat_message_is_read_as_twitch_sends_it(self):
        found = wheel.chat_message({"message_id": "1", "chatter_user_id": "5", "chatter_user_login": "Ann", "chatter_user_name": "Ann",
                                    "broadcaster_user_id": "9", "color": "#aabbcc", "message": {"text": "!spin\U000e0000 "},
                                    "badges": [{"set_id": "founder"}, {"set_id": "lead_moderator"}]})
        self.assertEqual((found["text"], found["login"], found["sub"], found["mod"], found["broadcaster"]), ("!spin", "ann", True, True, False))


class InTheApp(AppCase):
    def sign_in(self):
        self.app.account.logins.set("twitch", {"access": "tok", "refresh": "r", "client_id": "cid", "login": "sam", "user_id": "9"})

    def say(self, text, who="9", ident="x"):
        self.app.heard("channel.chat.message", {"message_id": ident, "chatter_user_id": who, "chatter_user_login": "sam" if who == "9" else "ann",
                                                "chatter_user_name": "Sam" if who == "9" else "Ann", "broadcaster_user_id": "9", "badges": [],
                                                "message": {"text": text}})

    def test_the_overlays_are_always_pointed_at_the_app_with_nothing_to_type(self):
        for overlay, game in (("giveaway-wheel", "wheel"), ("spot-the-lie", "lie")):
            ident = self.add(overlay)
            self.ask(f"/api/overlays/{ident}", {"settings": {"serverUrl": "https://elsewhere.example"}})
            page = server.overlay_page(self.app, ident, False)
            self.assertIn(f"/games/{game}", page)
            self.assertNotIn("elsewhere.example", page)
            fields = self.ask(f"/api/overlays/{ident}")[1]["fields"]
            self.assertEqual(fields["serverUrl"]["type"], "hidden")

    def test_the_wheel_runs_from_chat_to_the_overlay(self):
        self.assertEqual(self.ask("/api/games/wheel/on", {"on": True})[0], 400, "switched on without a sign-in")
        self.sign_in()
        self.say("!spin open", ident="a")
        self.assertFalse(self.ask("/games/wheel/state")[1]["open"], "it listened while off")
        self.ask("/api/games/wheel", {"who": "anyone"})
        self.assertEqual(self.ask("/api/games/wheel/on", {"on": True})[0], 200)
        self.say("!spin open", ident="b")
        self.say("!enter", who="3", ident="c")
        state = self.ask("/games/wheel/state")[1]
        self.assertEqual((state["open"], [e["name"] for e in state["entries"]]), (True, ["Ann"]))

    def test_two_truths_answers_the_overlay_only_with_the_key_and_only_when_on(self):
        self.ask("/api/games/order", {"rows": [{"number": 1, "username": "Ann", "letter": "A", "a": "I fly", "b": "I swim", "c": "I run"}]})
        ident = self.add("spot-the-lie")
        self.assertNotIn(self.app.games.secret(), server.overlay_page(self.app, ident, False))
        self.ask("/api/games/lie/on", {"on": True})
        self.assertIn(self.app.games.secret(), server.overlay_page(self.app, ident, False))
        self.assertNotIn(self.app.games.secret(), server.overlay_page(self.app, ident, True, guest=True))
        self.assertIn(b"missing its key", self.ask("/games/lie/?q=step&key=guess")[1])
        key = self.app.games.secret()
        self.assertEqual(self.ask(f"/games/lie/?q=step&key={key}&id=m1")[1], b"#1 was Ann.")
        said = []
        self.app.games.say = said.append
        self.say("!lie", ident="m1")
        self.assertEqual(said, ["#1 was Ann."], "the same message ran twice")
        self.say("!lie", who="3", ident="m2")
        self.assertEqual(len(said), 1, "a viewer ran it")
        self.assertEqual(self.ask("/games/lie/state")[1]["answers"], ["I fly", "I swim", "I run"])
        for parts in (["api", "games"], ["api", "games", "order"], ["games", "lie"]):
            self.assertFalse(modaccess.allows(modaccess.GET, parts))

    def test_the_overlays_own_lengths_time_the_winners_message(self):
        ident = self.add("giveaway-wheel")
        self.ask(f"/api/overlays/{ident}", {"settings": {"spinDuration": 3000, "winnerDisplayDuration": 2000}})
        self.assertEqual(self.ask("/games/wheel/state")[1]["timings"], {"spin": 3000, "card": 2000})
        self.ask("/api/games/wheel", {"who": "anyone"})
        self.assertEqual(self.ask("/games/wheel/state")[1]["timings"]["spin"], 3000)

    def test_chat_out_of_reach_asks_people_to_enter_again(self):
        self.sign_in()
        self.ask("/api/games/wheel/on", {"on": True})
        said, now, up = [], [START], [True]
        found = self.app.games
        found.say, found.connected = said.append, lambda: up[0]
        found.wheel.data["open"] = True
        found.wheel.now = found.clock = lambda: now[0]
        found.wheel.timers.clock = found.wheel.now
        found.tick()
        up[0] = False
        found.tick()
        now[0] += 6000
        up[0] = True
        found.tick()
        found.wheel.timers.run()
        self.assertTrue(any("lost touch with chat" in s for s in said), said)

    def test_a_running_order_is_checked_and_kept(self):
        rows = [{"number": 2, "username": "B", "letter": "b", "a": "one", "b": "two", "c": "three"}, {"number": 1, "username": "A", "lie": "x"}, {"number": 3}]
        kept = self.ask("/api/games/order", {"rows": rows})[1]["rows"]
        self.assertEqual([(r["number"], r["lie"]) for r in kept], [(1, "x"), (2, "two")])
        for bad in ([{"number": 1, "username": "A"}], [{"number": 1, "username": "A", "lie": "x"}] * 2, "no"):
            self.assertEqual(self.ask("/api/games/order", {"rows": bad})[0], 400)


class Importing(AppCase):
    CSV = "\ufeffTimestamp,Twitch Username,truth 1,Truth 2 ,LIE\r\n" + "".join(
        f'x,@viewer{n},"I fly, often {n}",I swim {n},I lie {n}\r\n' for n in range(1, 41)) + ",,,,\r\n"

    def test_people_keep_their_order_and_the_lies_are_dealt_evenly_without_runs(self):
        import random
        for seed in range(300):
            count = 1 + seed % 60
            places = "".join(games.lie_places(count, random.Random(seed)))
            tallies = [places.count(c) for c in "ABC"]
            self.assertLessEqual(max(tallies) - min(tallies), 1, places)
            for run in ("AAA", "BBB", "CCC", "ABC"):
                self.assertNotIn(run, places)
            for at in range(len(places) - 5):
                block = places[at:at + 3]
                self.assertFalse(len(set(block)) == 3 and places[at + 3:at + 6] == block, places)
        self.assertGreater(len({"".join(games.lie_places(12, random.Random(n))) for n in range(50)}), 45)

    def test_a_file_becomes_the_running_order_without_giving_anything_away(self):
        state = self.app.games.lie.state_file
        state.parent.mkdir(parents=True, exist_ok=True)
        state.write_text('{"current": 7}')
        status, said = self.ask("/api/games/order/import", {"csv": self.CSV})
        self.assertEqual((status, said), (200, {"imported": 40}))
        self.assertEqual(self.app.games.lie.where()["current"], 1, "the game did not start from the top")
        rows = self.app.games.order()
        self.assertEqual([r["username"] for r in rows[:3]], ["viewer1", "viewer2", "viewer3"])
        for r in rows:
            n = r["number"]
            self.assertEqual(r["lie"], f"I lie {n}")
            self.assertEqual(r[r["letter"].lower()], r["lie"])
            self.assertEqual(sorted([r["a"], r["b"], r["c"]]), sorted([f"I fly, often {n}", f"I swim {n}", f"I lie {n}"]))

    def test_semicolons_are_read_and_a_bad_file_changes_nothing(self):
        self.ask("/api/games/order/import", {"csv": "Twitch Username;Truth 1;Truth 2;Lie\nann;a;b;c\n"})
        before = self.app.games.order()
        self.assertEqual(before[0]["username"], "ann")
        for bad, words in (("Name,Truth 1,Truth 2,Lie\na,b,c,d", "Twitch Username"), ("", "column names"),
                           ("Twitch Username,Truth 1,Truth 2,Lie\nbo,a,b,c\nal,a,,c", "Row 3 has nothing under Truth 2"),
                           ("Twitch Username,Truth 1,Truth 2,Lie\n", "nobody"),
                           ("Twitch Username,Truth 1,Truth 2,Lie\nbo,a,b," + "x" * 201, "longer than")):
            status, said = self.ask("/api/games/order/import", {"csv": bad})
            self.assertEqual(status, 400, bad)
            self.assertIn(words, said["error"])
        self.assertEqual(self.app.games.order(), before)

    def test_a_moderator_cannot_import(self):
        import modaccess
        self.assertFalse(modaccess.allows(modaccess.POST, ["api", "games", "order", "import"]))


