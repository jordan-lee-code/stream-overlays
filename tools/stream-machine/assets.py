"""The one folder where Stream Machine looks for sounds, pictures and videos, kept in order for you.

You choose where it is. Inside it are folders for each kind of use, made as they are needed: a person's walk-on files go in a
folder with their name, and an overlay's in one with its name. Anything you drop into any of them yourself can be picked in
the app straight away. Files are only ever added: nothing here is moved or deleted for you, and a file is only renamed when
you give it a name."""
import filecmp
import os
import re
import unicodedata
import shutil
import tempfile
from pathlib import Path
from urllib.parse import quote

SOUND = (".mp3", ".wav", ".ogg", ".m4a")
PICTURE = (".png", ".jpg", ".jpeg", ".gif", ".webp")
VIDEO = (".mp4", ".webm")
EVERY = SOUND + PICTURE + VIDEO
KINDS = {"sound": SOUND + (".webm",), "picture": PICTURE + VIDEO, "any": EVERY}
TOP = ("Sounds", "Pictures", "Videos", "Walk-ons", "Rewards", "Bit alerts", "Overlays")
NOTE = "Read me.txt"
WORDS = """Stream Machine looks here for your sounds, pictures and videos.

Sounds      sounds for chat commands
Pictures    pictures to use anywhere
Videos      video clips to use anywhere
Walk-ons    a folder for each person with a walk-on, named after them
Rewards     what channel point rewards play and show
Bit alerts  a folder for each amount of bits, such as 101, holding what plays for it
Overlays    a folder for each overlay you have given a file of its own

Drop files into any of these yourself and they can be picked in the app straight away.
"""
NEAR = {"bitalerts": "Bit alerts", "rewards": "Rewards", "sounds": "Sounds"}
MOST = 3000                    # files listed
DEEP = 4                       # folders within folders looked into
LARGEST = 200 * 1024 * 1024    # a file added by hand that is bigger than this is not played
URL = r"/assets/(?:[A-Za-z0-9_.~%-]+/){0,4}[A-Za-z0-9_.~%-]+\.[A-Za-z0-9]+"
RESERVED = {"con", "prn", "aux", "nul"} | {f"{kind}{n}" for kind in ("com", "lpt") for n in range(1, 10)}


def tidy_name(text, fallback="file", longest=60):
    """A name that every computer will take as a file or folder, kept as close to what was given as that allows."""
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "-", str(text)).strip(" .-")[:longest].strip(" .-")
    if not name:
        return fallback
    return f"{fallback}-{name}" if name.split(".")[0].lower() in RESERVED else name


def kebab(text, fallback="video"):
    """A name in lower case with hyphens between its words, such as two-bros-hot-tub."""
    name = "".join(c for c in unicodedata.normalize("NFKD", str(text)) if not unicodedata.combining(c))
    name = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "-", re.sub(r"['\u2019]", "", name)).lower()
    return tidy_name(re.sub(r"[\W_]+", "-", name).strip("-")[:60].strip("-"), fallback)


class Assets:
    def __init__(self, data_folder, settings):
        self.data, self.settings = Path(data_folder), settings

    def usual(self):
        return self.data / "assets"

    def chosen(self):
        return str(self.settings.get("assets", "") or "")

    def root(self):
        return Path(self.chosen()) if self.chosen() else self.usual()

    def there(self):
        return self.root().is_dir()

    def prepare(self):
        """Makes the folders. A chosen folder that has gone missing, such as a drive that is unplugged, is left alone rather
        than made again somewhere it should not be."""
        root = self.root()
        if self.chosen() and not root.is_dir():
            return False
        for name in TOP:
            (root / name).mkdir(parents=True, exist_ok=True)
        if not (root / NOTE).exists():
            (root / NOTE).write_text(WORDS, encoding="utf-8")
        return True

    def folder(self, purpose, suffix, names=lambda ident: ident):
        """Where a file added for a purpose belongs: "sounds", "rewards", "walkons:name", "overlay:id", or nothing, when
        its kind decides. The folder is made if it is not there."""
        what, _, which = str(purpose).partition(":")
        if what == "walkons":
            login = which.strip().lstrip("@").lower()
            parts = ("Walk-ons", login) if re.fullmatch(r"[a-z0-9_]{1,25}", login) else ("Walk-ons",)
        elif what == "overlay" and which:
            parts = ("Overlays", tidy_name(names(which), "Overlay"))
        elif what in ("sounds", "rewards"):
            parts = (what.title(),)
        elif what == "bitalerts":
            parts = ("Bit alerts", str(int(which))) if which.isascii() and which.isdigit() and 0 < int(which) <= 1000000 else ("Bit alerts",)
        else:
            parts = ("Sounds" if suffix in SOUND else "Pictures" if suffix in PICTURE else "Videos",)
        if not self.prepare():
            raise ValueError(f"The files folder is not there: {self.root()}. Plug its drive back in, or choose another on the Files page.")
        found = self.root().joinpath(*parts)
        found.mkdir(parents=True, exist_ok=True)
        return found

    def person(self, login):
        if self.prepare() and re.fullmatch(r"[a-z0-9_]{1,25}", login):
            (self.root() / "Walk-ons" / login).mkdir(parents=True, exist_ok=True)

    def url(self, path):
        return "/assets/" + "/".join(quote(part, safe="") for part in path.relative_to(self.root()).parts)

    def add(self, given, body, purpose="", names=lambda ident: ident):
        """Keeps a file under its name in kebab case. The same file again is not kept twice, and a different one by a name
        already there is numbered."""
        given = Path(str(given).replace("\\", "/")).name
        suffix = Path(given).suffix.lower()
        if suffix not in EVERY:
            raise ValueError("Sounds can be mp3, wav, ogg, m4a or webm files, pictures png, jpg, gif or webp, and videos mp4 or webm.")
        folder, stem = self.folder(purpose, suffix, names), kebab(Path(given).stem, "file")
        for number in range(1, 1000):
            path = folder / (f"{stem}{suffix}" if number == 1 else f"{stem}-{number}{suffix}")
            try:
                with open(path, "xb") as out:
                    out.write(body)
                return self.url(path)
            except FileExistsError:
                if path.is_file() and path.stat().st_size == len(body) and path.read_bytes() == body:
                    return self.url(path)
        raise ValueError("There are too many files by that name.")

    def find(self, parts):
        """The file an address names, or None. Nothing outside the folder is ever opened, whatever the address or a link
        inside the folder says."""
        if not parts or any(not p or p.startswith(".") or "/" in p or "\\" in p or "\0" in p for p in parts):
            return None
        try:
            root = self.root().resolve()
            path = root.joinpath(*parts).resolve()
            if path.suffix.lower() not in EVERY or root not in path.parents or not path.is_file() or path.stat().st_size > LARGEST:
                return None
        except (OSError, ValueError, RuntimeError):
            return None
        return path

    def files(self):
        """Every sound, picture and video in the folder, as paths within it."""
        root, found = self.root(), []
        for here, folders, names in os.walk(root):                  # links to folders are not followed
            depth = len(Path(here).relative_to(root).parts)
            folders[:] = sorted(f for f in folders if not f.startswith(".") and depth < DEEP)
            for name in sorted(names):
                if not name.startswith(".") and Path(name).suffix.lower() in EVERY:
                    found.append(Path(here, name).relative_to(root))
                    if len(found) >= MOST:
                        return found
        return found

    def listing(self, kind="any", purpose=""):
        """What can be picked, with what is in the folder for this purpose first."""
        wanted = KINDS.get(kind, EVERY)
        what, _, which = str(purpose).partition(":")
        near = ("Walk-ons/" + which.lower().lstrip("@")) if what == "walkons" and which else (f"Bit alerts/{which}" if what == "bitalerts" and which else NEAR.get(what, ""))
        out = [{"url": self.url(self.root() / path), "name": path.name, "folder": "/".join(path.parts[:-1])}
               for path in self.files() if path.suffix.lower() in wanted]
        return sorted(out, key=lambda f: (not near or f["folder"].lower() != near.lower(), f["folder"].lower(), f["name"].lower()))

    def choose(self, text, bring=True):
        """Looks in another folder from now on, making it and its folders. With `bring`, files the new one has not got are
        copied into it, so that nothing set up already goes quiet. Returns how many were copied."""
        text = str(text).strip()
        new = Path(os.path.expanduser(text)) if text else self.usual()
        if not new.is_absolute():
            raise ValueError("Give the whole path of the folder, such as one beginning with your home folder.")
        new = Path(os.path.normpath(new))
        if new == Path(new.anchor) or new == Path.home() or new in Path.home().parents:
            raise ValueError("Choose a folder of its own, not your whole home folder or drive.")
        if new.exists() and not new.is_dir():
            raise ValueError("That is a file, not a folder.")
        old, mine = self.root(), self.files() if self.there() else []
        if new != old and (old in new.parents or new in old.parents):
            raise ValueError("The new folder cannot be inside the old one, or hold it.")
        try:
            new.mkdir(parents=True, exist_ok=True)
            self.settings.set("assets", "" if new == self.usual() else str(new))
            self.prepare()
        except OSError as error:
            raise ValueError(f"That folder could not be used: {error.strerror or error}") from None
        copied = 0
        if bring and new != old:
            for path in mine:
                target = new / path
                if target.exists() and (not target.is_file() or filecmp.cmp(old / path, target, shallow=False)):
                    continue
                if not target.exists():                              # never over something already there
                    target.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(old / path, target)
                    copied += 1
        return copied

    def status(self):
        home = Path.home()
        documents = home / "Documents"
        return {"folder": str(self.root()), "chosen": bool(self.chosen()), "there": self.there(),
                "suggested": str((documents if documents.is_dir() else home) / "Stream Machine"), "folders": list(TOP)}


def folders(text):
    """The folders inside a folder, for choosing one. Only names of folders are ever given, and only from the places people
    keep files: their own folder and drives. Anywhere else can still be typed in."""
    home = str(Path.home())
    drives = [f"{letter}:\\" for letter in "ABCDEFGHIJKLMNOPQRSTUVWXYZ"] if os.name == "nt" else ["/media", "/mnt", "/run/media", "/Volumes"]
    wanted = os.path.join(os.path.normpath(os.path.expanduser(str(text).strip() or home)), "")
    chosen = home
    for place in [home, tempfile.gettempdir(), *drives]:
        if wanted.startswith(os.path.join(place, "")):
            chosen = os.path.normpath(wanted)
    path = Path(chosen)
    if not path.is_dir():
        path = Path(home)
    try:
        inside = sorted((p.name for p in path.iterdir() if not p.name.startswith(".") and p.is_dir()), key=str.lower)[:500]
    except OSError:
        inside = []
    return {"path": str(path), "parent": str(path.parent) if path.parent != path else "", "folders": inside, "separator": os.sep}
