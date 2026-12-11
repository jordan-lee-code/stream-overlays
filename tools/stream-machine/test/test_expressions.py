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


class Variables(helpers.Case):
    def say(self, template, kept, **values):
        return expressions.evaluate(template, lambda name: values.get(name, ""), variables=kept)

    def test_counters_go_up_and_down_and_words_are_kept_and_emptied(self):
        kept = expressions.Variables()
        self.assertEqual(self.say("{add:deaths} {add:deaths} {add:deaths|5} {sub:deaths|2}", kept), "1 2 7 5")
        self.assertEqual(self.say("{set:today|{arg}}now: {var:today}", kept, arg="cosy  games"), "now: cosy games")
        self.assertEqual(self.say("{reset:deaths}{or:{var:deaths}|0}", kept), "0")
        self.assertEqual(self.say("{add:jar|{or:{arg}|1}}", kept, arg="lots"), "1")

    def test_only_the_branch_that_is_taken_changes_anything(self):
        kept = expressions.Variables()
        self.say("{if:{arg}|{add:yes}|{add:no}}", kept)
        self.say("{or:something|{add:never}}", kept)
        self.assertEqual(kept.held, {"no": "1"})

    def test_what_is_kept_is_never_read_as_part_of_a_reply_and_names_are_plain(self):
        kept = expressions.Variables()
        self.say("{set:note|{arg}}", kept, arg="{add:sneaky} {reset:note}")
        self.assertEqual(self.say("{var:note}", kept), "{add:sneaky} {reset:note}")
        self.assertEqual(list(kept.held), ["note"])
        self.say("{add:{arg}}", kept, arg="Not A Name!")
        self.assertEqual(list(kept.held), ["note"])
        for number in range(400):
            kept.set(f"v{number}", "1")
        self.assertEqual(len(kept.held), expressions.MOST_VARIABLES)

    def test_the_sample_commands_share_their_counters_and_trying_one_changes_nothing(self):
        bot = chatbot.ChatBot(Account(), self.data().settings, lambda: True)
        bot.stopped.wait = lambda *_: False

        def use(text, badges=("moderator",)):
            bot.chat(message(text, badges=list(badges)))
            bot.send_waiting()
        for text in ("!died", "!died", "!deathundo", "!deathcount", "!settoday pottery", "!today", "!jar 5", "!jarcount"):
            use(text)
        said = bot.account.said()
        self.assertEqual((said[1], said[2]), ("Ouch. That is death number 2.", "Taken back. Deaths: 1."))
        self.assertIn("has died 1 times", said[3])
        self.assertEqual(said[5], "Today: pottery")
        self.assertEqual((said[6], said[7]), ("5 coins into the jar, which now holds 5.", "The jar holds 5."))
        before = dict(bot.status()["variables"])
        self.assertEqual(bot.preview("{add:deaths}{reset:today}")["said"], "2")
        self.assertEqual(bot.status()["variables"], before)
        bot.set_variable("deaths", "40")
        bot.set_variable("today", "")
        self.assertEqual(bot.status()["variables"].get("deaths"), "40")
        self.assertNotIn("today", bot.status()["variables"])
        with self.assertRaises(ValueError):
            bot.set_variable("no good", "1")

    def test_an_app_already_stocked_is_given_only_what_is_new(self):
        kept = self.data()
        kept.settings.set("chatbot", {"commands": [{"name": "!mine", "reply": "x", "on": True, "access": "everyone", "cooldown": 1}]})
        kept.settings.set("chatbot_stocked", True)              # as the first version of this recorded it
        names = [row["name"] for row in chatbot.ChatBot(Account(), kept.settings, lambda: True).config()["commands"]]
        self.assertIn("!died", names)
        self.assertNotIn("!hug", names, "something removed came back")


class QuoteBook(helpers.Case):
    def test_quotes_are_added_found_and_removed_and_the_rest_move_down(self):
        account = Account()
        bot = chatbot.ChatBot(account, self.data().settings, lambda: True, clock=lambda: 86400.0 * 400)
        bot.stopped.wait = lambda *_: False

        def use(text, badges=("moderator",)):
            bot.used.clear()
            bot.chat(message(text, badges=list(badges)))
            bot.send_waiting()
            return account.said()[-1] if account.said() else ""
        self.assertEqual(use("!quote"), "No quote like that yet.")
        self.assertEqual(use("!addquote I am not lost"), "Saved as quote number 1.")
        use('!addquote "pancakes are a food group"')
        self.assertIn('#2: "pancakes are a food group" (Stardew Valley', use("!quote pancakes"))
        self.assertIn("#1:", use("!quote 1"))
        self.assertEqual(use("!delquote 1"), "Quote removed.")
        self.assertIn('#1: "pancakes', use("!quote 1"))
        self.assertIn("Say which number", use("!delquote 2"))
        self.assertEqual(use("!addquote another"), "Saved as quote number 2.")
        before = len(account.said())
        use("!addquote sneaky", badges=())
        self.assertEqual(len(account.said()), before, "a viewer added a quote")
        use("!addquote {addquote:x} {delquote:2}")
        self.assertEqual([row["text"] for row in bot.status()["quotes"]][-1], "{addquote:x} {delquote:2}")
        bot.preview("{addquote:trial} {delquote:1}")
        self.assertEqual([row["n"] for row in bot.status()["quotes"]], [1, 2, 3])


class AutomaticBackups(helpers.Case):
    def test_one_a_day_the_oldest_dropped_and_only_its_own_names_opened(self):
        import autobackup
        folder = self.folder()
        (folder / "settings.json").write_text("{}")
        now = [__import__("time").time()]
        made = autobackup.AutoBackup(folder, self.data().settings, clock=lambda: now[0])
        made.look()
        made.look()
        self.assertEqual(len(made.kept()), 1)
        for _ in range(20):
            now[0] += 86400
            made.make()
        self.assertEqual(len(made.kept()), autobackup.KEEP)
        for bad in ("../settings.json", "auto-1.zip", "logins.json"):
            with self.assertRaises(KeyError):
                made.path(bad)
        made.turn(False)
        now[0] += 10 * 86400
        self.assertFalse(made.due())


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
        self.assertNotIn("since", self.make(kept).config()["commands"][0])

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
