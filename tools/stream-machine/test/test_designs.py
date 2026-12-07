"""Overlays designed in the app, the values they show and goals of your own."""
import json
import unittest

from test_app import AppCase

import designs


class Designing(AppCase):
    def test_a_design_is_only_ever_harmless_data(self):
        sent = {"w": 99999, "h": "x", "layers": [{"type": "text", "text": "<script>alert(1)</script>", "color": "red;}body{x", "x": 1e9, "show": "evil", "font": "a\"b", "onclick": "x"},
                                              {"type": "bar", "fill": "#abcdef"}]}
        kept = json.loads(designs.tidy(json.dumps(sent)))
        first = kept["layers"][0]
        self.assertEqual((kept["w"], kept["h"], first["color"], first["x"], first["show"], first["font"], "onclick" in first),
                         (7680, 1080, "#ffffff", 200, "always", "Baloo 2", False))
        self.assertEqual(first["text"], "<script>alert(1)</script>", "kept as words, which is all it is ever shown as")
        for bad in ('{"layers": [{"type": "iframe"}]}', '{"layers": [{"type": "media", "src": "https://example.com/a.png"}]}',
                    '{"layers": [{"type": "media", "src": "/assets/../x.png/.."}]}', "not json", json.dumps({"layers": [{"type": "text"}] * 61})):
            with self.assertRaises(ValueError, msg=bad[:60]):
                designs.tidy(bad)

    def test_it_is_saved_like_any_overlay_and_given_live_values(self):
        ident = self.ask("/api/overlays", {"overlay": "my-overlay"})[1]["id"]
        design = json.dumps({"w": 700, "h": 220, "layers": [{"type": "text", "text": "{latest.follower}"}]})
        self.assertEqual(self.ask(f"/api/overlays/{ident}", {"settings": {"design": design}})[0], 200)
        self.assertEqual(self.ask(f"/api/overlays/{ident}", {"settings": {"design": "{}"}})[0], 400)
        told = []
        self.app.hub.tell = lambda m, instance=None, but=None: told.append((instance, m.get("listener"), m.get("event")))
        self.app.hub.open_counts = lambda: {ident: 1}
        for listener, event in (("follower-latest", {"name": "Di"}), ("cheer-latest", {"name": "Ann", "amount": 500}), ("cheer-latest", {"name": "Bo", "amount": 900}),
                                ("subscriber-latest", {"name": "x", "gifted": True, "bulkGifted": True, "sender": "Gus", "amount": 5}),
                                ("subscriber-latest", {"name": "y", "gifted": True, "isCommunityGift": True, "sender": "Gus", "amount": 1})):
            self.app.hub.publish(listener, dict(event, type="x"))
        self.app.chatbot.set_variable("deaths", "7")
        self.app.tell_values()
        self.app.tell_values()
        sent = [e for i, listener, e in told if listener == "values"]
        self.assertEqual(len(sent), 1, "only when something has changed")
        values, lists = sent[0]["values"], sent[0]["lists"]
        self.assertEqual((values["latest.follower"], values["latest.cheer"], values["top.cheer"], values["top.gift.amount"], values["counter.deaths"], values["stream.bits"]),
                         ("Di", "Bo", "Bo", 5, "7", 1400))
        self.assertEqual([r["name"] for r in lists["topcheers"]], ["Bo", "Ann"])
        self.assertEqual(len(lists["subs"]), 1)

    def test_goals_of_your_own_count_what_you_say_counts(self):
        goals = self.ask("/api/goals", {"goals": [{"name": "New microphone", "target": 200, "unit": "£", "worth": {"bits": 0.01, "tips": 1, "subs": 2.5, "follows": 0}}]})[1]["goals"]
        for listener, event in (("cheer-latest", {"name": "a", "amount": 500}), ("tip-latest", {"name": "b", "amount": 20}),
                                ("subscriber-latest", {"name": "c", "amount": 1}), ("follower-latest", {"name": "d"})):
            self.app.hub.publish(listener, dict(event, type="x"))
        values = self.ask("/api/values")[1]["values"]
        self.assertEqual((values["mygoal.new-microphone"], values["mygoal.new-microphone.target"], values[f"mygoal.{goals[0]['id']}"]), (27.5, 200, 27.5))
        again = self.ask("/api/goals", {"goals": [dict(goals[0], count=0)]})[1]["goals"]
        self.assertEqual((again[0]["id"], again[0]["count"]), (goals[0]["id"], 0))
        self.assertEqual(self.ask("/api/goals", {"goals": [{"name": "", "target": 5}]})[0], 400)


if __name__ == "__main__":
    unittest.main()
