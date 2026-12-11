"""The dashboard in a window of the app's own, on Windows: no browser, no address bar, drawn by the WebView2 that Windows
comes with. The installer adds what this needs. Anywhere without it, the app opens its window with a browser as before.

It runs as a program of its own, so that the app can tell when it is closed:
    pythonw native_window.py <address> <folder for what the window remembers> [--check]"""
import importlib.util
import os
import sys
import threading
from pathlib import Path

TITLE = "Stream Machine"
RUNTIME = r"\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"


def runtime(registry=None):
    """Whether Windows has the WebView2 that draws the window."""
    if registry is None:
        try:
            import winreg as registry
        except ImportError:
            return False
    for root, start in ((registry.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node"), (registry.HKEY_LOCAL_MACHINE, "SOFTWARE"),
                        (registry.HKEY_CURRENT_USER, "Software")):
        try:
            with registry.OpenKey(root, start + RUNTIME) as key:
                if registry.QueryValueEx(key, "pv")[0] not in ("", "0.0.0.0"):      # nosec B104  # a version number, not an address
                    return True
        except OSError:
            pass
    return False


def available(platform=None, find=importlib.util.find_spec, has_runtime=runtime):
    return (platform or sys.platform).startswith("win") and find("webview") is not None and has_runtime()


def command(address, profile):
    return [sys.executable, "-X", "utf8", str(Path(__file__).resolve()), address, str(profile)]


def front():
    """Brings the window that is already open to the front."""
    try:
        import ctypes
        user = ctypes.windll.user32
        found = user.FindWindowW(None, TITLE)
        if found:
            user.ShowWindow(found, 9)          # as it was, if it had been minimised
            user.SetForegroundWindow(found)
        return bool(found)
    except (AttributeError, OSError):
        return False


def dress():
    """Gives the window and its place on the taskbar the app's own icon, not Python's."""
    try:
        import ctypes
        user = ctypes.windll.user32
        icon = Path(__file__).resolve().parent / "icon.ico"
        found = user.FindWindowW(None, TITLE)
        if found and icon.is_file():
            for size, which in ((16, 0), (48, 1)):
                handle = user.LoadImageW(None, str(icon), 1, size, size, 0x10)
                if handle:
                    user.SendMessageW(found, 0x80, which, handle)
    except (AttributeError, OSError):
        pass


def look(window, said):
    """For the installer's own check: waits for the dashboard to be drawn, says what it found, and closes."""
    try:
        if window.events.loaded.wait(60):
            for _ in range(60):
                found = window.evaluate_js("document.querySelectorAll('nav [data-view]').length")
                if found:
                    said.append(int(found))
                    break
                threading.Event().wait(1)
    finally:
        window.destroy()


def main(arguments):
    address, profile = arguments[0], Path(arguments[1])
    checking = "--check" in arguments[2:]
    profile.mkdir(parents=True, exist_ok=True)
    if os.name == "nt":
        import ctypes
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("JordanLee.StreamMachine")
    import webview
    webview.settings["ALLOW_DOWNLOADS"] = True             # backups and designs are saved from the dashboard
    window = webview.create_window(TITLE, address, width=1320, height=900, min_size=(760, 560), text_select=True, background_color="#14111c")
    window.events.shown += dress
    said = []
    webview.start(look if checking else None, (window, said) if checking else None, gui="edgechromium", private_mode=False, storage_path=str(profile))
    if checking:
        if not said:
            print("The window did not show the dashboard.", flush=True)
            return 1
        print(f"window ok: the dashboard drew {said[0]} pages in its menu", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
