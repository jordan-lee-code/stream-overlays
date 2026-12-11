"""Clips for shoutouts."""
import unittest

from test_app import AppCase

import clips


class Clips(AppCase):
    def setUp(self):
        super().setUp()
        self.asked = []
        self.recent = [{"id": "AwkwardClip-abc123", "duration": 90.0, "title": "long"}, {"id": "GoodClip-def456", "duration": 29.5, "title": "nice"}]

        def helix(path, method="GET", body=None):
            self.asked.append(path)
            if path.startswith("users"):
                return {"data": [{"id": "77", "display_name": "Mossy"}] if "mossy" in path else []}
            return {"data": self.recent if "started_at" in path else [{"id": "OldClip-ghi789", "duration": 10}, {"id": "../bad", "duration": 5}]}
        self.app.account.helix = helix

    def test_a_recent_one_that_is_short_enough_or_else_an_older_one(self):
        found = clips.find(self.app.account, "@Mossy", 60, choose=lambda rows: rows[0])
        self.assertEqual((found["id"], found["name"], found["seconds"]), ("GoodClip-def456", "Mossy", 29.5))
        self.recent = []
        self.assertEqual(clips.find(self.app.account, "mossy", 60, choose=lambda rows: rows[0])["id"], "OldClip-ghi789")
        self.assertIsNone(clips.find(self.app.account, "nobody", 60))
        with self.assertRaises(ValueError):
            clips.find(self.app.account, "a&b=1", 60)

    def test_a_shoutout_plays_it_where_the_overlay_is_open(self):
        self.assertEqual(self.ask("/api/clip", {"login": "mossy"})[0], 400, "nothing to play it on")
        ident = self.ask("/api/overlays", {"overlay": "clip-shoutout"})[1]["id"]
        told = []
        self.app.hub.tell = lambda m, instance=None, but=None: told.append((instance, m["event"]))
        self.app.hub.open_counts = lambda: {ident: 1}
        self.assertEqual(self.ask("/api/clip", {"login": "mossy"})[0], 200)
        self.assertEqual((told[0][0], told[0][1]["id"], told[0][1]["arriving"]), (ident, "GoodClip-def456", False))
        self.app.chatbot.claim = lambda login: None
        shouted = []
        self.app.chatbot.shouted = lambda login, arriving: shouted.append((login, arriving))
        self.app.chatbot.shout("Mossy")
        self.assertEqual(shouted, [("mossy", False)])


if __name__ == "__main__":
    unittest.main()
