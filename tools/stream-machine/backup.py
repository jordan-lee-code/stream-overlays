"""One file holding everything set up in the app, to keep safe or to carry to another computer: overlays and themes, what they
have counted, past streams, sounds and pictures, and song request settings. Sign-ins are never in it, so it can be kept
anywhere without handing anybody an account."""
import io
import json
import re
import shutil
import time
import zipfile
from pathlib import Path

import modaccess

MARK = "stream-machine-backup.json"
FILES = ("settings.json", "overlay-memory.json", "events.json", "history.json", "points.json", "tally.json", "hypetrain.json", "dataset.json", "ledger.jsonl", "songs/config.json",
         "songs/blacklist.json", "songs/request-state.json",
         "services/lie/running-order.json", "services/lie/state.json", "services/wheel/wheel-state.json")
MEDIA = re.compile(r"^media/[A-Za-z0-9_-]+\.(mp3|wav|ogg|m4a|webm|mp4|png|jpg|jpeg|gif|webp)$")
LARGEST = 100 * 1024 * 1024
MOST = 2000


VIDEO = (".mp4", ".webm")


def without_keys(settings):
    """The settings with the keys and sign-ins some overlays hold taken out, so a backup really can be kept anywhere."""
    try:
        data = json.loads(settings.decode("utf-8-sig"))
    except ValueError:
        raise ValueError("The settings could not be read, so no backup was made.") from None
    overlays = data.get("overlays") if isinstance(data, dict) else None
    held = [o for o in overlays.values() if isinstance(o, dict) and isinstance(o.get("settings"), dict)] if isinstance(overlays, dict) else []
    if not any(modaccess.secret(key) for o in held for key in o["settings"]):
        return settings
    for overlay in held:
        overlay["settings"] = modaccess.without_secrets(overlay["settings"])
    return json.dumps(data, ensure_ascii=False, indent=1).encode()


def make(folder, videos=True):
    folder = Path(folder)
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(MARK, json.dumps({"made": round(time.time())}))
        names = list(FILES) + sorted(f"media/{p.name}" for p in (folder / "media").glob("*"))
        for name in names:
            if (folder / name).is_file() and (name in FILES or MEDIA.match(name)) and (videos or not name.endswith(VIDEO)):
                if name == "settings.json":
                    archive.writestr(name, without_keys((folder / name).read_bytes()))
                else:
                    archive.write(folder / name, name)
    return packed.getvalue()


def stage(folder, data):
    """Check a backup and put it aside, to be taken up the next time the app starts, before anything has been read.
    Returns how many files it holds."""
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
        names = [i.filename for i in archive.infolist()]
        sizes = sum(i.file_size for i in archive.infolist())
    except zipfile.BadZipFile:
        raise ValueError("That is not a backup.") from None
    if MARK not in names or sizes > LARGEST or len(names) > MOST:
        raise ValueError("That is not a Stream Machine backup, or it is too large.")
    wanted = [n for n in names if n != MARK]
    if any(n not in FILES and not MEDIA.match(n) for n in wanted) or "settings.json" not in wanted:
        raise ValueError("That backup holds something it should not, so none of it was used.")
    contents = {}
    for name in wanted:
        contents[name] = archive.read(name)
        if name.endswith(".json"):
            try:
                json.loads(contents[name].decode("utf-8-sig"))
            except ValueError:
                raise ValueError(f"{name} in that backup is damaged.") from None
    waiting = Path(folder) / "restore"
    shutil.rmtree(waiting, ignore_errors=True)
    for name, body in contents.items():
        (waiting / name).parent.mkdir(parents=True, exist_ok=True)
        (waiting / name).write_bytes(body)
    (waiting / MARK).write_text("{}")                   # written last: without it the folder is only half there
    return len(contents)


def take_up(folder):
    """At the start of the app: put a waiting backup in place, keeping what it replaces. Returns True when it did."""
    folder = Path(folder)
    waiting, before = folder / "restore", folder / "before-restore"
    if not (waiting / MARK).is_file():
        shutil.rmtree(waiting, ignore_errors=True)
        return False
    shutil.rmtree(before, ignore_errors=True)
    for name in list(FILES) + [f"media/{p.name}" for p in (waiting / "media").glob("*")]:
        if not (waiting / name).is_file():
            continue
        if (folder / name).is_file():
            (before / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(folder / name, before / name)
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (waiting / name).replace(folder / name)
    shutil.rmtree(waiting, ignore_errors=True)
    return True
