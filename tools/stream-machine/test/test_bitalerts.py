"""Bit alerts: which video each amount plays, and a pretend cheer that counts nowhere."""
from test_app import AppCase

import bitalerts


class BitAlerts(AppCase):
    def test_each_amount_has_its_own_video_and_the_overlay_is_told(self):
        ident = self.ask("/api/overlays", {"overlay": "bit-alerts"})[1]["id"]
        rev = self.app.instance(ident)["rev"]
        rows = [{"amount": 102, "media": "https://example.com/b.mp4"}, {"amount": 101, "media": "https://example.com/a.webm", "title": "Offer", "volume": 40},
                {"amount": 500, "more": True, "media": "https://example.com/c.gif"}]
        status, found = self.ask("/api/bitalerts", {"alerts": rows})
        self.assertEqual(status, 200, found)
        self.assertEqual([(r["amount"], r["more"], r["volume"]) for r in found["alerts"]], [(101, False, 40), (102, False, 80), (500, True, 80)])
        self.assertNotEqual(self.app.instance(ident)["rev"], rev, "open sources load again")
        page = self.ask(f"/o/{ident}")[1].decode()
        self.assertIn("https://example.com/a.webm", page)
        self.assertIn("/web/shim.js", page, "it hears cheers as an ordinary overlay does")

    def test_rules_that_make_no_sense_are_refused(self):
        for bad in ([{"amount": 0, "media": "https://x/a.mp4"}], [{"amount": 5, "media": ""}], [{"amount": 5, "media": "/etc/passwd"}],
                    [{"amount": 5, "media": "javascript:alert(1)"}], [{"amount": 5, "media": "https://x/a.mp4"}, {"amount": 5, "media": "https://x/b.mp4"}], "no"):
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
