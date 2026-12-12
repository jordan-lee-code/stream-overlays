"""PlusPoints kept in the stream title as PP: x/y."""
import unittest

from test_app import AppCase

import pluspoints


class InTheTitle(unittest.TestCase):
    def test_a_count_is_found_however_it_was_typed(self):
        for title in ("Chill | PP: 12/50", "pp 12/50 chill", "Chill PP:12 / 50"):
            self.assertEqual(pluspoints.find(title), {"current": 12, "goal": 50}, title)
        self.assertIsNone(pluspoints.find("Chill with PP and 12 cats"))

    def test_only_the_count_is_rewritten(self):
        self.assertEqual(pluspoints.write("Chill stream | PP: 12/50 | !discord", 13, 50), "Chill stream | PP: 13/50 | !discord")
        self.assertEqual(pluspoints.write("Chill stream", 0, 20), "Chill stream | PP: 0/20")
        self.assertEqual(pluspoints.write("", 3, 20), "PP: 3/20")

    def test_adding_stops_at_nothing_and_needs_a_goal_first(self):
        self.assertEqual(pluspoints.change("Hi PP: 2/10", add=-5), "Hi PP: 0/10")
        self.assertEqual(pluspoints.change("Hi PP: 9/10", add=5), "Hi PP: 14/10")
        with self.assertRaises(ValueError):
            pluspoints.change("Hi", add=1)

    def test_what_will_not_fit_or_make_sense_is_refused(self):
        with self.assertRaises(ValueError):
            pluspoints.write("a" * 135, 1, 2)
        for current, goal in ((-1, 5), (1, 0), ("1", 5), (True, 5), (1, 10 ** 7)):
            with self.assertRaises(ValueError):
                pluspoints.write("Hi", current, goal)


class InTheApp(AppCase):
    def setUp(self):
        super().setUp()
        self.title, self.sent = "Chill | PP: 4/10", []
        self.app.stream.me = lambda: "42"

        def ask(path, method="GET", body=None):
            self.sent.append((method, body))
            if method == "GET":
                return {"data": [{"title": self.title, "game_name": "Chess", "game_id": "7"}]}
            self.title = body.get("title", self.title)
            return {}
        self.app.stream.ask = ask

    def test_the_count_is_shown_set_and_added_to(self):
        status, found = self.ask("/api/stream")
        self.assertEqual(found["found"]["plus"], {"current": 4, "goal": 10})
        status, _ = self.ask("/api/stream/plus", {"add": 1})
        self.assertEqual((status, self.title), (200, "Chill | PP: 5/10"))
        status, _ = self.ask("/api/stream/plus", {"current": 0, "goal": 25})
        self.assertEqual((status, self.title), (200, "Chill | PP: 0/25"))

    def test_a_wrong_number_changes_nothing(self):
        status, _ = self.ask("/api/stream/plus", {"current": "x", "goal": 5})
        self.assertEqual(status, 400)
        self.assertEqual(self.title, "Chill | PP: 4/10")
