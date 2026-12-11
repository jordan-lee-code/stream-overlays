"""Listens for shortcut keys everywhere, and says which was pressed. A program of its own, so that nothing the system does
here can take the app with it.

    in    {"bindings": {"action": "ctrl+alt+s", ...}}     one line, then the pipe is left open; closing it ends this
    out   {"failed": ["action", ...], "problem": "..."}    once, then {"pressed": "action"} each time"""
import ctypes
import json
import os
import sys
import threading
from ctypes import c_char_p, c_int, c_long, c_uint, c_ulong, c_void_p
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import shortcuts  # noqa: E402


def say(answers, message):
    answers.write(json.dumps(message) + "\n")
    answers.flush()


# ---- Windows ------------------------------------------------------------------------------------------------------

def windows_code(key):
    named = {"space": 0x20, "pageup": 0x21, "pagedown": 0x22, "end": 0x23, "home": 0x24, "left": 0x25, "up": 0x26, "right": 0x27,
             "down": 0x28, "insert": 0x2D, "delete": 0x2E}
    if key in named:
        return named[key]
    if key.startswith("numpad"):
        return 0x60 + int(key[6:])
    if len(key) > 1:
        return 0x70 + int(key[1:]) - 1
    return ord(key.upper())


def windows(bindings, answers):
    from ctypes import wintypes
    user = ctypes.windll.user32
    flags = {"alt": 1, "ctrl": 2, "shift": 4, "super": 8}
    numbered, failed = {}, []
    for number, (action, combo) in enumerate(bindings.items(), 1):
        mods, key = shortcuts.parse(combo)
        if user.RegisterHotKey(None, number, sum(flags[m] for m in mods) | 0x4000, windows_code(key)):      # 0x4000: once per press
            numbered[number] = action
        else:
            failed.append(action)
    say(answers, {"failed": failed})
    message = wintypes.MSG()
    while user.GetMessageW(ctypes.byref(message), None, 0, 0) > 0:
        if message.message == 0x0312 and message.wParam in numbered:
            say(answers, {"pressed": numbered[message.wParam]})


# ---- X11 ----------------------------------------------------------------------------------------------------------

class KeyEvent(ctypes.Structure):
    _fields_ = [("type", c_int), ("serial", c_ulong), ("send_event", c_int), ("display", c_void_p), ("window", c_ulong), ("root", c_ulong),
                ("subwindow", c_ulong), ("time", c_ulong), ("x", c_int), ("y", c_int), ("x_root", c_int), ("y_root", c_int),
                ("state", c_uint), ("keycode", c_uint)]


class Event(ctypes.Union):
    _fields_ = [("type", c_int), ("key", KeyEvent), ("room", c_long * 24)]


def x11_name(key):
    named = {"space": "space", "pageup": "Prior", "pagedown": "Next", "end": "End", "home": "Home", "left": "Left", "up": "Up",
             "right": "Right", "down": "Down", "insert": "Insert", "delete": "Delete"}
    if key in named:
        return named[key]
    if key.startswith("numpad"):
        return "KP_" + key[6:]
    return key.upper() if len(key) > 1 else key


def x11(bindings, answers):
    lib = ctypes.CDLL("libX11.so.6")
    lib.XOpenDisplay.restype, lib.XOpenDisplay.argtypes = c_void_p, [c_char_p]
    lib.XDefaultRootWindow.restype, lib.XDefaultRootWindow.argtypes = c_ulong, [c_void_p]
    lib.XStringToKeysym.restype, lib.XStringToKeysym.argtypes = c_ulong, [c_char_p]
    lib.XKeysymToKeycode.restype, lib.XKeysymToKeycode.argtypes = ctypes.c_ubyte, [c_void_p, c_ulong]
    lib.XGrabKey.argtypes = [c_void_p, c_int, c_uint, c_ulong, c_int, c_int, c_int]
    lib.XSync.argtypes = [c_void_p, c_int]
    lib.XNextEvent.argtypes = [c_void_p, ctypes.POINTER(Event)]
    display = lib.XOpenDisplay(None)
    if not display:
        say(answers, {"failed": list(bindings), "problem": "The screen could not be reached to listen for keys."})
        return
    refused = []
    # Another program holding a key is reported as an error, which would end this one if nothing took it.
    handler = ctypes.CFUNCTYPE(c_int, c_void_p, c_void_p)(lambda d, e: refused.append(True) or 0)
    lib.XSetErrorHandler(handler)
    root = lib.XDefaultRootWindow(display)
    flags = {"shift": 1, "ctrl": 4, "alt": 8, "super": 64}
    locks = (0, 2, 16, 18)                    # Caps Lock and Num Lock must not stop a shortcut working
    grabbed, failed = {}, []
    for action, combo in bindings.items():
        mods, key = shortcuts.parse(combo)
        code = lib.XKeysymToKeycode(display, lib.XStringToKeysym(x11_name(key).encode()))
        wanted = sum(flags[m] for m in mods)
        del refused[:]
        if code:
            for lock in locks:
                lib.XGrabKey(display, code, wanted | lock, root, 1, 1, 1)
            lib.XSync(display, 0)
        if not code or refused:
            failed.append(action)
        else:
            grabbed[(code, wanted)] = action
    say(answers, {"failed": failed})
    event, held = Event(), set()
    while True:
        lib.XNextEvent(display, ctypes.byref(event))
        if event.type == 2:                   # pressed; a held key repeats, and counts once
            found = (event.key.keycode, event.key.state & ~18 & 0xFF)
            if found in grabbed and found not in held:
                held.add(found)
                say(answers, {"pressed": grabbed[found]})
        elif event.type == 3:
            held = {h for h in held if h[0] != event.key.keycode}


def main(arguments):
    answers = os.fdopen(os.dup(1), "w", encoding="utf-8")
    bindings = json.loads(sys.stdin.readline() or "{}").get("bindings", {})

    def leave():
        sys.stdin.read()                      # returns when the app lets go of the pipe, or has gone
        os._exit(0)
    threading.Thread(target=leave, daemon=True).start()
    (windows if arguments[0] == "windows" else x11)(bindings, answers)


if __name__ == "__main__":
    main(sys.argv[1:])
