"""Opens Stream Machine. The launchers (Open-Stream-Machine.cmd and start.sh) run this, and not the app directly, so that an
update downloaded earlier is put in place before anything else starts, so that the app can restart itself when somebody
chooses to update, and so that a new version that cannot even start is undone straight away. It is kept small on purpose."""
import importlib.util
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import selfupdate  # noqa: E402

RESTART = 75       # the app closed itself so that it can be opened again


def let_go_of_inherited():
    """Closes whatever was left open by whatever started this. OBS, running its start-with-OBS script, hands on everything it has
    open, WebSocket listener included, and a copy of a listening socket that outlives its owner keeps the port from being used
    by the next OBS. Nothing here is needed from it."""
    if os.name != "nt":
        os.closerange(3, 1 << 16)


def python_for_app(here=None, which=shutil.which, run=subprocess.call):
    """The Python to run the app with. The taskbar entry needs Tkinter, and a shortcut may have been made with a Python
    that has none while another on the same computer does."""
    here = importlib.util.find_spec("_tkinter") is not None if here is None else here
    if here or os.name == "nt":
        return sys.executable
    for candidate in ("/usr/bin/python3", "/usr/local/bin/python3", "/opt/homebrew/bin/python3", "python3"):
        found = which(candidate)
        if found and run([found, "-c", "import sys, tkinter; sys.exit(sys.version_info < (3, 9))"],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) == 0:
            return found
    return sys.executable


def run_app(arguments):
    """Run the app, and say how it ended: (exit code, seconds it ran)."""
    began = time.monotonic()
    command = [python_for_app(), "-X", "utf8", str(HERE / "stream_machine.py")] + arguments
    code = subprocess.call(command, cwd=str(HERE), env={**os.environ, "STREAM_MACHINE_LAUNCHER": "1"})
    return code, time.monotonic() - began


def main(arguments=(), run=run_app, root=HERE, updates=selfupdate):
    updates.settle(root)
    arguments, code = list(arguments), 0
    for _ in range(5):
        code, seconds = run(arguments)
        if code == RESTART:
            updates.settle(root)                       # the window closed with the app, and opens again with it
            continue
        if not updates.base.on_probation(root):
            return code
        if code == 0 or seconds >= updates.base.PROBATION_SECONDS:
            updates.base.confirm(root)
            return code
        if updates.rollback(root) is None:
            updates.base.confirm(root)
            return code
    return code


if __name__ == "__main__":
    let_go_of_inherited()
    try:
        sys.exit(main(sys.argv[1:]))
    except KeyboardInterrupt:
        sys.exit(0)
