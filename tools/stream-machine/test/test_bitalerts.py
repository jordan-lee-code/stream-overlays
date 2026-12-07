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
        rules = self.ask("/bitalerts.json")[1]["rules"]
        self.assertEqual([r["videos"] for r in rules], [["/assets/Bit%20alerts/101/party.mp4", "/assets/Bit%20alerts/101/wave.webm"], [], []])
        self.assertIn("Bit%20alerts/101/party.mp4", self.ask(f"/o/{ident}")[1].decode())

    def test_rules_that_make_no_sense_are_refused(self):
        for bad in ([{"amount": 0}], [{"amount": "5"}], [{"amount": 5}, {"amount": 5}], "no", [None]):
            with self.assertRaises(ValueError, msg=str(bad)):
                bitalerts.tidy(bad)

    def test_a_pretend_cheer_goes_only_to_open_bit_alerts_and_counts_nowhere(self):
        ident = self.ask("/api/overlays", {"overlay": "bit-alerts"})[1]["id"]
        told = []
        self.app.hub.tell = lambda m, instance=None, but=None: told.append((instance, m))
        self.assertEqual(self.ask("/api/bitalerts/test", {"amount": 101})[1], {"sent": 0})
        self.app.hub.open_counts = lambda: {ident: 1}
        before = self.app.dataset.snapshot()["goals"]["bits"]["count"]
        self.assertEqual(self.ask("/api/bitalerts/test", {"amount": 101})[1], {"sent": 1})
        self.assertEqual([(i, m["listener"], m["event"]["amount"]) for i, m in told], [(ident, "cheer-latest", 101)])
        self.assertEqual(self.app.dataset.snapshot()["goals"]["bits"]["count"], before)
        self.assertEqual(self.ask("/api/bitalerts/test", {"amount": "101"})[0], 400)
