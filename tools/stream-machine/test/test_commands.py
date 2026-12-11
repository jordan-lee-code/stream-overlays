"""The Commands page: only what would be answered is listed, and the app's table of actions matches the one people read."""
import re
from pathlib import Path

import commands
from test_app import AppCase

DOC = Path(__file__).resolve().parents[3] / "COMMANDS.md"


class Commands(AppCase):
    def groups(self):
        status, found = self.ask("/api/commands")
        self.assertEqual(status, 200)
        found = found.get("found", found)
        return {g["title"]: [c["type"] for c in g["commands"]] for g in found["groups"]}, {i["title"]: i["why"] for i in found["idle"]}

    def test_the_table_matches_the_one_people_read(self):
        text = DOC.read_text(encoding="utf-8")
        for base, actions in commands.ACTIONS.items():
            for action in actions:
                self.assertTrue(f"`{action}`" in text or f" {action}`" in text, f"{base}: {action} is not in COMMANDS.md")
        words = set(re.findall(r"`(![a-z0-9]+) ", text))
        for name in self.app.library.names():
            field = self.app.library.fields(name).get("command")
            if field and str(field.get("value", "")).startswith("!"):
                self.assertIn(self.app.library.base(name), commands.ACTIONS, name)
                self.assertIn(field["value"], words, name)

    def notes(self):
        found = self.ask("/api/commands")[1]
        return {g["title"]: g.get("note", "") for g in found.get("found", found)["groups"]}

    def test_every_overlay_made_is_listed_with_a_note_when_it_would_not_hear(self):
        counter = self.ask("/api/overlays", {"overlay": "live-counter"})[1]["id"]
        self.ask("/api/overlays", {"overlay": "camera"})
        self.ask("/api/overlays", {"overlay": "socials-bar"})
        bar = self.ask("/api/overlays", {"overlay": "live-bar"})[1]["id"]
        self.app.chatbot.turn(False)
        listed, idle = self.groups()
        self.assertIn("!count add [n]", listed["Counter"], "the app counts for it, so it hears with its source closed")
        self.assertIn("!bar add <card> <part>", listed["Unified Bar"])
        self.assertNotIn("!bar set <what> <n>", listed["Unified Bar"])
        self.assertIn("!camera hide", listed["Camera"], "listed as soon as it is made")
        self.assertIn("not open", self.notes()["Camera"])
        self.assertEqual(self.notes()["Counter"], "")
        self.assertNotIn("Socials Bar", listed, "it has no commands")
        self.assertIn("Chat bot", idle)
        self.assertNotIn("Giveaway Wheel", listed)
        self.ask("/api/overlays", {"overlay": "giveaway-wheel"})
        self.assertIn("!giveaway spin [n]", self.groups()[0]["Giveaway Wheel"])
        self.assertIn("switched off", self.notes()["Giveaway Wheel"])
        self.app.games.turn("lie", True)
        self.ask("/api/overlays", {"overlay": "live-spot-the-lie"})
        self.app.chatbot.turn(True)
        listed, idle = self.groups()
        self.assertIn("!lie next", listed["Two Truths and a Lie"])
        self.assertIn("!lie clear scores", listed["Two Truths and a Lie"])
        self.assertTrue(any(title.startswith("Chat bot") for title in listed))
        self.assertTrue(counter and bar)
