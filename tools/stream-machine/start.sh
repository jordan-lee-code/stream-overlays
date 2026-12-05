#!/bin/sh
# Starts Stream Machine on Linux or macOS, and opens its dashboard.
cd "$(dirname "$0")" || exit 1

# A Python with Tkinter is preferred, since it gives the app its place in the taskbar, and any recent one will run it.
for need in "tkinter" "sys"; do
    for candidate in python3 python /usr/bin/python3 /usr/local/bin/python3 /opt/homebrew/bin/python3; do
        command -v "$candidate" >/dev/null 2>&1 || continue
        "$candidate" -c "import sys, $need; sys.exit(sys.version_info < (3, 9))" 2>/dev/null || continue
        exec "$candidate" -X utf8 launcher.py "$@"
    done
done

echo "Stream Machine needs Python 3.9 or newer. Install it from https://www.python.org/downloads/"
echo "or with your package manager, for example: sudo apt install python3 python3-tk"
exit 1
