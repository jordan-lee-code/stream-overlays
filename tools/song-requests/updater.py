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
import random
import re
import shutil
import time
import zipfile
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener

REPO = "jordan-lee-code/stream-overlays"
RELEASES = f"https://api.github.com/repos/{REPO}/releases?per_page=30"
# The website says which version is newest, in a tiny file. It is served from a CDN with no request limit, so it is asked
# first, and GitHub's own list, which is limited to 60 requests an hour for each internet address, is the fallback.
SITE = "https://lee-it.co.uk/stream-overlays/tools/song-requests/latest.json"
DOWNLOADS = f"https://github.com/{REPO}/releases/download/"
TAG_PREFIX = "song-requests-v"

# What an update may write: plain files in the app's own folder, judged by their name and kind and not by a list, so a new release can
# add a file without every installed copy having to know its name beforehand. What can never be written is anything outside the
# folder, anything that is not a plain file, any kind of file that could run something unexpected, and the person's own data.
NO_EXTENSION = ("LICENSE", "VERSION")
EXTENSIONS = (".py", ".cmd", ".sh", ".md", ".json", ".png", ".ico", ".txt")
FILE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,60}")
# The person's own files, and the app's working files. An update never writes, replaces or removes these, whatever its case.
PROTECTED = ("config.json", "spotify-login.json", "twitch-login.json", "request-state.json", "blacklist.json")
RESERVED = {"con", "prn", "aux", "nul", *(f"com{n}" for n in range(1, 10)), *(f"lpt{n}" for n in range(1, 10))}
# A file the person may have changed. It is put in place only when it is missing, and never replaced.
IF_MISSING = ("theme.json",)
REQUIRED = ("song_requests.py", "control_panel.py", "launcher.py", "updater.py", "VERSION")
MAX_FILES = 80


def allowed_name(name):
    """True for a name an update may write: a plain file name in the app's folder, of a kind the app is made of."""
    if not isinstance(name, str) or not FILE_NAME.fullmatch(name) or name.endswith("."):
        return False
    low = name.casefold()
    if low in PROTECTED or low.endswith("-login.json") or low.startswith("bot.log") or low.endswith((".tmp", ".updating")):
        return False
    if low.split(".")[0] in RESERVED:        # names Windows reserves for devices, such as con.txt
        return False
    return name in NO_EXTENSION or low.endswith(EXTENSIONS)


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


class NotModified(Exception):
    """The server says what was fetched last time is still current."""


class RateLimited(OSError):
    """GitHub says too many requests have been made from this address. `wait` is how many seconds to leave it."""

    def __init__(self, wait):
        super().__init__("GitHub is limiting requests from this connection for now.")
        self.wait = wait


class HttpsOnly(HTTPRedirectHandler):
    """Follows redirects, but never to a plain http address, so a request that started on HTTPS cannot be sent down a road
    where someone on the way could read or change the answer."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not newurl.startswith("https://"):
            raise ValueError("The server tried to send the request to a plain HTTP address, so it was refused.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


OPENER = build_opener(HttpsOnly)


class Body(bytes):
    """What fetch returns: the bytes, and the ETag the server gave them, which can be sent back next time."""
    etag = None


def fetch(url, limit=MAX_DOWNLOAD, headers=None):
    """One HTTPS request, refusing anything larger than limit bytes. Raises NotModified for an answer to a conditional
    request that nothing has changed, and RateLimited when GitHub is limiting requests."""
    if not url.startswith("https://"):
        raise ValueError("Updates are only fetched over HTTPS.")
    request = Request(url, headers={"User-Agent": "song-requests-updater", "Accept": "application/vnd.github+json", **(headers or {})})
    try:
        with OPENER.open(request, timeout=20) as answer:
            data = Body(answer.read(limit + 1))
            data.etag = answer.headers.get("ETag")
    except HTTPError as error:
        if error.code == 304:
            raise NotModified() from None
        if error.code in (403, 429):
            reset = error.headers.get("X-RateLimit-Reset", "")
            wait = error.headers.get("Retry-After", "") or (str(int(reset) - int(time.time())) if reset.isdigit() else "")
            raise RateLimited(int(wait) if wait.lstrip("-").isdigit() else 3600) from None
        raise
    if len(data) > limit:
        raise ValueError("The download was larger than expected, so it was refused.")
    return data


def listing(root, url, get):
    """A small list or file, asked for with the ETag from last time. When nothing has changed the server answers without
    counting against GitHub's request limit, and the copy kept from last time is used."""
    cache_path = folder(root) / "listing-cache.json"
    cache = read_json(cache_path, {})
    cache = cache if isinstance(cache, dict) else {}
    kept = cache.get(url) if isinstance(cache.get(url), dict) else {}
    headers = {"If-None-Match": kept["etag"]} if kept.get("etag") and isinstance(kept.get("body"), str) else {}
    try:
        data = get(url, 400_000, headers)
    except NotModified:
        return kept["body"].encode("utf-8")
    etag = getattr(data, "etag", None)
    if etag and len(data) < 300_000:
        cache[url] = {"etag": etag, "body": bytes(data).decode("utf-8", "replace")}
        write_json(cache_path, cache)
    return data


def from_site(text, current, skipped=()):
    """The release the website's latest.json names, if it is newer, with the addresses its files are always published at."""
    try:
        version = json.loads(text).get("version")
    except (ValueError, AttributeError):
        raise ValueError("The website's version file was not readable.") from None
    number = parse(version)
    if not number or version in skipped or number <= (parse(current) or (0, 0, 0)):
        return None
    tag = TAG_PREFIX + version
    return {"version": version, "number": number, "tag": tag, "zip": f"{DOWNLOADS}{tag}/song-requests-{version}.zip",
            "sha256": f"{DOWNLOADS}{tag}/song-requests-{version}.zip.sha256"}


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
        if not allowed_name(name):
            raise ValueError(f"The update holds a file it should not ({name[:60]}), so it was refused.")
        if info.file_size > MAX_FILE:
            raise ValueError(f"{name} was larger than expected, so the update was refused.")
        total += info.file_size
        files[name] = archive.read(info)
    if total > MAX_DOWNLOAD * 2 or len(files) > MAX_FILES or any(name not in files for name in REQUIRED):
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
    "available" is a newer version that has been found and not downloaded, and "ready" one that is downloaded. After an
    error, "retry_after" may say how many seconds GitHub asked for."""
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
                skipped = skipped if isinstance(skipped, list) else []
                try:
                    release = from_site(listing(root, SITE, get), current, skipped)
                except (ValueError, OSError):
                    # The website could not say, so ask GitHub's own list instead.
                    release = newest(json.loads(listing(root, RELEASES, get).decode("utf-8")), current, skipped)
                if release is None:
                    result = {"state": "current", "version": current}
                elif download_now:
                    download(root, release, get)
                    result = {"state": "ready", "version": current, "latest": release["version"]}
                else:
                    result = {"state": "available", "version": current, "latest": release["version"]}
        except RateLimited as error:
            result = {"state": "error", "version": current, "message": str(error), "retry_after": error.wait}
        except HTTPError as error:
            # A version the website names but whose files are not published yet is not an error, only not here yet.
            result = ({"state": "current", "version": current} if error.code == 404
                      else {"state": "error", "version": current, "message": f"GitHub answered {error.code}."})
        except (ValueError, OSError) as error:
            result = {"state": "error", "version": current, "message": str(error)[:200]}
    write_json(folder(root) / "last-check.json", {**result, "at": time.time() if now is None else now})
    return result


HOUR = 3600


def first_delay(rand=random.random):
    """Seconds before the first check after the app opens: a few, and spread out, so apps opened together do not all ask together."""
    return 4 + 20 * rand()


def next_delay(result, failures, rand=random.random):
    """Seconds until the next check. An hour when all is well, spread by a random fifteen per cent either way so apps that were
    opened together drift apart. After errors it backs off, doubling up to six hours, and never asks sooner than GitHub said."""
    delay = HOUR
    if result.get("state") == "error":
        delay = min(6 * HOUR, HOUR * 2 ** min(max(failures, 1), 3))
        delay = max(delay, min(6 * HOUR, int(result.get("retry_after") or 0)))
    return delay * (0.85 + 0.3 * rand())


def _put(source, target):
    temporary = Path(str(target) + ".updating")
    shutil.copyfile(source, temporary)
    if target.name == "start.sh" and os.name == "posix":
        temporary.chmod(0o755)
    os.replace(temporary, target)


def _restore(root):
    """Put back what the last update replaced, and take away what it added. The manifest says which; a copy kept by an older
    version of the updater has none, and then every file it kept is put back."""
    root, previous = Path(root), folder(root) / "previous"
    manifest = read_json(folder(root) / "previous.json", {})
    added = [name for name in manifest.get("added", []) if allowed_name(name)] if isinstance(manifest, dict) else []
    for path in sorted(previous.iterdir()) if previous.is_dir() else []:
        if path.is_file() and allowed_name(path.name):
            _put(path, root / path.name)
    for name in added:
        try:
            (root / name).unlink()
        except OSError:
            pass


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
        names = sorted(path.name for path in ready.iterdir())
        if not all(allowed_name(name) for name in names) or (ready / "VERSION").read_text(encoding="utf-8").strip() != version:
            raise ValueError("The downloaded update did not check out.")
        names = [name for name in names if not (name in IF_MISSING and (root / name).exists())]
        previous = folder(root) / "previous"
        shutil.rmtree(previous, ignore_errors=True)
        previous.mkdir()
        replaced = [name for name in names if (root / name).is_file()]
        for name in replaced:
            shutil.copyfile(root / name, previous / name)
        write_json(folder(root) / "previous.json", {"replaced": replaced, "added": [name for name in names if name not in replaced]})
        try:
            for name in names:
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
    try:
        (folder(root) / "previous.json").unlink()
    except OSError:
        pass
    confirm(root)
    return restored
