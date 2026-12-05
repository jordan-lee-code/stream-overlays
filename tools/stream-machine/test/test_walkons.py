"""Walk-ons: who gets one, once a stream, and what it sets off."""
import http.client
import json

import modaccess
import twitch
import walkons
from test_app import AppCase


def chat(ident="7", login="ann", badges=(("subscriber", "2006"),), **more):
    return dict({"message_id": f"m{ident}", "chatter_user_id": ident, "chatter_user_login": login, "chatter_user_name": login.title(),
                 "broadcaster_user_id": "1", "badges": [{"set_id": s, "id": i} for s, i in badges], "message": {"text": "hi"}}, **more)


class Walking(AppCase):
    def setUp(self):
        super().setUp()
        self.walk = self.app.walkons
        self.told, self.said, self.shouted = [], [], []
        self.app.hub.tell = lambda message, instance=None, but=None: self.told.append((instance, message))
        self.walk.say, self.walk.shout = self.said.append, self.shouted.append
        self.app.history.began()

    def save(self, **more):
        sent = {"on": True, "tiers": {
            "2": {"on": True, "words": "Tier {tier}: {user}!", "message": "Welcome {user}",
                  "people": [{"login": "@Bea", "on": True, "sound": "/media/bea-1.mp3", "start": 12.5, "seconds": 6, "shoutout": True},
                             {"login": "cal", "on": False, "words": "never"}]},
            "3": {"on": False, "words": "Three", "people": [{"login": "bea", "on": True, "words": "Bea on three"}]}}}
        sent.update(more)
        status, found = self.ask("/api/walkons", sent)
        self.assertEqual(status, 200, found)
        return found

    def test_the_tier_is_read_from_the_badge(self):
        tier = walkons.WalkOns.badge_tier
        for badges, expected in (([("subscriber", "3")], "1"), ([("subscriber", "2000")], "2"), ([("subscriber", "3036")], "3"),
                                 ([("founder", "0")], "founder"), ([("vip", "1")], None)):
            self.assertEqual(tier([{"set_id": s, "id": i} for s, i in badges]), expected, badges)

    def test_first_message_only_and_only_for_the_tiers_switched_on(self):
        self.save()
        self.walk.chat(chat())
        self.walk.chat(chat())
        self.assertEqual([(i, m["words"]) for i, m in self.told], [("stage", "Tier 2: Ann!")])
        self.assertEqual(self.said, ["Welcome Ann"])
        for other in (chat("8", badges=(("subscriber", "3000"),)), chat("9", badges=(("subscriber", "5"),)), chat("10", badges=()),
                      chat("1"), chat("11", source_broadcaster_user_id="999")):
            self.walk.chat(other)
        self.assertEqual(len(self.told), 1)

    def test_a_personal_one_replaces_the_tiers_and_a_switched_off_one_does_not(self):
        self.save()
        self.walk.chat(chat("20", "bea"))
        self.walk.chat(chat("21", "cal"))
        self.assertEqual([(m["sound"], m["start"], m["seconds"], m["words"]) for _, m in self.told],
                         [("/media/bea-1.mp3", 12.5, 6, ""), ("", 0, 8, "Tier 2: Cal!")])
        for _ in range(100):
            if self.shouted:
                break
            __import__("time").sleep(0.01)
        self.assertEqual(self.shouted, ["bea"])

    def test_somebody_arrives_differently_on_each_tier(self):
        tiers = self.save()["tiers"]
        tiers["3"]["on"] = True
        self.ask("/api/walkons", {"on": True, "tiers": tiers})
        self.walk.chat(chat("50", "bea"))
        self.walk.chat(chat("51", "bea", badges=(("subscriber", "3001"),)))
        self.walk.chat(chat("52", "dee", badges=(("subscriber", "3001"),)))
        self.assertEqual([(m["sound"], m["words"]) for _, m in self.told], [("/media/bea-1.mp3", ""), ("", "Bea on three"), ("", "Three")])
        self.told.clear()
        self.assertEqual(self.ask("/api/walkons/test", {"tier": "3", "login": "bea"})[0], 200)
        self.assertEqual(self.told[0][1]["words"], "Bea on three")
        self.assertEqual(self.ask("/api/walkons/test", {"tier": "3", "login": "cal"})[0], 400)

    def test_not_off_air_not_while_held_and_not_twice_after_a_restart(self):
        self.save()
        self.ask("/api/control/walkons", {"on": False})
        self.walk.chat(chat())
        self.ask("/api/control/walkons", {"on": True})
        self.walk.chat(chat())
        again = walkons.WalkOns(self.app.data.settings, self.app.hub, self.app.account, self.app.history, self.said.append, self.shouted.append, lambda i: True)
        again.chat(chat())
        self.assertEqual(len(self.told), 1)
        self.ask("/api/walkons/again", {})
        self.walk.chat(chat())
        self.assertEqual(len(self.told), 2)
        self.app.history.finished()
        self.walk.chat(chat("30"))
        self.assertEqual(len(self.told), 2)

    def test_a_founders_tier_is_asked_of_twitch(self):
        self.save()
        asked = []
        self.app.account.logins.set("twitch", {"access": "a", "user_id": "1", "login": "me"})

        def helix(path, *_):
            asked.append(path)
            return {"data": [{"tier": "2000"}]}
        self.app.account.helix = helix
        self.walk.chat(chat("40", badges=(("founder", "0"),)), background=False)
        self.assertEqual((len(self.told), len(asked)), (1, 1))

        def refused(path, *_):
            raise twitch.TwitchError("no", 401, "Missing scope: channel:read:subscriptions")
        self.app.account.helix = refused
        self.walk.chat(chat("41", badges=(("founder", "0"),)), background=False)
        self.assertIn("sign in again", self.walk.status()["problem"])

    def test_what_is_saved_is_checked_and_a_test_says_nothing_in_chat(self):
        self.save()
        for bad in ({"tiers": {"2": {"seconds": 600}}}, {"tiers": {"2": {"people": [{"login": "no spaces here"}]}}}, {"tiers": {"3": {"people": [{"login": "a"}, {"login": "A"}]}}},
                    {"tiers": {"2": {"layer": "canvas-gone"}}}, {"tiers": {"2": {"sound": "file:///etc/passwd"}}}, {"tiers": {"3": {"effect": "fire"}}}):
            self.assertEqual(self.ask("/api/walkons", dict({"on": True}, **bad))[0], 400, bad)
        self.save()
        self.assertEqual(self.ask("/api/walkons/test", {"tier": "2"})[0], 200)
        self.assertEqual((len(self.told), self.said), (1, []))
        self.assertEqual(self.ask("/api/walkons/test", {"tier": "2", "login": "nobody"})[0], 400)
        self.assertTrue(modaccess.allows(modaccess.POST, ["api", "walkons", "test"]))


class Media(AppCase):
    def test_a_player_can_ask_for_a_track_from_partway(self):
        self.app.data.media.mkdir(parents=True, exist_ok=True)
        (self.app.data.media / "song.mp3").write_bytes(bytes(range(100)))

        def get(rng):
            connection = http.client.HTTPConnection("127.0.0.1", self.app.port, timeout=5)
            self.addCleanup(connection.close)
            connection.request("GET", "/media/song.mp3", headers={"Range": rng} if rng else {})
            answer = connection.getresponse()
            return answer.status, answer.getheader("Content-Range"), answer.read()
        self.assertEqual(get("")[0], 200)
        self.assertEqual(get("bytes=10-19"), (206, "bytes 10-19/100", bytes(range(10, 20))))
        self.assertEqual(get("bytes=90-")[2], bytes(range(90, 100)))
        self.assertEqual(get("bytes=-5")[2], bytes(range(95, 100)))
        self.assertEqual(get("bytes=500-")[0], 416)
