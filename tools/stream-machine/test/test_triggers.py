"""Rules for when things happen, and ad breaks."""
import unittest

from test_app import AppCase

import triggers
from twitch import TwitchError

HOOK = "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789"


class Rules(AppCase):
    def setUp(self):
        super().setUp()
        self.now, self.said, self.posted, self.told = [100.0], [], [], []
        t = self.app.triggers
        t.clock = lambda: self.now[0]
        t.send = lambda hook, text, everyone: self.posted.append((text, everyone))
        t.about = lambda: {"title": "Cosy night", "game": "Stardew", "link": "https://twitch.tv/me"}
        t.stream = lambda: "s1"
        direct = t.fire
        t.fire = lambda when, user="", amount=0, background=False: direct(when, user, amount, background=False)
        self.app.actions.say = self.said.append
        self.app.hub.tell = lambda m, instance=None, but=None: self.told.append(m)

    def save(self, *rules, **more):
        status, found = self.ask("/api/triggers", dict(rules=list(rules), **more))
        self.assertEqual(status, 200, found)
        return found

    def test_a_rule_runs_when_its_thing_happens(self):
        found = self.save({"when": "stream-start", "message": "We are live!", "discord": "{title} ({game}) {link}", "everyone": True},
                          {"when": "cheer", "least": 500, "message": "{user} threw {amount} bits", "words": "WOW"},
                          {"when": "follow", "on": False, "message": "never"}, webhook=HOOK)
        self.assertTrue(found["discord"])
        self.assertNotIn("webhooks", str(found), "the address is never given back")
        self.app.heard("stream.online", {})
        self.app.heard("stream.online", {})
        self.assertEqual((self.said, self.posted), (["We are live!"], [("Cosy night (Stardew) https://twitch.tv/me", True)]))
        del self.said[:], self.told[:]
        self.app.hub.publish("cheer-latest", {"type": "cheer", "name": "Ann", "amount": 100})
        self.app.hub.publish("cheer-latest", {"type": "cheer", "name": "Bo", "amount": 1500})
        self.app.hub.publish("follower-latest", {"type": "follower", "name": "Cy"})
        self.assertEqual(self.said, ["Bo threw 1,500 bits"])
        self.assertEqual([m["words"] for m in self.told if m.get("t") == "play"], ["WOW"])

    def test_first_time_chatting_and_first_of_the_stream(self):
        self.save({"when": "first-chat", "message": "Welcome, {user}!"}, {"when": "arrives", "message": "Hi {user}"})

        def say(ident, name):
            self.now[0] += 10
            self.app.triggers.chat({"chatter_user_id": ident, "chatter_user_name": name, "broadcaster_user_id": "owner"})
        say("1", "Ann")
        say("1", "Ann")
        say("owner", "Me")
        self.assertEqual(self.said, ["Welcome, Ann!", "Hi Ann"])
        del self.said[:]
        self.app.triggers.stream = lambda: "s2"
        say("1", "Ann")
        self.assertEqual(self.said, ["Hi Ann"], "known now, and new to this stream")

    def test_only_a_discord_webhook_and_never_a_command(self):
        for bad in ({"webhook": "https://example.com/api/webhooks/1/x"}, {"webhook": HOOK + "/../x"}, {"rules": [{"when": "cheer", "message": "/ban x"}]},
                    {"rules": [{"when": "nonsense"}]}):
            self.assertEqual(self.ask("/api/triggers", bad)[0], 400, bad)
        self.assertEqual(triggers.tidy([{"when": "follow", "message": "hi"}])[0]["everyone"], False)

    def test_ads_are_warned_of_started_ended_and_snoozed(self):
        self.save({"when": "ad-start", "words": "Ad time"}, {"when": "ad-end", "message": "Back!"})
        ads, wall, later, asked = self.app.ads, [1000.0], [], []
        ads.clock, ads.live, ads.me = lambda: wall[0], lambda: True, lambda: "42"
        ads.say, ads.later = self.said.append, lambda seconds, work: later.append((seconds, work))
        answers = {"next_ad_at": 1200, "duration": 90, "snooze_count": 2}

        def helix(path, method="GET", body=None):
            asked.append((method, path))
            return {"data": [dict(answers)]}
        self.app.account.helix = helix
        self.ask("/api/ads", {"warn": True, "start": True, "end": False, "before": 60})
        ads.look()
        self.assertEqual((self.said, ads.status()["nextIn"]), ([], 200))
        wall[0] = 1150
        ads.look()
        ads.look()
        self.assertEqual(len(self.said), 1, "warned once")
        answers.update(next_ad_at=1500, snooze_count=1)
        self.assertEqual(self.ask("/api/ads/snooze", {})[1]["snoozes"], 1)
        self.assertIn(("POST", "channels/ads/schedule/snooze?broadcaster_id=42"), asked)
        self.app.heard("channel.ad_break.begin", {"duration_seconds": 90})
        self.assertEqual((self.said[-1], later[0][0], ads.status()["runningFor"]), ("Ads are running for 90 seconds. Back in a moment!", 90, 90))
        later[0][1]()
        self.assertEqual(self.said[-1], "Back!")

        def refused(path, method="GET", body=None):
            raise TwitchError("no", 401)
        self.app.account.helix = refused
        self.assertEqual(self.ask("/api/ads/snooze", {})[0], 400)
        self.assertIn("sign in again", ads.status()["problem"])


if __name__ == "__main__":
    unittest.main()
