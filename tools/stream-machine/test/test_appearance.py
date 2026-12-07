"""The app's own colours."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import appearance


class Colours(unittest.TestCase):
    def test_the_app_as_it_comes_adds_nothing(self):
        self.assertEqual(appearance.css({}), "")
        self.assertEqual(appearance.clean({"primary": "#6A4CB8", "accent": "#8f6fe0"}), {})

    def test_whatever_is_chosen_can_still_be_read(self):
        for primary, accent in [t[1:] for t in appearance.THEMES[1:]] + [("#ffff00", "#000000"), ("#000000", "#101010"), ("#ffffff", "#ffffff")]:
            found = dict(part.strip().split(": ") for part in appearance.css({"primary": primary, "accent": accent})[8:-3].split(";") if part.strip())
            self.assertGreaterEqual(appearance.contrast(found["--on-btn"], found["--btn"]), 3.4, primary)
            self.assertGreaterEqual(appearance.contrast(found["--accent"], found["--card"]), 3.5, accent)
            self.assertGreaterEqual(appearance.contrast(found["--link"], found["--card"]), 6, accent)
            self.assertGreaterEqual(appearance.contrast(found["--text"], found["--bg"]), 7, primary)

    def test_only_colours_are_ever_written_into_the_stylesheet(self):
        for bad in ({"primary": "red; } body { display: none", "accent": "#123456"}, {"primary": "#123456"}, {"primary": "url(x)", "accent": "url(y)"}):
            with self.assertRaises(ValueError):
                appearance.clean(bad)
            self.assertEqual(appearance.css(bad), "")


if __name__ == "__main__":
    unittest.main()
