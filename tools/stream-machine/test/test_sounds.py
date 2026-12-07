"""Sounds on chat commands, chat protection, and chat's modes."""
import modaccess
import moderation
import twitch
from test_app import AppCase


def said(text, badges=(), ident="5", name="Bo", fragments=None):
    message = {"text": text}
    if fragments:
        message["fragments"] = fragments
    return {"message_id": "m-" + text, "chatter_user_id": ident, "chatter_user_name": name, "chatter_user_login": name.lower(),
            "broadcaster_user_id": "1", "badges": [{"set_id": b} for b in badges], "message": message}


class Sounds(AppCase):
    def setUp(self):
        super().setUp()
        self.told, self.answers = [], []
        self.app.hub.tell = lambda message, instance=None, but=None: self.told.append((instance, message))
        self.app.chatbot.answer = lambda how, text, event: self.answers.append(text)
        self.now = [100.0]
        self.app.sounds.clock = self.app.chatbot.clock = lambda: self.now[0]

    def add(self, name="honk", **more):
        return self.ask("/api/sounds/command", dict({"name": name, "sound": "/assets/Sounds/honk-1.mp3", "volume": 50, "cooldown": 0}, **more))

    def test_a_command_plays_its_sound_on_the_stage(self):
        status, page = self.add()
        self.assertEqual((status, [s["name"] for s in page["sounds"]]), (200, ["!honk"]))
        self.app.chatbot.chat(said("!honk"))
        self.assertEqual(self.told, [("stage", {"t": "sound", "sound": "/assets/Sounds/honk-1.mp3", "volume": 50, "max": 120})])
        self.app.chatbot.chat(said("!honk", ident="6"))
        self.assertEqual(len(self.told), 1, "not again within the gap between sounds")
        self.app.chatbot.chat(said("!honk", ("moderator",)))
        self.assertEqual(len(self.told), 2, "except for a moderator")
        self.ask("/api/sounds", {"on": False})
        self.app.chatbot.chat(said("!honk", ("moderator",)))
        self.assertEqual([m["t"] for _, m in self.told][2:], ["quiet"], "switched off, nothing plays")

    def test_the_master_volume_and_the_buttons(self):
        self.add()
        self.ask("/api/sounds", {"volume": 50})
        self.assertEqual(self.ask("/api/control/sound", {"name": "!honk"})[0], 400, "with no stage open it says so")
        self.app.hub.open_counts = lambda: {"stage": 1}
        self.assertEqual(self.ask("/api/control/sound", {"name": "!honk"})[0], 200)
        self.assertEqual(self.told[-1][1]["volume"], 25)
        self.ask("/api/control/quiet", {})
        self.assertEqual(self.told[-1][1], {"t": "quiet"})
        self.assertEqual(self.ask("/api/control")[1]["found"]["sounds"]["names"], ["!honk"])

    def test_adding_to_a_command_there_already_and_taking_it_off(self):
        self.ask("/api/chatbot", {"commands": [{"name": "!hi", "reply": "Hello"}]})
        self.add("!hi")
        row = self.app.chatbot.config()["commands"][0]
        self.assertEqual((row["reply"], row["sound"]), ("Hello", "/assets/Sounds/honk-1.mp3"))
        self.add("!hi", remove=True)
        self.assertNotIn("sound", self.app.chatbot.config()["commands"][0])
        self.add()
        self.add(remove=True)
        self.assertEqual([c["name"] for c in self.app.chatbot.config()["commands"]], ["!hi"])
        for bad in ("/etc/passwd", "http://x/y.mp3", "/media/../x.mp3", "/media/x.png", "javascript:alert(1)"):
            self.assertEqual(self.add(sound=bad)[0], 400, bad)


class Protection(AppCase):
    def setUp(self):
        super().setUp()
        self.mod = self.app.moderation
        self.mod.later = lambda work: work()
        self.asked, self.spoken = [], []
        self.app.account.logins.set("twitch", {"access": "a", "user_id": "1"})
        self.app.account.helix = lambda path, method="GET", body=None: self.asked.append((method, path, body)) or {}
        self.mod.say = self.spoken.append
        self.ask("/api/moderation", {"on": True, "caps": True, "repeats": True, "words": "bad phrase, nope", "strikes": 2})

    def test_what_breaks_a_rule(self):
        config = self.mod.config()
        for text, why in (("see http://spam.example/x", "links"), ("buy at cheap-stuff.shop now", "links"), ("clips.twitch.tv/abc is fine", ""),
                          ("www.twitch.tv/someone", ""), ("nottwitch.tv", "links"), ("e.g. this. And that", ""), ("THIS IS ALL VERY LOUD", "caps"),
                          ("LOL OK", ""), ("aaaaaaaaaaaaaaaaaaaa", "repeats"), ("that is a Bad   Phrase!", "words"), ("snopes", ""), ("nope.", "words")):
            self.assertEqual(moderation.broken(config, text, text), why, text)

    def test_a_message_is_removed_and_nothing_else_answers_it(self):
        self.assertTrue(self.mod.chat(said("go to spam.com")))
        self.assertEqual(self.asked[0][:2], ("DELETE", "moderation/chat?broadcaster_id=1&moderator_id=1&message_id=m-go to spam.com"))
        self.assertEqual(len(self.spoken), 1)
        self.mod.chat(said("spam.com again"))
        self.assertEqual(self.asked[-1][2]["data"]["duration"], 60, "the second one earns a time out")
        self.assertEqual(self.mod.status()["removed"][0]["timedOut"], True)

    def test_who_is_left_alone(self):
        for badges in (("moderator",), ("broadcaster",), ("vip",)):
            self.assertFalse(self.mod.chat(said("spam.com", badges)))
        self.assertTrue(self.mod.chat(said("spam.com", ("subscriber",))))
        self.mod.chat(said("!permit @Bo", ("moderator",), ident="2", name="Mo"))
        self.assertFalse(self.mod.chat(said("spam.com")))
        emote = [{"type": "emote", "text": "LUL LUL LUL LUL LUL LUL"}]
        self.assertFalse(self.mod.chat(said("LUL LUL LUL LUL LUL LUL", fragments=emote)), "emotes are not shouting")
        self.ask("/api/moderation", {"on": False})
        self.assertFalse(self.mod.chat(said("spam.com", ident="9", name="Z")))

    def test_it_says_nothing_when_twitch_refuses(self):
        def refused(*_):
            raise twitch.TwitchError("no", 401, "Missing scope: moderator:manage:chat_messages")
        self.app.account.helix = refused
        self.mod.chat(said("spam.com"))
        self.assertEqual(self.spoken, [])
        self.assertIn("sign in again", self.mod.problem)

    def test_chat_modes(self):
        self.app.account.helix = lambda path, method="GET", body=None: self.asked.append((method, path, body)) or (
            {"data": [{"slow_mode": True}]} if path.startswith("chat/settings") else {"data": [{"is_active": False}]})
        self.assertEqual(self.ask("/api/stream/chat")[1]["modes"]["slow"], True)
        status, answer = self.ask("/api/stream/chat", {"mode": "followers", "on": True})
        self.assertEqual((status, answer["said"]), (200, "Followers only (10 minutes) is on."))
        self.assertIn(("PATCH", "chat/settings?broadcaster_id=1&moderator_id=1", {"follower_mode": True, "follower_mode_duration": 10}), self.asked)
        self.ask("/api/stream/chat", {"mode": "shield", "on": True})
        self.ask("/api/stream/clear", {})
        self.assertIn(("DELETE", "moderation/chat?broadcaster_id=1&moderator_id=1", None), self.asked)
        self.assertEqual(self.ask("/api/stream/chat", {"mode": "nonsense", "on": True})[0], 400)

    def test_pictures_for_the_overlays_and_what_moderators_may_do(self):
        self.assertEqual(self.ask("/card/unified-bar.png")[0], 200)
        self.assertEqual(self.ask("/card/nothing.png")[0], 404)
        for parts in (["api", "sounds"], ["api", "moderation"], ["api", "stream", "chat"], ["card", "counter.png"]):
            self.assertTrue(modaccess.allows(modaccess.GET, parts), parts)
        self.assertTrue(modaccess.allows(modaccess.POST, ["api", "control", "sound"]))
