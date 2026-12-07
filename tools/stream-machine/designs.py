"""The overlays a streamer designs in the app: pieces placed on a canvas, each text, a picture or video, a shape, a bar, a
list, a timer or an emote area, shown all the time or only when something happens.

A design is only ever data. Nothing in one is run, every file it uses is from the files folder, and every number and
colour is held to what it can be, so a design somebody else shares can do no harm."""
import json
import re
import secrets

from assets import URL

TYPES = ("text", "media", "shape", "bar", "list", "timer")
SHOWS = ("always", "follow", "sub", "gift", "cheer", "tip", "raid", "redemption", "command")
ANIMS = ("none", "fade", "pop", "slide-up", "slide-left", "slide-right")
LISTS = ("follows", "subs", "cheers", "tips", "raids", "topcheers", "topgifts", "queue", "playing")
MOST = 60
LONGEST = 120000                 # characters a whole design may be
COLOUR = re.compile(r"^(#[0-9a-fA-F]{3,8}|transparent)$")
FONT = re.compile(r"^[A-Za-z0-9 ]{1,40}$")
MEDIA = re.compile(r"^" + URL + "$")
EMPTY = {"w": 1920, "h": 1080, "layers": []}

# name -> (kind, usual, least, most) for each thing a piece can have
NUMBERS = {"x": (10, -100, 200), "y": (10, -100, 200), "w": (40, 0.5, 200), "h": (15, 0.5, 200), "rot": (0, -360, 360), "opacity": (100, 0, 100),
           "seconds": (6, 1, 120), "least": (0, 0, 1000000), "size": (6, 0.5, 60), "weight": (700, 100, 900), "radius": (0, 0, 100),
           "border": (0, 0, 40), "pad": (0, 0, 20), "target": (100, 0, 1000000000), "count": (5, 1, 30), "minutes": (5, 0, 1440), "volume": (60, 0, 100)}
COLOURS = {"color": "#ffffff", "back": "transparent", "fill": "#bf94ff", "track": "#2b2640", "borderColor": "#bf94ff"}
CHOICES = {"show": SHOWS, "anim": ANIMS, "align": ("left", "center", "right"), "valign": ("top", "middle", "bottom"), "fit": ("contain", "cover", "fill"),
           "shape": ("box", "circle"), "source": LISTS, "mode": ("countdown", "countup", "clock"), "shadow": ("none", "soft", "outline")}
TEXTS = {"text": 500, "label": 200, "value": 80, "of": 80, "item": 200, "word": 30, "done": 100, "name": 40, "empty": 100}
USUAL = {"show": "always", "anim": "fade", "align": "center", "valign": "middle", "fit": "contain", "shape": "box", "source": "follows",
         "mode": "countdown", "shadow": "soft", "text": "Your words here", "item": "{name}", "value": "{stream.bits}", "of": "{goal.bits.target}"}


def number(given, usual, low, high):
    if not isinstance(given, (int, float)) or isinstance(given, bool) or given != given:
        return usual
    return max(low, min(high, round(given, 2)))


def piece(given, taken):
    if not isinstance(given, dict) or given.get("type") not in TYPES:
        raise ValueError("That design has a piece of a kind the app does not know.")
    ident = str(given.get("id", ""))
    if not re.fullmatch(r"[a-z0-9]{4,20}", ident) or ident in taken:
        ident = secrets.token_hex(5)
    taken.add(ident)
    kept = {"id": ident, "type": given["type"]}
    for key, (usual, low, high) in NUMBERS.items():
        if key in given:
            kept[key] = number(given[key], usual, low, high)
    for key, usual in COLOURS.items():
        if key in given:
            value = str(given[key]).strip()
            kept[key] = value if COLOUR.match(value) else usual
    for key, allowed in CHOICES.items():
        if key in given:
            kept[key] = given[key] if given[key] in allowed else USUAL[key]
    for key, longest in TEXTS.items():
        if key in given:
            kept[key] = str(given[key])[:longest]
    if "font" in given:
        kept["font"] = str(given["font"]) if FONT.match(str(given["font"])) else "Baloo 2"
    for key in ("src", "sound"):
        value = str(given.get(key, ""))[:500]
        if value:
            if not MEDIA.match(value):
                raise ValueError("A design uses files from your computer, not web addresses.")
            kept[key] = value
    for key in ("loop", "muted", "up"):
        if key in given:
            kept[key] = given[key] is True
    return kept


def tidy(sent):
    """A design as it will be kept, from the words it arrives as. Raises ValueError saying what is wrong."""
    if sent in ("", None):
        return ""
    if not isinstance(sent, str) or len(sent) > LONGEST:
        raise ValueError("That design is too big.")
    try:
        found = json.loads(sent)
        layers = found["layers"]
        assert isinstance(layers, list)
    except (ValueError, KeyError, TypeError, AssertionError):
        raise ValueError("That is not a design.") from None
    if len(layers) > MOST:
        raise ValueError(f"A design can hold up to {MOST} pieces.")
    taken = set()
    return json.dumps({"w": int(number(found.get("w"), 1920, 50, 7680)), "h": int(number(found.get("h"), 1080, 50, 4320)),
                       "layers": [piece(layer, taken) for layer in layers]}, separators=(",", ":"))
