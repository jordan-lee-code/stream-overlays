"""A backup made by itself: when the app opens and then once a day, kept beside your files, with the oldest dropped. It is
the same kind of file as a backup made by hand, so it holds no sign-ins."""
import re
import threading
import time
from pathlib import Path

import backup

KEEP = 14
EVERY = 24 * 3600
SOON = 20 * 3600                # a new one is not made if the last is younger than this, however often the app is opened
NAME = re.compile(r"^auto-\d{8}-\d{6}\.zip$")


class AutoBackup:
    def __init__(self, folder, settings, clock=time.time):
        self.data, self.folder, self.settings, self.clock = Path(folder), Path(folder) / "backups", settings, clock
        self.lock, self.stopped = threading.Lock(), threading.Event()
        self.problem = ""

    def on(self):
        return self.settings.get("autobackup", True) is not False

    def turn(self, on):
        self.settings.set("autobackup", bool(on))

    def kept(self):
        """The backups held, newest first."""
        found = [p for p in self.folder.glob("auto-*.zip") if NAME.match(p.name)] if self.folder.is_dir() else []
        return [{"name": p.name, "at": round(p.stat().st_mtime), "size": p.stat().st_size}
                for p in sorted(found, key=lambda p: p.name, reverse=True)]

    def path(self, name):
        if not NAME.match(str(name)) or not (self.folder / name).is_file():
            raise KeyError(name)
        return self.folder / name

    def make(self):
        with self.lock:
            self.folder.mkdir(parents=True, exist_ok=True)
            now = self.clock()
            name = "auto-" + time.strftime("%Y%m%d-%H%M%S", time.localtime(now)) + ".zip"
            part = self.folder / (name + ".part")
            part.write_bytes(backup.make(self.data, videos=False))       # fourteen copies of a video add up
            part.replace(self.folder / name)
            for old in self.kept()[KEEP:]:
                (self.folder / old["name"]).unlink()
            return name

    def due(self):
        newest = self.kept()[:1]
        return self.on() and (not newest or self.clock() - newest[0]["at"] >= SOON)

    def look(self):
        try:
            if self.due():
                self.make()
            self.problem = ""
        except (OSError, ValueError) as error:
            self.problem = f"The automatic backup could not be made: {error}"

    def status(self):
        return {"on": self.on(), "kept": self.kept(), "problem": self.problem}

    def start(self):
        def run():
            wait = 20                          # a little after opening, when nothing else is busy
            while not self.stopped.wait(wait):
                self.look()
                wait = 3600
        threading.Thread(target=run, daemon=True).start()
