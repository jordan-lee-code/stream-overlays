"""Keeps Stream Machine up to date. A new version is looked for on this project's releases, downloaded, checked against the
SHA-256 published beside it, and put in place the next time the app is opened, so a stream is never interrupted. The old
version is kept, so a bad update can be undone, and one that will not even start is undone by itself.

The careful parts, such as fetching over HTTPS only and sparing GitHub's request limit, are the Song Request Bot's updater,
which this builds on. What is different is that this app has folders, so an update may write inside them, though never
into the folder that holds the person's own settings, sign-ins and counts."""
import hashlib
import importlib.util
import io
import json
import os
import re
import shutil
import threading
import time
import zipfile
from pathlib import Path
from urllib.error import HTTPError

HERE = Path(__file__).resolve().parent


def bot_folder(here=HERE):
    for folder in (here / "songbot", here.parent / "song-requests"):
        if (folder / "song_requests.py").is_file() and (folder / "updater.py").is_file():
            return folder
    return None


def _base():
    folder = bot_folder()
    if not folder:
        return None
    spec = importlib.util.spec_from_file_location("songbot_updater", folder / "updater.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


base = _base()

SITE = "https://lee-it.co.uk/stream-overlays/tools/stream-machine/latest.json"
TAG_PREFIX = "stream-machine-v"
TOP = "stream-machine/"
EXTENSIONS = (".py", ".cmd", ".sh", ".md", ".json", ".png", ".ico", ".txt", ".js", ".css", ".html")
OWN = ("data", "updates")                  # the person's settings and sign-ins, and the updater's own working folder
REQUIRED = ("stream_machine.py", "launcher.py", "selfupdate.py", "VERSION", "FILES.txt",
            "songbot/song_requests.py", "songbot/updater.py", "songbot/local_player.py")
MAX_DOWNLOAD, MAX_FILE, MAX_FILES, DEPTH = 20_000_000, 2_000_000, 600, 5


def allowed(name):
    """True for a file an update may write: inside the app's folder, of a kind the app is made of, and not the person's."""
    if not isinstance(name, str):
        return False
    parts = name.split("/")
    if not 0 < len(parts) <= DEPTH or parts[0].casefold() in OWN:
        return False
    for part in parts:
        if not base.FILE_NAME.fullmatch(part) or part.endswith(".") or part.split(".")[0].casefold() in base.RESERVED:
            return False
    return parts[-1] in base.NO_EXTENSION or parts[-1].casefold().endswith(EXTENSIONS)


def assets(version):
    tag = TAG_PREFIX + version
    name = f"stream-machine-{version}.zip"
    return {"version": version, "number": base.parse(version), "tag": tag, "zip": f"{base.DOWNLOADS}{tag}/{name}",
            "sha256": f"{base.DOWNLOADS}{tag}/{name}.sha256"}


def wanted(version, current, skipped):
    number = base.parse(version)
    return bool(number) and version not in skipped and number > (base.parse(current) or (0, 0, 0))


def from_site(text, current, skipped=()):
    try:
        version = json.loads(text).get("version")
    except (ValueError, AttributeError):
        raise ValueError("The website's version file was not readable.") from None
    return assets(version) if wanted(version, current, skipped) else None


def newest(releases, current, skipped=()):
    """The highest stable release of this app above the current version, with both its files published, or None."""
    best = None
    for release in releases if isinstance(releases, list) else []:
        if not isinstance(release, dict) or release.get("draft") or release.get("prerelease"):
            continue
        tag = str(release.get("tag_name", ""))
        version = tag[len(TAG_PREFIX):] if tag.startswith(TAG_PREFIX) else ""
        if not wanted(version, current, skipped) or (best and base.parse(version) <= best["number"]):
            continue
        found = assets(version)
        listed = release.get("assets") if isinstance(release.get("assets"), list) else []
        links = {str(a.get("browser_download_url", "")) for a in listed if isinstance(a, dict)}
        if {found["zip"], found["sha256"]} <= links:
            best = found
    return best


def unpack(data, version):
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise ValueError("The download was not a zip file.") from None
    files, total = {}, 0
    for info in archive.infolist():
        if info.is_dir():
            continue
        name = info.filename[len(TOP):] if info.filename.startswith(TOP) else ""
        if not allowed(name):
            raise ValueError(f"The update holds a file it should not ({info.filename[:80]}), so it was refused.")
        total += info.file_size
        if info.file_size > MAX_FILE or total > MAX_DOWNLOAD * 2 or len(files) >= MAX_FILES:
            raise ValueError("The update was larger than expected, so it was refused.")
        files[name] = archive.read(info)
    if any(name not in files for name in REQUIRED):
        raise ValueError("The update was missing files, so it was refused.")
    if files["VERSION"].decode("utf-8", "replace").strip() != version:
        raise ValueError("The update's version did not match its release, so it was refused.")
    for name, body in files.items():
        if name.endswith(".py"):
            try:
                compile(body, name, "exec")
            except (SyntaxError, ValueError):
                raise ValueError(f"{name} in the update is not valid Python, so it was refused.") from None
    return files


def download(root, release, get=None):
    get = get or base.fetch
    zipped = get(release["zip"], MAX_DOWNLOAD)
    published = get(release["sha256"], 1000).decode("ascii", "replace").split()
    digest = published[0].lower() if published else ""
    if not re.fullmatch(r"[0-9a-f]{64}", digest):
        raise ValueError("The published checksum was not a SHA-256 digest, so the update was refused.")
    if hashlib.sha256(zipped).hexdigest() != digest:
        raise ValueError("The download did not match its published checksum, so it was refused.")
    files = unpack(bytes(zipped), release["version"])
    ready = base.folder(root) / "pending"
    shutil.rmtree(ready, ignore_errors=True)
    for name, body in files.items():
        (ready / name).parent.mkdir(parents=True, exist_ok=True)
        (ready / name).write_bytes(body)
    base.write_json(base.folder(root) / "pending.json", {"version": release["version"], "at": time.time()})
    return release["version"]


def check(root, get=None, download_now=True):
    get = get or base.fetch
    current = base.read_version(root)
    if base.is_checkout(root):
        return {"state": "checkout", "version": current, "message": "This is a copy of the project, so it does not update itself."}
    try:
        pending = base.read_json(base.folder(root) / "pending.json", {}).get("version")
        if wanted(pending, current, ()) and (base.folder(root) / "pending").is_dir():
            return {"state": "ready", "version": current, "latest": pending}
        skipped = base.read_json(base.folder(root) / "skip.json", [])
        skipped = skipped if isinstance(skipped, list) else []
        try:
            release = from_site(base.listing(root, SITE, get), current, skipped)
        except (ValueError, OSError):
            release = newest(json.loads(base.listing(root, base.RELEASES, get).decode("utf-8")), current, skipped)
        if release is None:
            return {"state": "current", "version": current}
        if not download_now:
            return {"state": "available", "version": current, "latest": release["version"]}
        download(root, release, get)
        return {"state": "ready", "version": current, "latest": release["version"]}
    except base.RateLimited as error:
        return {"state": "error", "version": current, "message": str(error), "retry_after": error.wait}
    except HTTPError as error:
        if error.code == 404:                      # named by the website before its files are published
            return {"state": "current", "version": current}
        return {"state": "error", "version": current, "message": f"GitHub answered {error.code}."}
    except (ValueError, OSError, AttributeError) as error:
        return {"state": "error", "version": current, "message": str(error)[:200]}


def inside(folder):
    return sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file())


def listed(root):
    """The files the installed version says it is made of."""
    try:
        return [n for n in (Path(root) / "FILES.txt").read_text(encoding="utf-8").splitlines() if allowed(n)]
    except OSError:
        return []


def _put(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = Path(str(target) + ".updating")
    shutil.copyfile(source, temporary)
    if target.name == "start.sh" and os.name == "posix":
        temporary.chmod(0o755)
    os.replace(temporary, target)


def _remove(root, name):
    path = Path(root) / name
    try:
        path.unlink()
        for parent in path.parents:                # folders an update emptied go too
            if parent == Path(root):
                break
            parent.rmdir()
    except OSError:
        pass


def _restore(root):
    root, previous = Path(root), base.folder(root) / "previous"
    manifest = base.read_json(base.folder(root) / "previous.json", {})
    added = [n for n in manifest.get("added", []) if allowed(n)] if isinstance(manifest, dict) else []
    for name in inside(previous) if previous.is_dir() else []:
        if allowed(name):
            _put(previous / name, root / name)
    for name in added:
        _remove(root, name)


def settle(root):
    """Run before the app starts. Puts a downloaded update in place, keeping what it changes to go back to. Returns the
    new version, or None. Never raises, because a problem here must not stop the app opening."""
    root = Path(root)
    try:
        if base.is_checkout(root):
            return None
        version = base.read_json(base.folder(root) / "pending.json", {}).get("version")
        ready = base.folder(root) / "pending"
        current = base.read_version(root)
        if not (ready.is_dir() and wanted(version, current, ())):
            return None
        names = inside(ready)
        if not all(map(allowed, names)) or (ready / "VERSION").read_text(encoding="utf-8").strip() != version:
            raise ValueError("The downloaded update did not check out.")
        gone = [n for n in listed(root) if n not in names and (root / n).is_file()]
        previous = base.folder(root) / "previous"
        shutil.rmtree(previous, ignore_errors=True)
        previous.mkdir()
        replaced = [n for n in names if (root / n).is_file()]
        for name in replaced + gone:
            (previous / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(root / name, previous / name)
        base.write_json(base.folder(root) / "previous.json", {"added": [n for n in names if n not in replaced]})
        try:
            for name in names:
                _put(ready / name, root / name)
            for name in gone:
                _remove(root, name)
        except OSError:
            _restore(root)
            raise
        base.write_json(base.folder(root) / "probation.json", {"version": version, "from": current, "at": time.time()})
        return version
    except (OSError, ValueError, AttributeError):
        return None
    finally:
        try:
            shutil.rmtree(base.folder(root) / "pending", ignore_errors=True)
            (base.folder(root) / "pending.json").unlink()
        except OSError:
            pass


def has_previous(root):
    return (Path(root) / "updates" / "previous" / "VERSION").is_file()


def rollback(root):
    """Put back the version from before the last update, and stop offering the one that was undone."""
    root = Path(root)
    if not has_previous(root):
        return None
    bad = base.read_version(root)
    _restore(root)
    if base.parse(bad):
        skipped = base.read_json(base.folder(root) / "skip.json", [])
        base.write_json(base.folder(root) / "skip.json", sorted(set((skipped if isinstance(skipped, list) else []) + [bad])))
    shutil.rmtree(base.folder(root) / "previous", ignore_errors=True)
    base.confirm(root)
    return base.read_version(root)


class Updates:
    """Looking for new versions while the app runs, and what the dashboard can ask for."""

    def __init__(self, root, settings, restart, get=None):
        self.root, self.settings, self.restart, self.get = Path(root), settings, restart, get
        self.result = {"state": "unknown"}
        self.lock = threading.Lock()
        self.stopped = threading.Event()

    def auto(self):
        return self.settings.get("updates", {}).get("auto", True) is not False

    def set_auto(self, on):
        self.settings.set("updates", {"auto": bool(on)})

    def look(self, download_now=None):
        if not base:
            return self.result
        with self.lock:
            self.result = check(self.root, self.get, self.auto() if download_now is None else download_now)
        return self.result

    def status(self):
        return dict(self.result, version=base.read_version(self.root) if base else "0.0.0", auto=self.auto(),
                    canRestart=os.environ.get("STREAM_MACHINE_LAUNCHER") == "1",
                    canGoBack=bool(base) and not base.is_checkout(self.root) and has_previous(self.root))

    def need_launcher(self):
        if os.environ.get("STREAM_MACHINE_LAUNCHER") != "1":
            raise ValueError("Close Stream Machine and open it again with Open-Stream-Machine or start.sh.")

    def update_now(self):
        self.need_launcher()
        found = self.look(download_now=True)
        if found.get("state") != "ready":
            raise ValueError(found.get("message") or "There is no newer version to put in place.")
        self.restart()

    def go_back(self):
        self.need_launcher()
        if base.is_checkout(self.root) or rollback(self.root) is None:
            raise ValueError("There is no earlier version to go back to.")
        self.restart()

    def run(self):
        wait, failures = base.first_delay(), 0
        while not self.stopped.wait(wait):
            found = self.look()
            failures = failures + 1 if found.get("state") == "error" else 0
            wait = base.next_delay(found, failures)

    def start(self):
        if base:
            threading.Thread(target=self.run, daemon=True).start()
