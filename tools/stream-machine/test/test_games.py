"""The games' services: how they are started and what they may ask of the app. Two Truths is also run for real where Node
is installed, since it needs nothing from the internet."""
import io
import shutil
import socket
import time
import unittest

import games
from test_app import AppCase


class Process:
    def __init__(self):
        self.stdout, self.ended = io.BytesIO(b"listening\n"), False

    def poll(self):
        return 0 if self.ended else None

    def terminate(self):
        self.ended = True

    def wait(self, timeout=None):
        return 0


class Hosting(AppCase):
    def setUp(self):
        super().setUp()
        self.ran = []
        self.games = self.app.games
        self.games.find = lambda here: "/bin/node"
        self.games.run = lambda command, **more: self.ran.append((command, more["env"])) or Process()

    def test_the_wheel_gets_the_apps_sign_in_a_token_at_a_time_and_only_with_its_key(self):
        self.assertEqual(self.ask("/api/games/wheel/on", {"on": True})[0], 400, "started without a sign-in")
        self.assertFalse(self.games.config("wheel")["on"])
        self.app.account.logins.set("twitch", {"access": "tok", "refresh": "never", "client_id": "cid", "login": "sam", "user_id": "1", "secret": "hush"})
        self.assertEqual(self.ask("/api/games/wheel", {"who": "anyone", "joinWords": "!in"})[0], 200)
        self.assertEqual(self.ask("/api/games/wheel/on", {"on": True})[0], 200)
        env = self.ran[-1][1]
        self.assertEqual((env["WHEEL_CHANNEL"], env["WHEEL_WHO"], env["WHEEL_JOIN_WORDS"], env["WHEEL_CONFIRM"]), ("sam", "anyone", "!in", "1"))
        self.assertNotIn("never", env.values())
        self.assertNotIn("hush", env.values())
        self.assertEqual(self.ask("/service/token", {}, headers={"X-Service-Key": "guess"})[0], 403)
        self.assertEqual(self.ask("/service/token", {}, headers={"X-Service-Key": env["WHEEL_APP_KEY"]})[1], {"access": "tok", "clientId": "cid"})
        said = []
        self.games.say = said.append
        self.ask("/service/say", {"message": "/ban someone"}, headers={"X-Service-Key": env["WHEEL_APP_KEY"]})
        self.assertEqual(said, ["ban someone"])

    def test_an_overlay_left_as_it_comes_is_pointed_here_and_a_moderator_never_gets_the_key(self):
        import modaccess
        import server
        ident = self.ask("/api/overlays", {"overlay": "spot-the-lie"})[1]["id"]
        self.ask("/api/games/lie/on", {"on": True})
        page = server.overlay_page(self.app, ident, False)
        self.assertIn(self.games.address("lie"), page)
        self.assertIn(self.games.secret(), page)
        self.assertNotIn(self.games.secret(), server.overlay_page(self.app, ident, True, guest=True))
        for parts in (["api", "games"], ["api", "games", "order"]):
            self.assertFalse(modaccess.allows(modaccess.GET, parts))
        self.assertNotIn(self.games.secret(), (self.app.data.folder / "settings.json").read_text())

    def test_a_running_order_is_checked_and_kept(self):
        rows = [{"number": 2, "username": "B", "letter": "b", "a": "one", "b": "two", "c": "three"}, {"number": 1, "username": "A", "lie": "x"}, {"number": 3}]
        kept = self.ask("/api/games/order", {"rows": rows})[1]["rows"]
        self.assertEqual([(r["number"], r["lie"]) for r in kept], [(1, "x"), (2, "two")])
        for bad in ([{"number": 1, "username": "A"}], [{"number": 1, "username": "A", "lie": "x"}] * 2, "no"):
            self.assertEqual(self.ask("/api/games/order", {"rows": bad})[0], 400)

    def test_without_node_it_says_how_to_get_it(self):
        self.games.find = lambda here: None
        status, said = self.ask("/api/games/lie/on", {"on": True})
        self.assertEqual(status, 400)
        self.assertIn("Node.js", said["error"])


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
        state = self.app.games.folder / "lie" / "state.json"
        state.parent.mkdir(parents=True, exist_ok=True)
        state.write_text('{"current": 7}')
        status, said = self.ask("/api/games/order/import", {"csv": self.CSV})
        self.assertEqual((status, said), (200, {"imported": 40}))
        self.assertFalse(state.exists(), "the game did not start from the top")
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


@unittest.skipUnless(shutil.which("node"), "Node is not installed")
class ForReal(AppCase):
    def test_two_truths_walks_its_running_order(self):
        with socket.socket() as spare:
            spare.bind(("127.0.0.1", 0))
            port = spare.getsockname()[1]
        self.app.data.settings.set("ports", {"lie": port})
        self.app.games.save_order([{"number": 1, "username": "Ann", "letter": "A", "a": "I fly", "b": "I swim", "c": "I run"}])
        self.app.games.turn("lie", True)
        self.addCleanup(self.app.games.close)
        for _ in range(100):
            if self.app.games.get("lie", "/health"):
                break
            time.sleep(0.05)
        self.assertEqual(self.app.games.lie_command("step", "m1"), "#1 was Ann.")
        self.assertEqual(self.app.games.lie_command("step", "m1"), "#1 was Ann.", "the same message ran twice")
        self.assertIn("I fly", self.app.games.lie_command("step", "m2"))
        process = self.app.games.processes["lie"]
        process.stdin.close()
        process.wait(5)
        self.assertIsNotNone(process.poll(), "it outlived the app")
