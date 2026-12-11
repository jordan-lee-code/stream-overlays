# Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code.
"""Stream Deck keys for nearly everything the app can do, drawn in the colours of one of your overlay themes so the deck looks like the
stream. The pictures are made here with the standard library alone, using the song bot's drawing code for shapes and PNG files, and the
plugin is plain Node, built from the song bot's own plugin script so it keeps one way of talking to Stream Deck."""
import colorsys
import functools
import io
import re
import zipfile

PLUGIN_UUID = "uk.co.lee-it.streammachine"
FOLDER = PLUGIN_UUID + ".sdPlugin"
SHAPES_ALLOWED = ("rounded", "square", "circle")
MOST_KEYS = 120
HEX = re.compile(r"#[0-9a-fA-F]{6}")


def rect(left, top, right, bottom):
    return [(left, top), (right, top), (right, bottom), (left, bottom)]


def flip(points, across):
    return [((100 - x, y) if across == "x" else (x, 100 - y)) for x, y in points]


LEFT = [(14, 50), (44, 24), (44, 40), (84, 40), (84, 60), (44, 60), (44, 76)]
UP = [(50, 14), (82, 46), (62, 46), (62, 84), (38, 84), (38, 46), (18, 46)]
PAUSE = [rect(30, 26, 44, 74), rect(56, 26, 70, 74)]
FRAME = [rect(14, 20, 86, 26), rect(14, 74, 86, 80), rect(14, 20, 20, 80), rect(80, 20, 86, 80)]
ACROSS, DOWN_BY = (24, 42, 60), (30, 43, 56)
SPOTS = {"top-left": (0, 0), "top": (1, 0), "top-right": (2, 0), "left": (0, 1), "middle": (1, 1), "right": (2, 1),
         "bottom-left": (0, 2), "bottom": (1, 2), "bottom-right": (2, 2)}

# Shapes on a 100 by 100 square. The five music keys borrow the song bot's own.
GLYPHS = {
    "stop": [rect(26, 26, 74, 74)],
    "skip-bits": [[(14, 26), (14, 74), (48, 50)], [(50, 26), (50, 74), (84, 50)]],
    "hold-bits": PAUSE,
    "hold-alerts": PAUSE + [rect(22, 80, 78, 86)],
    "clip": [rect(16, 34, 66, 70), [(66, 48), (84, 36), (84, 68)]],
    "marker": [rect(28, 18, 36, 82), [(36, 22), (76, 36), (36, 50)]],
    "next-player": [[(24, 22), (46, 22), (76, 50), (46, 78), (24, 78), (54, 50)]],
    "skip-song": [rect(70, 26, 78, 74), [(24, 26), (24, 74), (66, 50)]],
    "snooze-ad": [[(28, 26), (72, 26), (72, 36), (44, 64), (72, 64), (72, 74), (28, 74), (28, 64), (56, 36), (28, 36)]],
    "move-back": [LEFT],
    "move": [rect(16, 28, 46, 72), rect(54, 28, 84, 72)],
    "swipe-up": [UP], "swipe-down": [flip(UP, "y")],
    "swipe-left": [[(16, 50), (48, 18), (48, 38), (84, 38), (84, 62), (48, 62), (48, 82)]],
    "swipe-right": [flip([(16, 50), (48, 18), (48, 38), (84, 38), (84, 62), (48, 62), (48, 82)], "x")],
    "sound": [rect(18, 52, 30, 76), rect(36, 34, 48, 76), rect(54, 22, 66, 76), rect(72, 44, 84, 76)],
}
for _name, (_x, _y) in SPOTS.items():
    GLYPHS["camera-" + _name] = FRAME + [rect(ACROSS[_x], DOWN_BY[_y], ACROSS[_x] + 16, DOWN_BY[_y] + 14)]

GROUPS = (("music", "Music"), ("alerts", "Alerts and the stream"), ("scenes", "Scenes and camera"), ("sounds", "Sounds"))
SONG_KEYS = (("previous", "Previous song"), ("playpause", "Play / pause"), ("next", "Next song"),
             ("volume-down", "Volume down"), ("volume-up", "Volume up"))
SHORT = {"stop": "Stop", "skip-bits": "Skip", "hold-bits": "Hold bits", "hold-alerts": "Hold alerts", "clip": "Clip", "marker": "Marker",
         "next-player": "Next", "skip-song": "Skip song", "snooze-ad": "Snooze", "move-back": "Back", "previous": "Prev", "playpause": "Play",
         "next": "Next", "volume-down": "Vol -", "volume-up": "Vol +"}


def register(icons):
    """Lets the song bot's drawing code draw these shapes too. Their names start with sm- so they can never clash with its own."""
    for name, shapes in GLYPHS.items():
        icons.SHAPES.setdefault("sm-" + name, shapes)


def slug(action, number):
    """A name Stream Deck will take for an action, made of lower case letters, numbers, dots and hyphens."""
    if action.startswith("song-"):
        return action[5:]
    if action.startswith("move:"):
        rest = action[5:]
        return "move." + rest if rest.startswith(("cam-", "swipe-")) or rest == "back" else f"move.n{number}"
    if action.startswith("sound:"):
        return f"sound.n{number}"
    return action


def glyph_of(action):
    if action.startswith("song-"):
        return action[5:]
    if action.startswith("move:cam-"):
        return "sm-camera-" + action[9:]
    if action.startswith("move:swipe-"):
        return "sm-swipe-" + action[11:]
    if action.startswith("move:"):
        return "sm-move"
    if action.startswith("sound:"):
        return "sm-sound"
    return "sm-" + action


def group_of(action):
    if action.startswith("song-"):
        return "music"
    if action.startswith("move") or action == "next-player":
        return "scenes" if action.startswith("move") else "alerts"
    return "sounds" if action.startswith("sound:") else "alerts"


def buttons(actions):
    """Every key to offer, as dicts of id, slug, title, group, glyph, label: actions is the app's list of (id, title)."""
    out, counts = [], {}
    for action, title in actions[:MOST_KEYS]:
        kind = action.split(":")[0] if ":" in action else ""
        counts[kind] = counts.get(kind, 0) + 1
        name = slug(action, counts[kind])
        label = SHORT.get(action[5:] if action.startswith("song-") else action)
        if label is None:
            if action.startswith("sound:") or (action.startswith("move:") and not action.startswith(("move:cam-", "move:swipe-"))):
                label = action.split(":", 1)[1]                    # the move's or sound's own name
            else:
                label = title.replace("Camera to the ", "").replace("Swipe to the ", "")
        out.append({"id": action, "slug": name, "title": title, "group": group_of(action), "glyph": glyph_of(action),
                    "label": label[:14], "song": action.startswith("song-")})
    return out


SLOTS = (("move", "Scene move", "scenes", "sm-move", 12), ("sound", "Sound", "sounds", "sm-sound", 24))


def dynamic(key):
    """A key for something the person adds and removes, a scene move or a sound, which the plugin shows through numbered slots instead, so
    that adding one never means making the plugin again."""
    return key["id"].startswith("sound:") or (key["id"].startswith("move:") and not key["id"].startswith(("move:cam-", "move:swipe-")))


def slots():
    """The numbered keys the plugin has for moves and sounds, as buttons that have no action of their own until the app says what each is."""
    return [{"id": None, "slug": f"{kind}.s{number}", "title": f"{name} {number}", "group": group, "glyph": glyph, "label": f"{name[:5]} {number}",
             "song": False, "slot": True} for kind, name, group, glyph, most in SLOTS for number in range(1, most + 1)]


def plugin_keys(keys):
    """What the plugin carries: the fixed keys, and the numbered slots in place of every move and sound."""
    return [k for k in keys if not dynamic(k)] + slots()


def filled(keys):
    """What each slot is now: the first moves and sounds in the order the app lists them."""
    out = {}
    for kind, _, _, _, most in SLOTS:
        mine = [k for k in keys if dynamic(k) and k["id"].startswith(kind + ":")][:most]
        out.update({f"{kind}.s{number}": {"id": k["id"], "label": k["label"]} for number, k in enumerate(mine, 1)})
    return out


def signature(shown, assigned):
    import hashlib
    return hashlib.sha256(repr((shown, sorted((s, v["id"], v["label"]) for s, v in assigned.items()))).encode()).hexdigest()[:12]


# ---- the look ----------------------------------------------------------------------------------------------------------------

def hexed(value, fallback):
    return value.strip().lower() if isinstance(value, str) and HEX.fullmatch(value.strip()) else fallback


def look(chosen, theme, app):
    """What the pictures are drawn from: colours taken from the chosen overlay theme where it names them, and from the app's own where it
    does not (a theme that only picks a style preset leaves those to the preset), plus the shape and options chosen."""
    settings = (theme or {}).get("settings", {})
    accent = hexed(settings.get("cAccent"), app["accent"])
    panel = hexed(settings.get("colorPanel"), None) or hexed(settings.get("cTrack"), None) or mix(app["primary"], "#000000", 0.7)
    shape = chosen.get("shape") if chosen.get("shape") in SHAPES_ALLOWED else "rounded"
    return (("field", panel), ("track", hexed(settings.get("borderColor"), None) or hexed(settings.get("cTrack"), None) or mix(panel, accent, 0.35)),
            ("green", accent), ("text", hexed(settings.get("cText"), "#ffffff")), ("red", hexed(settings.get("cWarn"), "#ff6b6b")),
            ("shape", shape), ("groups", bool(chosen.get("groups"))), ("labels", chosen.get("labels") is not False))


def mix(one, two, share):
    a, b = [int(one[i:i + 2], 16) for i in (1, 3, 5)], [int(two[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * share):02x}" for x, y in zip(a, b))


TURN = {"music": 0.0, "alerts": 0.08, "scenes": 0.55, "sounds": 0.3}


def tinted(accent, group):
    """The theme's accent turned round the colour wheel a little for each kind of key, so a deck can be read at a glance."""
    red, green, blue = [int(accent[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    hue, light, sat = colorsys.rgb_to_hls(red, green, blue)
    r, g, b = colorsys.hls_to_rgb((hue + TURN.get(group, 0)) % 1, light, sat)
    return "#%02x%02x%02x" % (round(r * 255), round(g * 255), round(b * 255))


@functools.lru_cache(maxsize=512)
def picture(icons, glyph, shown, size, limited=False, plain=False, group="music"):
    """One key as PNG bytes. shown is look() as a tuple, so what was drawn once is not drawn again."""
    look_ = dict(shown)
    if plain:
        return icons.render(glyph, {}, size, plain=True)
    colours = dict(look_)
    if look_["groups"]:
        colours["green"] = tinted(colours["green"], group)
    if look_["shape"] == "rounded":
        return icons.render(glyph, colours, size, limited=limited)
    return shaped(icons, glyph, colours, look_["shape"], size, limited)


def shaped(icons, glyph, colours, shape, size, limited):
    """The same key with a square tile, or a circle, in place of the rounded one."""
    import math
    field, track, green = (icons.colour(colours[k], (0, 0, 0)) for k in ("field", "track", "green"))
    text, red = icons.colour(colours["text"], (255, 255, 255)), icons.colour(colours["red"], (255, 107, 107))
    fill, edge = icons.mix(field, (0, 0, 0), 0.3), icons.mix(field, track, 0.6)
    cover = icons.glyph_coverage(glyph, size)
    half, border = size / 2, max(2.0, size * 0.03)
    rows = []
    for y in range(size):
        row = bytearray()
        for x in range(size):
            cx, cy = x + 0.5, y + 0.5
            if shape == "circle":
                distance = math.hypot(cx - half, cy - half) - half
            else:
                distance = max(abs(cx - half), abs(cy - half)) - half
            outer, inner = icons.clamp(0.5 - distance), icons.clamp(0.5 - (distance + border))
            glow = max(0.0, 1 - math.hypot(cx / size - 0.1, cy / size - 0.95) / 0.85) ** 2
            base = icons.mix(edge, icons.mix(fill, green, icons.clamp(glow * 0.3)), inner)
            pixel = icons.mix(base, text, icons.clamp(cover[y][x]) * (0.45 if limited else 1))
            if limited:
                away = math.hypot(cx - size * 0.8, cy - size * 0.2)
                pixel = icons.mix(pixel, red, icons.clamp(size * 0.12 + 0.5 - away))
            row += bytes((round(pixel[0]), round(pixel[1]), round(pixel[2]), round(outer * 255)))
        rows.append(row)
    return icons.png(size, size, rows)


# ---- the plugin ----------------------------------------------------------------------------------------------------------------

LIVE_JS = r"""let live = { slots: {}, look: '' };
const act = (name) => {
  const found = config.actions[name];
  if (found.song) return control(name);
  const id = found.slot ? (live.slots[name] || {}).id : found.id;
  return id ? '/key/' + config.key + '/' + encodeURIComponent(id) : null;
};
function binary(pathname) {
  return new Promise((resolve, reject) => {
    const request = http.get(config.base + pathname, { timeout: 4000 }, (response) => {
      const pieces = [];
      response.on('data', (piece) => pieces.push(piece));
      response.on('end', () => (response.statusCode === 200 ? resolve(Buffer.concat(pieces)) : reject(new Error('status ' + response.statusCode))));
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', reject);
  });
}
const picture = async (name) => 'data:image/png;base64,' + (await binary('/deck/icon/' + encodeURIComponent(name) + '.png')).toString('base64');
// The pictures and the names on the slots come from the app, so a new theme or a new scene move shows on the keys within seconds.
async function paint(context, key) {
  const slot = config.actions[key.name].slot ? live.slots[key.name] : null;
  const wanted = live.look + (slot ? slot.id : '');
  if (key.look === wanted) return;
  key.look = wanted;
  say('setImage', context, { image: await picture(key.name), target: 0, state: 0 });
  if (key.song) say('setImage', context, { image: await picture(key.name + '-limited'), target: 0, state: 1 });
  if (config.actions[key.name].slot) say('setTitle', context, { title: slot ? slot.label : '', target: 0 });
}
let livePending = false;
async function refreshLive() {
  if (livePending) return;
  livePending = true;
  try {
    const answer = await ask('/deck/live/' + config.key, 4000);
    if (answer.status === 200 && answer.body && answer.body.slots) {
      live = answer.body;
      for (const [context, key] of keys) await paint(context, key);
    }
  } catch (error) {
    // the app is not running, so the keys stay as they were
  }
  livePending = false;
}"""


def plugin_script(source):
    """The song bot's plugin script, changed to run any of this app's keys. Each change is checked, so that an update to the script that
    these no longer fit fails loudly in the tests and not quietly on someone's deck."""
    changes = (
        ("const PREFIX = 'uk.co.lee-it.songrequests.';", f"const PREFIX = '{PLUGIN_UUID}.';"),
        ("const NAMES = ['previous', 'playpause', 'next', 'volume-down', 'volume-up'];", LIVE_JS),
        ("if (message.event === 'willAppear' && NAMES.includes(name)) {\n    keys.set(message.context, { name, state: null, title: null });",
         "if (message.event === 'willAppear' && name && config.actions[name]) {\n    keys.set(message.context, { name, state: null, title: null, song: !!config.actions[name].song });"),
        ("const answer = await ask(control(key.name), 12000);\n    if (answer.body) showAll(answer.body);",
         "const path = act(key.name);\n    if (!path) { say('showAlert', context); return; }\n    const answer = await ask(path, 12000);\n    if (answer.body && answer.body.waiting !== undefined) showAll(answer.body);"),
        ("async function refresh() {\n  if (!keys.size) return;", "async function refresh() {\n  if (!keys.size) return;\n  refreshLive();"),
        ("const showAll = (status) => keys.forEach((key, context) => show(key, context, status));",
         "const showAll = (status) => keys.forEach((key, context) => { if (key.song) show(key, context, status); });"),
    )
    for old, new in changes:
        if source.count(old) != 1:
            raise ValueError("The song bot's Stream Deck plugin has changed in a way the app does not know how to build on yet.")
        source = source.replace(old, new)
    return source.replace("The Song Requests plugin for Stream Deck.", "The Stream Machine plugin for Stream Deck.")


def manifest(keys, labels):
    actions = []
    for key in keys:
        states = [{"Image": f"imgs/keys/{key['slug']}", "TitleAlignment": "bottom", "FontSize": 11, "ShowTitle": labels, "Title": key["label"]}]
        if key["song"]:
            states.append(dict(states[0], Image=f"imgs/keys/{key['slug']}-limited"))
        actions.append({"Name": key["title"], "UUID": f"{PLUGIN_UUID}.{key['slug']}", "Icon": f"imgs/actions/{key['slug']}", "Tooltip": key["title"],
                        "Controllers": ["Keypad"], "States": states})
    return {"$schema": "https://schemas.elgato.com/streamdeck/plugins/manifest.json", "UUID": PLUGIN_UUID, "Name": "Stream Machine",
            "Version": "1.0.0.0", "Author": "Stream Machine", "Description": "Keys for Stream Machine, in the colours of your overlay theme.",
            "Category": "Stream Machine", "CategoryIcon": "imgs/plugin/category", "Icon": "imgs/plugin/icon", "CodePath": "bin/plugin.js",
            "SDKVersion": 2, "Nodejs": {"Version": "20"}, "Software": {"MinimumVersion": "6.4"},
            "OS": [{"Platform": "windows", "MinimumVersion": "10"}, {"Platform": "mac", "MinimumVersion": "12"}], "Actions": actions}


def files(keys, shown, icons, base, token, hotkey, script):
    import json
    register(icons)
    out = {"manifest.json": json.dumps(manifest(keys, dict(shown)["labels"]), indent=2).encode(), "bin/plugin.js": script.encode(),
           "bin/config.json": json.dumps({"base": base, "token": token, "key": hotkey,
                                          "actions": {k["slug"]: {"id": k["id"], "song": k["song"], "slot": bool(k.get("slot"))} for k in keys}}, indent=2).encode()}
    for key in keys:
        for suffix, size in (("", 72), ("@2x", 144)):
            out[f"imgs/keys/{key['slug']}{suffix}.png"] = picture(icons, key["glyph"], shown, size, group=key["group"])
            if key["song"]:
                out[f"imgs/keys/{key['slug']}-limited{suffix}.png"] = picture(icons, key["glyph"], shown, size, True, group=key["group"])
        for suffix, size in (("", 20), ("@2x", 40)):
            out[f"imgs/actions/{key['slug']}{suffix}.png"] = picture(icons, key["glyph"], shown, size, plain=True)
    for suffix, size in (("", 28), ("@2x", 56)):
        out[f"imgs/plugin/category{suffix}.png"] = picture(icons, "sm-stop", shown, size, plain=True)
    for suffix, size in (("", 256), ("@2x", 512)):
        out[f"imgs/plugin/icon{suffix}.png"] = picture(icons, "sm-hold-bits", shown, size)
    return out


def build(keys, shown, icons, base, token, hotkey, script):
    """The plugin as the bytes of a .streamDeckPlugin file, a zip that Stream Deck installs when it is opened."""
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        for path, body in sorted(files(keys, shown, icons, base, token, hotkey, script).items()):
            info = zipfile.ZipInfo(f"{FOLDER}/{path}", (2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, body)
    return out.getvalue()


def pictures(keys, shown, icons):
    """Every key's picture in a zip, for keys made by hand."""
    register(icons)
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as archive:
        for key in keys:
            archive.writestr(f"{key['slug']}.png", picture(icons, key["glyph"], shown, 144, group=key["group"]))
    return out.getvalue()
