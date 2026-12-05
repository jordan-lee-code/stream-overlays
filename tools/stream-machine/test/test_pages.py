"""The pages are served with a policy that runs only the app's own script files, so nothing in them may make code out of
text, which the browser would refuse. That broke the theme editor once."""
import re
from pathlib import Path

from test_app import AppCase

WEB = Path(__file__).resolve().parent.parent / "web"


class Policy(AppCase):
    def test_no_page_script_turns_text_into_code(self):
        for path in WEB.glob("*.js"):
            self.assertIsNone(re.search(r"\bnew Function\b|\beval\(|set(Timeout|Interval)\(\s*[\"']", path.read_text()), path.name)

    def test_the_style_presets_arrive_as_a_script(self):
        status, code = self.ask("/web/presets.js")
        self.assertEqual(status, 200)
        self.assertTrue(code.startswith(b"window.StreamPresets = {"))
        self.assertIn(b"midnight", code)
