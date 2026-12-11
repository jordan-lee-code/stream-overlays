"""A tunnel from the internet to one of the app's outward-facing addresses, for a moderator's link or for Ko-fi, run with
Cloudflare's own program, cloudflared. Its quick tunnels need no account, and get a new address each time.

The app does not download cloudflared: installing software is for the person whose computer it is, and it says how."""
import os
import re
import shutil
import subprocess
import sys
import threading
from pathlib import Path

ADDRESS = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")
HOW = {"win32": "In a terminal, run: winget install Cloudflare.cloudflared", "darwin": "In Terminal, run: brew install cloudflared",
       "linux": "Install the cloudflared package from Cloudflare, or with Homebrew: brew install cloudflared"}


def find(folder, which=shutil.which, env=None):
    env = os.environ if env is None else env
    name = "cloudflared.exe" if os.name == "nt" else "cloudflared"
    places = [which("cloudflared"), Path(folder) / "bin" / name]
    places += [Path(env[key]) / "cloudflared" / name for key in ("ProgramFiles", "ProgramFiles(x86)") if env.get(key)]
    places += [Path("/opt/homebrew/bin") / name, Path("/usr/local/bin") / name]
    return next((str(p) for p in places if p and Path(p).is_file()), None)


def how():
    return HOW.get("win32" if sys.platform.startswith("win") else sys.platform, HOW["linux"])


class Tunnel:
    def __init__(self, folder, found=lambda address: None, find=find, run=subprocess.Popen):
        self.folder, self.found, self.find, self.run = folder, found, find, run
        self.process, self.address, self.note = None, "", ""
        self.lock = threading.Lock()

    def running(self):
        return bool(self.process and self.process.poll() is None)

    def status(self):
        return {"installed": bool(self.find(self.folder)), "running": self.running(),
                "address": self.address if self.running() else "", "note": self.note, "how": how()}

    def start(self, port):
        with self.lock:
            if self.running():
                return
            program = self.find(self.folder)
            if not program:
                raise ValueError("cloudflared is not installed. " + how())
            try:
                self.process = self.run([program, "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{int(port)}"],
                                        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            except OSError as error:
                raise ValueError(f"cloudflared would not start. {error.strerror or error}") from None
            self.address, self.note = "", "Starting. The address appears in a few seconds."
            threading.Thread(target=self.read, args=(self.process,), daemon=True).start()

    def read(self, process):
        """cloudflared says its address among the lines it writes. Reading them all also keeps it from stalling."""
        for line in iter(process.stderr.readline, b""):
            found = ADDRESS.search(line.decode("utf-8", "replace"))
            if found and not self.address and process is self.process:
                self.address, self.note = found.group(0), ""
                self.found(self.address)
        if process is self.process and not self.address:
            self.note = "The tunnel stopped before it gave an address. Check the internet connection and try again."

    def stop(self):
        with self.lock:
            process, self.process, self.address, self.note = self.process, None, "", ""
        if process and process.poll() is None:
            process.terminate()
