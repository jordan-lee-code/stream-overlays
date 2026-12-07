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
        self.told, self.said = [], []
        self.app.hub.tell = lambda message, instance=None, but=None: self.told.append((instance, message))
        self.walk.announce = self.said.append
        self.app.history.began()
        # What Twitch says each person is subscribed at, which is what decides.
        self.subs, self.asked, self.refusal = {"7": "2000", "20": "2000", "21": "2000", "50": "2000", "30": "2000"}, [], None
        self.app.account.logins.set("twitch", {"access": "a", "user_id": "1", "login": "me"})
        self.app.account.helix = self.helix
        direct = self.walk.chat
        self.walk.chat = lambda event: direct(event, background=False)

    def helix(self, path, *_):
        self.asked.append(path)
        if self.refusal:
            raise self.refusal
        ident = path.split("user_id=")[1] if "user_id=" in path else ""
        return {"data": [{"tier": self.subs[ident]}] if ident in self.subs else []}

    def save(self, **more):
        sent = {"on": True, "tier2": True, "people": [
            {"login": "@Ann", "on": True, "words": "Tier {tier}: {user}!", "message": "Welcome {user}"},
            {"login": "bea", "on": True, "sound": "/media/bea-1.mp3", "start": 12.5, "seconds": 6, "message": "{user} is here, Tier {tier}"},
            {"login": "cal", "on": False, "words": "never"}]}
        sent.update(more)
        status, found = self.ask("/api/walkons", sent)
        self.assertEqual(status, 200, found)
        return found

    def test_only_somebody_with_a_walk_on_of_their_own_and_only_once(self):
        self.save()
        self.walk.chat(chat())
        self.walk.chat(chat())
        self.assertEqual([(i, m["words"]) for i, m in self.told], [("stage", "Tier 2: Ann!")])
        self.assertEqual(self.said, ["Welcome Ann"])
        for other in (chat("8", "nobody", badges=(("subscriber", "3000"),)), chat("21", "cal"), chat("1", "ann"),
                      chat("11", "bea", source_broadcaster_user_id="999")):
            self.walk.chat(other)
        self.assertEqual(len(self.told), 1)
        self.assertEqual(sum("user_id=" in path for path in self.asked), 1, "nobody else is asked about")

    def test_a_teammate_gets_their_team_shoutout_and_their_walk_on_and_only_one_twitch_shoutout(self):
        self.save()
        self.walk.announce = self.app.chatbot.announce
        asked = self.helix

        def helix(path, method="GET", body=None):
            if path.startswith("teams/channel"):
                return {"data": [{"id": "5", "team_name": "manhands", "team_display_name": "MANHANDS"}]}
            if path.startswith("teams"):
                return {"data": [{"users": [{"user_login": "ann"}]}]}
            if path.startswith("users"):
                return {"data": [{"id": "7", "login": "ann", "display_name": "Ann"}]}
            return asked(path)
        self.app.account.helix = helix
        bot = self.app.chatbot
        bot.save_shoutouts({"team": True, "teamMessages": {"manhands": "{name} of {team}"}})
        bot.turn(True)
        bot.outbox.clear()
        bot.arrived(chat(), background=False)
        self.walk.chat(chat())
        self.assertEqual([i for i, _ in self.told], ["stage"], "the walk-on still plays")
        self.assertEqual(list(bot.outbox), [("announce", "Ann of MANHANDS"), ("shoutout", "7"), ("announce", "Welcome Ann")])

    def test_it_goes_with_them_up_and_down_the_tiers(self):
        self.save(tier2=False)
        self.walk.chat(chat("20", "bea"))
        self.assertEqual(self.told, [], "Tier 3 only")
        self.subs["20"] = "3000"
        self.walk.found.clear()
        self.walk.chat(chat("20", "bea", badges=()))                       # upgraded, whatever the badge says
        self.assertEqual([m["sound"] for _, m in self.told], ["/media/bea-1.mp3"])
        self.assertEqual(self.said, ["Bea is here, Tier 3"])
        self.ask("/api/walkons/again", {})
        self.save()
        self.subs["20"] = "2000"
        self.walk.found.clear()
        self.walk.chat(chat("20", "bea"))
        self.assertEqual(len(self.told), 2, "the same walk-on on Tier 2")

    def test_not_off_air_not_while_held_and_not_twice_after_a_restart(self):
        self.save()
        self.ask("/api/control/walkons", {"on": False})
        self.walk.chat(chat())
        self.ask("/api/control/walkons", {"on": True})
        self.walk.chat(chat())
        again = walkons.WalkOns(self.app.data.settings, self.app.hub, self.app.account, self.app.history, self.said.append, lambda i: True)
        again.chat(chat(), background=False)
        self.assertEqual(len(self.told), 1)
        self.ask("/api/walkons/again", {})
        self.walk.chat(chat())
        self.assertEqual(len(self.told), 2)
        self.app.history.finished()
        self.walk.chat(chat("30", "bea"))
        self.assertEqual(len(self.told), 2)

    def test_tier_1_and_the_unsubscribed_get_nothing(self):
        self.save()
        self.subs.update({"7": "1000"})
        del self.subs["20"]
        self.walk.chat(chat("7"))
        self.walk.chat(chat("20", "bea"))
        self.assertEqual((self.told, self.said), ([], []))

    def test_without_an_answer_nothing_plays_and_it_says_what_to_do(self):
        self.save()
        self.refusal = twitch.TwitchError("no", 401, "Missing scope: channel:read:subscriptions")
        self.walk.chat(chat("7"))
        self.assertEqual(self.told, [])
        self.assertIn("sign in again", self.walk.problem)
        self.walk.looked = -1e9
        self.assertIn("sign in again", self.walk.status()["problem"], "the page should say so before anybody arrives")
        self.refusal = None
        self.walk.chat(chat("7"))                                          # asked again, and now it plays
        self.assertEqual((len(self.told), self.walk.problem), (1, ""))

    def test_what_is_saved_is_checked_and_a_test_says_nothing_in_chat(self):
        self.save()
        for bad in ([{"login": "a", "seconds": 600}], [{"login": "no spaces here"}], [{"login": "a"}, {"login": "A"}],
                    [{"login": "a", "layer": "canvas-gone"}], [{"login": "a", "sound": "file:///etc/passwd"}], [{"login": "a", "effect": "fire"}]):
            self.assertEqual(self.ask("/api/walkons", {"on": True, "people": bad})[0], 400, bad)
        self.assertEqual(self.ask("/api/walkons/test", {"login": "ann"})[0], 200)
        self.assertEqual((len(self.told), self.said), (1, []))
        self.assertEqual(self.ask("/api/walkons/test", {"login": "nobody"})[0], 400)
        self.assertTrue(modaccess.allows(modaccess.POST, ["api", "walkons", "test"]))

    def test_settings_from_when_each_tier_had_its_own_are_carried_over(self):
        self.app.data.settings.set("walkons", {"on": True, "tiers": {
            "2": {"on": True, "words": "generic", "people": [{"login": "bea", "words": "two"}, {"login": "dee", "words": "dee"}]},
            "3": {"on": True, "people": [{"login": "bea", "words": "three"}]}}})
        found = self.walk.config()
        self.assertEqual((found["tier2"], [(p["login"], p["words"]) for p in found["people"]]), (True, [("bea", "three"), ("dee", "dee")]))
        self.walk.turn(False)
        self.assertNotIn("tiers", self.app.data.settings.get("walkons"))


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
