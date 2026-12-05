"""How a command's answer reaches chat: said, mentioning, replying or whispered."""
import chatbot
import helpers
import readymade
import twitch
from test_bot_and_history import Account, message


class Answering(helpers.Case):
    def setUp(self):
        self.account = Account()
        self.bot = chatbot.ChatBot(self.account, self.data().settings, lambda: True)
        self.bot.stopped.wait = lambda *_: False

    def use(self, how, reply="Hello there.", badges=("moderator",), ident="5"):
        self.bot.save({"commands": [{"name": "!x", "reply": reply, "how": how, "cooldown": 0}]})
        self.account.calls = []
        self.bot.chat(message("!x", who=ident, name="Ann", badges=badges, message_id="m1", broadcaster_user_id="1"))
        self.bot.send_waiting()
        return self.account.calls

    def sent(self, *args, **more):
        return [(path.split("?")[0], body) for method, path, body in self.use(*args, **more) if method == "POST"]

    def test_each_way(self):
        self.assertEqual(self.sent("say")[0][1]["message"], "Hello there.")
        self.assertEqual(self.sent("mention")[0][1]["message"], "@Ann Hello there.")
        self.assertEqual(self.sent("mention", "{user}, you rock.")[0][1]["message"], "@Ann, you rock.")
        body = self.sent("reply", "{user}, you rock.")[0][1]
        self.assertEqual((body["message"], body["reply_parent_message_id"]), ("You rock.", "m1"))
        path, body = self.sent("whisper", "{user}: a secret")[0]
        self.assertEqual((path, body), ("whispers", {"message": "A secret"}))

    def test_a_whisper_that_fails_never_reaches_chat_and_a_lost_reply_names_them(self):
        real = self.account.helix

        def helix(path, method="GET", body=None):
            if path.startswith("whispers") or (body or {}).get("reply_parent_message_id"):
                self.account.calls.append(("TRIED", path, body))
                raise twitch.TwitchError("no", 401, "Missing scope: user:manage:whispers")
            return real(path, method, body)
        self.account.helix = helix
        self.assertEqual(self.sent("whisper", "private"), [])
        self.assertIn("verified phone number", self.bot.problem)
        self.assertEqual([b["message"] for _, b in self.sent("reply")], ["@Ann Hello there."])

    def test_the_streamer_is_replied_to_rather_than_whispered(self):
        self.assertEqual(self.sent("whisper", ident="1")[0][0], "chat/messages")

    def test_the_ready_made_ones_suit_their_question_and_changed_ones_are_left(self):
        found = {r["name"]: r["how"] for r in readymade.COMMANDS}
        self.assertEqual((found["!uptime"], found["!followage"], found["!discord"], found["!hug"], found["!died"]),
                         ("reply", "reply", "reply", "say", "say"))
        settings = self.data().settings
        usual = next(r for r in readymade.COMMANDS if r["name"] == "!uptime")["reply"]
        settings.set("chatbot_stocked", readymade.VERSION)
        settings.set("chatbot", {"commands": [{"name": "!uptime", "reply": usual}, {"name": "!game", "reply": "My own words"}]})
        chatbot.ChatBot(self.account, settings, lambda: True)
        self.assertEqual([r["how"] for r in settings.get("chatbot")["commands"]], ["reply", "say"])
