# Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE.
"""The app's own overlays carry a copy of the shared pictures, which the kit's sync does not reach."""
import os
import unittest

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))


def read(*parts):
    with open(os.path.join(REPO, *parts), encoding="utf-8") as handle:
        return handle.read()


class SharedViews(unittest.TestCase):
    def test_the_move_edge_has_the_same_theme_colours_as_the_other_overlays(self):
        kit = read("overlays", "transitions", "widget", "widget.js")
        start = kit.index("  var PRESETS = {")
        table = kit[start:kit.index("\n  };", start) + len("\n  };\n")]
        self.assertIn(table, read("tools", "stream-machine", "native", "move-edge", "widget.js"))

    def test_the_viewer_queue_has_the_same_pictures_as_the_kit(self):
        self.assertIn(read("kit", "shared", "views.js"), read("tools", "stream-machine", "native", "viewer-queue", "widget.js"))


if __name__ == "__main__":
    unittest.main()
