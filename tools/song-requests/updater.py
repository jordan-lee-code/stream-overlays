"""Keeps the song request app up to date, quietly and carefully.

A new version is looked for on this repository's GitHub releases, downloaded in the background, checked, and put
in place the next time the app is opened with the bot stopped, so a stream is never interrupted. The old version is
kept, so a bad update can be undone, and one that will not even start is undone by itself.

What is trusted is the repository's own GitHub releases, over HTTPS, and only a file whose SHA-256 matches the
digest published beside it. Nothing else is downloaded, nothing outside the list of files below is ever written,
and none of the person's own files (settings, sign-ins, blocked songs, theme) is ever touched.

Only the Python standard library is used, so this file can run before anything else in the app is trusted."""
import hashlib
import io
import json
import os
import re
import shutil
import time
import zipfile
from pathlib import Path
from urllib.request import Request, urlopen

REPO = "jordan-lee-code/stream-overlays"
RELEASES = f"https://api.github.com/repos/{REPO}/releases?per_page=30"
DOWNLOADS = f"https://github.com/{REPO}/releases/download/"
TAG_PREFIX = "song-requests-v"

# The only files an update may replace. The person's own files are never in this list.
CODE = ("song_requests.py", "control_panel.py", "launcher.py", "updater.py", "VERSION", "README.md", "LICENSE",
        "Open-Song-Requests.cmd", "Run-Bot.cmd", "Create-Desktop-Shortcut.cmd", "start.sh",
        "icon.png", "icon.ico", "config.example.json")
# Files the person may have changed. They are put in place only when they are missing, and never replaced.
IF_MISSING = ("theme.json",)
ALLOWED = frozenset(CODE) | frozenset(IF_MISSING)

MAX_DOWNLOAD = 5_000_000        # bytes, for the zip
MAX_FILE = 2_000_000            # bytes, for any one file inside it
PROBATION_SECONDS = 20          # a new version that runs this long without crashing is kept

VERSION_TEXT = re.compile(r"\d+\.\d+\.\d+")


def parse(text):
    """(major, minor, patch) for a plain three-number version, else None. Pre-release suffixes are refused."""
    text = str(text or "").strip()
    return tuple(int(part) for part in text.split(".")) if VERSION_TEXT.fullmatch(text) else None


def read_version(root):
    try:
        text = (Path(root) / "VERSION").read_text(encoding="utf-8").strip()
    except OSError:
        return "0.0.0"
    return text if parse(text) else "0.0.0"


def folder(root):
    path = Path(root) / "updates"
    path.mkdir(exist_ok=True)
    return path


def read_json(path, default):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def write_json(path, data):
    temporary = Path(str(path) + ".tmp")
    temporary.write_text(json.dumps(data, indent=2), encoding="utf-8")
    os.replace(temporary, path)


def is_checkout(root):
    """True inside a clone of the repository, where someone is working on the code and an update must not replace it."""
    here = Path(root).resolve()
    return (here / ".git").exists() or (here.parent.name == "tools" and (here.parent.parent / ".git").exists())


def fetch(url, limit=MAX_DOWNLOAD):
    """One HTTPS request, refusing anything larger than limit bytes."""
    if not url.startswith("https://"):
        raise ValueError("Updates are only fetched over HTTPS.")
    request = Request(url, headers={"User-Agent": "song-requests-updater", "Accept": "application/vnd.github+json"})
    with urlopen(request, timeout=20) as answer:
        data = answer.read(limit + 1)
    if len(data) > limit:
        raise ValueError("The download was larger than expected, so it was refused.")
    return data


def newest(releases, current, skipped=()):
    """The release with the highest version above current, among stable ones from this app's own tags, or None."""
    best = None
    for release in releases if isinstance(releases, list) else []:
        if not isinstance(release, dict) or release.get("draft") or release.get("prerelease"):
            continue
        tag = str(release.get("tag_name", ""))
        number = parse(tag[len(TAG_PREFIX):]) if tag.startswith(TAG_PREFIX) else None
        text = ".".join(map(str, number)) if number else ""
        if not number or text in skipped or number <= (parse(current) or (0, 0, 0)):
            continue
        zip_name, sum_name = f"song-requests-{text}.zip", f"song-requests-{text}.zip.sha256"
        links = {}
        assets = release.get("assets")
        for asset in assets if isinstance(assets, list) else []:
            if not isinstance(asset, dict):
                continue
            url, name = str(asset.get("browser_download_url", "")), asset.get("name")
            if name in (zip_name, sum_name) and url == f"{DOWNLOADS}{tag}/{name}":
                links[name] = url
        if zip_name in links and sum_name in links and (best is None or number > best["number"]):
            best = {"version": text, "number": number, "tag": tag, "zip": links[zip_name], "sha256": links[sum_name]}
    return best


def unpack(data, version):
    """The files in a downloaded zip as {name: bytes}, or a ValueError saying why it was refused. Every name has to be
    a plain file name from the allowed list, so nothing can be written anywhere else."""
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise ValueError("The download was not a zip file.") from None
    files, total = {}, 0
    for info in archive.infolist():
        name = info.filename
        if info.is_dir():
            continue
        if name not in ALLOWED:
            raise ValueError(f"The update holds a file it should not ({name[:60]}), so it was refused.")
        if info.file_size > MAX_FILE:
            raise ValueError(f"{name} was larger than expected, so the update was refused.")
        total += info.file_size
        files[name] = archive.read(info)
    if total > MAX_DOWNLOAD * 2 or any(name not in files for name in ("song_requests.py", "control_panel.py", "launcher.py", "updater.py", "VERSION")):
        raise ValueError("The update was missing files, so it was refused.")
    if files["VERSION"].decode("utf-8", "replace").strip() != version:
        raise ValueError("The update's version did not match its release, so it was refused.")
    for name, body in files.items():
        if name.endswith(".py"):
            try:
                compile(body, name, "exec")      # a syntax error is found now, and nothing is run
            except (SyntaxError, ValueError):
                raise ValueError(f"{name} in the update is not valid Python, so it was refused.") from None
    return files


def download(root, release, get=fetch):
    """Download and check a release, and leave it ready to install. Raises ValueError, or OSError for a network problem."""
    zipped = get(release["zip"])
    wanted = get(release["sha256"], 1000).decode("ascii", "replace").split()
    digest = wanted[0].lower() if wanted else ""
    if not re.fullmatch(r"[0-9a-f]{64}", digest):
        raise ValueError("The published checksum was not a SHA-256 digest, so the update was refused.")
    if hashlib.sha256(zipped).hexdigest() != digest:
        raise ValueError("The download did not match its published checksum, so it was refused.")
    files = unpack(zipped, release["version"])
    ready = folder(root) / "pending"
    shutil.rmtree(ready, ignore_errors=True)
    ready.mkdir()
    for name, body in files.items():
        (ready / name).write_bytes(body)
    write_json(folder(root) / "pending.json", {"version": release["version"], "at": time.time()})
    return release["version"]


def check(root, get=fetch, download_now=True, now=None):
    """Look for a newer version, and download it when download_now is set. Returns a dict for the app to show:
    {"state": "current"|"available"|"ready"|"checkout"|"error", "version": ..., "latest": ..., "message": ...}.
    "available" is a newer version that has been found and not downloaded, and "ready" one that is downloaded."""
    current = read_version(root)
    if is_checkout(root):
        result = {"state": "checkout", "version": current, "message": "This is a copy of the repository, so it does not update itself."}
    else:
        pending = read_json(folder(root) / "pending.json", {})
        try:
            if parse(pending.get("version")) and parse(pending["version"]) > parse(current) and (folder(root) / "pending").is_dir():
                result = {"state": "ready", "version": current, "latest": pending["version"]}
            else:
                skipped = read_json(folder(root) / "skip.json", [])
                release = newest(json.loads(get(RELEASES).decode("utf-8")), current, skipped if isinstance(skipped, list) else [])
                if release is None:
                    result = {"state": "current", "version": current}
                elif download_now:
                    download(root, release, get)
                    result = {"state": "ready", "version": current, "latest": release["version"]}
                else:
                    result = {"state": "available", "version": current, "latest": release["version"]}
        except (ValueError, OSError) as error:
            result = {"state": "error", "version": current, "message": str(error)[:200]}
    write_json(folder(root) / "last-check.json", {**result, "at": time.time() if now is None else now})
    return result


def _put(source, target):
    temporary = Path(str(target) + ".updating")
    shutil.copyfile(source, temporary)
    if target.name == "start.sh" and os.name == "posix":
        temporary.chmod(0o755)
    os.replace(temporary, target)


def _restore(root):
    previous = folder(root) / "previous"
    for name in CODE:
        if (previous / name).is_file():
            _put(previous / name, Path(root) / name)


def settle(root):
    """Run before the app starts. Puts a downloaded update in place, keeping the old files to go back to. Returns the
    new version, or None. Never raises, because a problem here must not stop the app opening."""
    root = Path(root)
    try:
        if is_checkout(root):
            return None
        pending = read_json(folder(root) / "pending.json", {})
        ready = folder(root) / "pending"
        current = read_version(root)
        version = pending.get("version")
        if not (ready.is_dir() and parse(version) and parse(version) > parse(current)):
            return None
        names = {path.name for path in ready.iterdir()}
        if not names <= ALLOWED or (ready / "VERSION").read_text(encoding="utf-8").strip() != version:
            raise ValueError("The downloaded update did not check out.")
        previous = folder(root) / "previous"
        shutil.rmtree(previous, ignore_errors=True)
        previous.mkdir()
        for name in CODE:
            if (root / name).is_file():
                shutil.copyfile(root / name, previous / name)
        try:
            for name in sorted(names):
                if name in IF_MISSING and (root / name).exists():
                    continue
                _put(ready / name, root / name)
        except OSError:
            _restore(root)
            raise
        write_json(folder(root) / "probation.json", {"version": version, "from": current, "at": time.time()})
        return version
    except (OSError, ValueError):
        pass
    finally:
        shutil.rmtree(folder(root) / "pending", ignore_errors=True)
        try:
            (folder(root) / "pending.json").unlink()
        except OSError:
            pass
    return None


def on_probation(root):
    return (folder(root) / "probation.json").is_file()


def confirm(root):
    """The new version has run well enough to keep."""
    try:
        (folder(root) / "probation.json").unlink()
    except OSError:
        pass


def has_previous(root):
    return (folder(root) / "previous" / "VERSION").is_file()


def rollback(root, remember=True):
    """Put back the version that was in place before the last update, and stop offering the one that was undone.
    Returns the version restored, or None when there is nothing to go back to."""
    root = Path(root)
    if not has_previous(root):
        return None
    bad = read_version(root)
    _restore(root)
    restored = read_version(root)
    if remember and parse(bad):
        skipped = read_json(folder(root) / "skip.json", [])
        write_json(folder(root) / "skip.json", sorted(set((skipped if isinstance(skipped, list) else []) + [bad])))
    shutil.rmtree(folder(root) / "previous", ignore_errors=True)
    confirm(root)
    return restored
