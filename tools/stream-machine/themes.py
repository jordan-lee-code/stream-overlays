"""Looks that can be put on any overlay: the design files and profiles the overlays' dev pages save. The app only keeps them.
What a design means for an overlay is worked out on the dashboard, by the same script the dev pages use, so that a theme
comes out the same in both places."""
import json
import re

MARK = "stream-overlays-design"
NAME = re.compile(r"^[A-Za-z0-9_-]{1,40}$")      # as a profile is named, which is also its file's name
MOST = 100


def read(name, text):
    """A theme from a design file, or the text of Copy design. Returns (name, theme)."""
    name = re.sub(r"\.json$", "", str(name or "").strip(), flags=re.I)
    name = re.sub(r"[^A-Za-z0-9_-]+", "-", name).strip("-")[:40]
    if not NAME.match(name):
        raise ValueError("Give the theme a name made of letters, numbers, - or _.")
    try:
        data = json.loads(str(text).lstrip("\ufeff"))
    except ValueError:
        raise ValueError("That is not a theme. It should be a profile or design.json file from the overlays, or the text "
                         "from Copy design.") from None
    if not isinstance(data, dict) or MARK not in data or not isinstance(data.get("settings"), dict):
        raise ValueError("That is not a theme. It should be a profile or design.json file from the overlays, or the text "
                         "from Copy design.")
    settings = {str(k)[:60]: v if not isinstance(v, str) else v[:2000] for k, v in list(data["settings"].items())[:100]
                if isinstance(v, (str, int, float, bool))}
    if not settings:
        raise ValueError("That design has nothing in it yet. Save a look to it on a dev page first.")
    return name, {MARK: 1, "from": str(data.get("from") or "")[:60], "settings": settings}


class Themes:
    def __init__(self, settings):
        self.settings = settings

    def all(self):
        return self.settings.get("themes", {})

    def add(self, name, text):
        name, theme = read(name, text)
        every = dict(self.all())
        if name not in every and len(every) >= MOST:
            raise ValueError("That is as many themes as can be kept. Remove one first.")
        every[name] = theme
        self.settings.set("themes", every)
        return name

    def default(self):
        """The theme a newly added overlay is given, or nothing."""
        name = self.settings.get("default_theme", "")
        return name if name in self.all() else ""

    def set_default(self, name):
        name = str(name or "")
        if name and name not in self.all():
            raise KeyError(name)
        self.settings.set("default_theme", name or None)

    def remove(self, name):
        every = dict(self.all())
        if every.pop(name, None) is None:
            raise KeyError(name)
        if self.settings.get("default_theme") == name:
            self.settings.set("default_theme", None)
        self.settings.set("themes", every)
