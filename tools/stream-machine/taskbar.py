"""Stream Machine's place in the taskbar (the Dock on a Mac) once its window has been closed, so that it is plain it is
still running, and there is somewhere to click. It starts minimised. Bringing it up offers the dashboard again, or
quitting. It is a separate little program, so that nothing about it can disturb the one feeding your stream.

    python3 taskbar.py --port 8920"""
import argparse
import json
import os
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent


def ask(port, path, body=None, timeout=5):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data, {"Content-Type": "application/json"} if data else {})
    with urllib.request.urlopen(request, timeout=timeout) as answer:  # nosec B310  # this computer only
        return json.load(answer)


def show(port):
    import tkinter
    if os.name == "nt":                      # without this, Windows files the button under Python, with Python's picture
        import ctypes
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("StreamMachine")
    root = tkinter.Tk(className="StreamMachine")
    root.title("Stream Machine")
    root.configure(background="#14111c", padx=22, pady=18)
    root.resizable(False, False)
    try:
        picture = tkinter.PhotoImage(file=str(HERE / "icon.png"))
        root.iconphoto(True, picture)
        if os.name == "nt":
            root.iconbitmap(default=str(HERE / "icon.ico"))
    except tkinter.TclError:
        pass
    tkinter.Label(root, text="Stream Machine is still running.\nYour overlays and bots carry on.", bg="#14111c",
                  fg="#e8e3f2", justify="center").pack(pady=(0, 14))
    row = tkinter.Frame(root, bg="#14111c")
    row.pack()

    def do(path, body):
        try:
            ask(port, path, body, timeout=15)
        except (OSError, ValueError):
            pass
        root.destroy()
    tkinter.Button(row, text="Open Stream Machine", command=lambda: do("/api/window", {}), padx=10, pady=4).pack(side="left", padx=5)
    tkinter.Button(row, text="Quit", command=lambda: do("/api/quit", {}), padx=10, pady=4).pack(side="left", padx=5)
    root.protocol("WM_DELETE_WINDOW", root.iconify)          # closing this one only puts it back down
    if sys.platform == "darwin":
        root.createcommand("tk::mac::ReopenApplication", root.deiconify)
    missed = [0]

    def check():
        try:
            ask(port, "/api/alive")
            missed[0] = 0
        except (OSError, ValueError):
            missed[0] += 1
        if missed[0] >= 3:                   # the app has gone, so there is nothing to hold a place for
            return root.destroy()
        root.after(4000, check)
    root.after(4000, check)
    root.iconify()
    # Some desktops take no notice of a window asking to start small until it has appeared, so it is asked again, once.
    first = []

    def appeared(event):
        if event.widget is root and not first:
            first.append(True)
            root.after(150, root.iconify)
    root.bind("<Map>", appeared)
    root.mainloop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    show(parser.parse_args().port)
