"""A canvas: one browser source of a chosen size with several overlays placed on it, so that the things that are always
there, such as a camera frame and a socials bar, are set out once. It holds only where each overlay sits. The overlay itself,
with its settings and its counts, is the same one wherever it is used."""
import secrets
import threading

MOST_CANVASES = 40
MOST_ITEMS = 40


def whole(value, low, high, label):
    if not isinstance(value, int) or isinstance(value, bool) or not low <= value <= high:
        raise ValueError(f"{label} has to be a whole number from {low} to {high}.")
    return value


class Canvases:
    def __init__(self, settings, instances, hub):
        self.settings, self.instances, self.hub = settings, instances, hub
        self.lock = threading.RLock()

    def all(self):
        return self.settings.get("canvases", {})

    def has(self, ident):
        return ident in self.all()

    def get(self, ident):
        found = self.all().get(ident)
        if found is None:
            raise KeyError(ident)
        return dict(found, id=ident)

    def holding(self, overlay):
        """The names of the canvases an overlay is on."""
        return [c["name"] for c in self.all().values() if any(i["overlay"] == overlay for i in c["items"])]

    def name_of(self, name, ident):
        name = " ".join(str(name).split())[:60]
        if not name:
            raise ValueError("A canvas needs a name.")
        if any(c["name"].lower() == name.lower() for i, c in self.all().items() if i != ident):
            raise ValueError("There is already a canvas by that name.")
        return name

    def items(self, sent):
        """Where the overlays sit, from the back to the front. Each overlay is on a canvas once, so that it runs once."""
        if not isinstance(sent, list) or len(sent) > MOST_ITEMS:
            raise ValueError(f"A canvas holds up to {MOST_ITEMS} overlays.")
        every, kept, ids, names = self.instances(), [], set(), set()
        for item in sent:
            if not isinstance(item, dict) or item.get("overlay") not in every:
                raise ValueError("One of those overlays is not there any more.")
            ident = item["overlay"]
            name = every[ident]["name"]
            if ident in ids or name.lower() in names:
                raise ValueError(f"{name} is already on this canvas. It only needs to be there once.")
            ids.add(ident)
            names.add(name.lower())
            picture = {}
            if item.get("sw") is not None or item.get("sh") is not None:      # stretched as a picture: the size it is laid out at
                picture = {"sw": whole(item.get("sw"), 20, 7680, "The laid out width"), "sh": whole(item.get("sh"), 20, 7680, "The laid out height")}
            kept.append({**picture, "overlay": ident, "x": whole(item.get("x"), -7680, 7680, "Left"), "y": whole(item.get("y"), -7680, 7680, "Top"),
                         "w": whole(item.get("w"), 20, 7680, "Width"), "h": whole(item.get("h"), 20, 7680, "Height")})
        return kept

    def add(self, name, width=1920, height=1080):
        with self.lock:
            every = self.all()
            if len(every) >= MOST_CANVASES:
                raise ValueError("That is as many canvases as can be kept.")
            ident = "canvas-" + secrets.token_hex(4)
            every[ident] = {"name": self.name_of(name, ident), "width": whole(width, 100, 7680, "Width"),
                            "height": whole(height, 100, 7680, "Height"), "items": []}
            self.settings.set("canvases", every)
            return ident

    def change(self, ident, sent):
        with self.lock:
            every = self.all()
            kept = dict(every[ident]) if ident in every else None
            if kept is None:
                raise KeyError(ident)
            if "name" in sent:
                kept["name"] = self.name_of(sent["name"], ident)
            for key, label in (("width", "Width"), ("height", "Height")):
                if key in sent:
                    kept[key] = whole(sent[key], 100, 7680, label)
            if "items" in sent:
                kept["items"] = self.items(sent["items"])
            every[ident] = kept
            self.settings.set("canvases", every)
            self.tell(ident)
            return self.get(ident)

    def remove(self, ident):
        """Take a canvas away. The overlays that were on it stay."""
        with self.lock:
            every = self.all()
            if every.pop(ident, None) is None:
                raise KeyError(ident)
            self.settings.set("canvases", every)
            self.hub.tell({"t": "layout", "canvas": {"width": 100, "height": 100, "items": []}}, instance=ident)
            self.hub.forget(ident)

    def drop(self, overlay):
        """An overlay has been removed, so it comes off every canvas."""
        with self.lock:
            every, changed = self.all(), []
            for ident, canvas in every.items():
                kept = [i for i in canvas["items"] if i["overlay"] != overlay]
                if len(kept) != len(canvas["items"]):
                    canvas["items"] = kept
                    changed.append(ident)
            if changed:
                self.settings.set("canvases", every)
                for ident in changed:
                    self.tell(ident)

    def tell(self, ident):
        """Open sources move things about without loading the overlays again, so a running timer carries on."""
        self.hub.tell({"t": "layout", "canvas": self.get(ident)}, instance=ident)
