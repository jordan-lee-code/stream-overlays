"""The little language replies are written in, and the commands that come ready to use."""
import json
import random
import datetime

import helpers
import chatbot
import expressions
import library
import readymade
from test_bot_and_history import Account, message


def say(template, **values):
    return expressions.evaluate(template, lambda name: values.get(name, ""), random.Random(1), lambda: datetime.date(2026, 12, 5))


class Expressions(helpers.Case):
    def test_blanks_choices_numbers_and_one_thing_or_another(self):
        self.assertEqual(say("hi {user}!", user="Vee"), "hi Vee!")
        self.assertEqual(say("{if:{arg}|you said {arg}|say something}", arg="boo"), "you said boo")
        self.assertEqual(say("{if:{arg}|you said {arg}|say something}"), "say something")
        self.assertEqual(say("{or:{arg}|{target}|nobody}", target="Bea"), "Bea")
        self.assertEqual(say("{until:2026-12-25} sleeps"), "20 sleeps")
        self.assertIn(say("{random:a|{random:b|c}}"), ("a", "b", "c"))
        for _ in range(40):
            self.assertIn(int(expressions.evaluate("{number:3-5}", lambda n: "")), (3, 4, 5))

    def test_what_a_viewer_types_is_never_worked_out(self):
        self.assertEqual(say("echo {arg}", arg="{followage} {random:x|y}", followage="LEAK"), "echo {followage} {random:x|y}")
        self.assertEqual(say("{if:{arg}|{arg}}", arg="{user}", user="x"), "{user}")
        self.assertEqual(say("{arg}", arg="/ban someone"), "ban someone")

    def test_mistakes_stay_as_words_and_are_pointed_out(self):
        self.assertEqual(say("a {nonsense} b {"), "a {nonsense} b {")
        self.assertIn("not closed", expressions.problem("{random:a|b"))
        self.assertIn("not closed", expressions.problem("{if:{arg}|{random:a}"))
        self.assertEqual(expressions.problem("{random:a|{user}} :} {"), "")
        self.assertLessEqual(len(say("{random:" + "x" * 2000 + "}")), 450)
        began = __import__("time").time()
        for muddle in ("{if:" * 500, "{random:" * 200 + "}" * 5, "{or:a|" * 300, "|}" * 500 + "{user}"):
            say(muddle), expressions.problem(muddle)       # however muddled, it comes back at once
        self.assertLess(__import__("time").time() - began, 2)

    def test_every_ready_made_command_is_sound_and_takes_nobody_elses_word(self):
        names = [row["name"] for row in readymade.COMMANDS]
        self.assertEqual(len(names), len(set(names)))
        self.assertGreaterEqual(len(names), 45)
        taken = {"!so"}
        folder = library.find_folder()
        for fields in folder.glob("*/widget/fields.json"):
            for key, field in json.loads(fields.read_text()).items():
                if "ommand" in key and str(field.get("value", "")).startswith("!"):
                    taken.update(word.split()[0] for word in str(field["value"]).split(",") if word.strip())
        import songs
        taken.update(songs.load_bot().PERMISSIONS)
        self.assertFalse(set(names) & taken)
        for row in readymade.COMMANDS:
            self.assertEqual(expressions.problem(row["reply"]), "", row["name"])
            unfilled = any(mark in row["reply"] for mark in readymade.UNFILLED)
            self.assertFalse(row["on"] and unfilled, row["name"])
            self.assertEqual(unfilled, row["group"] == readymade.YOURS, row["name"])
            self.assertTrue(say(row["reply"], user="u", channel="c", target="t"), row["name"])
        chatbot.tidy({"commands": [dict(row) for row in readymade.COMMANDS]})


class Stocked(helpers.Case):
    def make(self, kept=None):
        self.kept = kept or self.data()
        self.account, self.now = Account(), [1000000.0]
        bot = chatbot.ChatBot(self.account, self.kept.settings, lambda: True, clock=lambda: self.now[0])
        bot.stopped.wait = lambda *_: False
        return bot

    def test_it_comes_stocked_once_and_keeps_what_was_yours(self):
        kept = self.data()
        kept.settings.set("chatbot", {"commands": [{"name": "!hug", "reply": "mine", "on": True, "access": "everyone", "cooldown": 1}]})
        bot = self.make(kept)
        found = {row["name"]: row for row in bot.config()["commands"]}
        self.assertEqual((found["!hug"]["reply"], len(found)), ("mine", len(readymade.COMMANDS)))
        bot.save({"commands": [], "timers": []})
        self.assertEqual(self.make(kept).config()["commands"], [], "what was removed came back by itself")
        self.assertEqual(self.make(kept).stock(), len(readymade.COMMANDS))

    def test_a_link_command_cannot_be_switched_on_unfilled(self):
        bot = self.make()
        config = bot.config()
        discord = next(row for row in config["commands"] if row["name"] == "!discord")
        discord["on"] = True
        with self.assertRaisesRegex(ValueError, "square brackets"):
            bot.save(config)
        discord["reply"] = "https://discord.gg/x"
        bot.save(config)

    def test_followage_and_uptime_come_from_twitch_and_counts_go_up_once_a_use(self):
        bot = self.make()

        def helix(path, method="GET", body=None):
            if path.startswith("streams"):
                return {"data": [{"started_at": "1970-01-12T12:00:00Z", "viewer_count": 3}]}
            if path.startswith("channels/followers"):
                return {"data": [{"followed_at": "1970-01-02T13:46:40Z"}]}
            self.account.calls.append((method, path, body))
            return {"data": [{"message_id": "x", "is_sent": True}]}
        self.account.helix = helix
        bot.save({"commands": [{"name": "!a", "reply": "{uptime} | {followage} | {count} {count}"}], "timers": []})
        bot.chat(message("!a"))
        bot.send_waiting()
        self.assertEqual(self.account.said(), ["1 hour and 46 minutes | 10 days | 1 1"])
        self.assertEqual(bot.preview("{count} {user} {arg}", "Zed", "yo"), {"said": "7 Zed yo", "problem": ""})
        self.assertEqual(bot.counts(), {"!a": 1})
        self.assertIn("not closed", bot.preview("{random:a")["problem"])
