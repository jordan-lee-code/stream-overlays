"""The standing lists the Tier 3 Spotlight and the Unified Bar are given: who is subscribed now, and what is playing."""
import twitch
from test_app import AppCase


class Fed(AppCase):
    def setUp(self):
        super().setUp()
        self.feeds = self.app.feeds
        self.app.account.logins.set("twitch", {"access": "a", "user_id": "1"})
        self.asked = []
        pages = [{"data": [{"user_id": "1", "user_name": "Me", "tier": "3000"}, {"user_id": "2", "user_name": "Zed", "tier": "3000", "is_gift": True},
                           {"user_id": "3", "user_name": "Low", "tier": "1000"}], "pagination": {"cursor": "next"}},
                 {"data": [{"user_id": "4", "user_name": "amy", "tier": "3000"}], "pagination": {}}]

        def helix(path, *_):
            self.asked.append(path)
            return pages["after=next" in path]
        self.app.account.helix = helix

    def stood(self, ident, listener):
        return self.app.hub.standing[ident][listener]["event"]

    def test_only_those_subscribed_at_tier_3_now_and_never_yourself(self):
        spot = self.ask("/api/overlays", {"overlay": "tier3-spotlight"})[1]["id"]
        self.feeds.roster()
        self.assertEqual(self.stood(spot, "tier3-roster")["people"], [{"name": "amy", "gift": False}, {"name": "Zed", "gift": True}])
        self.assertEqual(len(self.asked), 2)

        def refused(*_):
            raise twitch.TwitchError("no", 401, "Missing scope: channel:read:subscriptions")
        self.app.account.helix = refused
        self.feeds.roster()
        self.assertEqual(len(self.stood(spot, "tier3-roster")["people"]), 2, "the last list known is kept")
        self.assertIn("sign in again", self.feeds.problem)
        self.app.account.logins.set("twitch", {})
        self.feeds.roster()
        self.assertIsNone(self.stood(spot, "tier3-roster")["people"])

    def test_a_new_tier_3_sub_brings_the_next_look_forward(self):
        self.feeds.due = self.feeds.clock() + 600
        self.app.hub.publish("subscriber-latest", {"name": "a", "tier": "1000"})
        self.assertGreater(self.feeds.due - self.feeds.clock(), 500)
        self.app.hub.publish("subscriber-latest", {"name": "b", "tier": "3000"})
        self.assertLess(self.feeds.due - self.feeds.clock(), 20)

    def test_an_open_bar_is_told_what_is_playing_beside_everything_else(self):
        bar = self.ask("/api/overlays", {"overlay": "unified-bar"})[1]["id"]
        self.feeds.roster()
        self.app.songs.signed_in_to_spotify = lambda: True
        self.app.songs.now_playing = lambda: {"is_playing": True, "progress_ms": 3000, "item": {"name": "Song", "duration_ms": 9000, "artists": [{"name": "A"}, {"name": "B"}]}}
        self.feeds.music()
        self.assertNotIn("bar-music", self.app.hub.standing[bar], "nothing is asked of Spotify while no bar is open")
        self.app.hub.open_counts = lambda: {bar: 1}
        self.feeds.music()
        self.assertEqual(self.stood(bar, "bar-music"), {"playing": True, "title": "Song", "artist": "A, B", "at": 3.0, "length": 9.0})
        self.assertEqual(set(self.app.hub.standing[bar]), {"bar-music", "tier3-roster", "hype-train"})

    def test_a_unified_column_is_a_bar_already_turned_on_its_side(self):
        offered = [v["name"] for v in self.ask("/api/state")[1]["variants"]]
        self.assertIn("unified-column", offered)
        columns = {v["name"]: v["of"] for v in self.ask("/api/state")[1]["variants"] if v["column"]}
        self.assertEqual(columns, {"unified-column": "unified-bar", "live-column": "live-bar"}, "offered on the bar's own card")
        self.assertEqual(self.ask("/card/unified-column.png")[0], 200)
        column = self.ask("/api/overlays", {"overlay": "unified-column"})[1]["id"]
        found = self.app.instance(column)
        self.assertEqual((found["overlay"], found["name"], found["settings"]), ("unified-bar", "Unified Column", {"direction": "down"}))
        self.assertTrue(next(o for o in self.ask("/api/state")[1]["overlays"] if o["id"] == column)["down"])
        copy = self.ask("/api/overlays", {"copy": column})[1]["id"]
        self.assertEqual(self.app.instance(copy)["settings"], {"direction": "down", "command": "!bar2"})

    def test_an_open_bar_with_a_queue_card_is_told_what_is_waiting(self):
        bar = self.ask("/api/overlays", {"overlay": "unified-bar"})[1]["id"]
        asked = []
        self.app.songs.feed = lambda: asked.append(1) or {"queue": [{"title": "One", "artist": "A", "requested_by": "Pip"}, {"artist": "no title"}]}
        self.app.hub.open_counts = lambda: {bar: 1}
        self.feeds.queue()
        self.assertEqual(asked, [], "a bar with no queue card costs Spotify nothing")
        self.ask(f"/api/overlays/{bar}", {"settings": {"slot4": "music", "slot5": "Song Queue"}})
        self.feeds.queue()
        self.assertEqual(self.stood(bar, "bar-queue"), {"songs": [{"title": "One", "artist": "A", "by": "Pip"}]})
        self.ask(f"/api/overlays/{bar}", {"settings": {}})
        self.app.remember("unifiedbar_v1", {"slots": [["clock", "queue"]]})
        self.assertTrue(self.feeds.wants_queue(bar), "one added from chat counts too")

    def test_the_bar_can_count_from_the_twitch_goal(self):
        bar = self.ask("/api/overlays", {"overlay": "unified-bar"})[1]["id"]
        self.assertEqual(self.ask(f"/api/overlays/{bar}/follow", {"on": True})[0], 200)
        self.assertIn("goal-feed", self.app.hub.standing[bar])
