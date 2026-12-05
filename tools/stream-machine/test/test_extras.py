"""Loyalty points, and reading messages aloud."""
from pathlib import Path

import chatbot
import helpers
import points
import speech
from test_app import AppCase
from test_expressions import Account, message


class Chatters(Account):
    def helix(self, path, method="GET", body=None):
        if path.startswith("chat/chatters"):
            return {"data": [{"user_id": "1", "user_name": "Ann", "user_login": "ann"},
                             {"user_id": "2", "user_name": "Nightbot", "user_login": "nightbot"}], "pagination": {}}
        return super().helix(path, method, body)


class Points(helpers.Case):
    def setUp(self):
        data = self.data()
        self.now, self.on_air = [1000.0], [True]
        self.account = Chatters()
        self.points = points.Points(data.points, data.settings, self.account, lambda: self.on_air[0], clock=lambda: self.now[0])
        self.points.save_settings({"on": True, "every": 5, "amount": 10, "chat": 2})
        self.settings = data.settings

    def test_paid_only_while_live_after_each_interval_and_bots_gather_nothing(self):
        self.points.pay()
        self.assertEqual(self.points.of("1"), 0)
        self.points.chat({"chatter_user_id": "1"})
        self.now[0] += 301
        self.points.pay()
        self.assertEqual((self.points.of("1"), self.points.of("2")), (12, 0))
        self.on_air[0] = False
        self.now[0] += 900
        self.points.pay()
        self.assertEqual(self.points.of("1"), 12)

    def test_giving_and_spending_never_goes_below_nothing(self):
        self.points.give("1", "Ann", 50)
        self.points.give("3", "Bo", 5)
        say = lambda word, rest, ident="3", badges=(): self.points.command(word, rest, ident, "Bo", set(badges))
        self.assertIn("5", say("!givepoints", "Ann 500"))
        say("!givepoints", "Ann -20")
        self.assertEqual((self.points.of("1"), self.points.of("3")), (50, 5))
        self.assertEqual(say("!addpoints", "Bo 100"), "")
        say("!addpoints", "@bo -100", badges=["moderator"])
        self.assertEqual(self.points.of("3"), 0)
        self.assertFalse(self.points.spend("3", 1))
        self.assertIn("Ann 50", say("!top", ""))

    def test_a_command_with_a_cost_spends_them(self):
        bot = chatbot.ChatBot(self.account, self.settings, lambda: True)
        bot.points = self.points
        bot.stopped.wait = lambda *_: False
        bot.save({"commands": [{"name": "!shine", "reply": "Shine on", "cost": 30, "cooldown": 0}]})

        def use():
            bot.chat(message("!shine", user="Ann", badges=[]) | {"chatter_user_id": "1"})
            bot.send_waiting()
            return self.account.said()[-1]
        self.assertIn("costs 30", use())
        self.points.give("1", "Ann", 45)
        self.assertEqual(use(), "Shine on")
        self.assertEqual(self.points.of("1"), 15)

    def test_a_gift_of_five_pays_the_giver_once(self):
        gift = {"notice_type": "community_sub_gift", "community_sub_gift": {"total": 5}, "chatter_user_id": "1", "chatter_user_name": "Ann"}
        self.points.subscribed(gift)
        self.points.subscribed({"notice_type": "sub_gift", "sub_gift": {"community_gift_id": "x"}, "chatter_user_id": "1"})
        self.assertEqual(self.points.of("1"), 500)


class Voice(helpers.Case):
    def setUp(self):
        self.ran = []

        def run(line, env=None, **_):
            words = Path(line[line.index("-f") + 1]).read_text()
            self.ran.append((line, words))
            Path(line[line.index("-w") + 1]).write_bytes(b"RIFF")
            return type("Done", (), {"returncode": 0, "stderr": b""})()
        self.speech = speech.Speech(self.data().settings, find=lambda: ("espeak", "/bin/espeak-ng"), run=run)
        self.speech.save({"on": True, "bits": 100, "blocked": "Rude"})

    def cheer(self, **more):
        event = dict({"name": "Ann", "amount": 500, "message": "Cheer500 hello"}, **more)
        self.speech.decorate("cheer-latest", event)
        return event.get("speech")

    def test_only_what_should_be_read_is_offered(self):
        self.assertTrue(self.cheer())
        for quiet in ({"amount": 50}, {"message": "Cheer500"}, {"message": "so RUDE"}):
            self.assertIsNone(self.cheer(**quiet), quiet)
        self.assertEqual(speech.readable("see https://x.example/a and bad.com now"), "see a link and a link now")
        self.speech.save({"on": False})
        self.assertIsNone(self.cheer())

    def test_what_was_typed_never_reaches_the_command_line_and_is_made_once(self):
        token = self.cheer(message='-h $(rm x) "; &').rsplit("/", 1)[1]
        self.assertEqual(self.speech.sound(token), b"RIFF")
        self.speech.sound(token)
        self.assertEqual(len(self.ran), 1)
        line, words = self.ran[0]
        self.assertNotIn("rm x", " ".join(line))
        self.assertIn("rm x", words)
        with self.assertRaises(KeyError):
            self.speech.sound("nope")


class InTheApp(AppCase):
    def test_an_alert_reaches_the_overlays_with_somewhere_to_hear_it(self):
        self.app.speech.find = lambda: ("espeak", "x")
        self.ask("/api/speech", {"on": True, "bits": 1})
        self.app.hub.publish("cheer-latest", {"name": "A", "amount": 5, "message": "hello"})
        self.assertTrue(self.app.hub.recent(1)[0]["event"]["speech"].startswith("/speech/"))
