"""Storing a trimmed sound or video as just the part that was kept, which makes it smaller and lighter to play.

This needs FFmpeg. The computer's own is used if it has one; otherwise one can be downloaded when asked, checked before
use. The original is never thrown away: it is moved to a hidden ".originals" folder inside the files folder."""
import gzip
import os
import secrets
import shutil
import subprocess
import threading
from pathlib import Path

import naturalvoice

RELEASES = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/"
BUILDS = {
    ("linux", "x64"): ("ffmpeg-linux-x64.gz", 29354986,
        "bfe8a8fc511530457b528c48d77b5737527b504a3797a9bc4866aeca69c2dffa"),
    ("linux", "arm64"): ("ffmpeg-linux-arm64.gz", 25568691,
        "754a678672298bc68156adff58aa7385a592c2b30b1d0ae8750c45c915c4bac0"),
    ("mac", "x64"): ("ffmpeg-darwin-x64.gz", 25296431,
        "929b375c1182d956c51f7ac25e0b2b0411fb01f6f407aa15c9758efeb4242106"),
    ("mac", "arm64"): ("ffmpeg-darwin-arm64.gz", 19246198,
        "8923876afa8db5585022d7860ec7e589af192f441c56793971276d450ed3bbfa"),
    ("windows", "x64"): ("ffmpeg-win32-x64.gz", 29581307,
        "8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77"),
}
HOW = {
    ".mp4": ("-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"),
    ".webm": ("-c:v", "libvpx", "-crf", "8", "-b:v", "4M", "-c:a", "libvorbis", "-q:a", "5"),
    ".mp3": ("-vn", "-c:a", "libmp3lame", "-q:a", "2"),
    ".wav": ("-vn", "-c:a", "pcm_s16le"),
    ".ogg": ("-vn", "-c:a", "libvorbis", "-q:a", "5"),
    ".m4a": ("-vn", "-c:a", "aac", "-b:a", "192k"),
}
ORIGINALS = ".originals"


class Cutter:
    def __init__(self, folder, run=subprocess.run, which=shutil.which, system=naturalvoice.system, fetch=naturalvoice.fetch):
        self.folder, self.run, self.which, self.system, self.fetch = Path(folder), run, which, system, fetch
        self.lock = threading.Lock()
        self.doing = {"state": "", "done": 0, "total": 0, "problem": ""}

    def program(self):
        """FFmpeg, or None."""
        own = self.folder / ("ffmpeg.exe" if self.system()[0] == "windows" else "ffmpeg")
        return str(own) if own.is_file() else self.which("ffmpeg")

    def status(self):
        build = BUILDS.get(self.system())
        return dict(self.doing, ready=bool(self.program()), offered=round(build[1] / 1e6) if build else 0)

    def install(self, background=True):
        build = BUILDS.get(self.system())
        if not build:
            raise ValueError("There is no FFmpeg to download for this kind of computer. Install it yourself.")
        with self.lock:
            if self.doing["state"]:
                raise ValueError("The download is already under way.")
            self.doing = {"state": "downloading", "done": 0, "total": build[1], "problem": ""}
        if background:
            threading.Thread(target=self.work, args=(build,), daemon=True).start()
        else:
            self.work(build)

    def work(self, build):
        name, size, digest = build
        packed, new = self.folder / name, self.folder / ".new"

        def progress(more):
            self.doing["done"] += more
        try:
            self.folder.mkdir(parents=True, exist_ok=True)
            self.fetch(RELEASES + name, packed, size, digest, progress)
            with gzip.open(packed, "rb") as source, open(new, "wb") as out:
                shutil.copyfileobj(source, out)
            if os.name != "nt":
                new.chmod(0o755)
            new.replace(self.folder / ("ffmpeg.exe" if self.system()[0] == "windows" else "ffmpeg"))
            self.doing = {"state": "", "done": 0, "total": 0, "problem": ""}
        except (OSError, ValueError, EOFError) as error:
            self.doing = {"state": "", "done": 0, "total": 0, "problem": f"The download did not finish. {error}"[:300]}
        finally:
            for left in (packed, new):
                if left.is_file():
                    left.unlink()

    def cut(self, path, root, start, end):
        """Leaves `path` holding only the part from `start` to `end` (0 is its end), and moves the whole file aside."""
        program = self.program()
        if not program:
            raise ValueError("Cutting files needs FFmpeg.")
        how = HOW.get(path.suffix.lower())
        if not how:
            raise ValueError("Only sounds and videos can be cut.")
        part = path.with_name(f".cut-{secrets.token_hex(6)}{path.suffix.lower()}")
        line = [program, "-nostdin", "-loglevel", "error", "-y", "-ss", f"{start:.3f}"] + (["-to", f"{end:.3f}"] if end else [])
        line += ["-i", str(path), "-threads", "2", *how, str(part)]
        if os.name != "nt" and shutil.which("nice"):
            line = [shutil.which("nice"), "-n", "10"] + line
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0)
        try:
            done = self.run(line, capture_output=True, timeout=600, creationflags=flags)
            if done.returncode != 0 or not part.is_file() or not part.stat().st_size:
                raise ValueError("The file could not be cut, so it was left as it is. " + (done.stderr or b"").decode("utf-8", "replace")[-200:])
            aside = root / ORIGINALS / path.relative_to(root)
            aside.parent.mkdir(parents=True, exist_ok=True)
            number = 1
            while aside.exists():
                number += 1
                aside = aside.with_name(f"{path.stem}-{number}{path.suffix}")
            path.replace(aside)
            part.replace(path)
        except (OSError, subprocess.SubprocessError) as error:
            raise ValueError(f"The file could not be cut, so it was left as it is. {error}"[:300]) from None
        finally:
            if part.is_file():
                part.unlink()
