"""Bit alerts: which video each amount plays, and a pretend cheer that counts nowhere."""
from test_app import AppCase

import bitalerts


class BitAlerts(AppCase):
    def put(self, name, purpose, body=b"video"):
        return self.app.assets.add(name, body, purpose)

    def test_each_amount_keeps_its_video_in_a_folder_of_its_own(self):
        ident = self.ask("/api/overlays", {"overlay": "bit-alerts"})[1]["id"]
        rev = self.app.instance(ident)["rev"]
        elsewhere = self.put("party.mp4", "sounds", b"a party")
        own = self.put("wave.webm", "bitalerts:102", b"a wave")
        self.app.assets.folder("bitalerts:500", "")
        (self.app.assets.root() / "Bit alerts" / "500" / "dropped.gif").write_bytes(b"gif")
        rows = [{"amount": 102, "media": own}, {"amount": 101, "media": elsewhere, "title": "Offer", "volume": 40}, {"amount": 500, "more": True, "media": ""}]
        status, found = self.ask("/api/bitalerts", {"alerts": rows})
        self.assertEqual(status, 200, found)
        self.assertEqual([r["media"] for r in found["alerts"]],
                         ["/assets/Bit%20alerts/101/party.mp4", "/assets/Bit%20alerts/102/wave.webm", "/assets/Bit%20alerts/500/dropped.gif"])
        self.assertTrue((self.app.assets.root() / "Sounds" / "party.mp4").is_file(), "copied, not moved")
        self.assertNotEqual(self.app.instance(ident)["rev"], rev, "open sources load again")
        self.assertIn("Bit%20alerts/101/party.mp4", self.ask(f"/o/{ident}")[1].decode())
        # Renamed in the file manager, the alert follows. Emptied, it shows nothing and says so.
        folder = self.app.assets.root() / "Bit alerts"
        (folder / "101" / "party.mp4").rename(folder / "101" / "renamed.mp4")
        (folder / "102" / "wave.webm").unlink()
        found = self.ask("/api/bitalerts")[1]
        self.assertEqual([(r["amount"], r["media"].rsplit("/", 1)[-1], r["missing"]) for r in found["alerts"]],
                         [(101, "renamed.mp4", False), (102, "wave.webm", True), (500, "dropped.gif", False)])
        page = self.ask(f"/o/{ident}")[1].decode()
        self.assertIn("renamed.mp4", page)
        self.assertNotIn("wave.webm", page)

    def test_rules_that_make_no_sense_are_refused(self):
        for bad in ([{"amount": 0, "media": ""}], [{"amount": 5, "media": "/etc/passwd"}], [{"amount": 5, "media": "javascript:alert(1)"}],
                    [{"amount": 5, "media": "https://x/a.mp4"}], [{"amount": 5, "media": ""}, {"amount": 5, "media": ""}], "no"):
            with self.assertRaises(ValueError, msg=str(bad)):
                bitalerts.tidy(bad)
        status, said = self.ask("/api/bitalerts", {"alerts": [{"amount": 7, "media": ""}]})
        self.assertEqual(status, 400)
        self.assertIn("Bit alerts/7", str(said))
        sound = self.put("beep.mp3", "sounds")
        self.assertEqual(self.ask("/api/bitalerts", {"alerts": [{"amount": 7, "media": sound}]})[0], 400, "a sound alone is nothing to show")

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
