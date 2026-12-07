"""Bit alerts: which video each amount plays, and a pretend cheer that counts nowhere."""
from test_app import AppCase

import bitalerts


class BitAlerts(AppCase):
    def put(self, name, amount, body=b"video"):
        return self.app.assets.add(name, body, f"bitalerts:{amount}")

    def test_everything_in_an_amounts_folder_can_play(self):
        ident = self.ask("/api/overlays", {"overlay": "bit-alerts"})[1]["id"]
        rev = self.app.instance(ident)["rev"]
        status, found = self.ask("/api/bitalerts", {"alerts": [{"amount": 102}, {"amount": 101, "title": "Offer", "volume": 40}, {"amount": 500, "more": True}]})
        self.assertEqual(status, 200, found)
        self.assertEqual([(r["amount"], r["more"], r["volume"], r["files"]) for r in found["alerts"]], [(101, False, 40, []), (102, False, 80, []), (500, True, 80, [])])
        self.assertTrue((self.app.assets.root() / "Bit alerts" / "102").is_dir(), "ready to drop files into")
        self.assertNotEqual(self.app.instance(ident)["rev"], rev, "open sources load again")
        self.put("wave.webm", 101, b"a wave")
        self.put("party.mp4", 101, b"a party")
        (self.app.assets.root() / "Bit alerts" / "101" / "notes.txt").write_text("not a video")
        page = self.ask(f"/o/{ident}")[1].decode()
        self.assertIn("Bit%20alerts/101/party.mp4", page)
        self.assertIn("/web/level.js", page)
        self.assertIn(b"/web/level.js", self.ask("/stage")[1])
        self.assertEqual(self.ask("/web/level.js")[0], 200)

    def test_an_open_source_loads_again_when_the_overlays_code_changes(self):
        ident = self.ask("/api/overlays", {"overlay": "bit-alerts"})[1]["id"]
        before = self.app.rev_of(self.app.instance(ident))
        self.assertIn(f'"rev": "{before}"', self.ask(f"/o/{ident}")[1].decode(), "the page and the app agree while nothing changes")
        usual = self.app.library.read
        self.app.library.read = lambda name, file: usual(name, file) + ("/* newer */" if file == "widget.css" else "")
        self.app.library.stamps.clear()
        self.assertNotEqual(self.app.rev_of(self.app.instance(ident)), before)

    def test_a_video_can_be_trimmed_without_touching_the_file(self):
        self.put("long.mp4", 101, b"a long one")                      # before the amount is saved, as when it is first dropped on
        self.assertEqual(self.ask("/api/bitalerts/trim", {"amount": 101, "name": "long.mp4", "start": 2.5, "end": 6})[1], {"start": 2.5, "end": 6.0})
        unsaved = self.ask("/api/bitalerts?amount=101")[1]
        self.assertEqual((unsaved["files"], unsaved["trims"]), (["long.mp4"], [{"start": 2.5, "end": 6.0}]))
        found = self.ask("/api/bitalerts", {"alerts": [{"amount": 101}]})[1]["alerts"][0]
        self.assertEqual(found["trims"], [{"start": 2.5, "end": 6.0}])
        chosen = self.app.bits.choose(101)
        self.assertEqual((chosen["start"], chosen["end"]), (2.5, 6.0))
        self.assertEqual((self.app.assets.root() / "Bit alerts" / "101" / "long.mp4").read_bytes(), b"a long one")
        for bad in ({"start": 5, "end": 5.1}, {"start": -1, "end": 0}, {"start": "1", "end": 2}, {"start": 1, "end": 2, "name": "../x.mp4"}):
            self.assertEqual(self.ask("/api/bitalerts/trim", dict({"amount": 101, "name": "long.mp4"}, **bad))[0], 400, bad)
        self.assertEqual(self.ask("/api/bitalerts/trim", {"amount": 101, "name": "long.mp4", "start": 0, "end": 0})[1], {})
        self.assertNotIn("start", self.app.bits.choose(101))

    def test_alerts_can_be_held_released_and_skipped_from_chat_too(self):
        ident = self.ask("/api/overlays", {"overlay": "bit-alerts"})[1]["id"]
        box = self.ask("/api/overlays", {"overlay": "alert-box"})[1]["id"]
        self.ask("/api/bitalerts", {"alerts": [{"amount": 101}]})
        self.put("a.mp4", 101)
        told = []
        self.app.hub.tell = lambda m, instance=None, but=None: told.append((instance, m["listener"], m["event"]))
        self.app.hub.open_counts = lambda: {ident: 1, box: 1}
        def cheer(amount):
            event = {"type": "cheer", "name": "Ann", "amount": amount, "message": "hi"}
            self.app.hub.publish("cheer-latest", event)
            return event
        shown = cheer(101)
        self.assertTrue(self.app.alert_box_is_quiet(box, "cheer-latest", shown), "it has a video of its own")
        self.assertFalse(self.app.alert_box_is_quiet(box, "cheer-latest", cheer(5)), "nothing set for 5")
        self.assertFalse(self.app.alert_box_is_quiet(ident, "cheer-latest", shown))
        self.ask("/api/bitalerts/options", {"quiet": False})
        self.assertFalse(self.app.alert_box_is_quiet(box, "cheer-latest", shown))
        self.ask("/api/bitalerts/options", {"quiet": True})
        self.app.chatbot.turn(True)
        def say(text, badges):
            self.app.chatbot.chat({"message_id": text, "chatter_user_id": "7", "chatter_user_name": "Mod", "broadcaster_user_id": "1",
                                   "badges": [{"set_id": b} for b in badges], "message": {"text": text}})
        say("!bits hold", [])
        self.assertFalse(self.app.bits.held(), "viewers cannot")
        say("!bits hold", ["moderator"])
        held = cheer(101)
        self.assertEqual((self.app.bits.held(), "alert" in held, held["bitHeld"], len(self.app.bits.waiting())), (True, False, True, 1))
        self.assertTrue(self.app.alert_box_is_quiet(box, "cheer-latest", held), "held for a serious moment, so quiet there too")
        del told[:]
        say("!bits skip", ["moderator"])
        self.assertEqual(self.ask("/api/bitalerts/control", {"verb": "release"})[1], {"released": 1, "held": False})
        self.assertEqual([(listener, event.get("verb"), event.get("now")) for _, listener, event in told],
                         [("bit-control", "skip", None), ("bit-control", "release", None), ("cheer-latest", None, False)])
        self.assertEqual(self.ask("/api/bitalerts/control", {"verb": "explode"})[0], 400)

    def test_the_ready_check_warns_about_an_empty_folder(self):
        self.ask("/api/overlays", {"overlay": "bit-alerts"})
        self.ask("/api/bitalerts", {"alerts": [{"amount": 101}, {"amount": 250}]})
        self.put("a.mp4", 101)
        found = self.app.ready_check() if hasattr(self.app, "ready_check") else self.ask("/api/ready", {})[1]
        self.assertIn("250", str(found))

    def test_videos_added_for_bits_are_saved_in_kebab_case(self):
        for given, saved in (("Two Bros Hot Tub.MP4", "two-bros-hot-tub.mp4"), ("MyGreat_video (final).webm", "my-great-video-final.webm"),
                             ("Don't Stop!.mp4", "dont-stop.mp4"), ("Caf\u00e9 Party.mp4", "cafe-party.mp4"), ("???.mp4", "video.mp4")):
            self.assertEqual(self.app.assets.add(given, given.encode(), "bitalerts:101").rsplit("/", 1)[1].replace("%C3%A9", "e"), saved)
        self.assertTrue(self.app.assets.add("two bros hot tub.mp4", b"another", "bitalerts:101").endswith("two-bros-hot-tub-2.mp4"))
        self.assertTrue(self.app.assets.add("Keeps Its Name.mp4", b"x", "videos").endswith("Keeps%20Its%20Name.mp4"), "only bit alerts are renamed")

    def test_a_file_put_in_a_folder_by_hand_is_asked_about_once_it_has_arrived(self):
        self.ask("/api/bitalerts", {"alerts": [{"amount": 101}]})
        home = self.app.assets.root() / "Bit alerts" / "101"
        (home / "VID 001.MP4").write_bytes(b"part")
        new = lambda: self.ask("/api/bitalerts/new")[1]["files"]
        self.assertEqual(new(), [], "just seen, so it may still be copying")
        (home / "VID 001.MP4").write_bytes(b"part and the rest")
        self.assertEqual(new(), [], "still growing")
        found = new()
        self.assertEqual([(f["amount"], f["name"]) for f in found], [(101, "VID 001.MP4")])
        self.ask("/api/bitalerts/trim", {"amount": 101, "name": "VID 001.MP4", "start": 1, "end": 4})
        code, done = self.ask("/api/bitalerts/rename", {"amount": 101, "name": "VID 001.MP4", "to": "Hot Tub!.mp4"})
        self.assertEqual((code, done["name"]), (200, "hot-tub.mp4"))
        self.assertEqual(sorted(p.name for p in home.iterdir()), ["hot-tub.mp4"])
        self.assertEqual(self.app.bits.trim_of(done["url"]), {"start": 1.0, "end": 4.0}, "what was set for it goes with it")
        self.assertEqual((new(), new()), ([], []))
        (home / "other.mp4").write_bytes(b"x")
        new()
        self.assertEqual(self.ask("/api/bitalerts/rename", {"amount": 101, "name": "other.mp4", "to": "../../hot tub"})[1]["name"], "hot-tub-2.mp4", "never over another, and never elsewhere")
        self.assertFalse((self.app.assets.root() / "hot-tub.mp4").exists())
        self.assertEqual(self.ask("/api/bitalerts/rename", {"amount": 101, "name": "gone.mp4", "to": "a"})[0], 400)

    def test_a_cheer_is_given_one_at_random_never_the_same_twice_running(self):
        self.ask("/api/bitalerts", {"alerts": [{"amount": 101, "title": "Offer"}, {"amount": 7}, {"amount": 100, "more": True}]})
        for name in ("a.mp4", "b.mp4", "c.mp4"):
            self.put(name, 101, name.encode())
        self.put("only.mp4", 7)
        self.put("big.mp4", 100)
        def cheer(amount):
            event = {"type": "cheer", "name": "Ann", "amount": amount, "message": "hi"}
            self.app.hub.publish("cheer-latest", event)
            return event.get("alert", {}).get("media", "").rsplit("/", 1)[-1]
        seen = [cheer(101) for _ in range(40)]
        self.assertEqual(set(seen), {"a.mp4", "b.mp4", "c.mp4"})
        self.assertFalse([1 for a, b in zip(seen, seen[1:]) if a == b], "never twice running")
        self.assertEqual([cheer(7), cheer(7)], ["only.mp4", "only.mp4"], "unless there is only one")
        self.assertEqual((cheer(250), cheer(5)), ("big.mp4", ""))
        recent = self.ask("/api/bitalerts")[1]["recent"]
        self.assertEqual((len(recent), recent[0]["amount"], recent[0]["alert"]["media"].rsplit("/", 1)[-1]), (30, 250, "big.mp4"))

    def test_rules_that_make_no_sense_are_refused(self):
        for bad in ([{"amount": 0}], [{"amount": "5"}], [{"amount": 5}, {"amount": 5}], "no", [None]):
            with self.assertRaises(ValueError, msg=str(bad)):
                bitalerts.tidy(bad)

    def test_one_can_be_fired_or_played_again_and_neither_counts(self):
        ident = self.ask("/api/overlays", {"overlay": "bit-alerts"})[1]["id"]
        self.ask("/api/bitalerts", {"alerts": [{"amount": 101}]})
        for name in ("a.mp4", "b.mp4"):
            self.put(name, 101, name.encode())
        self.app.hub.publish("cheer-latest", {"type": "cheer", "name": "Ann", "amount": 101, "message": "for you"})
        first = self.app.bits.recent()[0]
        told = []
        self.app.hub.tell = lambda m, instance=None, but=None: told.append((instance, m["event"]))
        self.assertEqual(self.ask("/api/bitalerts/replay", {"id": first["id"]})[1], {"sent": 0}, "nothing is open")
        self.app.hub.open_counts = lambda: {ident: 1}
        before = (self.app.dataset.snapshot()["goals"]["bits"]["count"], len(self.app.bits.recent()))
        for _ in range(3):
            self.assertEqual(self.ask("/api/bitalerts/replay", {"id": first["id"]})[1], {"sent": 1})
        self.assertEqual({(e["name"], e["message"], e["alert"]["media"]) for _, e in told}, {("Ann", "for you", first["alert"]["media"])}, "the very same one")
        self.assertEqual(self.ask("/api/bitalerts/test", {"amount": 101, "name": "Pip", "message": "now"})[1], {"sent": 1})
        self.assertEqual((told[-1][0], told[-1][1]["name"], told[-1][1]["alert"]["media"] != first["alert"]["media"]), (ident, "Pip", True))
        self.assertEqual((self.app.dataset.snapshot()["goals"]["bits"]["count"], len(self.app.bits.recent())), before)
        dock = self.app.dock_bits()
        self.assertEqual((dock["amounts"], [r["name"] for r in dock["recent"]]), ([101], ["Ann"]))
        for bad in ({"amount": "101"}, {"amount": 9}):
            self.assertEqual(self.ask("/api/bitalerts/test", bad)[0], 400, bad)
        self.assertEqual(self.ask("/api/bitalerts/replay", {"id": "gone"})[0], 400)
