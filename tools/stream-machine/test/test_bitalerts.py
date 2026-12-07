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
