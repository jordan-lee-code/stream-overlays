"""The pictures for the Stream Deck buttons, drawn from the app's theme so they match its look. They are made with the standard
library alone, so there is nothing to install: shapes are filled a row at a time, and the result is written out as a PNG."""
import math
import struct
import zlib
from pathlib import Path

# Each button: a file name, what the button does in words, and the address the bot answers to.
BUTTONS = (
    ("previous", "Previous song", "previous"),
    ("playpause", "Play / pause", "playpause"),
    ("next", "Next song", "next"),
    ("volume-down", "Volume down", "volume-down"),
    ("volume-up", "Volume up", "volume-up"),
)

# Shapes are drawn on a 100 by 100 square and scaled to the picture. Each is a list of corner points.
BAR = lambda left, right, top=26, bottom=74: [(left, top), (right, top), (right, bottom), (left, bottom)]  # noqa: E731
SPEAKER = [BAR(14, 28, 40, 60), [(28, 40), (46, 24), (46, 76), (28, 60)]]
SHAPES = {
    "previous": [BAR(22, 30), [(76, 26), (76, 74), (34, 50)]],
    "next": [BAR(70, 78), [(24, 26), (24, 74), (66, 50)]],
    "playpause": [[(16, 26), (16, 74), (52, 50)], BAR(60, 69), BAR(75, 84)],
    "volume-down": SPEAKER + [BAR(60, 84, 47, 53)],
    "volume-up": SPEAKER + [BAR(60, 84, 47, 53), BAR(69, 75, 35, 65)],
}
SAMPLES = 4          # rows looked at inside each row of pixels, which is what smooths the edges


def colour(value, fallback):
    try:
        text = value.lstrip("#")
        return tuple(int(text[i:i + 2], 16) for i in (0, 2, 4)) if len(text) == 6 else fallback
    except (AttributeError, ValueError):
        return fallback


def mix(one, two, amount):
    return tuple(a + (b - a) * amount for a, b in zip(one, two))


def clamp(value, low=0.0, high=1.0):
    return max(low, min(high, value))


def glyph_coverage(kind, size):
    """How much of each pixel the white shapes cover, as a list of rows."""
    scale = size / 100
    rows = [[0.0] * size for _ in range(size)]
    shapes = [[(x * scale, y * scale) for x, y in shape] for shape in SHAPES[kind]]
    edges = [[(shape[i], shape[(i + 1) % len(shape)]) for i in range(len(shape))] for shape in shapes]
    top = max(0, int(min(y for shape in shapes for _, y in shape)) - 1)
    bottom = min(size, int(max(y for shape in shapes for _, y in shape)) + 2)
    for row in range(top, bottom):
        for sample in range(SAMPLES):
            y = row + (sample + 0.5) / SAMPLES
            spans = []
            for shape_edges in edges:
                crossings = sorted(
                    a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
                    for a, b in shape_edges if a[1] != b[1] and min(a[1], b[1]) <= y < max(a[1], b[1]))
                spans += [(crossings[i], crossings[i + 1]) for i in range(0, len(crossings) - 1, 2)]
            merged = []
            for start, end in sorted(spans):
                if merged and start <= merged[-1][1]:
                    merged[-1][1] = max(merged[-1][1], end)
                else:
                    merged.append([start, end])
            for start, end in merged:
                for pixel in range(max(0, int(start)), min(size, int(end) + 1)):
                    rows[row][pixel] += max(0.0, min(end, pixel + 1) - max(start, pixel)) / SAMPLES
    return rows


def png(width, height, rows):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    raw = b"".join(b"\0" + bytes(row) for row in rows)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def limited_note(seconds_left, say_wait):
    """What the app says while Spotify has the bot waiting, or nothing when it is not. say_wait turns seconds into words."""
    if not seconds_left:
        return ""
    return (f"Spotify has the bot waiting {say_wait(seconds_left)}. The buttons do nothing until then, and the bot answers each press "
            "with the time left.")


def render(kind, colours, size=144, limited=False, plain=False):
    """One button as PNG bytes: a dark rounded tile with a soft glow in the theme's green, and a white shape in the middle.
    When limited, the shape is dimmed and a red circle sits in the corner, for while Spotify has the bot waiting. When plain, only the
    white shape on a see-through background, which is what Stream Deck wants for the small pictures in its list of actions."""
    if kind not in SHAPES:
        raise ValueError("Unknown button: " + str(kind))
    if plain:
        glyph = glyph_coverage(kind, size)
        return png(size, size, [b"".join(bytes((255, 255, 255, round(clamp(cover) * 255))) for cover in row) for row in glyph])
    field = colour(colours.get("field"), (34, 34, 34))
    track = colour(colours.get("track"), (68, 68, 68))
    green = colour(colours.get("green"), (95, 211, 141))
    text = colour(colours.get("text"), (255, 255, 255))
    red = colour(colours.get("red"), (255, 107, 107))
    fill = mix(field, (0, 0, 0), 0.3)
    edge = mix(field, track, 0.6)
    glyph = glyph_coverage(kind, size)
    radius, border, half = size * 0.2, max(2.0, size * 0.025), size / 2
    rows = []
    for y in range(size):
        row = bytearray()
        for x in range(size):
            cx, cy = x + 0.5, y + 0.5
            qx, qy = abs(cx - half) - (half - radius), abs(cy - half) - (half - radius)
            distance = math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - radius
            outer, inner = clamp(0.5 - distance), clamp(0.5 - (distance + border))
            u, v = cx / size, cy / size
            glow = max(0.0, 1 - math.hypot(u - 0.1, v - 0.95) / 0.85) ** 2 + max(0.0, 1 - math.hypot(u - 0.95, v - 0.05) / 0.7) ** 2
            base = mix(edge, mix(fill, green, clamp(glow * 0.3)), inner)
            pixel = mix(base, text, clamp(glyph[y][x]) * (0.45 if limited else 1))
            if limited:
                away = math.hypot(cx - size * 0.8, cy - size * 0.2)
                pixel = mix(pixel, (0, 0, 0), clamp(size * 0.15 + 0.5 - away) * 0.85)    # a dark edge, so the circle stands out
                pixel = mix(pixel, red, clamp(size * 0.12 + 0.5 - away))
            row += bytes((round(pixel[0]), round(pixel[1]), round(pixel[2]), round(outer * 255)))
        rows.append(row)
    return png(size, size, rows)


def write_icons(folder, colours, size=144):
    """Save every button's picture into a folder and return the files written."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    written = []
    for kind, _, _ in BUTTONS:
        path = folder / f"{kind}.png"
        path.write_bytes(render(kind, colours, size))
        written.append(path)
    return written
