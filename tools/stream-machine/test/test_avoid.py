# Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE.
"""Overlays say where their cards are, so the camera can get out of the way."""
import unittest

from test_app import AppCase


class Avoid(AppCase):
    def test_a_card_is_passed_on_with_the_address_of_the_overlay_showing_it(self):
        ident = self.ask("/api/overlays", {"overlay": "bit-alerts"})[1]["id"]
        heard = []
        self.app.moves.dodge = lambda url, rect: heard.append((url, rect))
        self.assertEqual(self.ask("/api/avoid", {"overlay": ident, "rect": [0.5, 0.25, 0.4, 0.5]})[0], 200)
        self.assertEqual(self.ask("/api/avoid", {"overlay": ident, "rect": None})[0], 200)
        self.assertEqual(heard, [(self.app.url(ident), [0.5, 0.25, 0.4, 0.5]), (self.app.url(ident), None)])

    def test_nonsense_and_strangers_are_turned_away(self):
        ident = self.ask("/api/overlays", {"overlay": "bit-alerts"})[1]["id"]
        heard = []
        self.app.moves.dodge = lambda url, rect: heard.append(rect)
        for bad in ([0.1, 0.2], [2, 0, 0, 0], ["a", 0, 0, 0], [True, 0, 0, 0], "x"):
            self.assertEqual(self.ask("/api/avoid", {"overlay": ident, "rect": bad})[0], 400, bad)
        self.assertEqual(self.ask("/api/avoid", {"overlay": "nobody", "rect": [0, 0, 1, 1]})[0], 200)
        self.assertEqual(heard, [], "an overlay that is not one of yours is ignored")


if __name__ == "__main__":
    unittest.main()
