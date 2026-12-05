"""The search along the top names headings on the pages. This notices when one of them is renamed or taken away."""
import re
from pathlib import Path

import helpers

WEB = Path(__file__).resolve().parent.parent / "web"


class Headings(helpers.Case):
    def test_everything_the_search_names_is_still_on_a_page(self):
        source = (WEB / "search.js").read_text()
        named = re.findall(r'\["([^"]+)", "[^"]*"\]', source)
        self.assertGreater(len(named), 30)
        pages = "".join(p.read_text() for p in WEB.glob("*.js") if p.name != "search.js")
        self.assertEqual([n for n in named if f'"{n}"' not in pages], [])
