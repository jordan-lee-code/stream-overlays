"""The queue for playing with viewers."""
import unittest

from test_app import AppCase


class Queue(AppCase):
    def setUp(self):
        super().setUp()
        self.ask("/api/lobby", {"on": True})
        self.app.chatbot.turn(True)
        self.said = []
        self.app.chatbot.answer = lambda how, text, event: self.said.append(text)
        self.told = []
        self.app.hub.tell = lambda m, instance=None, but=None: self.told.append((instance, m["event"]))
        self.n = 0

    def say(self, who, text, *badges):
        self.n += 1
        del self.said[:]
        self.app.chatbot.chat({"message_id": str(self.n), "chatter_user_id": who.lower(), "chatter_user_name": who, "broadcaster_user_id": "owner",
                               "badges": [{"set_id": b} for b in badges], "message": {"text": text}})
        return self.said[0] if self.said else ""

    def test_joining_taking_the_next_and_leaving(self):
        ident = self.ask("/api/overlays", {"overlay": "viewer-queue"})[1]["id"]
        self.assertIn("closed", self.say("Ann", "!lobby join"))
        self.assertEqual(self.say("Ann", "!lobby open"), "", "a viewer cannot")
        self.assertIn("open", self.say("Mod", "!lobby open", "moderator"))
        self.assertEqual(self.say("Ann", "!lobby join"), "@Ann you are number 1 in the lobby.")
        self.assertIn("already number 1", self.say("Ann", "!lobby join"))
        self.say("Bo", "!lobby join")
        self.say("Cy", "!lobby join")
        self.assertEqual(self.say("Cy", "!lobby"), "@Cy you are number 3 of 3.")
        self.assertEqual(self.say("Mod", "!lobby next 2", "moderator"), "Up now: @Ann, @Bo.")
        self.assertEqual((self.told[-1][0], self.told[-1][1]["playing"], self.told[-1][1]["waiting"]), (ident, ["Ann", "Bo"], ["Cy"]))
        self.assertIn("left", self.say("Cy", "!lobby leave"))
        self.assertEqual(self.say("Mod", "!lobby remove @ann", "moderator"), "Ann has been taken out of the lobby.")
        self.say("Mod", "!lobby clear", "moderator")
        self.assertEqual(self.ask("/api/lobby")[1]["waiting"] + self.ask("/api/lobby")[1]["playing"], [])

    def test_subscribers_can_go_ahead_and_the_page_can_run_it(self):
        self.ask("/api/lobby", {"subsFirst": True, "open": True})
        self.say("Ann", "!lobby join")
        self.say("Sub", "!lobby join", "subscriber")
        self.say("Sib", "!lobby join", "founder")
        self.assertEqual(self.ask("/api/lobby")[1]["waiting"], ["Sub", "Sib", "Ann"])
        self.assertEqual(self.ask("/api/lobby/act", {"verb": "next"})[1]["playing"], ["Sub"])
        self.assertNotIn("sib", str(self.app.lobby.state()["playing"]))
        self.assertEqual(self.ask("/api/lobby/act", {"verb": "explode"})[0], 400)

    def test_the_word_must_be_free_and_nothing_is_heard_when_it_is_off(self):
        self.assertEqual(self.ask("/api/lobby", {"word": "!points"})[0], 400)
        self.assertEqual(self.ask("/api/lobby", {"word": "!play"})[0], 200)
        self.assertIn("lobby", self.say("Ann", "!play"))
        self.assertEqual(self.say("Ann", "!lobby join"), "")
        self.ask("/api/lobby", {"on": False})
        self.assertEqual(self.say("Ann", "!play join"), "")


if __name__ == "__main__":
    unittest.main()
