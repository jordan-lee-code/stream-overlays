"""The search along the top names headings on the pages. This notices when one of them is renamed or taken away."""
import re
import unittest
import subprocess
import shutil
from pathlib import Path

import helpers

WEB = Path(__file__).resolve().parent.parent / "web"


class Headings(helpers.Case):
    @unittest.skipUnless(shutil.which("node"), "Node is not installed here")
    def test_every_script_of_the_pages_can_be_read(self):
        # One stray bracket in any of them leaves the whole dashboard blank.
        for path in sorted(WEB.glob("*.js")):
            checked = subprocess.run(["node", "--check", str(path)], capture_output=True, text=True, timeout=30)
            self.assertEqual(checked.returncode, 0, f"{path.name}: {checked.stderr[-400:]}")

    def test_everything_the_search_names_is_still_on_a_page(self):
        source = (WEB / "search.js").read_text()
        named = re.findall(r'\["([^"]+)", "[^"]*"\]', source)
        self.assertGreater(len(named), 30)
        pages = "".join(p.read_text() for p in WEB.glob("*.js") if p.name != "search.js")
        self.assertEqual([n for n in named if f'"{n}"' not in pages], [])
