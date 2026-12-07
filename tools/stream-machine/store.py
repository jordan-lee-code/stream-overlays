"""Everything the app remembers, as small JSON files in one folder of its own.

Each file is written to a new file first and then moved into place, so a power cut in the middle of a stream leaves the
old copy rather than half of a new one. Sign-ins are kept apart from settings, and only their owner can read them."""
import json
import os
import secrets
import threading
from pathlib import Path


def load_json(path, fallback):
    try:
        value = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return fallback
    return value if isinstance(value, type(fallback)) else fallback


def save_json(path, value, private=False):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    spare = path.with_name(f".{path.name}.{secrets.token_hex(4)}")
    handle = os.open(spare, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600 if private else 0o644)
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as out:
            # In one go and without spacing: several times quicker, and some of these are written with every alert.
            out.write(json.dumps(value, ensure_ascii=False, separators=(",", ":")))
        os.replace(spare, path)
    finally:
        if spare.exists():
            spare.unlink()


class Document:
    """One JSON object on disk, read once and saved whenever it changes."""

    def __init__(self, path, private=False):
        self.path, self.private = Path(path), private
        self.lock = threading.RLock()
        if self.path.exists() and load_json(self.path, {}) == {} and self.path.read_bytes().strip() not in (b"{}", b""):
            # It is there but cannot be read. Keep it for a person to look at, rather than saving over it.
            os.replace(self.path, self.path.with_name(self.path.name + ".unreadable"))
        self.data = load_json(self.path, {})

    def get(self, key, fallback=None):
        with self.lock:
            return json.loads(json.dumps(self.data.get(key, fallback)))

    def set(self, key, value):
        with self.lock:
            if value is None:
                self.data.pop(key, None)
            else:
                self.data[key] = value
            save_json(self.path, self.data, self.private)


class Data:
    def __init__(self, folder):
        self.folder = Path(folder)
        self.folder.mkdir(parents=True, exist_ok=True)
        self.settings = Document(self.folder / "settings.json", private=True)    # the overlays set up, their settings and any keys
        self.widgets = Document(self.folder / "overlay-memory.json")             # what overlays keep: counts, goals, timers
        self.history = Document(self.folder / "history.json")                    # past streams, added up
        self.events = Document(self.folder / "events.json")                      # recent subs, bits and so on, for catching up
        self.logins = Document(self.folder / "logins.json", private=True)        # Twitch and tip service sign-ins
        self.points = Document(self.folder / "points.json")                      # viewers' loyalty points
        self.hypetrain = Document(self.folder / "hypetrain.json")                # Hype Trains seen, and when the next may start
        self.dataset = Document(self.folder / "dataset.json")                    # this stream's numbers, which live overlays draw
        self.ledger = self.folder / "ledger.jsonl"                                    # everything that counts, one line each
        self.tally = Document(self.folder / "tally.json")                        # who has given how many subs and bits
