"""Opens the song request app. The launchers (Open-Song-Requests.cmd and start.sh) run this, and not the control panel
directly, so that an update downloaded earlier is put in place before anything else starts, so that the app can restart
itself when someone chooses to update, and so that a new version that cannot even start is undone straight away. It is
kept small on purpose, and it uses only the standard library."""
import os
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import updater  # noqa: E402

RESTART = 75           # the app closed itself so an update can be put in place, and should open again
RESTART_AND_RESUME = 76  # the same, and the bot was running, so it should start again too


def run_panel(resume=False):
    """Run the control panel, and say how it ended: (exit code, seconds it ran)."""
    began = time.monotonic()
    command = [sys.executable, "-X", "utf8", str(HERE / "control_panel.py")] + (["--start-bot"] if resume else [])
    code = subprocess.call(command, cwd=HERE, env={**os.environ, "SONG_REQUESTS_LAUNCHER": "1"})
    return code, time.monotonic() - began


def main(run=run_panel, root=HERE):
    updater.settle(root)
    resume, code = False, 0
    for attempt in range(5):
        code, seconds = run(resume)
        if code in (RESTART, RESTART_AND_RESUME):
            updater.settle(root)       # the app asked to be opened again, so any update that is ready goes in first
            resume = code == RESTART_AND_RESUME
            continue
        resume = False
        if not updater.on_probation(root):
            return code
        if code == 0 or seconds >= updater.PROBATION_SECONDS:
            updater.confirm(root)      # it ran well, so the new version stays
            return code
        # The new version stopped within moments of starting, so go back to the one that worked and try that.
        if updater.rollback(root) is None:
            updater.confirm(root)
            return code
    return code


if __name__ == "__main__":
    sys.exit(main())
