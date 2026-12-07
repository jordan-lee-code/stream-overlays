"""Finds the overlays and reads them. An overlay is used exactly as it is written for StreamElements, so nothing here
changes one. In a downloaded copy of the app they sit in its own overlays folder, and in a copy of the whole project
they are two folders up."""
import hashlib
import json
import os
import re
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
NAME = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
FILES = {"widget.js": "text/javascript", "widget.css": "text/css"}
WEB = Path(__file__).resolve().parent / "web"
# The app's own live overlays, which are drawn from its dataset and are not StreamElements widgets. Each borrows the page,
# the stylesheet and the settings of the overlay it grew from, and brings its own script.
LISTED_FOR = 3                    # seconds the list of overlays is taken as unchanged
NATIVE = HERE / "native"


def find_folder(here=HERE):
    asked = os.environ.get("STREAM_MACHINE_OVERLAYS")
    candidates = [Path(asked)] if asked else [here / "overlays", here.parent.parent / "overlays"]
    for folder in candidates:
        if folder.is_dir() and any(folder.glob("*/widget/fields.json")):
            return folder
    return None


def plain(description):
    """An overlay's description without the words that say it is for StreamElements."""
    text = re.sub(r"^A StreamElements custom widget(:\s*|\s+(that|which)\s+|\s+)", "", description)
    return text[:1].upper() + text[1:]


IN_APP = {"giveaway-wheel": "A giveaway wheel run by Stream Machine: it collects entries from chat, checks who may enter and draws a winner.",
          "spot-the-lie": "Two Truths and a Lie, run by Stream Machine: chat votes, and the app reveals the lie from your running order."}


class Library:
    def __init__(self, folder):
        self.stamps = {}                  # overlay -> what its code was when first asked
        self.folder = Path(folder) if folder else None
        self.own, self.listed, self.texts = None, None, {}

    def design_code(self):
        """The script the overlays' dev pages use for designs. A downloaded copy has it beside the overlays."""
        for path in (self.folder / "design-panel.js", self.folder.parent / "kit" / "shared" / "design-panel.js"):
            if path.is_file():
                return path.read_text(encoding="utf-8")
        raise KeyError("design-panel.js")

    def presets_code(self):
        """The table of style presets, as every overlay carries it, made into a script the dashboard can load."""
        code = self.read("stream-goals", "widget.js")
        start = code.index("var PRESETS = {") + len("var PRESETS = ")
        end = code.index("\n  };", start)
        return "window.StreamPresets = " + code[start:end] + "\n};\n"

    def natives(self):
        """The app's own overlays. They are part of its code, which only changes with a restart, so they are read once:
        this is asked hundreds of times for one change when there are many overlays."""
        if not self.folder:
            return {}
        if self.own is not None:
            return self.own
        found = {}
        for path in sorted(NATIVE.glob("*/overlay.json")):
            meta = json.loads(path.read_text(encoding="utf-8"))
            if meta.get("own"):                      # the app's alone, with all its own files, standing on nothing
                meta["base"] = path.parent.name
            if NAME.match(path.parent.name) and (meta.get("own") or (self.folder / meta["base"] / "widget" / "fields.json").is_file()):
                found[path.parent.name] = meta
        self.own = found
        return found

    def native(self, name):
        """What a live overlay is made of, or None for one of the ordinary kind."""
        return self.natives().get(name) if isinstance(name, str) else None

    def replayed(self, name):
        """What a live version that is played the central record is made of, or None."""
        made = self.native(name)
        return made if made and made.get("replay") else None

    def base(self, name):
        """The overlay a name stands on: itself, unless it is a live version of another."""
        made = self.native(name)
        return made["base"] if made else name

    def look_code(self):
        """The theme code every overlay carries, made into a script the live overlays can share."""
        code = self.read("unified-bar", "widget.js")
        shared = code[code.index("var PRESETS = {"):code.index("// ---- end of the decorations ----")]
        return ('(function () {\n"use strict";\n' + shared + "window.StreamLook = { readCommon: readCommon, applyCommonTheme: applyCommonTheme, "
                "fitLine: fitLine, str: str, txt: txt, num: num, bool: bool, clamp: clamp };\n}());\n")

    def names(self):
        if not self.folder:
            return []
        now = time.monotonic()
        if self.listed and now - self.listed[0] < LISTED_FOR:     # asked hundreds of times for one page of the dashboard
            return self.listed[1]
        found = {p.parent.parent.name for p in self.folder.glob("*/widget/fields.json") if NAME.match(p.parent.parent.name)}
        self.listed = (now, sorted(found | set(self.natives())))
        return self.listed[1]

    def has(self, name):
        return isinstance(name, str) and name in self.names()

    def read(self, name, file):
        if not self.has(name):
            raise KeyError(name)
        made = self.native(name)
        if made:
            if made.get("own"):
                return self.text(NATIVE / name / file)
            if file == "widget.js" and not made.get("replay"):
                return self.text(NATIVE / name / file)
            text = self.read(made["base"], file)              # a replayed one runs the very script it grew from
            if file != "fields.json":
                return text
            fields = {k: v for k, v in json.loads(text).items() if k not in made["without"]}
            if made.get("replay"):
                fields = dict(keepFor={"type": "dropdown", "label": "How long this one counts", "value": made["keep"], "group": "Counting",
                                       "options": {"stream": "This stream, starting afresh with the next", "reset": "Across streams, until you start it again"}}, **fields)
            return json.dumps(fields, ensure_ascii=False)
        return self.text(self.folder / name / "widget" / file)

    def text(self, path):
        """A file's words, read again only when it has changed."""
        found = path.stat()
        mark = (found.st_mtime_ns, found.st_size)
        kept = self.texts.get(path)
        if not kept or kept[0] != mark:
            kept = self.texts[path] = (mark, path.read_text(encoding="utf-8"))
        return kept[1]

    def stamp(self, name):
        """Something that changes when the code an overlay's page runs changes, so that a source left open across an
        update loads again by itself."""
        if name not in self.stamps:
            made = hashlib.sha256()
            if name == "stage":
                files = [WEB / "stage.html", WEB / "stage.js", WEB / "level.js"]
            else:
                files = [WEB / script for script in ("shim.js", "native.js", "replay.js", "level.js")]
                for file in ("widget.html", "widget.css", "widget.js"):
                    made.update(self.read(name, file).encode())
            for path in files:
                made.update(path.read_bytes())
            self.stamps[name] = made.hexdigest()[:10]
        return self.stamps[name]

    def fields(self, name):
        return json.loads(self.read(name, "fields.json"))

    def describe(self, name):
        found = self.described(name)
        # The two games run inside the app, so what their own packages say about hosting a service does not apply here.
        if name in IN_APP:
            found.update(description=IN_APP[name], category="games")
        return found

    def described(self, name):
        made = self.native(name)
        if made:
            return {"name": name, "title": made["title"], "description": made["description"], "category": made["category"], "native": True}
        title, description, category = name.replace("-", " ").title(), "", ""
        try:                                             # a downloaded copy carries these already worked out
            made = json.loads((self.folder / name / "overlay.json").read_text(encoding="utf-8"))
            return {"name": name, "title": str(made["title"]), "description": str(made["description"]),
                    "category": str(made["category"])}
        except (OSError, ValueError, KeyError, TypeError):
            pass
        try:
            package = json.loads((self.folder / name / "package.json").read_text(encoding="utf-8"))
            description = plain(str(package.get("description", "")))
            category = str(package.get("category", ""))
        except (OSError, ValueError):
            pass
        try:
            found = re.search(r"^#\s+(.+?)\s*$", (self.folder / name / "README.md").read_text(encoding="utf-8"), re.M)
            if found:
                title = re.sub(r"\s+Overlay$", "", found.group(1))
        except OSError:
            pass
        return {"name": name, "title": title, "description": description, "category": category}

    def all(self):
        return [self.describe(name) for name in self.names()]

    def defaults(self, name):
        return {key: field.get("value") for key, field in self.fields(name).items()
                if isinstance(field, dict) and field.get("type") != "button" and "value" in field}


def changed_only(fields, values):
    """The settings worth keeping: ones this overlay has, that differ from how it comes. Keeping only these means that an
    overlay which gains a setting, or a better starting value, is picked up by every copy that never changed it."""
    kept = {}
    for key, value in (values or {}).items():
        field = fields.get(key)
        if not isinstance(field, dict) or field.get("type") == "button":
            continue
        value = fit(field, value)
        if value is not None and value != field.get("value"):
            kept[key] = value
    return kept


# What a colour can be written with. Nothing that could close a quote or start a tag.
COLOUR = re.compile(r"[#A-Za-z0-9(),.% /+-]{0,200}")


def fit(field, value):
    """A value in the form its setting expects, or None when it cannot be one."""
    kind = field.get("type")
    if isinstance(value, (dict, list)) or value is None:
        return None
    if kind == "checkbox":
        if isinstance(value, str):
            return {"true": True, "false": False}.get(value.strip().lower())
        return bool(value)
    if kind in ("number", "slider"):
        try:
            number = float(value)
        except (TypeError, ValueError):
            return None
        if number != number or number in (float("inf"), float("-inf")):
            return None
        return int(number) if number.is_integer() else number
    if kind == "dropdown":
        text = str(value).lower() if isinstance(value, bool) else str(value)
        options = field.get("options") or {}
        if text not in options:
            return None
        return field["value"] if str(field.get("value")) == text else value
    if kind == "colorpicker":
        return str(value) if COLOUR.fullmatch(str(value)) else None
    return str(value)[:20000]


MEDIA_FIELDS = ("sound-input", "image-input", "video-input")


def linked(field, value):
    """Whether a sound, picture or video setting points somewhere on the web. Such a link can go away, so the app keeps
    only files on this computer."""
    return bool(field) and field.get("type") in MEDIA_FIELDS and str(value or "").strip().lower().startswith(("http:", "https:", "//"))


def read_import(text, fields):
    """Settings pasted from StreamElements: the widget's Data tab, a whole fields.json, or a design file from the
    overlays' pages. Returns (settings for this overlay, how many were not used)."""
    try:
        data = json.loads(str(text).lstrip("﻿"))
    except ValueError:
        raise ValueError("That is not JSON. Paste the whole of the Data tab, or a fields.json.") from None
    if not isinstance(data, dict):
        raise ValueError("That is not a set of settings.")
    if "stream-overlays-design" in data and isinstance(data.get("settings"), dict):
        data = data["settings"]
    found, skipped = {}, 0
    for key, value in data.items():
        if isinstance(value, dict) and "value" in value:
            value = value["value"]
        field = fields.get(key)
        if isinstance(field, dict) and field.get("type") != "button" and fit(field, value) is not None and not linked(field, value):
            found[key] = fit(field, value)
        elif not (isinstance(field, dict) and field.get("type") == "button"):
            skipped += 1
    if not found:
        raise ValueError("Nothing in that matches a setting of this overlay. Check you copied it from the same overlay.")
    return found, skipped
