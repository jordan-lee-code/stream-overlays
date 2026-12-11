"""One file holding everything set up in the app, to keep safe or to carry to another computer: overlays and themes, what they
have counted, past streams, sounds and pictures, and song request settings. Sign-ins are never in it, so it can be kept
anywhere without handing anybody an account."""
import io
import json
import os
import re
import shutil
import time
import zipfile
from pathlib import Path

import assets
import modaccess

MARK = "stream-machine-backup.json"
FILES = ("settings.json", "overlay-memory.json", "events.json", "history.json", "points.json", "tally.json", "hypetrain.json", "dataset.json", "ledger.jsonl", "songs/config.json",
         "songs/blacklist.json", "songs/request-state.json", "custom.json",
         "services/lie/running-order.json", "services/lie/state.json", "services/wheel/wheel-state.json")
LARGEST = 400 * 1024 * 1024       # unpacked, as much as a restore will take
ASSETS = 300 * 1024 * 1024        # of that, how much the history and then your files may fill
MOST = 2000


VIDEO = (".mp4", ".webm")


def asset(name):
    """Whether a name in a backup is a file of the files folder, and nothing that could land anywhere else."""
    parts = name.split("/")
    return (1 < len(parts) <= assets.DEEP + 2 and parts[0] == "assets" and parts[-1].lower().endswith(assets.EVERY)
            and all(p and not p.startswith(".") and p == assets.tidy_name(p, longest=200) for p in parts[1:]))


def chosen(settings):
    """The files folder named in some settings, if this computer has it."""
    try:
        found = json.loads(settings.decode("utf-8-sig")).get("assets", "")
    except (ValueError, AttributeError):
        return None
    return Path(found) if found and Path(found).is_dir() else None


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


def make(folder, videos=True, left=None):
    """The backup, as bytes. Files that would make it too big to restore are left out, and named in `left`."""
    folder = Path(folder)
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(MARK, json.dumps({"made": round(time.time())}))
        for name in FILES:
            if (folder / name).is_file():
                if name == "settings.json":
                    archive.writestr(name, without_keys((folder / name).read_bytes()))
                else:
                    archive.write(folder / name, name)
        try:
            root = chosen((folder / "settings.json").read_bytes()) or folder / "assets"
        except OSError:
            root = folder / "assets"
        # Counted as they will be unpacked, which is what restoring checks.
        held, count, skipped = sum(i.file_size for i in archive.infolist()), 0, [] if left is None else left
        for here, folders, files in os.walk(root):
            folders[:] = sorted(f for f in folders if not f.startswith("."))
            for file in sorted(files):
                path = Path(here, file)
                name = "assets/" + path.relative_to(root).as_posix()
                if not asset(name) or path.is_symlink() or (not videos and name.lower().endswith(VIDEO)):
                    continue
                # A folder of the streamer's own can hold far more than a backup should. What does not fit is left out.
                if count >= MOST // 2 or held + path.stat().st_size > ASSETS:
                    skipped.append(name)
                    continue
                archive.write(path, name)
                held, count = held + path.stat().st_size, count + 1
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
    if any(n not in FILES and not asset(n) for n in wanted) or "settings.json" not in wanted:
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
    try:
        root = chosen((waiting / "settings.json").read_bytes()) or folder / "assets"
    except OSError:
        root = folder / "assets"
    for path in sorted((waiting / "assets").rglob("*")):
        target = root / path.relative_to(waiting / "assets")
        if path.is_file() and not target.exists():                      # never over a file already there
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, target)
    if root == folder / "assets" and (waiting / "settings.json").is_file():
        # The folder named in the backup is not on this computer, so the usual place is used.
        data = json.loads((waiting / "settings.json").read_text(encoding="utf-8-sig"))
        if isinstance(data, dict) and data.pop("assets", None):
            (waiting / "settings.json").write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    for name in FILES:
        if not (waiting / name).is_file():
            continue
        if (folder / name).is_file():
            (before / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(folder / name, before / name)
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (waiting / name).replace(folder / name)
    shutil.rmtree(waiting, ignore_errors=True)
    return True
