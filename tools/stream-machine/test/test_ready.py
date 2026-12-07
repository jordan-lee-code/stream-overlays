# Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE.
"""The ready check lists as wanting a look only what would really let a stream down."""
import unittest
from unittest import mock

import bitalerts
from test_app import AppCase


class Ready(AppCase):
    def lines(self):
        return {one["name"]: one for one in self.app.ready()}

    def test_an_overlay_that_is_not_in_use_is_not_a_problem(self):
        self.ask("/api/overlays", {"overlay": "socials-bar"})
        self.ask("/api/overlays", {"overlay": "local-time"})
        found = self.lines()
        self.assertEqual({found["Socials Bar"]["state"], found["Local Time"]["state"]}, {"off"})
        self.assertNotIn("Overlays", found)

    def test_one_running_twice_still_wants_a_look(self):
        ident = self.ask("/api/overlays", {"overlay": "socials-bar"})[1]["id"]
        self.app.hub.open_counts = lambda: {ident: 2}
        self.assertEqual(self.lines()["Socials Bar"]["state"], "warn")

    def test_bit_alerts_with_amounts_and_no_open_source_want_a_look(self):
        ident = self.ask("/api/overlays", {"overlay": "bit-alerts"})[1]["id"]
        self.app.bits.rules = lambda: [{"amount": 100}]
        with mock.patch.object(bitalerts, "inside", lambda assets, amount: ["a video"]):
            self.assertIn("not open", self.lines()["Bit alerts"]["detail"])
            self.app.hub.open_counts = lambda: {ident: 1}
            self.assertNotIn("not open", self.lines()["Bit alerts"]["detail"])

    def test_ad_breaks_only_matter_once_something_waits_on_them(self):
        self.assertFalse(self.app.uses_ads())
        self.app.ads.save({"start": True})
        self.assertTrue(self.app.uses_ads())


if __name__ == "__main__":
    unittest.main()
