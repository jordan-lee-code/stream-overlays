#!/bin/sh
# Opens the Song Requests control panel on Linux or macOS.
cd "$(dirname "$0")" || exit 1

found=""
for candidate in python3 python /usr/bin/python3 /usr/local/bin/python3 /opt/homebrew/bin/python3; do
    command -v "$candidate" >/dev/null 2>&1 || continue
    found="yes"
    if "$candidate" -c "import tkinter" 2>/dev/null; then
        exec "$candidate" control_panel.py
    fi
done

if [ -z "$found" ]; then
    echo "Song Requests needs Python 3. Install it from https://www.python.org/downloads/"
    echo "or with your package manager, for example: sudo apt install python3 python3-tk"
else
    echo "Python is installed, but without Tkinter, which the control panel draws itself with."
    echo "Linux: sudo apt install python3-tk   (Fedora: sudo dnf install python3-tkinter)"
    echo "macOS: install Python from https://www.python.org/downloads/macos/ (Homebrew: brew install python-tk)"
fi
exit 1
