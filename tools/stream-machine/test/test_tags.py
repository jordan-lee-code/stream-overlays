"""Stream tags that follow the category."""
import random
import unittest

from test_app import AppCase

import tags


class Words(unittest.TestCase):
    def test_what_is_typed_becomes_what_twitch_takes(self):
        self.assertEqual([tags.tidy(t) for t in ("cozy gaming", "#Chill", "non-binary", "LGBTQIA+", "café", "a" * 40, "!!")],
                         ["CozyGaming", "Chill", "NonBinary", "LGBTQIA", "café", "a" * 25, ""])
        self.assertEqual(tags.tidy_list("one, two\nOne,, three", 10), ["one", "two", "three"])
        with self.assertRaises(ValueError):
            tags.tidy_list([str(n) for n in range(11)], 10)


class InTheApp(AppCase):
    def setUp(self):
        super().setUp()
        self.sent = []
        self.app.tags.rand = random.Random(1)
        self.app.stream.me = lambda: "42"
        self.app.stream.ask = lambda path, method="GET", body=None: self.sent.append((method, path, body)) or {}

    def keep(self, **row):
        status, page = self.ask("/api/tags", {"category": dict({"id": "509658", "name": "Just Chatting"}, **row)})
        self.assertEqual(status, 200, page)
        return page

    def tags_sent(self):
        return [body["tags"] for method, _, body in self.sent if method == "PATCH" and "tags" in body]

    def test_a_category_gets_its_own_tags_when_it_is_changed_to_and_only_then(self):
        self.keep(tags="English, cozy gaming")
        self.app.tags.moved_to("509658")
        self.app.tags.moved_to("509658")                 # a new title says the same category again
        self.assertEqual(self.tags_sent(), [["English", "CozyGaming"]])
        self.app.tags.moved_to("1")                       # nothing kept for it, so nothing is touched
        self.app.tags.moved_to("509658")
        self.assertEqual(len(self.tags_sent()), 2)

    def test_ticking_random_tops_it_up_to_ten_without_repeating(self):
        self.ask("/api/tags", {"pool": ["english"] + [f"extra{n}" for n in range(20)]})
        self.keep(tags=["English", "Chill"], random=True)
        self.app.tags.moved_to("509658")
        got = self.tags_sent()[0]
        self.assertEqual((len(got), got[:2], len({t.lower() for t in got})), (10, ["English", "Chill"], 10))
        self.keep(random=False)
        self.assertEqual(self.app.tags.pick("509658"), ["English", "Chill"])

    def test_a_category_with_nothing_to_give_leaves_the_tags_alone(self):
        self.keep(tags=[])
        self.app.tags.moved_to("509658")
        self.assertEqual(self.tags_sent(), [])

    def test_changing_by_itself_can_be_switched_off_and_used_by_hand(self):
        self.keep(tags="English")
        self.ask("/api/tags", {"on": False})
        self.app.tags.moved_to("509658")
        self.assertEqual(self.tags_sent(), [])
        self.assertEqual(self.ask("/api/tags/apply", {"id": "509658"})[0], 200)
        self.assertEqual(self.tags_sent(), [["English"]])

    def test_changing_the_category_here_or_on_twitch_both_count(self):
        self.keep(tags="English")
        self.app.stream.name_of = lambda ident: "Just Chatting"
        self.app.stream.change(game="509658")
        self.assertEqual(self.tags_sent(), [["English"]])
        self.keep(tags="Other")
        self.app.heard("channel.update", {"category_id": "509658"})
        self.assertEqual(len(self.tags_sent()), 1, "the same category, heard back from Twitch")

    def test_a_refusal_is_said_on_the_page_and_tried_again_next_time(self):
        self.keep(tags="English")

        def refuse(*_):
            raise ValueError("Sign in to Twitch first.")
        self.app.stream.ask, usual = refuse, self.app.stream.ask
        self.assertIsNone(self.app.tags.moved_to("509658"))
        self.assertIn("could not be changed", self.ask("/api/tags")[1]["problem"])
        self.app.stream.ask = usual
        self.assertEqual(self.app.tags.moved_to("509658"), ["English"])

    def test_nonsense_is_refused(self):
        for bad in ({"category": {"id": "x"}}, {"category": "no"}, {"pool": 4}):
            self.assertEqual(self.ask("/api/tags", bad)[0], 400, bad)
