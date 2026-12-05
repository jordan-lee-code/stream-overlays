"""Title, category, polls, predictions and ads, asked of a pretend Twitch."""
import helpers
import twitch
import twitchtools
from test_app import AppCase


class Account:
    def __init__(self):
        self.calls, self.poll, self.prediction, self.error = [], None, None, None

    def saved(self):
        return {"user_id": "42"}

    def helix(self, path, method="GET", body=None):
        self.calls.append((method, path, body))
        if self.error:
            raise self.error
        if path.startswith("channels?") and method == "GET":
            return {"data": [{"title": "Hi", "game_name": "Chess", "game_id": "7"}]}
        if path.startswith("polls?"):
            return {"data": [self.poll] if self.poll else []}
        if path.startswith("predictions?"):
            return {"data": [self.prediction] if self.prediction else []}
        if path.startswith("search/"):
            return {"data": [{"id": "9", "name": "Art"}]}
        return {}


class Tools(helpers.Case):
    def setUp(self):
        self.account, self.now = Account(), [100.0]
        self.tools = twitchtools.StreamTools(self.account, self.data().settings, clock=lambda: self.now[0])

    def last(self):
        return self.account.calls[-1]

    def test_looking_is_remembered_briefly(self):
        self.assertEqual(self.tools.look()["game"], "Chess")
        count = len(self.account.calls)
        self.tools.look()
        self.assertEqual(len(self.account.calls), count)

    def test_title_and_category(self):
        self.tools.change(title="  New   one ")
        self.assertEqual(self.last(), ("PATCH", "channels?broadcaster_id=42", {"title": "New one"}))
        self.tools.change(game="9")
        self.assertEqual([c[2] for c in self.account.calls if c[0] == "PATCH"][-1], {"game_id": "9"})
        self.assertEqual(self.tools.categories("ar"), [{"id": "9", "name": "Art"}])
        for bad in ({"title": " "}, {"game": "x"}, {}):
            with self.assertRaises(ValueError):
                self.tools.change(**bad)

    def test_categories_are_kept_most_used_first(self):
        self.tools.categories("ar")
        self.assertEqual(self.tools.look()["recent"], [{"id": "7", "name": "Chess"}])
        for ident in ("9", "9", "7", "9"):
            self.now[0] += 1
            self.tools.change(game=ident)
        self.assertEqual([c["name"] for c in self.tools.look()["recent"]], ["Art", "Chess"])
        self.account.error = twitch.TwitchError("no", 500, "")
        with self.assertRaises(ValueError):
            self.tools.change(game="5")
        self.assertEqual(len(self.tools.recent()), 2, "one Twitch refused was kept")

    def test_equals_go_latest_first_and_only_so_many_are_kept(self):
        for n in range(1, 31):
            self.now[0] += 1
            self.tools.remember(str(n), f"Game {n}", True)
        found = self.tools.recent()
        self.assertEqual((len(found), found[0]["name"], found[-1]["name"]), (25, "Game 30", "Game 6"))

    def test_a_poll_is_started_seen_and_ended(self):
        self.tools.poll("Cats or dogs?", ["Cats", "", "Dogs"], 60)
        self.assertEqual(self.last()[2]["choices"], [{"title": "Cats"}, {"title": "Dogs"}])
        self.account.poll = {"id": "p", "title": "q", "status": "ACTIVE", "choices": [{"id": "1", "title": "Cats", "votes": 3}]}
        self.tools.end_poll()
        self.assertEqual(self.last()[2]["status"], "TERMINATED")
        for bad in (("q", ["one"], 60), ("q", ["a", "b"], 5), ("", ["a", "b"], 60), ("q", "ab", 60)):
            with self.assertRaises(ValueError):
                self.tools.poll(*bad)

    def test_a_prediction_pays_out_only_a_real_outcome(self):
        self.account.prediction = {"id": "x", "title": "Win?", "status": "LOCKED", "outcomes": [{"id": "y", "title": "Yes", "users": 2}]}
        with self.assertRaises(ValueError):
            self.tools.settle("resolve", "nope")
        self.tools.settle("resolve", "y")
        self.assertEqual((self.last()[2]["status"], self.last()[2]["winning_outcome_id"]), ("RESOLVED", "y"))
        self.account.prediction = None
        with self.assertRaises(ValueError):
            self.tools.settle("cancel")

    def test_ads_and_refusals(self):
        self.tools.ad(60)
        self.assertEqual(self.last()[1:], ("channels/commercial", {"broadcaster_id": "42", "length": 60}))
        with self.assertRaises(ValueError):
            self.tools.ad(45)
        self.account.error = twitch.TwitchError("no", 401, "Missing scope: channel:edit:commercial")
        with self.assertRaisesRegex(ValueError, "sign in again"):
            self.tools.ad(30)


class Moderators(AppCase):
    def test_a_moderator_with_full_access_can_never_run_an_ad(self):
        import modaccess
        self.assertTrue(modaccess.allows(modaccess.POST, ["api", "stream", "poll", "end"]))
        self.assertFalse(modaccess.allows(modaccess.POST, ["api", "stream", "ad"]))
