"""Opens Stream Machine. The launchers (Open-Stream-Machine.cmd and start.sh) run this, and not the app directly, so that an
update downloaded earlier is put in place before anything else starts, so that the app can restart itself when somebody
chooses to update, and so that a new version that cannot even start is undone straight away. It is kept small on purpose."""
import os
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import selfupdate  # noqa: E402

RESTART = 75       # the app closed itself so that it can be opened again


def run_app(arguments):
    """Run the app, and say how it ended: (exit code, seconds it ran)."""
    began = time.monotonic()
    command = [sys.executable, "-X", "utf8", str(HERE / "stream_machine.py")] + arguments
    code = subprocess.call(command, cwd=str(HERE), env={**os.environ, "STREAM_MACHINE_LAUNCHER": "1"})
    return code, time.monotonic() - began


def main(arguments=(), run=run_app, root=HERE, updates=selfupdate):
    updates.settle(root)
    arguments, code = list(arguments), 0
    for _ in range(5):
        code, seconds = run(arguments)
        if code == RESTART:
            updates.settle(root)
            if "--no-browser" not in arguments:
                arguments.append("--no-browser")       # the dashboard that asked is still open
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
    try:
        sys.exit(main(sys.argv[1:]))
    except KeyboardInterrupt:
        sys.exit(0)
