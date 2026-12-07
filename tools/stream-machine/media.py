"""Bringing sounds, pictures and videos in, however they arrive, and keeping the files folder tidy.

Each is given a name in kebab case, and a sound or video can be trimmed to the part worth playing: only where to start and
stop is kept, so the file itself stays whole, and every player in the app follows it.

A file or folder put straight into the files folder is noticed, and finishing it puts it to use where it was put: a walk-on
folder is that person's, a bit amount folder is that amount's, and a sound can be given a chat command. What was already
there the first time is left as it is."""
import threading
from pathlib import Path
from urllib.parse import unquote

import assets
import walkons

TRIMS, SEEN = "trims", "media_seen"
LONGEST = 36000


class Imports:
    def __init__(self, settings, kept, walks, bot, add_amount, amounts, check_words):
        self.settings, self.kept, self.walks, self.bot = settings, kept, walks, bot
        self.add_amount, self.amounts, self.check_words = add_amount, amounts, check_words
        self.lock = threading.RLock()
        self.sizes = {}                                # as the folder was last looked at, to tell a copy has finished

    def path(self, url):
        """The file an address names, or None."""
        if not str(url).startswith("/assets/"):
            return None
        return self.kept.find([unquote(part) for part in str(url)[len("/assets/"):].split("/")])

    # ---- trimming --------------------------------------------------------------------------------------------------

    def trims(self):
        return self.settings.get(TRIMS, {})

    def trim_of(self, url):
        found = self.trims().get(url)
        return {"start": found[0], "end": found[1]} if found else {}

    def trim(self, url, start, end):
        """Keeps the part of a file that is to play. Nothing given means all of it, and an end of 0 is its end."""
        if not self.path(url):
            raise ValueError("That file is not in the folder any more.")
        times = []
        for value in (start, end):
            if not isinstance(value, (int, float)) or isinstance(value, bool) or not 0 <= value <= LONGEST:
                raise ValueError("Give where it starts and stops, in seconds.")
            times.append(round(float(value), 2))
        if times[1] and times[1] - times[0] < 0.5:
            raise ValueError("Leave at least half a second to play.")
        with self.lock:
            trims = self.trims()
            if any(times):
                trims[url] = times
            else:
                trims.pop(url, None)
            self.settings.set(TRIMS, trims)
        return self.trim_of(url)

    def cut(self, url, start, end, cutter):
        """Stores the file as just the part kept. Its address is the same, and it no longer needs a trim."""
        self.trim(url, start, end)
        found = self.trim_of(url)
        path = self.path(url)
        if not found:
            return
        cutter.cut(path, self.kept.root(), found["start"], found["end"])
        self.trim(url, 0, 0)

    # ---- what has been seen ------------------------------------------------------------------------------------------

    def look(self):
        """The files and the section folders there are now: ({address: (parts, size)}, {"Walk-ons/name", ...})."""
        root, files, folders = self.kept.root(), {}, set()
        for relative in self.kept.files():
            parts = Path(relative).parts
            try:
                size = root.joinpath(*parts).stat().st_size
            except OSError:
                continue
            files[self.kept.url(root.joinpath(*parts))] = (parts, size)
        for top in ("Walk-ons", "Bit alerts"):
            try:
                folders |= {f"{top}/{p.name}" for p in (root / top).iterdir() if p.is_dir() and not p.name.startswith(".")}
            except OSError:
                pass
        return files, folders

    def seen(self):
        """What has been seen in this folder, taking all of it as seen the first time."""
        found = self.settings.get(SEEN, {})
        if found.get("root") != str(self.kept.root()):
            files, folders = self.look()
            found = {"root": str(self.kept.root()), "files": sorted(files), "folders": sorted(folders)}
            self.settings.set(SEEN, found)
        return found

    def mark(self, url):
        """Notes a file as dealt with, so it is not asked about."""
        with self.lock:
            found = self.seen()
            if url not in found["files"]:
                found["files"].append(url)
                self.settings.set(SEEN, found)

    def new(self):
        """Files that have arrived and not been finished. One still being copied waits until it has stopped growing. New
        walk-on and bit amount folders are put to use as they are found."""
        with self.lock:
            if not self.kept.there():
                return []
            found = self.seen()
            files, folders = self.look()
            arrived = folders - set(found["folders"])
            for folder in sorted(arrived):
                self.adopt(folder)                         # this can rename a folder, so look again after
            if arrived:
                files, folders = self.look()
            before, self.sizes = self.sizes, {url: size for url, (_, size) in files.items()}
            after = {"root": found["root"], "files": [u for u in found["files"] if u in files], "folders": sorted(folders)}
            if after != found:                             # what is taken away is forgotten, so putting it back is new
                self.settings.set(SEEN, after)
            waiting = set(files) - set(after["files"])
            return [self.describe(url, files[url][0]) for url in sorted(waiting) if files[url][1] and before.get(url) == files[url][1]]

    def adopt(self, folder):
        top, name = folder.split("/", 1)
        try:
            if top == "Walk-ons" and walkons.LOGIN.match(name.lower()):
                if name != name.lower():                   # a person's folder is named as their login is
                    (self.kept.root() / top / name).rename(self.kept.root() / top / name.lower())
                self.person(name.lower())
            elif top == "Bit alerts" and name.isascii() and name.isdigit() and 0 < int(name) <= 1000000:
                if int(name) not in self.amounts():
                    self.add_amount(int(name))
        except (OSError, ValueError):
            pass                                           # a folder that cannot be used yet is simply a folder

    def person(self, login, key="", url=""):
        """Gives somebody a walk-on if they have none, and fills the empty place a file is for."""
        config = self.walks.config()
        found = next((p for p in config["people"] if p["login"] == login), None)
        if not found:
            found = dict(walkons.USUAL, login=login, on=True)
            config["people"].append(found)
        used = bool(key and not found[key])
        if used:
            found[key] = url
        self.walks.save(config)
        return used

    def describe(self, url, parts):
        section, who = "files", ""
        if parts[0] == "Walk-ons" and len(parts) > 2:
            section, who = "walkons", parts[1]
        elif parts[0] == "Bit alerts" and len(parts) > 2:
            section, who = "bitalerts", parts[1]
        elif parts[0] == "Sounds":
            section = "sounds"
        return {"url": url, "name": parts[-1], "section": section, "who": who}

    # ---- finishing one -------------------------------------------------------------------------------------------------

    def rename(self, url, to):
        """Gives a file a name in kebab case, keeping its kind. Everything that pointed at it points at it still."""
        old = self.path(url)
        if not old:
            raise ValueError("That file is not in the folder any more.")
        stem, suffix = assets.kebab(Path(str(to).replace("\\", "/")).stem), old.suffix.lower()
        for number in range(1, 1000):
            new = old.with_name(f"{stem}{suffix}" if number == 1 else f"{stem}-{number}{suffix}")
            if new.name == old.name or not new.exists() or (new.name.lower() == old.name.lower() and new.samefile(old)):
                break
        else:
            raise ValueError("There are too many files by that name.")
        if new.name == old.name:
            return url, old.name
        relative = self.kept.url(old).rsplit("/", 1)[0]
        try:
            old.rename(new)
        except OSError:
            raise ValueError("The file could not be renamed. Close anything that has it open and try again.") from None
        renamed = f"{relative}/{self.kept.url(new).rsplit('/', 1)[1]}"
        self.repoint(url, renamed)
        return renamed, new.name

    def repoint(self, old, new):
        def swap(value):
            if isinstance(value, dict):
                return {swap(k): swap(v) for k, v in value.items()}
            if isinstance(value, list):
                return [swap(v) for v in value]
            return new if value == old else value
        with self.settings.lock:
            for key in list(self.settings.data):
                value = self.settings.get(key)
                changed = swap(value)
                if changed != value:
                    self.settings.set(key, changed)

    def delete(self, url):
        """Removes a file from the computer, and from everything that used it."""
        path = self.path(url)
        if not path:
            raise ValueError("That file is not in the folder any more.")
        try:
            path.unlink()
        except OSError:
            raise ValueError("The file could not be deleted. Close anything that has it open and try again.") from None
        with self.lock:
            trims = self.trims()
            if trims.pop(url, None) is not None:
                self.settings.set(TRIMS, trims)
            recent = self.settings.get("bitalerts_recent", [])
            if recent:
                self.settings.set("bitalerts_recent", [r for r in recent if r.get("alert", {}).get("media") != url])
            self.repoint(url, "")
            config = self.bot.config()                     # a command that only played it has nothing left to do
            kept = [c for c in config["commands"] if c.get("reply") or c.get("sound")]
            if len(kept) != len(config["commands"]):
                self.bot.save(dict(config, commands=kept))

    def finish(self, url, to="", command=""):
        """Names a file that arrived by itself and puts it to use. No name keeps the one it has."""
        found = self.path(url)
        if not found:
            raise ValueError("That file is not in the folder any more.")
        command = str(command).strip().lower()
        if command:
            command = command if command.startswith("!") else "!" + command
            self.check_words([command], "")
        with self.lock:
            name = found.name
            if to:
                url, name = self.rename(url, to)
            about = self.describe(url, [unquote(p) for p in url[len("/assets/"):].split("/")])
            said = ""
            if about["section"] == "walkons" and walkons.LOGIN.match(about["who"]):
                key = "sound" if found.suffix.lower() in assets.SOUND else "picture"
                if self.person(about["who"], key, url):
                    said = f"It is now {about['who']}'s walk-on."
                else:
                    said = f"{about['who']} already has a {'track' if key == 'sound' else 'picture'}. Choose this one on the Walk-ons page if you want it."
            elif about["section"] == "bitalerts" and about["who"].isdigit() and int(about["who"]) not in self.amounts():
                self.add_amount(int(about["who"]))
            elif about["section"] == "sounds" and command:
                config = self.bot.config()
                config["commands"] = config["commands"] + [{"name": command, "reply": "", "sound": url}]
                self.bot.save(config)
                said = f"{command} now plays it."
            self.mark(url)
        return {"url": url, "name": name, "said": said}
