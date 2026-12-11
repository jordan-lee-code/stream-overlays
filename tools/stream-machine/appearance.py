"""Stream Machine's own colours: the dashboard, the OBS dock and the moderators' page. The overlays have themes of their
own and are not touched.

The streamer picks two. The primary colours buttons and whatever is selected, and tints the backgrounds to sit with it.
The accent colours outlines, icons and links. Everything else is worked out from those so that it can still be read,
whatever is chosen."""
import colorsys
import re

# name, primary, accent. The first is how the app comes, and uses the stylesheet as it is.
THEMES = (("Violet", "#6a4cb8", "#8f6fe0"), ("Rose", "#b03a6b", "#f08bb4"), ("Ocean", "#1f6fb2", "#52c7d9"), ("Forest", "#2f7d4f", "#a8d65c"),
          ("Ember", "#b5522b", "#f2b04a"), ("Candy", "#c23c9e", "#4fd6c4"), ("Slate", "#4b5563", "#9ca3af"))
SURFACES = (("bg", "#14111c"), ("card", "#1f1a2c"), ("field", "#171322"), ("rule", "#332b4a"), ("soft", "#aca3c2"), ("text", "#e8e3f2"),
            ("check1", "#2b2638"), ("check2", "#342e44"))
COLOUR = re.compile(r"#[0-9a-f]{6}")


def rgb(colour):
    return tuple(int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5))


def written(parts):
    return "#" + "".join(f"{round(max(0, min(1, p)) * 255):02x}" for p in parts)


def light(colour):
    """How bright a colour looks, from 0 to 1."""
    r, g, b = (c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb(colour))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(one, other):
    high, low = sorted((light(one), light(other)), reverse=True)
    return (high + 0.05) / (low + 0.05)


def lifted(colour, against, enough):
    """The colour, lightened as far as it takes to stand out against another."""
    h, lightness, s = colorsys.rgb_to_hls(*rgb(colour))
    while contrast(colour, against) < enough and lightness < 1:
        lightness = min(1, lightness + 0.02)
        colour = written(colorsys.hls_to_rgb(h, lightness, s))
    return colour


def clean(sent):
    """{"primary", "accent"} as chosen, or {} for how the app comes."""
    primary, accent = (str(sent.get(key, "")).lower() for key in ("primary", "accent"))
    if not primary and not accent:
        return {}
    if not COLOUR.fullmatch(primary) or not COLOUR.fullmatch(accent):
        raise ValueError("Give both colours as six figure codes, such as #6a4cb8.")
    return {} if (primary, accent) == THEMES[0][1:] else {"primary": primary, "accent": accent}


def css(choice):
    """The stylesheet that goes over the app's own for what was chosen."""
    try:
        choice = clean(choice or {})
    except (ValueError, AttributeError):
        choice = {}
    if not choice:
        return ""
    hue, _, strength = colorsys.rgb_to_hls(*rgb(choice["primary"]))
    values = {}
    for name, usual in SURFACES:
        _, lightness, saturation = colorsys.rgb_to_hls(*rgb(usual))
        values[name] = written(colorsys.hls_to_rgb(hue, lightness, saturation if strength > 0.15 else saturation * strength))
    values["btn"] = choice["primary"]
    values["on-btn"] = "#ffffff" if contrast(choice["primary"], "#ffffff") >= 3.5 else "#14111c"
    values["accent"] = lifted(choice["accent"], values["card"], 3.5)
    values["link"] = lifted(choice["accent"], values["card"], 6)
    return ":root { " + " ".join(f"--{name}: {value};" for name, value in values.items()) + " }\n"
