"""The natural voices: Kokoro, run by sherpa-onnx, on this computer. They are the same on Windows, Linux and macOS, and
are downloaded only when asked for, from the projects' own releases, each file checked before it is used.

They are made to stay out of a game's way: the processor only and never the graphics card, a couple of its cores, a low
priority, and one message at a time. The voice is loaded once and held by a helper program (voice_worker.py), which is let
go after a long quiet. If the helper cannot work, each message is made by running the engine on its own, which is slower.

Kokoro has no voice that is neither feminine nor masculine, so the neutral one is mixed from one of each."""
import array
import hashlib
import json
import os
import platform
import queue
import shutil
import subprocess
import sys
import tarfile
import threading
import urllib.request
import wave
from pathlib import Path

RELEASES = "https://github.com/k2-fsa/sherpa-onnx/releases/download/"
# Held at the last 1.x on purpose. From 2.0 a word that is not in the dictionary is silently left out, and viewers' names
# almost never are. Before that it is sounded out by espeak-ng.
ENGINE = "1.13.8"
ENGINES = {
    ("linux", "x64"): ("v1.13.8/sherpa-onnx-v1.13.8-linux-x64-shared.tar.bz2", 28156791,
        "c0bdb7907d3a74bba1d55d22bf4d9fa75586cf1530614ebe88a27b9118e015c4"),
    ("linux", "arm64"): ("v1.13.8/sherpa-onnx-v1.13.8-linux-aarch64-shared-cpu.tar.bz2", 28091778,
        "4e3734f82bc1379fd91f219f5869c7e9d03b7a4f7561907d8abca4849c51a789"),
    ("mac", "arm64"): ("v1.13.8/sherpa-onnx-v1.13.8-osx-arm64-shared.tar.bz2", 20314448,
        "b10e5c7e2c30ea03de9c442655d14860d9edc475c6251d58a8f5f06e913a1d56"),
    ("mac", "x64"): ("v1.13.8/sherpa-onnx-v1.13.8-osx-x64-shared.tar.bz2", 22846038,
        "54aad64acee9d2d596535a6080d6f22602a720af5460e1d50461b1e1b06bee40"),
    ("windows", "x64"): ("v1.13.8/sherpa-onnx-v1.13.8-win-x64-shared-MD-Release.tar.bz2", 20494724,
        "3e971a04b2e0ba4dfa53d381a006367ce8c9f5f09b4ae00043e9845c2baded22"),
}
MODELS = {
    "small": ("tts-models/kokoro-int8-multi-lang-v1_0.tar.bz2", 132353410,
        "72c347230107ef8a31098ec4d468a605244beef5f1ed00db97efa13518800653", "model.int8.onnx"),
    "full": ("tts-models/kokoro-multi-lang-v1_0.tar.bz2", 349886476,
        "60703707bc05ccd48d60e1eb723f38b07d6e474795a0b6a588d7220400e0f7a4", "model.onnx"),
}
# name -> its place in the voices file
FEMME = {"af_heart": 3, "af_bella": 2, "af_nicole": 6, "af_sarah": 9, "af_kore": 5, "bf_emma": 21, "bf_isabella": 22}
MASC = {"am_michael": 16, "am_fenrir": 14, "am_puck": 18, "bm_george": 26, "bm_fable": 25}
NAMES = {"af_heart": "Heart, American", "af_bella": "Bella, American", "af_nicole": "Nicole, American and soft", "af_sarah": "Sarah, American",
         "af_kore": "Kore, American", "bf_emma": "Emma, British", "bf_isabella": "Isabella, British", "am_michael": "Michael, American",
         "am_fenrir": "Fenrir, American", "am_puck": "Puck, American", "bm_george": "George, British", "bm_fable": "Fable, British"}
SPARE = 28                       # a voice for another language, whose place the neutral one takes
STYLE = 510 * 256                # numbers in one voice


def system(name=None, machine=None):
    name, machine = name or sys.platform, (machine or platform.machine()).lower()
    kind = "windows" if name.startswith("win") else "mac" if name == "darwin" else "linux"
    return kind, "arm64" if machine in ("arm64", "aarch64") else "x64" if machine in ("x86_64", "amd64", "x64") else machine


def fetch(url, to, size, digest, progress):
    """Downloads one file, and keeps it only if it is exactly the one expected."""
    found = hashlib.sha256()
    request = urllib.request.Request(url, headers={"User-Agent": "StreamMachine"})
    with urllib.request.urlopen(request, timeout=30) as answer, open(to, "wb") as out:  # nosec B310  # the https addresses above, checked by fingerprint
        got = 0
        while True:
            block = answer.read(1 << 18)
            if not block:
                break
            got += len(block)
            if got > size:
                break
            out.write(block)
            found.update(block)
            progress(len(block))
    if got != size or found.hexdigest() != digest:
        raise ValueError("What arrived was not the file expected, so it was thrown away. Try again.")


def inside(name):
    return not name.startswith(("/", "\\")) and ":" not in name and ".." not in name.replace("\\", "/").split("/")


def unpack(archive, to):
    """Unpacks, refusing anything that would land outside the folder."""
    with tarfile.open(archive) as found:
        members = found.getmembers()
        for one in members:
            linked = one.issym() or one.islnk()
            target = os.path.normpath(os.path.join(os.path.dirname(one.name) if one.issym() else "", one.linkname)) if linked else ""
            if not inside(one.name) or not (one.isfile() or one.isdir() or linked) or (linked and not inside(target)):
                raise ValueError("The download held something unexpected, so it was thrown away.")
        extra = {"filter": "data"} if hasattr(tarfile, "data_filter") else {}
        found.extractall(to, members=members, **extra)      # nosec B202  # every member was checked just above


def mix(voices, femme, masc, share):
    """The voices file with one place holding a mix of two, `share` being how much of it is the feminine one."""
    numbers = array.array("f")
    numbers.frombytes(voices)
    if len(numbers) % STYLE or len(numbers) // STYLE <= max(SPARE, femme, masc):
        raise ValueError("The voices file is not the one expected. Remove the natural voices and download them again.")
    first, second = numbers[femme * STYLE:(femme + 1) * STYLE], numbers[masc * STYLE:(masc + 1) * STYLE]
    numbers[SPARE * STYLE:(SPARE + 1) * STYLE] = array.array("f", [a * share + b * (1 - share) for a, b in zip(first, second)])
    return numbers.tobytes()


IDLE_FOR = 20 * 60          # seconds with nothing to say before the voice is let go, and its memory with it
WORKER = Path(__file__).resolve().parent / "voice_worker.py"


def low_priority(line):
    """The command and the flags that start something without letting it get in a game's way."""
    if os.name != "nt" and shutil.which("nice"):
        line = [shutil.which("nice"), "-n", "10"] + line
    return line, getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0)


class Helper:
    """The helper program, started when first needed. One request at a time."""

    def __init__(self, library, start=subprocess.Popen):
        line, flags = low_priority([sys.executable, "-B", "-X", "utf8", str(WORKER), str(library)])
        self.process = start(line, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf-8", creationflags=flags)
        self.answers = queue.Queue()
        threading.Thread(target=self.listen, daemon=True).start()

    def listen(self):
        for line in self.process.stdout:
            self.answers.put(line)
        self.answers.put("")                             # it has gone

    def ask(self, request, timeout=90):
        self.process.stdin.write(json.dumps(request) + "\n")
        self.process.stdin.flush()
        try:
            line = self.answers.get(timeout=timeout)
        except queue.Empty:
            raise OSError("The voice took too long.") from None
        if not line:
            raise OSError("The voice helper stopped.")
        found = json.loads(line)
        if not found.get("ok"):
            raise OSError(found.get("problem") or "The voice did not work.")

    def close(self):
        try:
            self.process.kill()
            self.process.wait(timeout=5)
        except (OSError, subprocess.SubprocessError):
            pass


class Natural:
    def __init__(self, folder, run=subprocess.run, fetch=fetch, which=system, helper=Helper):
        self.folder, self.run, self.fetch, self.which = Path(folder), run, fetch, which
        self.start_helper, self.helper, self.helper_failed = helper, None, False
        self.speaking, self.idle = threading.RLock(), None
        self.lock = threading.Lock()
        self.doing = {"state": "", "done": 0, "total": 0, "problem": ""}

    def held(self):
        """What is on disk and complete, whichever engine it came with, or None."""
        try:
            found = json.loads((self.folder / "ready.json").read_text(encoding="utf-8"))
            program, model = self.folder / found["program"], self.folder / found["model"]
        except (OSError, ValueError, KeyError, TypeError):
            return None
        return dict(found, program=program, model=model) if program.is_file() and model.is_file() else None

    def installed(self):
        """The same, but only with the engine this version of the app uses."""
        found = self.held()
        return found if found and found.get("engine") == ENGINE else None

    def status(self):
        found = self.installed()
        engine = ENGINES.get(self.which())
        sizes = {key: round((model[1] + engine[1]) / 1e6) for key, model in MODELS.items()} if engine else {}
        old = None if found else self.held()
        return dict(self.doing, installed=found["size"] if found else "", offered=sizes,
                    outdated=old["size"] if old else "", update=round(engine[1] / 1e6) if engine else 0)

    def install(self, size, background=True):
        engine = ENGINES.get(self.which())
        if not engine:
            raise ValueError("There are no natural voices for this kind of computer yet. The computer's own voice still works.")
        if size not in MODELS:
            raise ValueError("Choose the small or the full voices.")
        with self.lock:
            if self.doing["state"]:
                raise ValueError("A download is already under way.")
            model = MODELS[size]
            old = self.held()
            kept = old["model"].parent if old and old["size"] == size else None       # voices already here are not fetched again
            self.doing = {"state": "downloading", "done": 0, "total": engine[1] + (0 if kept else model[1]), "problem": ""}
        if background:
            threading.Thread(target=self.work, args=(size, engine, model, kept), daemon=True).start()
        else:
            self.work(size, engine, model, kept)

    def work(self, size, engine, model, kept=None):
        new = self.folder.with_name(self.folder.name + ".new")

        def progress(more):
            self.doing["done"] += more
        try:
            shutil.rmtree(new, ignore_errors=True)
            new.mkdir(parents=True)
            if kept:
                shutil.copytree(kept, new / kept.name)
            for path, length, digest in (engine[:3],) if kept else (engine[:3], model[:3]):
                archive = new / path.rsplit("/", 1)[1]
                self.doing["state"] = "downloading"
                self.fetch(RELEASES + path, archive, length, digest, progress)
                self.doing["state"] = "unpacking"
                unpack(archive, new)
                archive.unlink()
            wanted = "sherpa-onnx-offline-tts" + (".exe" if self.which()[0] == "windows" else "")
            program = next((p for p in new.rglob(wanted) if p.is_file()), None)
            found = next((p for p in new.rglob(model[3]) if p.is_file()), None)
            if not program or not found:
                raise ValueError("The download did not hold what was expected.")
            if os.name != "nt":
                program.chmod(0o755)
            (new / "ready.json").write_text(json.dumps({"size": size, "engine": ENGINE, "program": program.relative_to(new).as_posix(),
                                                        "model": found.relative_to(new).as_posix()}), encoding="utf-8")
            self.rest()                                  # nothing may hold the old engine open while it is replaced
            self.helper_failed = False
            shutil.rmtree(self.folder, ignore_errors=True)
            new.rename(self.folder)
            self.doing = {"state": "", "done": 0, "total": 0, "problem": ""}
        except (OSError, ValueError, tarfile.TarError, EOFError) as error:
            shutil.rmtree(new, ignore_errors=True)
            self.doing = {"state": "", "done": 0, "total": 0, "problem": f"The download did not finish. {error}"[:300]}

    def remove(self):
        if self.doing["state"]:
            raise ValueError("Wait for the download to finish first.")
        self.rest()
        shutil.rmtree(self.folder, ignore_errors=True)

    def choose(self, kind, config):
        """(place in the voices file, voices file, which spelling lexicon) for femme, masc or neutral."""
        found = self.installed()
        data = found["model"].parent
        femme = config.get("femme") if config.get("femme") in FEMME else "af_heart"
        masc = config.get("masc") if config.get("masc") in MASC else "am_michael"
        share = max(0, min(100, config.get("blend", 50))) / 100
        mixed = data / f"neutral-{femme}-{masc}-{round(share * 100)}.bin"
        if not mixed.is_file():
            for old in data.glob("neutral-*.bin"):
                old.unlink()
            part = mixed.with_suffix(".part")
            part.write_bytes(mix((data / "voices.bin").read_bytes(), FEMME[femme], MASC[masc], share))
            part.replace(mixed)
        # That one file holds every voice as well as the mix, so going from one to another loads nothing new.
        if kind in ("femme", "masc"):
            name = femme if kind == "femme" else masc
            return (FEMME if kind == "femme" else MASC)[name], mixed, "gb" if name.startswith("b") else "us"
        return SPARE, mixed, "gb" if femme.startswith("b") and masc.startswith("b") else "us"

    def request(self, words, kind, config, sound):
        """What the helper is asked."""
        found = self.installed()
        data = found["model"].parent
        place, voices, spelling = self.choose(kind, config)
        return {"model": str(found["model"]), "voices": str(voices), "tokens": str(data / "tokens.txt"), "data_dir": str(data / "espeak-ng-data"),
                "lexicon": str(data / f"lexicon-{spelling}-en.txt"), "threads": max(1, min(8, config.get("threads", 2), os.cpu_count() or 1)),
                "words": words, "sid": place, "speed": max(0.5, min(2.0, config.get("speed", 100) / 100)), "out": str(sound)}

    def library(self):
        """The engine's library, which the helper loads, or None."""
        root = self.installed()["program"].parent.parent
        names = ("sherpa-onnx-c-api.dll", "libsherpa-onnx-c-api.so", "libsherpa-onnx-c-api.dylib")
        return next((p for name in names for p in root.rglob(name)), None)

    def ask_helper(self, request):
        """Has the helper do it. Returns False when there is no helper to be had."""
        with self.speaking:
            if self.helper_failed or not self.library():
                return False
            if self.idle:
                self.idle.cancel()
            try:
                if not self.helper:
                    self.helper = self.start_helper(self.library())
                self.helper.ask(request)
            except (OSError, ValueError, subprocess.SubprocessError):
                self.rest()
                self.helper_failed = True                # not tried again until the app restarts
                return False
            self.idle = threading.Timer(IDLE_FOR, self.rest)
            self.idle.daemon = True
            self.idle.start()
            return True

    def warm(self, kind, config):
        """Loads the voice ahead of the first message, so that one does not wait for it."""
        if self.installed():
            self.ask_helper(dict(self.request("", kind, config, ""), words=""))

    def rest(self):
        """Lets the helper go, and the memory the voice was using."""
        with self.speaking:
            if self.idle:
                self.idle.cancel()
                self.idle = None
            if self.helper:
                self.helper.close()
                self.helper = None

    def command(self, words, kind, config, sound):
        found = self.installed()
        data = found["model"].parent
        place, voices, spelling = self.choose(kind, config)
        threads = max(1, min(8, config.get("threads", 2), os.cpu_count() or 1))
        speed = max(0.5, min(2.0, config.get("speed", 100) / 100))
        line = [str(found["program"]), f"--kokoro-model={found['model']}", f"--kokoro-voices={voices}", f"--kokoro-tokens={data / 'tokens.txt'}",
                f"--kokoro-data-dir={data / 'espeak-ng-data'}", f"--kokoro-lexicon={data / f'lexicon-{spelling}-en.txt'}",
                f"--kokoro-length-scale={1 / speed:.3f}", f"--num-threads={threads}", f"--sid={place}", f"--output-filename={sound}",
                words.lstrip("- ") or "..."]                 # words must never be taken for an option
        return line

    def make(self, words, kind, config, sound):
        words = words.lstrip("- ") or "..."
        if self.ask_helper(self.request(words, kind, config, sound)) and Path(sound).is_file():
            return
        line, flags = low_priority(self.command(words, kind, config, str(sound)))
        done = self.run(line, capture_output=True, timeout=90, creationflags=flags)
        if done.returncode != 0 or not Path(sound).is_file():
            raise OSError((done.stderr or b"").decode("utf-8", "replace")[-200:])


def seconds(sound):
    """How long a sound lasts."""
    with wave.open(sound) as found:
        return found.getnframes() / (found.getframerate() or 1)
