"""Redeems, balances and gifting, and that no two things are given the same command."""
from test_app import AppCase

import redeems


def message(text, ident="7", user="Ann", badges=()):
    return {"message_id": f"m-{text}-{ident}", "chatter_user_id": ident, "chatter_user_login": user.lower(), "chatter_user_name": user,
            "broadcaster_user_id": "1", "badges": [{"set_id": b} for b in badges], "message": {"text": text}}


class Spending(AppCase):
    def setUp(self):
        super().setUp()
        self.said, self.told = [], []
        bot = self.app.chatbot
        bot.say = self.said.append
        bot.answer = lambda how, text, event: self.said.append(text)
        self.app.redeems.say = self.said.append
        self.app.hub.tell = lambda m, instance=None, but=None: self.told.append((instance, m))
        self.app.hub.open_counts = lambda: {"stage": 1}
        self.app.points.save_settings({"on": True})
        bot.turn(True)
        self.app.points.give("7", "Ann", 1000)

    def keep(self, *rows):
        return self.ask("/api/loyalty/redeems", {"redeems": [dict(redeems.usual(r["command"], r.get("cost", 0), on=True, cooldown=0), **r) for r in rows]})

    def hear(self, *args, **more):
        self.app.chatbot.chat(message(*args, **more))

    def test_a_redeem_takes_points_and_happens(self):
        self.keep({"command": "!airhorn", "cost": 200, "words": "AIRHORN {user}", "effect": "confetti", "message": "{user} did it", "counter": "honks", "step": 2})
        self.hear("!airhorn")
        self.assertEqual(self.app.points.of("7"), 800)
        self.assertEqual([(i, m["words"], m["effect"]) for i, m in self.told], [("stage", "AIRHORN Ann", "confetti")])
        self.assertEqual(self.said, ["Ann did it"])
        self.assertEqual(self.app.chatbot.variables().get("honks"), "2")

    def test_nothing_is_taken_when_it_cannot_happen(self):
        self.keep({"command": "!airhorn", "cost": 200, "words": "x"}, {"command": "!skip", "cost": 50, "skip": True},
                  {"command": "!dear", "cost": 5000}, {"command": "!vips", "cost": 1, "who": "vip"}, {"command": "!say", "cost": 1, "aloud": True})
        self.app.hub.open_counts = lambda: {}
        for word in ("!airhorn", "!skip", "!dear", "!vips", "!say"):
            self.hear(word)
        self.assertEqual((self.app.points.of("7"), self.told), (1000, []))
        self.assertIn("No points were taken", self.said[0])
        self.assertIn("song requests are not running", self.said[1])

    def test_a_request_waits_to_be_done_or_refunded_and_a_limit_holds(self):
        self.keep({"command": "!dare", "cost": 100, "ask": True, "perStream": 2})
        for text in ("!dare sing", "!dare dance", "!dare again"):
            self.hear(text)
        waiting = self.app.redeems.requests()
        self.assertEqual([(r["user"], r["said"]) for r in waiting], [("Ann", "sing"), ("Ann", "dance")])
        self.assertIn("all it can be this stream", self.said[-1])
        self.assertEqual(self.app.points.of("7"), 800)
        self.assertEqual(self.ask("/api/loyalty/request", {"id": waiting[0]["id"], "refund": True})[0], 200)
        self.assertEqual(self.ask("/api/loyalty/request", {"id": waiting[1]["id"]})[0], 200)
        self.assertEqual((self.app.points.of("7"), self.app.redeems.requests()), (900, []))
        self.assertEqual(self.ask("/api/loyalty/request", {"id": waiting[1]["id"]})[0], 400)

    def test_balances_can_be_managed_and_points_gifted(self):
        self.app.points.give("8", "Bea", 5)
        found = self.ask("/api/loyalty?search=be")[1]
        self.assertEqual([(p["name"], p["points"]) for p in found.get("found", found)["people"]], [("Bea", 5)])
        self.assertEqual(self.ask("/api/loyalty/give", {"who": "@bea", "amount": 20})[0], 200)
        self.assertEqual(self.app.points.of("8"), 25)
        self.assertEqual(self.ask("/api/loyalty/set", {"id": "8", "amount": 3})[0], 200)
        self.assertEqual(self.app.points.of("8"), 3)
        for bad in ({"who": "bea", "amount": -5}, {"who": "bea", "amount": 0}, {"who": "not a name", "amount": 5}):
            self.assertEqual(self.ask("/api/loyalty/give", bad)[0], 400, bad)
        self.app.account.logins.set("twitch", {"access": "a", "user_id": "1", "login": "me"})
        self.app.points.watching = lambda: [("7", "Ann", "ann"), ("8", "Bea", "bea"), ("1", "Me", "me"), ("9", "Nightbot", "nightbot")]
        self.assertEqual(self.ask("/api/loyalty/give", {"who": "everyone", "amount": 10})[1], {"given": 2})
        self.assertEqual((self.app.points.of("7"), self.app.points.of("8"), self.app.points.of("9")), (1010, 13, 0))
        self.hear("!addpoints everyone 1", badges=("moderator",))
        self.assertEqual(self.app.points.of("8"), 14)
        self.assertEqual(self.ask("/api/loyalty/forget", {"id": "8"})[0], 200)
        self.assertEqual(self.app.points.find("bea"), None)

    def test_a_word_is_never_given_to_two_things(self):
        self.keep({"command": "!airhorn", "cost": 1})
        self.ask("/api/overlays", {"overlay": "live-counter"})
        config = self.app.chatbot.config()
        for word, whose in (("!airhorn", "redeem"), ("!count", "Counter"), ("!points", "loyalty points")):
            with self.assertRaisesRegex(ValueError, whose):
                self.app.chatbot.save(dict(config, commands=config["commands"] + [{"name": word, "reply": "x"}]))
        self.app.chatbot.save(dict(config, commands=config["commands"] + [{"name": "!mine", "reply": "x"}]))
        for word in ("!mine", "!count", "!so"):
            status, answer = self.keep({"command": "!airhorn"}, {"command": word})
            self.assertEqual(status, 400, word)
            self.assertIn("already used", str(answer))
        timer = self.ask("/api/overlays", {"overlay": "start-countdown"})[1]["id"]
        self.assertEqual(self.ask(f"/api/overlays/{timer}", {"settings": {"command": "!mine"}})[0], 400)
        self.assertEqual(self.ask(f"/api/overlays/{timer}", {"settings": {"command": "!soon"}})[0], 200)
        config = self.app.chatbot.config()
        self.app.chatbot.save(dict(config, commands=config["commands"] + [{"name": "!confetti", "reply": "x"}]))    # an unused starter holds nothing
        status, answer = self.keep({"command": "!airhorn"}, {"command": "!confetti"})
        self.assertEqual(status, 400, "and cannot then be switched on")
        second = self.ask("/api/overlays", {"overlay": "live-counter"})[1]["id"]
        self.assertEqual(self.app.field_data(self.app.instance(second))["command"], "!count2")

    def test_what_already_shared_a_word_can_still_be_saved(self):
        config = self.app.chatbot.config()
        self.app.chatbot.settings.set("chatbot", dict(config, commands=config["commands"] + [{"name": "!points", "reply": "mine", "on": True,
                                      "access": "everyone", "how": "say", "cooldown": 0}]))
        self.app.chatbot.save(self.app.chatbot.config())                 # nothing new, so nothing refused
        found = self.ask("/api/commands")[1]
        self.assertIn("!points", found.get("found", found)["shared"])
