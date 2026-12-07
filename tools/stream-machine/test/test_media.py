"""Bringing files in, whether added in the app or put into the folders by hand."""
import unittest
from pathlib import Path

from test_app import AppCase


class Arriving(AppCase):
    def setUp(self):
        super().setUp()
        self.app.assets.prepare()
        self.root = self.app.assets.root()
        (self.root / "Sounds" / "Old One.mp3").write_bytes(b"old")
        self.new()                                     # the first look takes what is there as it is

    def new(self):
        return self.ask("/api/media/new")[1]["files"]

    def put(self, path, body=b"sound"):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)
        return target

    def arrived(self):
        self.new()
        return self.new()

    def finish(self, found, to="", command=""):
        return self.ask("/api/media/finish", {"url": found["url"], "to": to, "command": command})

    def test_only_what_arrives_afterwards_is_asked_about_and_once_it_has_stopped_growing(self):
        self.assertEqual(self.arrived(), [])
        self.put("Videos/VID 001.MP4", b"part")
        self.assertEqual(self.new(), [], "just seen, so it may still be copying")
        self.put("Videos/VID 001.MP4", b"part and the rest")
        self.assertEqual(self.new(), [], "still growing")
        found = self.new()
        self.assertEqual([(f["section"], f["name"]) for f in found], [("files", "VID 001.MP4")])
        self.assertEqual(self.finish(found[0], "Hot Tub!.mp4")[1]["name"], "hot-tub.mp4")
        self.assertEqual(self.arrived(), [])

    def test_a_new_walk_on_folder_gives_that_person_a_walk_on(self):
        self.put("Walk-ons/MossyFrog/Blow Music.mp3")
        self.put("Walk-ons/MossyFrog/dance.mp4", b"video")
        found = self.arrived()
        self.assertEqual([(f["section"], f["who"]) for f in found], [("walkons", "mossyfrog")] * 2)
        self.assertEqual([p["login"] for p in self.app.walkons.config()["people"]], ["mossyfrog"])
        done = [self.finish(f, to)[1] for f, to in zip(found, ("Blow Music.mp3", "dance.mp4"))]
        person = self.app.walkons.config()["people"][0]
        self.assertEqual((person["sound"], person["picture"]), ("/assets/Walk-ons/mossyfrog/blow-music.mp3", "/assets/Walk-ons/mossyfrog/dance.mp4"))
        self.assertIn("walk-on", done[0]["said"])
        self.put("Walk-ons/mossyfrog/second.mp3", b"other")
        self.assertIn("already has", self.finish(self.arrived()[0])[1]["said"])
        self.assertEqual(self.app.walkons.config()["people"][0]["sound"], person["sound"], "what was chosen stays")

    def test_a_new_amount_folder_adds_the_amount(self):
        (self.root / "Bit alerts" / "250").mkdir(parents=True)
        (self.root / "Bit alerts" / "not a number").mkdir()
        self.new()
        self.assertEqual([r["amount"] for r in self.app.bits.rules()], [250])
        self.ask("/api/bitalerts", {"alerts": []})
        self.new()
        self.assertEqual(self.app.bits.rules(), [], "an amount taken away in the app stays away")

    def test_a_sound_can_be_given_a_command_and_everything_follows_a_rename(self):
        self.put("Sounds/AIR HORN final.mp3")
        found = self.arrived()[0]
        self.ask("/api/media/trim", {"url": found["url"], "start": 1, "end": 3})
        self.assertEqual(self.finish(found, "air-horn.mp3", "!points")[0], 400, "a word that is taken is refused")
        self.assertTrue((self.root / "Sounds" / "AIR HORN final.mp3").is_file(), "and nothing is changed")
        done = self.finish(found, "air-horn.mp3", "AirHorn")[1]
        self.assertEqual((done["url"], done["said"]), ("/assets/Sounds/air-horn.mp3", "!airhorn now plays it."))
        self.assertEqual([c["sound"] for c in self.app.chatbot.config()["commands"] if c["name"] == "!airhorn"], [done["url"]])
        self.assertEqual(self.app.imports.trims(), {done["url"]: [1.0, 3.0]})
        again = self.app.imports.rename(done["url"], "honk")[0]
        self.assertEqual([c["sound"] for c in self.app.chatbot.config()["commands"] if c["name"] == "!airhorn"], [again])
        self.assertEqual(self.app.imports.trims(), {again: [1.0, 3.0]})

    def test_a_file_can_be_renamed_and_deleted_later(self):
        url = self.app.assets.add("horn.mp3", b"x", "sounds")
        video = self.app.assets.add("v.mp4", b"y", "bitalerts:101")
        self.ask("/api/sounds/command", {"name": "!horn", "sound": url})
        self.ask("/api/walkons", {"on": True, "people": [{"login": "bea", "sound": url, "words": "hi"}]})
        self.ask("/api/media/trim", {"url": url, "start": 1, "end": 3})
        renamed = self.ask("/api/media/rename", {"url": url, "to": "Big Horn"})[1]["url"]
        self.assertEqual(renamed, "/assets/Sounds/big-horn.mp3")
        self.assertEqual(self.app.walkons.config()["people"][0]["sound"], renamed)
        self.assertEqual(self.ask("/api/media/delete", {"url": renamed})[0], 200)
        self.assertFalse((self.root / "Sounds" / "big-horn.mp3").exists())
        self.assertEqual((self.app.walkons.config()["people"][0]["sound"], self.app.imports.trims()), ("", {}))
        self.assertNotIn("!horn", [c["name"] for c in self.app.chatbot.config()["commands"]], "a command with nothing left to do goes")
        self.ask("/api/bitalerts", {"alerts": [{"amount": 101}]})
        self.assertEqual(self.ask("/api/media/delete", {"url": video})[0], 200)
        self.assertEqual(self.app.bits.choose(101), None)
        for bad in ("/assets/../settings.json", "/assets/Sounds/nothing.mp3", ""):
            self.assertEqual(self.ask("/api/media/delete", {"url": bad})[0], 400, bad)
        self.assertTrue(Path(self.app.data.folder, "settings.json").is_file())

    def test_nothing_can_be_renamed_out_of_the_folder(self):
        self.put("Sounds/a.mp3")
        found = self.arrived()[0]
        self.assertEqual(self.finish(found, "../../escaped")[1]["url"], "/assets/Sounds/escaped.mp3")
        self.assertEqual(self.finish({"url": "/assets/../settings.json"}, "x")[0], 400)


if __name__ == "__main__":
    unittest.main()
