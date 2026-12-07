"""Thank-yous in chat for support."""
import unittest

from test_app import AppCase

import thanks


class Saying(AppCase):
    def setUp(self):
        super().setUp()
        self.said, self.now = [], [0.0]
        self.app.thanks.say, self.app.thanks.clock = self.said.append, lambda: self.now[0]

    def happen(self, listener, **event):
        self.app.hub.publish(listener, dict({"type": "x"}, **event))

    def test_each_kind_has_its_own_switch_and_words(self):
        self.happen("cheer-latest", name="Ann", amount=500)
        self.assertEqual(self.said, [], "all off until asked for")
        self.assertEqual(self.ask("/api/thanks", {k: {"on": True} for k in thanks.KINDS})[0], 200)
        self.happen("subscriber-latest", name="Bo", amount=1)
        self.happen("subscriber-latest", name="Cy", amount=14)
        self.happen("subscriber-latest", name="Di", amount=5, gifted=True, bulkGifted=True, sender="Di")
        self.happen("subscriber-latest", name="Ed", amount=1, gifted=True, isCommunityGift=True, sender="Di")
        self.happen("subscriber-latest", name="Flo", amount=1, gifted=True, sender="Gus")
        self.now[0] += thanks.WINDOW
        self.happen("cheer-latest", name="Hal", amount=99)
        self.happen("cheer-latest", name="Ivy", amount=1500)
        self.happen("tip-latest", name="Jo", amount=2.5, currency="GBP")
        self.happen("raid-latest", name="Kit", amount=42)
        self.assertEqual(self.said, ["Thank you for subscribing, Bo!", "Thank you for 14 months, Cy!", "Di just gifted 5 subs. Thank you!", "Gus just gifted a sub. Thank you!",
                                     "Thank you for the 1,500 bits, Ivy!", "Thank you for the 2.50 GBP tip, Jo!", "Welcome in, raiders! Thank you Kit for bringing 42 of you."])

    def test_a_rush_is_held_back_but_a_raid_is_always_welcomed(self):
        self.ask("/api/thanks", {"cheer": {"on": True, "least": 1}, "raid": {"on": True}})
        for n in range(thanks.MOST + 4):
            self.happen("cheer-latest", name=f"v{n}", amount=1)
        self.happen("raid-latest", name="Kit", amount=3)
        self.assertEqual(len(self.said), thanks.MOST + 1)

    def test_a_name_or_message_can_never_make_a_command(self):
        self.assertEqual(self.ask("/api/thanks", {"sub": {"on": True, "text": "/ban {user}"}})[0], 400)
        self.ask("/api/thanks", {"sub": {"on": True, "text": "{user}"}})
        self.happen("subscriber-latest", name="/clear", amount=1)
        self.assertEqual(self.said, ["clear"])

    def test_commands_can_be_given_to_somebody_else_and_arrive_switched_off(self):
        config = self.app.chatbot.config()
        self.app.chatbot.save(dict(config, commands=[{"name": "!hug", "reply": "{user} sends a hug"}, {"name": "!horn", "sound": "/assets/Sounds/h.mp3"}]))
        shared = self.ask("/api/chatbot/export")[1]
        self.assertEqual([(c["name"], "sound" in c) for c in shared["commands"]], [("!hug", False)])
        shared["commands"] += [{"name": "!wave", "reply": "o/"}, {"name": "!points", "reply": "mine now"}, {"name": "bad", "reply": "x"}, "nonsense"]
        done = self.ask("/api/chatbot/import", shared)[1]
        self.assertEqual((done["added"], [x["name"] for x in done["left"]]), (["!wave"], ["!hug", "!points", "bad", "a command"]))
        self.assertEqual([c["on"] for c in self.app.chatbot.config()["commands"] if c["name"] == "!wave"], [False])
        self.assertEqual(self.ask("/api/chatbot/import", {"commands": []})[0], 400)


if __name__ == "__main__":
    unittest.main()
