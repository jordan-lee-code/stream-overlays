"""Starting Stream Machine by itself: when the computer is signed in to, or when OBS opens. Either way it starts quietly, as
its taskbar entry, with no window in the way."""
import os
import subprocess
import sys
from pathlib import Path

NAME = "Stream Machine"
SLUG = "stream-machine"
AGENT = "uk.stream-machine"


def command(root, python=None, windows=None):
    """The Python and the arguments that start the app quietly."""
    python = Path(python or sys.executable)
    if (os.name == "nt" if windows is None else windows) and python.with_name("pythonw.exe").exists():
        python = python.with_name("pythonw.exe")
    return [str(python), str(Path(root) / "launcher.py"), "--background"]


def where(platform=None, env=None):
    """The file that makes this computer start the app, or None on Windows, which is asked for its own folder."""
    platform, env = platform or sys.platform, os.environ if env is None else env
    if platform.startswith("win"):
        appdata = env.get("APPDATA")
        return Path(appdata) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup" / f"{NAME}.lnk" if appdata else None
    home = Path(env.get("HOME") or Path.home())
    if platform == "darwin":
        return home / "Library" / "LaunchAgents" / f"{AGENT}.plist"
    return Path(env.get("XDG_CONFIG_HOME") or home / ".config") / "autostart" / f"{SLUG}.desktop"


def quoted(value):
    """One argument of a .desktop file's Exec line."""
    for char in ('\\', '"', '`', '$'):
        value = value.replace(char, "\\" + char)
    return '"' + value.replace("%", "%%").replace("\\", "\\\\") + '"'


def contents(root, platform, run):
    if platform == "darwin":
        from xml.sax.saxutils import escape
        rows = "".join(f"    <string>{escape(part)}</string>\n" for part in run)
        return ('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" '
                '"http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n'
                f"  <key>Label</key><string>{AGENT}</string>\n  <key>ProgramArguments</key>\n  <array>\n{rows}  </array>\n"
                "  <key>RunAtLoad</key><true/>\n</dict>\n</plist>\n")
    return "\n".join(["[Desktop Entry]", "Type=Application", f"Name={NAME}", f"Exec={' '.join(map(quoted, run))}",
                      f"Path={root}", "Terminal=false", "X-GNOME-Autostart-enabled=true", ""])


def windows_link(path, root, run, runner=subprocess.run):
    """A shortcut in the Startup folder. Everything is passed in the environment, so no path is pasted into the script."""
    script = ("$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:SM_LINK); $s.TargetPath = $env:SM_TARGET; "
              "$s.Arguments = '\"' + $env:SM_LAUNCHER + '\" --background'; $s.WorkingDirectory = $env:SM_ROOT; $s.Save()")
    env = dict(os.environ, SM_LINK=str(path), SM_TARGET=run[0], SM_LAUNCHER=run[1], SM_ROOT=str(root))
    done = runner(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], env=env,
                  capture_output=True, text=True, timeout=30, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if done.returncode != 0:
        raise OSError((done.stderr or "Windows could not make the shortcut.").strip()[:200])


def on(platform=None, env=None):
    found = where(platform, env)
    return bool(found and found.is_file())


def turn(wanted, root, platform=None, env=None, runner=subprocess.run):
    platform = platform or sys.platform
    path = where(platform, env)
    if not path:
        raise OSError("This computer did not say where its start-up folder is.")
    if not wanted:
        if path.is_file():
            path.unlink()
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    run = command(root, windows=platform.startswith("win"))
    if platform.startswith("win"):
        windows_link(path, root, run, runner)
    else:
        path.write_text(contents(root, platform, run), encoding="utf-8")


def lua_text(value):
    """A string as Lua has it, in brackets that the value cannot close."""
    level = 1
    while "]" + "=" * level + "]" in value + "]":
        level += 1
    return "[" + "=" * level + "[" + value + "]" + "=" * level + "]"


def obs_script(root, python=None, windows=None):
    """A script for OBS (Tools, Scripts) that starts the app when OBS opens. Starting it twice does no harm."""
    windows = os.name == "nt" if windows is None else windows
    run = command(root, python, windows)
    if windows:
        line = f'start "" "{run[0]}" "{run[1]}" --background'
    else:
        safe = ["'" + part.replace("'", "'\\''") + "'" for part in run[:2]]
        line = f"nohup {safe[0]} {safe[1]} --background >/dev/null 2>&1 &"
    return ("-- Starts Stream Machine when OBS opens. Add it in OBS under Tools, Scripts.\n"
            "obs = obslua\n\n"
            "function script_description()\n    return \"Starts Stream Machine when OBS opens.\"\nend\n\n"
            f"function script_load(settings)\n    os.execute({lua_text(line)})\nend\n")
