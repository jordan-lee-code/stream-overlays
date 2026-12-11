import base64
import copy
import ctypes
import json
import os
import queue
import secrets
import subprocess
import sys
import re
import tempfile
import threading
import time
import webbrowser
from pathlib import Path

try:
    import tkinter as tk
    from tkinter import filedialog, font as tkfont, messagebox, ttk
except ImportError:
    sys.exit("This Python has no Tkinter, which the control panel needs.\n"
             "Windows: run the Python installer again, choose Modify, and tick \"tcl/tk and IDLE\".\n"
             "Linux: sudo apt install python3-tk\n"
             "macOS: install Python from https://www.python.org/downloads/macos/")

import deck_icons
import deck_plugin
import launcher
import updater
from song_requests import (ACCESS, BLACKLIST, CONTROL_TOKEN, LIMITS, PERMISSIONS, REPLIES, ROOT, command_settings,
                           limit_settings, protect_files, auto_start_ready, saved_wait, format_wait, feed_port, fetch_queue, send_command, create_shortcut, remove_shortcuts, where_names,
                           read_blacklist, read_json, reply_fields, save_json)


CONFIG_PATH = ROOT / "config.json"
LEVELS = dict(zip(ACCESS, (
    "Everyone", "Followers, subs, VIPs and mods", "Subs, VIPs and mods",
    "Mods and broadcaster", "Broadcaster only",
)))
LABELS = {
    "!sr": "Request a song", "!pick": "Choose a search result", "!song": "Current song", "!next": "Next in queue",
    "!snext": "Skip current song", "!sremove": "Remove own request", "!sdrop": "Remove someone's song",
    "!pos": "Request positions", "!queue": "Show queue", "!svol": "Spotify volume",
    "!splay": "Resume playback", "!spause": "Pause playback", "!togglesr": "Toggle requests",
    "!playlist": "Current playlist", "!sblock": "Block a song", "!sunblock": "Unblock a song",
    "!supdate": "Update the bot", "!sversion": "Show the version", "!scommands": "List commands",
}


# The look and the name come from theme.json, so the app can be rebranded without touching this file.
# Anything missing or mistyped there falls back to the plain black theme below.
DEFAULT_THEME = {
    "name": "Song Requests",
    "icon": "icon.png",
    "fonts": ["Segoe UI", "SF Pro Text", "Helvetica Neue", "Noto Sans", "Ubuntu", "DejaVu Sans", "Arial"],
    "font_file": "",
    "lowercase": False,
    "sparkles": False,
    "colours": {
        "background": "#0e0e0e", "panel": "#000000", "field": "#222222", "track": "#444444",
        "text": "#ffffff", "muted": "#a3a3a3", "accent": "#9bd1ff", "problem": "#ff9a9a",
        "green": "#5fd38d", "amber": "#ffc857", "red": "#ff6b6b",
    },
}
THEME_PROBLEMS = []


def load_theme():
    theme = copy.deepcopy(DEFAULT_THEME)
    try:
        custom = json.loads((ROOT / "theme.json").read_text(encoding="utf-8"))
        if not isinstance(custom, dict):
            raise ValueError("it should be an object of settings")
    except FileNotFoundError:
        return theme
    except (OSError, ValueError) as error:
        THEME_PROBLEMS.append(f"theme.json could not be read ({error}), so the default look is used.")
        return theme
    for key, value in custom.items():
        if key == "colours" and isinstance(value, dict):
            for name, colour in value.items():
                if name in theme["colours"] and isinstance(colour, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", colour):
                    theme["colours"][name] = colour
                else:
                    THEME_PROBLEMS.append(f"theme.json colour '{name}' needs a value like #1a1a1a, so it was ignored.")
        elif key in ("name", "icon", "font_file") and isinstance(value, str):
            theme[key] = value
        elif key == "fonts" and isinstance(value, list) and all(isinstance(item, str) for item in value):
            theme[key] = value
        elif key in ("lowercase", "sparkles") and isinstance(value, bool):
            theme[key] = value
        else:
            THEME_PROBLEMS.append(f"theme.json setting '{key}' was not understood, so it was ignored.")
    return theme


THEME = load_theme()
COLOURS = THEME["colours"]
BG, PANEL, FIELD, TRACK = COLOURS["background"], COLOURS["panel"], COLOURS["field"], COLOURS["track"]
TEXT, MUTED = COLOURS["text"], COLOURS["muted"]
FAMILY = "TkDefaultFont"
APP_NAME = THEME["name"]


def style_text(value):
    """Words as the theme wants them: all lowercase, or the first letter capitalised."""
    value = str(value)
    return value.lower() if THEME["lowercase"] else value[:1].upper() + value[1:]


LEVELS = {key: style_text(value) if THEME["lowercase"] else value for key, value in LEVELS.items()}
LABELS = {key: style_text(value) if THEME["lowercase"] else value for key, value in LABELS.items()}


def load_font():
    path = ROOT / THEME["font_file"] if THEME["font_file"] else None
    if path and sys.platform == "win32" and path.exists():
        try:
            ctypes.windll.gdi32.AddFontResourceExW(str(path), 0x10, 0)  # private to this app
        except (AttributeError, OSError):
            pass


def apply_theme(window):
    global FAMILY
    installed = set(tkfont.families(window))
    FAMILY = next((name for name in THEME["fonts"] if name in installed), tkfont.nametofont("TkDefaultFont").actual("family"))
    window.configure(bg=BG)
    for name in ("TkDefaultFont", "TkMenuFont", "TkHeadingFont"):
        tkfont.nametofont(name).configure(family=FAMILY, size=10, weight="normal")
    tkfont.nametofont("TkTextFont").configure(family=FAMILY, size=10, weight="normal")
    style = ttk.Style(window)
    style.theme_use("clam")
    body = (FAMILY, 10)
    style.configure(".", background=BG, foreground=TEXT, fieldbackground=FIELD, bordercolor=TRACK,
                    lightcolor=BG, darkcolor=BG, troughcolor=FIELD, font=(FAMILY, 10))
    style.configure("TFrame", background=BG)
    style.configure("TLabel", background=BG, foreground=TEXT)
    style.configure("TEntry", fieldbackground=FIELD, foreground=TEXT, insertcolor=TEXT,
                    bordercolor=TRACK, lightcolor=FIELD, darkcolor=FIELD, padding=6, font=body)
    style.map("TEntry", foreground=[("readonly", MUTED)], fieldbackground=[("readonly", FIELD)],
              bordercolor=[("focus", TEXT)])
    style.configure("TCombobox", fieldbackground=FIELD, foreground=TEXT, background=FIELD,
                    arrowcolor=TEXT, bordercolor=TRACK, lightcolor=FIELD, darkcolor=FIELD,
                    padding=6, font=body)
    style.map("TCombobox", fieldbackground=[("readonly", FIELD)], foreground=[("readonly", TEXT)],
              background=[("active", FIELD)], bordercolor=[("focus", TEXT)])
    window.option_add("*TCombobox*Listbox.background", FIELD)
    window.option_add("*TCombobox*Listbox.foreground", TEXT)
    window.option_add("*TCombobox*Listbox.selectBackground", TEXT)
    window.option_add("*TCombobox*Listbox.selectForeground", PANEL)
    window.option_add("*TCombobox*Listbox.font", body)
    style.configure("TCheckbutton", background=BG, foreground=TEXT, indicatorbackground=FIELD,
                    indicatorforeground=PANEL)
    style.map("TCheckbutton", background=[("active", BG)], indicatorbackground=[("selected", TEXT)])
    style.configure("TNotebook", background=BG, borderwidth=0, tabmargins=(0, 0, 0, 0), lightcolor=BG,
                    darkcolor=BG, bordercolor=PANEL)
    style.configure("TNotebook.Tab", background=BG, foreground=MUTED, padding=(16, 7), borderwidth=0,
                    lightcolor=BG, darkcolor=BG, bordercolor=BG)
    style.map("TNotebook.Tab", background=[("selected", PANEL)], foreground=[("selected", TEXT)],
              lightcolor=[("selected", PANEL)], darkcolor=[("selected", PANEL)], bordercolor=[("selected", PANEL)])
    style.configure("TSeparator", background=TRACK)
    style.configure("Vertical.TScrollbar", background=TRACK, troughcolor=FIELD, bordercolor=FIELD, arrowcolor=TEXT, lightcolor=TRACK,
                    darkcolor=TRACK, relief="flat")
    style.map("Vertical.TScrollbar", background=[("active", MUTED)])
    style.configure("Treeview", background=FIELD, fieldbackground=FIELD, foreground=TEXT, bordercolor=FIELD, lightcolor=FIELD,
                    darkcolor=FIELD, rowheight=30, borderwidth=0, font=body)
    style.map("Treeview", background=[("selected", TEXT)], foreground=[("selected", PANEL)])
    style.configure("Treeview.Heading", background=PANEL, foreground=MUTED, bordercolor=PANEL, lightcolor=PANEL, darkcolor=PANEL,
                    relief="flat", padding=(8, 6), font=(FAMILY, 9, "bold"))
    style.map("Treeview.Heading", background=[("active", PANEL)], foreground=[("active", TEXT)])
    return body


HEALTH = {level: COLOURS[level] for level in ("green", "amber", "red")}
CREDENTIALS = ("channel", "spotify_client_id", "twitch_client_id", "twitch_client_secret")
LIMIT_HELP = {
    "max_pending_requests": "How many songs one viewer can have waiting at once. Mods, the broadcaster and Channel Points redeemers are never limited.",
    "max_pending_vip": "The same, for VIPs. Use 0 for no limit.",
    "min_follow_minutes": "How long someone must have followed before they can use the request command. Subs, VIPs and mods are exempt. 0 turns it off.",
    "background_budget": "If the bot has asked Spotify this many times in the last 30 seconds, the queue view waits a moment so chat commands and buttons come first. 0 turns this off.",
    "local_control": "On Windows, 1 has the bot press play, pause, next and previous in the Spotify app on the same computer, and read the song playing from it, instead of asking Spotify's web service, which costs nothing against Spotify's limits and keeps working through one. Volume, searching and the queue still use the web service. 0 uses the web service for everything. It does nothing on Linux or Mac.",
    "volume_fade_steps": "When the volume is changed by 20 points or more, the bot moves it in this many small steps, a third of a second apart, so it is not jarring. It costs one Spotify request for each step, and a smaller change, such as one tap, is still made at once. 1 turns the fade off.",
    "volume_fade_curve": "1 makes a volume fade start and finish gently, with the biggest steps in the middle. 0 makes the steps all the same size. It only matters when the fade has more than one step.",
    "fade_playback": "1 fades the music down before a pause or a skip and up again after play or a skip, whether it comes from chat, a Stream Deck button or the app. It uses the shape of the volume fade above, and the number of steps below. When the bot is busy, rate limited or the volume cannot be changed, it presses straight away without fading. 0 turns it off.",
    "fade_playback_steps": "How many small steps the music takes down, and back up, around a pause or a skip. More is smoother and takes a little longer, and each step is one Spotify request, so a skip with 7 steps costs about fifteen. Lower it if Spotify keeps rate limiting the bot.",
    "volume_step": "How much each press of a Stream Deck volume button changes Spotify's volume.",
    "max_spotify_wait_minutes": "If Spotify asks the bot to slow down, the bot waits as long as Spotify says, however long that is. This is how long it waits when Spotify does not say, and the wait doubles each time it happens again, up to an hour.",
    "search_choices": "How many songs to offer when someone types a song name. 0 queues the best match without asking.",
    "auto_queue": "1 queues without asking when the match is certain. 0 always asks.",
}


def explain(line):
    """Turn a log line into a plain sentence about what to do, or an empty string."""
    text = line.lower()
    if "weren't applied" in text:
        return "the saved settings have a mistake, so the bot kept using the old ones. open the log file for the details."
    if "http 5" in text or "didn't answer" in text:
        return "spotify is having trouble right now. the bot tries reads again by itself, and requests work again once spotify recovers."
    if "http 429" in text or "rate-limiting" in text:
        return "spotify is rate-limiting the bot. it pauses and resumes on its own."
    if "http 401" in text or "authorization" in text or "login failed" in text or "run setup" in text:
        return "a sign-in has expired or changed. use connect spotify or connect twitch in setup."
    if "http 403" in text or "http 404" in text:
        return "spotify refused that. check premium is connected and spotify is playing on this pc."
    if "unexpected error" in text or "command failed" in text:
        return "a command failed. click copy log and send it over if it keeps happening."
    return ""


class SentenceVar(tk.StringVar):
    def set(self, value):
        super().set(style_text(value))


class Label(ttk.Label):
    def __init__(self, parent, **kwargs):
        if "text" in kwargs and THEME["lowercase"]:
            kwargs["text"] = kwargs["text"].lower()
        super().__init__(parent, **kwargs)

    def configure(self, cnf=None, **kwargs):
        if "text" in kwargs and THEME["lowercase"]:
            kwargs["text"] = kwargs["text"].lower()
        return super().configure(cnf, **kwargs)

    config = configure


def rounded(canvas, x1, y1, x2, y2, radius, **options):
    points = [x1 + radius, y1, x2 - radius, y1, x2, y1, x2, y1 + radius, x2, y2 - radius, x2, y2,
              x2 - radius, y2, x1 + radius, y2, x1, y2, x1, y2 - radius, x1, y1 + radius, x1, y1]
    return canvas.create_polygon(points, smooth=True, **options)


def blend(low, high, amount):
    a = [int(low[i:i + 2], 16) for i in (1, 3, 5)]
    b = [int(high[i:i + 2], 16) for i in (1, 3, 5)]
    return "#%02x%02x%02x" % tuple(round(x + (y - x) * amount) for x, y in zip(a, b))


class RoundButton(tk.Canvas):
    def __init__(self, parent, text, command, primary=False):
        font = tkfont.Font(family=FAMILY, size=10, weight="bold")
        self.label = text.lower() if THEME["lowercase"] else text
        width, height = font.measure(self.label) + 36, font.metrics("linespace") + 16
        super().__init__(parent, width=width, height=height, bg=BG, highlightthickness=0, cursor="hand2")
        self.command = command
        self.rest, self.over = (TEXT, blend(TEXT, BG, 0.14)) if primary else (FIELD, blend(FIELD, TEXT, 0.08))
        self.shape = rounded(self, 1, 1, width - 1, height - 1, (height - 2) / 2, fill=self.rest, outline="")
        self.create_text(width / 2, height / 2, text=self.label, font=font,
                         fill=PANEL if primary else TEXT)
        self.bind("<Enter>", lambda _e: self.itemconfigure(self.shape, fill=self.over))
        self.bind("<Leave>", lambda _e: self.itemconfigure(self.shape, fill=self.rest))
        self.bind("<ButtonRelease-1>", self.release)

    def release(self, event):
        if 0 <= event.x <= self.winfo_width() and 0 <= event.y <= self.winfo_height():
            self.command()


class Banner(tk.Canvas):
    STAR = ((0, -1), (.18, -.18), (1, 0), (.18, .18), (0, 1), (-.18, .18), (-1, 0), (-.18, -.18))

    def __init__(self, parent):
        super().__init__(parent, height=70, bg=BG, highlightthickness=0)
        self.panel = rounded(self, 1, 1, 2, 69, 25, fill=PANEL, outline="")
        font = tkfont.Font(family=FAMILY, size=17, weight="bold")
        left = 28
        icon = ROOT / THEME["icon"] if THEME["icon"] else None
        if icon and icon.is_file():
            try:
                self.mark = tk.PhotoImage(file=str(icon)).subsample(6)  # keep a reference
                self.create_image(24, 35, anchor="w", image=self.mark)
                left = 76
            except tk.TclError:
                pass
        self.create_text(left, 35, anchor="w", text=APP_NAME, font=font, fill=TEXT)
        self.health_ring = self.create_oval(0, 0, 0, 0, fill=PANEL, outline="")
        self.health_dot = self.create_oval(0, 0, 0, 0, fill=HEALTH["red"], outline="")
        self.health_text = self.create_text(0, 0, anchor="e", text="bot stopped", fill=TEXT,
                                            font=tkfont.Font(family=FAMILY, size=10, weight="bold"))
        self.stars = [self.create_polygon(0, 0, 0, 0, 0, 0, fill=PANEL, outline="") for _ in range(5)] \
            if THEME["sparkles"] else []
        self.started = time.monotonic()
        self.bind("<Configure>", self.resize)
        if self.stars:
            self.after(60, self.tick)

    def resize(self, event):
        self.delete(self.panel)
        self.panel = rounded(self, 1, 1, event.width - 1, 69, 25, fill=PANEL, outline="")
        self.tag_lower(self.panel)
        self.place_health(event.width)

    def place_health(self, width=None):
        centre = (width or max(self.winfo_width(), 300)) - 36
        self.coords(self.health_ring, centre - 14, 21, centre + 14, 49)
        self.coords(self.health_dot, centre - 9, 26, centre + 9, 44)
        self.coords(self.health_text, centre - 24, 35)

    def set_health(self, level, text):
        """level is green (all good), amber (working, or something needs a look) or red (stopped or broken)."""
        self.itemconfigure(self.health_dot, fill=HEALTH[level])
        self.itemconfigure(self.health_ring, fill=blend(PANEL, HEALTH[level], 0.3))
        self.itemconfigure(self.health_text, text=style_text(text))
        self.place_health()

    def tick(self):
        try:
            width = max(self.winfo_width(), 300)
            now = time.monotonic() - self.started
            for index, star in enumerate(self.stars):
                period = 7 + index * 0.8
                progress = ((now / period) + index * 0.37) % 1
                x = width * (0.36 + 0.06 * index) + progress * 26
                y = 56 - progress * 44
                size = 5 + (index % 3) * 2.5
                glow = max(0.0, 1 - abs(progress * 2 - 1) ** 2) * 0.85
                self.coords(star, *[value for dx, dy in self.STAR for value in (x + dx * size, y + dy * size)])
                self.itemconfigure(star, fill=blend(PANEL, TEXT, glow))
            self.after(60, self.tick)
        except tk.TclError:
            pass


def open_file(path):
    """Open a file with whatever the computer uses for it, which for a Stream Deck plugin is Stream Deck."""
    if os.name == "nt":
        os.startfile(str(path))
    elif sys.platform == "darwin":
        subprocess.run(["open", str(path)], check=True)
    else:
        subprocess.run(["xdg-open", str(path)], check=True)


class Scroller(ttk.Frame):
    """A part of the window that scrolls when there is more in it than fits. Put widgets in .body."""

    def __init__(self, parent):
        super().__init__(parent)
        self.columnconfigure(0, weight=1)
        self.rowconfigure(0, weight=1)
        canvas = self.canvas = tk.Canvas(self, height=1, bg=ttk.Style().lookup("TFrame", "background"),
                                         highlightthickness=0, yscrollincrement=20)
        canvas.grid(row=0, column=0, sticky="nsew")
        scroll = ttk.Scrollbar(self, orient="vertical", command=canvas.yview)
        scroll.grid(row=0, column=1, sticky="ns", padx=(6, 0))
        canvas.configure(yscrollcommand=scroll.set)
        self.body = ttk.Frame(canvas)
        self.inner = canvas.create_window(0, 0, window=self.body, anchor="nw")
        canvas.bind("<Configure>", self.fit)
        self.body.bind("<Configure>", self.fit)
        for sequence in ("<MouseWheel>", "<Button-4>", "<Button-5>"):
            canvas.bind_all(sequence, self.wheel, add="+")

    def fit(self, _event=None):
        canvas = self.canvas
        canvas.itemconfigure(self.inner, width=canvas.winfo_width())
        canvas.configure(scrollregion=(0, 0, canvas.winfo_width(), max(self.body.winfo_reqheight(), canvas.winfo_height())))

    def wheel(self, event):
        if str(event.widget).startswith(str(self) + "."):
            self.canvas.yview_scroll(-3 if event.num == 4 or event.delta > 0 else 3, "units")

    def follow_focus(self, widget=None):
        """Keep whatever has the keyboard on screen when someone moves through with the Tab key."""
        for child in (widget or self.body).winfo_children():
            child.bind("<FocusIn>", self.reveal, add="+")
            self.follow_focus(child)

    def reveal(self, event):
        canvas = self.canvas
        top = event.widget.winfo_rooty() - self.body.winfo_rooty()
        bottom, first = top + event.widget.winfo_height(), canvas.canvasy(0)
        if top < first:
            canvas.yview_moveto(top / self.body.winfo_reqheight())
        elif bottom > first + canvas.winfo_height():
            canvas.yview_moveto((bottom - canvas.winfo_height()) / self.body.winfo_reqheight())


class ControlPanel:
    def __init__(self, window):
        self.window = window
        self.config = read_json(CONFIG_PATH, {"channel": ""})
        self.commands = command_settings(self.config)
        self.selected = None
        self.fields = {}
        self.reply_vars = {}
        self.limit_vars = {}
        self.connected = self.was_connected = False
        self.spotify_trouble = self.signin_problem = self.settings_problem = self.last_exit_error = False
        self.redirects = []
        self.child = None
        self.events = queue.SimpleQueue()
        self.status = SentenceVar()
        self.status.set("Bot stopped")
        self.note = SentenceVar()
        if THEME_PROBLEMS:
            self.note.set(" ".join(THEME_PROBLEMS))
        self.name = tk.StringVar()
        self.access = tk.StringVar()
        self.enabled = tk.BooleanVar()
        self.reward_cost = tk.StringVar(value="500")
        self.reward_title = tk.StringVar(value="Spotify Song Request")
        self.auto_update = tk.BooleanVar(value=bool(self.config.get("auto_update", True)))
        self.auto_start = tk.BooleanVar(value=self.config.get("auto_start_bot", True) is not False)
        self.update_text = tk.StringVar()
        self.checking = False
        self.update_info = None         # the newest version found, and whether it has been downloaded
        self.update_later = set()       # versions the person chose Later for, in this session
        self.update_failures = 0        # checks that failed in a row, so the next one waits longer
        self.update_timer = None
        self.exit_code = 0

        window.title(APP_NAME)
        icon = ROOT / THEME["icon"] if THEME["icon"] else None
        if icon and icon.is_file():
            try:
                self.icon = tk.PhotoImage(file=str(icon))  # keep a reference, or Tk drops it
                window.iconphoto(True, self.icon)
            except tk.TclError:
                pass
        window.geometry("900x900")
        window.minsize(820, 860)
        window.protocol("WM_DELETE_WINDOW", self.close)
        apply_theme(window)
        frame = ttk.Frame(window, padding=18)
        frame.pack(fill="both", expand=True)
        self.banner = Banner(frame)
        self.banner.pack(fill="x", pady=(0, 4))
        toolbar = ttk.Frame(frame, padding=(0, 9))
        toolbar.pack(fill="x")
        self.toolbar = toolbar
        # Shown only while a newer version is waiting. It sits under the banner, where it is seen at any moment, not only at start.
        self.update_bar = tk.Frame(frame, bg=FIELD)
        self.update_label = tk.Label(self.update_bar, bg=FIELD, fg=TEXT, font=(FAMILY, 10, "bold"), anchor="w", justify="left")
        self.update_label.pack(side="left", padx=12, pady=8)
        RoundButton(self.update_bar, text="Later", command=self.update_later_clicked).pack(side="right", padx=(0, 10), pady=6)
        self.update_now_button = RoundButton(self.update_bar, text="Update now", command=self.update_now, primary=True)
        self.update_now_button.pack(side="right", padx=6, pady=6)
        RoundButton(toolbar, text="Start bot", command=lambda: self.launch("run"), primary=True).pack(side="left")
        RoundButton(toolbar, text="Stop bot", command=self.stop).pack(side="left", padx=6)
        RoundButton(toolbar, text="Save changes", command=self.save_all, primary=True).pack(side="left")
        RoundButton(toolbar, text="Open log file", command=self.open_log).pack(side="left", padx=(6, 0))
        RoundButton(toolbar, text="Copy log", command=self.copy_log).pack(side="left", padx=6)
        Label(toolbar, textvariable=self.status).pack(side="left", padx=8)

        # Packed from the bottom and before the tabs, so a tall tab can never squeeze the log away.
        self.log = tk.Text(frame, height=7, wrap="word", state="disabled", font=("Consolas", 9), bg=FIELD,
                           fg=TEXT, insertbackground=TEXT, relief="flat", highlightthickness=0, padx=8, pady=6)
        self.log.pack(side="bottom", fill="x")
        Label(frame, textvariable=self.note, wraplength=700).pack(side="bottom", anchor="w", pady=(8, 4))
        tabs = ttk.Notebook(frame)
        tabs.pack(fill="both", expand=True)
        self.tabs = tabs
        queue_tab = ttk.Frame(tabs, padding=14)
        setup = ttk.Frame(tabs, padding=14)
        commands = ttk.Frame(tabs, padding=14)
        limits = ttk.Frame(tabs, padding=14)
        blocked = ttk.Frame(tabs, padding=14)
        tabs.add(queue_tab, text="Queue")
        tabs.add(setup, text="Setup")
        tabs.add(limits, text="Limits")
        tabs.add(commands, text="Commands")
        tabs.add(blocked, text="Blocked songs")
        deck = Scroller(tabs)
        tabs.add(deck, text="Stream Deck")
        self.build_queue(queue_tab)
        page = Scroller(setup)
        page.pack(fill="both", expand=True)
        self.build_setup(page.body)
        self.build_startup(page.body)
        page.follow_focus()
        numbers = Scroller(limits)
        numbers.pack(fill="both", expand=True)
        self.build_limits(numbers.body)
        numbers.follow_focus()
        self.build_commands(commands)
        self.build_blocked(blocked)
        self.build_deck(deck.body)
        deck.follow_focus()

        self.log.tag_configure("warn", foreground=COLOURS["problem"])
        self.log.tag_configure("good", foreground=COLOURS["accent"])
        self.window.after(100, self.poll_child)
        self.refresh_health()
        self.person_chose_tab = False
        self.switching = False
        tabs.select(queue_tab if auto_start_ready(self.config) else setup)
        tabs.bind("<<NotebookTabChanged>>", self.tab_changed)
        self.window.after(2000, self.queue_tick)
        if updater.on_probation(ROOT):
            # The new version has been open long enough to be kept, so the old one is no longer needed in a hurry.
            self.window.after(updater.PROBATION_SECONDS * 1000 + 2000, lambda: updater.confirm(ROOT))
        self.schedule_check(updater.first_delay())

    def refresh_health(self):
        """Green: connected and healthy. Amber: starting, reconnecting, or something to look at.
        Red: the bot is stopped or needs you to sign in again."""
        child = self.child
        if child and child[0] != "run":
            state = ("amber", "working")
        elif not child:
            state = ("red", "stopped with an error") if self.last_exit_error else ("red", "bot stopped")
        elif self.signin_problem:
            state = ("red", "sign in needed")
        elif not self.connected:
            state = ("amber", "reconnecting" if self.was_connected else "starting")
        elif self.spotify_trouble:
            state = ("amber", "spotify trouble")
        elif self.settings_problem:
            state = ("amber", "settings not applied")
        else:
            state = ("green", "connected")
        self.banner.set_health(*state)

    def track_health(self, line):
        low = line.lower()
        if "connected to twitch chat as" in low:
            self.connected = self.was_connected = True
            self.signin_problem = False
        elif "twitch chat disconnected" in low:
            self.connected = False
        if "spotify" in low and " warning " in low and any(
                word in low for word in ("http 5", "didn't answer", "rate-limiting", "spotify 429", "http 429")):
            self.spotify_trouble = True
        elif "spotify" in low and "-> ok" in low:
            self.spotify_trouble = self.signin_problem = False
        if any(word in low for word in ("http 401", "login failed", "authorization changed", "run setup")):
            self.signin_problem = True
        if "settings changed but weren't applied" in low:
            self.settings_problem = True
        elif "settings reloaded from" in low:
            self.settings_problem = False
        self.refresh_health()

    def build_setup(self, parent):
        parent.columnconfigure(1, weight=1)
        self.field(parent, 0, "Twitch channel", "channel")
        self.field(parent, 1, "Spotify Client ID", "spotify_client_id")
        self.field(parent, 2, "Twitch Client ID", "twitch_client_id")
        self.field(parent, 3, "Twitch Client Secret", "twitch_client_secret", secret=True)
        self.field(parent, 4, "Twitch Reward ID (optional)", "reward_id")

        buttons = ttk.Frame(parent)
        buttons.grid(row=5, column=0, columnspan=2, sticky="w", pady=8)
        for title, action in (("Connect Spotify", lambda: self.launch("connect-spotify")),
                              ("Connect Twitch", lambda: self.launch("connect-twitch")),
                              ("Check connections", lambda: self.launch("check"))):
            RoundButton(buttons, text=title, command=action).pack(side="left", padx=(0, 5))

        for row, name, target, redirect in (
            (6, "Spotify Dashboard", "https://developer.spotify.com/dashboard", "http://127.0.0.1:8783/callback"),
            (7, "Twitch Dev Console", "https://dev.twitch.tv/console/apps", "http://localhost:8783/callback"),
        ):
            RoundButton(parent, text=name, command=lambda url=target: webbrowser.open(url)).grid(row=row, column=0, sticky="w", pady=3)
            shown = tk.StringVar(value=redirect)
            self.redirects.append(shown)  # keep a reference, or Tk shows an empty box
            entry = ttk.Entry(parent, textvariable=shown, state="readonly")
            entry.grid(row=row, column=1, sticky="ew", pady=3)

        ttk.Separator(parent).grid(row=8, column=0, columnspan=2, sticky="ew", pady=9)
        Label(parent, text="New Channel Points reward").grid(row=9, column=0, sticky="w")
        reward = ttk.Frame(parent)
        reward.grid(row=9, column=1, sticky="ew")
        ttk.Entry(reward, textvariable=self.reward_title).pack(side="left", fill="x", expand=True)
        ttk.Entry(reward, width=7, textvariable=self.reward_cost).pack(side="left", padx=4)
        RoundButton(reward, text="Create reward", command=self.create_reward).pack(side="right")

        ttk.Separator(parent).grid(row=10, column=0, columnspan=2, sticky="ew", pady=9)
        Label(parent, text="Updates").grid(row=11, column=0, sticky="nw")
        updates = ttk.Frame(parent)
        updates.grid(row=11, column=1, sticky="ew")
        Label(updates, textvariable=self.update_text, wraplength=560).pack(anchor="w")
        ttk.Checkbutton(updates, text="Update the app automatically, only when the bot is stopped",
                        variable=self.auto_update).pack(anchor="w", pady=(4, 6))
        actions = ttk.Frame(updates)
        actions.pack(anchor="w")
        # Shown whenever a newer version is waiting, even after Later was chosen on the bar at the top.
        self.update_now_setup = RoundButton(actions, text="Update now", command=self.update_now, primary=True)
        RoundButton(actions, text="Check now", command=lambda: self.check_updates(True)).pack(side="left")
        RoundButton(actions, text="Go back a version", command=self.go_back).pack(side="left", padx=6)
        self.update_text.set(f"Version {updater.read_version(ROOT)}")

        ttk.Separator(parent).grid(row=12, column=0, columnspan=2, sticky="ew", pady=9)
        Label(parent, text="Shortcuts").grid(row=13, column=0, sticky="nw")
        shortcuts = ttk.Frame(parent)
        shortcuts.grid(row=13, column=1, sticky="ew")
        Label(shortcuts, text=f"Open the app with a click, from the desktop or the {where_names()}. Each shortcut starts the app from this folder, so keep the folder where it is.",
              wraplength=560).pack(anchor="w")
        buttons = ttk.Frame(shortcuts)
        buttons.pack(anchor="w", pady=(6, 0))
        RoundButton(buttons, text="Add to desktop", command=lambda: self.add_shortcut("desktop")).pack(side="left")
        RoundButton(buttons, text=f"Add to {where_names()}", command=lambda: self.add_shortcut("menu")).pack(side="left", padx=6)
        RoundButton(buttons, text="Remove shortcuts", command=self.take_away_shortcuts).pack(side="left")

    def add_shortcut(self, kind):
        place = "the desktop" if kind == "desktop" else f"the {where_names()}"

        def work():
            try:
                path = create_shortcut(kind, APP_NAME, ROOT)
                text = f"Added to {place}: {path}"
            except (OSError, RuntimeError, subprocess.SubprocessError) as error:
                text = f"Could not add it to {place}: {error}"
            self.events.put(("shortcut", text))

        threading.Thread(target=work, daemon=True).start()

    def take_away_shortcuts(self):
        def work():
            try:
                text = f"Removed {remove_shortcuts(APP_NAME)} shortcut(s) this app made."
            except (OSError, subprocess.SubprocessError) as error:
                text = f"Could not remove them: {error}"
            self.events.put(("shortcut", text))

        threading.Thread(target=work, daemon=True).start()

    def build_queue(self, parent):
        parent.columnconfigure(0, weight=1)
        parent.rowconfigure(2, weight=1)
        self.queue_now = tk.StringVar()
        self.queue_note = SentenceVar()
        self.queue_rows = {}               # what each row of the list is: its song's address and name
        self.queue_hidden = {}             # songs just removed, kept off the list until the bot has caught up
        self.queue_asking = False
        header = ttk.Frame(parent)
        header.grid(row=0, column=0, sticky="ew")
        header.columnconfigure(0, weight=1)
        Label(header, textvariable=self.queue_now, wraplength=600, font=(FAMILY, 11, "bold")).grid(row=0, column=0, sticky="w")
        RoundButton(header, text="Skip this song", command=self.skip_song).grid(row=0, column=1, sticky="e")
        Label(parent, text="Up next", foreground=MUTED).grid(row=1, column=0, sticky="w", pady=(12, 4))
        holder = ttk.Frame(parent)
        holder.grid(row=2, column=0, sticky="nsew")
        holder.columnconfigure(0, weight=1)
        holder.rowconfigure(0, weight=1)
        self.queue_list = ttk.Treeview(holder, columns=("song", "artist", "by", "when"), show="headings", selectmode="extended")
        for column, title, width, stretch in (("song", "Song", 260, True), ("artist", "Artist", 170, True),
                                              ("by", "Requested by", 130, False), ("when", "Plays in", 100, False)):
            self.queue_list.heading(column, text=style_text(title), anchor="w")
            self.queue_list.column(column, width=width, minwidth=60, stretch=stretch, anchor="w")
        scroll = ttk.Scrollbar(holder, orient="vertical", command=self.queue_list.yview)
        self.queue_list.configure(yscrollcommand=scroll.set)
        self.queue_list.grid(row=0, column=0, sticky="nsew")
        scroll.grid(row=0, column=1, sticky="ns")
        self.queue_list.bind("<Delete>", lambda _e: self.remove_selected())
        actions = ttk.Frame(parent)
        actions.grid(row=3, column=0, sticky="ew", pady=(10, 0))
        RoundButton(actions, text="Remove selected", command=self.remove_selected, primary=True).pack(side="left")
        Label(actions, textvariable=self.queue_note, wraplength=520, foreground=MUTED).pack(side="left", padx=12)
        Label(parent, text="Spotify cannot take a song out of its queue, so a removed song is skipped the moment it starts.",
              wraplength=700, foreground=MUTED).grid(row=4, column=0, sticky="w", pady=(8, 0))
        self.queue_now.set(style_text("Start the bot to see the queue."))

    def build_deck(self, parent):
        parent.columnconfigure(2, weight=1)
        Label(parent, wraplength=700, justify="left", text=(
            "Five buttons for your Stream Deck that control Spotify through this bot: previous, play and pause, next, volume down and "
            "volume up. They only work while the bot is running, and Stream Deck has to be on this computer.\n\n"
            "The plugin is the best way to have them. Press Install plugin and Stream Deck asks to add it. Its five actions then appear in "
            "the list under " + THEME["name"] + ", ready to drag onto keys. The volume keys show the volume, and every key gets a red circle and "
            "the minutes left while Spotify has the bot waiting. It needs Stream Deck 6.4 or newer.")).grid(
            row=0, column=0, columnspan=4, sticky="w", pady=(0, 10))
        plugin = ttk.Frame(parent)
        plugin.grid(row=1, column=0, columnspan=4, sticky="w", pady=(0, 10))
        RoundButton(plugin, text="Install plugin", command=self.install_deck_plugin, primary=True).pack(side="left")
        RoundButton(plugin, text="Save plugin file", command=self.save_deck_plugin).pack(side="left", padx=6)
        self.deck_warning = tk.StringVar()
        self.deck_banner = Label(parent, textvariable=self.deck_warning, wraplength=700, foreground=THEME["colours"]["red"],
                                 font=(FAMILY, 10, "bold"))
        self.deck_banner.grid(row=2, column=0, columnspan=4, sticky="w", pady=(0, 8))
        self.deck_banner.grid_remove()
        Label(parent, wraplength=700, justify="left", foreground=MUTED, text=(
            "Or without the plugin, with a Website action for each button. The keys then show a picture that never changes.\n"
            "1. Press Save pictures and choose a folder.\n"
            "2. In Stream Deck, drag a Website action (in the System group) onto a key, copy that button's address into it, and tick "
            "GET request in background.\n"
            "3. Click the key's picture and choose its file from the folder.")).grid(row=3, column=0, columnspan=4, sticky="w", pady=(0, 8))
        self.deck_addresses, self.deck_pictures, self.deck_labels, self.deck_limited = {}, {}, {}, False
        for number, (kind, title, _) in enumerate(deck_icons.BUTTONS, 4):
            self.deck_labels[kind] = Label(parent)
            self.deck_labels[kind].grid(row=number, column=0, padx=(0, 12), pady=4)
            self.show_deck_picture(kind)
            Label(parent, text=title).grid(row=number, column=1, sticky="w", padx=(0, 12))
            address = self.deck_addresses[kind] = tk.StringVar()
            ttk.Entry(parent, textvariable=address, state="readonly").grid(row=number, column=2, sticky="ew", padx=(0, 8))
            RoundButton(parent, text="Copy address", command=lambda var=address: self.copy_address(var)).grid(row=number, column=3)
        actions = ttk.Frame(parent)
        actions.grid(row=9, column=0, columnspan=4, sticky="w", pady=(12, 4))
        RoundButton(actions, text="Save pictures", command=self.save_deck_pictures).pack(side="left")
        RoundButton(actions, text="Make new addresses", command=self.renew_deck_addresses).pack(side="left", padx=6)
        self.deck_note = SentenceVar()
        Label(parent, textvariable=self.deck_note, wraplength=700, foreground=MUTED).grid(
            row=10, column=0, columnspan=4, sticky="w", pady=(4, 0))
        Label(parent, wraplength=700, foreground=MUTED, text=(
            "The plugin and the addresses hold a secret that only this computer knows, so a web page cannot press a button. If one gets out, "
            "make new addresses, then install the plugin again and paste the new addresses into any Website actions. The plugin asks the bot "
            "for its status every few seconds, which costs Spotify nothing, and a press asks Spotify once or twice.")).grid(
            row=11, column=0, columnspan=4, sticky="w", pady=(8, 0))
        self.refresh_deck()
        self.deck_tick()

    def show_deck_picture(self, kind):
        """The button's picture on this tab, with a red circle while Spotify has the bot waiting. Each is drawn the first time it is needed."""
        key = (kind, self.deck_limited)
        if key not in self.deck_pictures:
            try:
                data = deck_icons.render(kind, THEME["colours"], 144, limited=self.deck_limited)
                self.deck_pictures[key] = tk.PhotoImage(data=base64.b64encode(data)).subsample(2, 2)
            except tk.TclError:
                self.deck_pictures[key] = None
        if self.deck_pictures[key]:
            self.deck_labels[kind].configure(image=self.deck_pictures[key])

    def deck_tick(self):
        """Every few seconds, look at the wait the bot has saved, which is a small file on this computer and costs Spotify nothing."""
        self.window.after(3000, self.deck_tick)
        left = saved_wait()
        note = deck_icons.limited_note(left, format_wait)
        if self.deck_warning.get() != note:
            self.deck_warning.set(note)
        changed = bool(left) != self.deck_limited
        if note:
            self.deck_banner.grid()
        else:
            self.deck_banner.grid_remove()
        if changed:
            self.deck_limited = bool(left)
            for kind in self.deck_labels:
                self.show_deck_picture(kind)

    def deck_token(self, renew=False):
        token = self.config.get("control_token")
        if renew or not (isinstance(token, str) and CONTROL_TOKEN.fullmatch(token)):
            token = secrets.token_urlsafe(24)
            save_json(CONFIG_PATH, {**read_json(CONFIG_PATH, {}), "control_token": token}, private=True)  # read afresh, so nothing saved meanwhile is lost
            self.config = {**self.config, "control_token": token}
        return token

    def refresh_deck(self):
        port = feed_port(self.config)
        try:
            token = self.deck_token()
        except OSError as error:
            self.deck_note.set(f"Couldn't make the addresses: {error}")
            return
        for kind, _, action in deck_icons.BUTTONS:
            self.deck_addresses[kind].set(f"http://127.0.0.1:{port}/control/{token}/{action}" if port else "")
        self.deck_note.set("" if port else "The queue feed is turned off (feed_port is 0 in config.json), and the buttons use it, so they can't work.")

    def renew_deck_addresses(self):
        if messagebox.askyesno("Make new addresses", "The buttons you have already set up will stop working until you paste the new "
                               "addresses into them. Make new addresses?"):
            try:
                self.deck_token(renew=True)
            except OSError as error:
                messagebox.showerror("Couldn't make new addresses", str(error))
                return
            self.refresh_deck()
            self.note.set("New addresses made. The running bot uses them within a second.")

    def copy_address(self, var):
        if var.get():
            self.window.clipboard_clear()
            self.window.clipboard_append(var.get())
            self.note.set("Address copied. Paste it into the Website action in Stream Deck.")

    def save_deck_pictures(self):
        folder = filedialog.askdirectory(title="Choose where to save the button pictures", initialdir=str(Path.home()))
        if not folder:
            return
        try:
            written = deck_icons.write_icons(folder, THEME["colours"])
        except OSError as error:
            messagebox.showerror("Couldn't save the pictures", str(error))
            return
        self.note.set(f"Saved {len(written)} pictures to {folder}.")

    def make_plugin(self, then):
        """Make the Stream Deck plugin file, on another thread because drawing its pictures takes a few seconds, and give it to then."""
        port = feed_port(self.config)
        if not port:
            messagebox.showinfo("Queue feed is off", "The plugin talks to the bot through the queue feed, which is turned off "
                                "(feed_port is 0 in config.json), so it cannot work until that is changed.")
            return
        try:
            token = self.deck_token()
        except OSError as error:
            messagebox.showerror("Couldn't make the plugin", str(error))
            return
        self.note.set("Making the plugin...")

        def work():
            try:
                data = deck_plugin.build(f"http://127.0.0.1:{port}", token, THEME["colours"], THEME["name"])
            except Exception as error:      # anything, so the note does not stay on "Making the plugin..." for ever
                self.window.after(0, lambda: (self.note.set(""), messagebox.showerror("Couldn't make the plugin", str(error))))
                return
            self.window.after(0, lambda: then(data))

        threading.Thread(target=work, daemon=True).start()

    def install_deck_plugin(self):
        """Make the plugin and open it, which is how Stream Deck is asked to install it."""
        def open_it(data):
            path = Path(tempfile.mkdtemp(prefix="song-requests-")) / "SongRequests.streamDeckPlugin"
            try:
                path.write_bytes(data)
                open_file(path)
            except (OSError, subprocess.SubprocessError) as error:
                messagebox.showerror("Couldn't open the plugin", f"{error}\n\nOpen this file on the computer with Stream Deck:\n{path}")
                return
            self.note.set("Stream Deck should now ask to install the plugin. If it does not, open " + str(path))
        self.make_plugin(open_it)

    def save_deck_plugin(self):
        path = filedialog.asksaveasfilename(title="Save the Stream Deck plugin", defaultextension=".streamDeckPlugin",
                                            initialfile="SongRequests.streamDeckPlugin", initialdir=str(Path.home()),
                                            filetypes=[("Stream Deck plugin", "*.streamDeckPlugin")])
        if not path:
            return

        def save(data):
            try:
                Path(path).write_bytes(data)
            except OSError as error:
                messagebox.showerror("Couldn't save the plugin", str(error))
                return
            self.note.set(f"Saved the plugin to {path}. Open it to install it in Stream Deck.")
        self.make_plugin(save)

    def tab_changed(self, _event=None):
        if self.tabs.tab(self.tabs.select(), "text") == "Stream Deck":
            self.refresh_deck()          # the address holds the queue feed's port, which may have changed in config.json
        if not self.switching:
            self.person_chose_tab = True
        if self.tabs.index(self.tabs.select()) == 0:
            self.queue_poll()

    def show_queue_tab(self):
        """Take the person to the queue, once, when the bot is working, unless they have already chosen where to be."""
        if not self.person_chose_tab and self.tabs.index(self.tabs.select()) != 0:
            self.switching = True
            self.tabs.select(0)
            self.window.after(200, lambda: setattr(self, "switching", False))

    def queue_tick(self):
        """While the bot runs and the queue is showing, ask it for the queue. Every question makes the bot ask Spotify, which
        limits how often it can be asked, so this is slow, pauses while the window is minimised and starts at once on opening the tab."""
        self.window.after(20000, self.queue_tick)
        if self.window.state() != "iconic":
            self.queue_poll()

    def queue_poll(self):
        running = bool(self.child and self.child[0] == "run")
        if not running:
            self.queue_now.set(style_text("Start the bot to see the queue."))
            self.queue_note.set("")
            self.draw_queue([])
            return
        if self.tabs.index(self.tabs.select()) != 0 or self.queue_asking:
            return
        port = feed_port(self.config)
        if not port:
            self.queue_now.set(style_text("The queue feed is turned off."))
            self.queue_note.set("Set feed_port in config.json to a port number, and restart the bot.")
            return
        self.queue_asking = True

        def work():
            try:
                self.events.put(("queue", fetch_queue(port)))
            except (OSError, ValueError):
                self.events.put(("queue", None))

        threading.Thread(target=work, daemon=True).start()

    def show_queue(self, data):
        self.queue_asking = False
        if not data or not data.get("ok") and not data.get("queue") and not data.get("now"):
            self.queue_now.set(style_text("Waiting for the bot..."))
            problem = (data or {}).get("problem")
            self.queue_note.set(problem or "The bot is starting, or cannot reach Spotify yet.")
            self.draw_queue([])
            if not problem:
                self.window.after(1200, self.queue_poll)    # the first question only wakes the bot's feed, so ask again soon
            return
        now = data.get("now")
        if now:
            by = f" · requested by {now['requested_by']}" if now.get("requested_by") else ""
            self.queue_now.set(style_text(f"Now playing: {now.get('title', '')} · {now.get('artist', '')}{by}"))
        else:
            self.queue_now.set(style_text("Nothing is playing."))
        moment = time.monotonic()
        self.queue_hidden = {uri: until for uri, until in self.queue_hidden.items() if until > moment}
        rows = [row for row in data.get("queue", []) if row.get("uri") not in self.queue_hidden]
        self.queue_note.set("" if rows else "The queue is empty.")
        self.draw_queue(rows)

    def draw_queue(self, rows):
        shown = [(row.get("uri"), row) for row in rows]
        keep = {item: self.queue_rows[item][0] for item in self.queue_list.selection() if item in self.queue_rows}
        signature = [(uri, row.get("wait_seconds"), row.get("requested_by")) for uri, row in shown]
        if signature == getattr(self, "queue_signature", None):
            return
        self.queue_signature = signature
        wanted = {uri for uri, _ in shown}
        self.queue_list.delete(*self.queue_list.get_children())
        self.queue_rows = {}
        chosen = []
        for number, (uri, row) in enumerate(shown):
            wait = row.get("wait_seconds")
            when = "" if wait is None else ("under a minute" if wait < 45 else f"{max(1, round(wait / 60))} min" if wait < 3600
                                          else f"{wait // 3600} h {round(wait % 3600 / 60)} min")
            item = self.queue_list.insert("", "end", iid=f"row{number}", values=(row.get("title", ""), row.get("artist", ""),
                                          row.get("requested_by") or style_text("you"), when))
            self.queue_rows[item] = (uri, f"{row.get('artist', '')} - {row.get('title', '')}".strip(" -"))
            if uri in keep.values() and uri in wanted:
                chosen.append(item)
        if chosen:
            self.queue_list.selection_set(chosen)

    def remove_selected(self):
        picked = [self.queue_rows[item] for item in self.queue_list.selection() if item in self.queue_rows]
        if not picked:
            self.queue_note.set("Select the songs to remove first.")
            return
        for uri, label in picked:
            try:
                send_command(ROOT, {"action": "remove", "uri": uri, "label": label})
            except OSError as error:
                self.queue_note.set(f"Could not ask the bot: {error}")
                return
            self.queue_hidden[uri] = time.monotonic() + 20      # the bot takes a moment, so the song stays off the list meanwhile
        self.queue_signature = None
        for item in self.queue_list.selection():
            self.queue_list.delete(item)
        self.queue_note.set(f"Removed {len(picked)} song(s). Each is skipped the moment it starts.")

    def skip_song(self):
        if not (self.child and self.child[0] == "run"):
            self.queue_note.set("Start the bot first.")
            return
        try:
            send_command(ROOT, {"action": "skip"})
        except OSError as error:
            self.queue_note.set(f"Could not ask the bot: {error}")
            return
        self.queue_note.set("Skipping to the next song.")

    def build_startup(self, parent):
        ttk.Separator(parent).grid(row=20, column=0, columnspan=2, sticky="ew", pady=9)
        Label(parent, text="Start-up").grid(row=21, column=0, sticky="nw")
        ttk.Checkbutton(parent, text="Start the bot when the app opens, once setup is complete",
                        variable=self.auto_start).grid(row=21, column=1, sticky="w")

    def check_updates(self, manual=False):
        """Look for a new version in the background. It is only downloaded here, and put in place the next time the app
        is opened with the bot stopped, so a stream is never interrupted."""
        if self.checking:
            return
        self.checking = True
        if manual:
            self.update_text.set(f"Version {updater.read_version(ROOT)}. Checking...")
        download = self.auto_update.get()

        def work():
            result = updater.check(ROOT, download_now=download)
            self.events.put(("update", (result, manual)))

        threading.Thread(target=work, daemon=True).start()

    def periodic_check(self):
        self.check_updates()

    def schedule_check(self, seconds):
        if self.update_timer is not None:
            self.window.after_cancel(self.update_timer)
        self.update_timer = self.window.after(int(seconds * 1000), self.periodic_check)

    def show_update(self, result, manual):
        self.checking = False
        version = result.get("version", "")
        state = result["state"]
        self.update_failures = self.update_failures + 1 if state == "error" else 0
        # About an hour from now, spread out so apps opened together drift apart, and longer after errors.
        self.schedule_check(updater.next_delay(result, self.update_failures))
        self.update_info = result if state in ("ready", "available") else None
        if state == "ready":
            text = f"Version {version}. {result['latest']} is downloaded and ready to install."
        elif state == "available":
            text = f"Version {version}. {result['latest']} is available."
        elif state == "current":
            text = f"Version {version}. This is the latest."
        elif state == "error":
            text = f"Version {version}. Could not check for updates: {result.get('message', '')}"
        else:
            text = f"Version {version}. {result.get('message', '')}"
        self.update_text.set(text)
        if manual:
            self.note.set(text)
        self.refresh_update_bar()

    def refresh_update_bar(self):
        info = self.update_info
        if info and not self.update_now_setup.winfo_ismapped():
            self.update_now_setup.pack(side="left", padx=(6, 0))
        elif not info:
            self.update_now_setup.pack_forget()
        if info and info["latest"] not in self.update_later:
            self.update_label.configure(text=f"Version {info['latest']} of this app is ready to install.")
            if not self.update_bar.winfo_ismapped():
                self.update_bar.pack(fill="x", pady=(0, 4), before=self.toolbar)
        else:
            self.update_bar.pack_forget()

    def update_later_clicked(self):
        if self.update_info:
            self.update_later.add(self.update_info["latest"])
        self.refresh_update_bar()

    def update_now(self):
        """Install the new version now. A version that has not been downloaded yet is fetched first."""
        info = self.update_info
        if not info:
            return
        if self.child and self.child[0] != "run":
            messagebox.showinfo("Bot is busy", "Let the current action finish, then update.")
            return
        if info["state"] == "ready":
            self.restart_to_update()
            return
        self.update_label.configure(text=f"Downloading version {info['latest']}...")

        def work():
            result = updater.check(ROOT, download_now=True)
            self.events.put(("update_download", result))

        threading.Thread(target=work, daemon=True).start()

    def restart_to_update(self):
        if os.environ.get("SONG_REQUESTS_LAUNCHER") != "1":
            messagebox.showinfo("Update downloaded", "The update is downloaded. Close the app and open it again with Open-Song-Requests to use it.")
            return
        running = bool(self.child and self.child[0] == "run")
        if running and not messagebox.askyesno(
                "Update now", "The app restarts to update, so the bot stops for about ten seconds, and starts again by itself. Update now?"):
            return
        if not self.save_all():
            return                      # a mistake in a setting is shown, and nothing is lost by stopping here
        if running:
            process = self.child[1]
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    process.kill()
        self.exit_code = launcher.RESTART_AND_RESUME if running else launcher.RESTART
        self.window.destroy()

    def go_back(self):
        if self.child and self.child[0] == "run":
            messagebox.showinfo("Bot is running", "Stop the bot first, then go back a version.")
            return
        if not updater.has_previous(ROOT):
            messagebox.showinfo("Nothing to go back to", "There is no earlier version kept. One is kept after an update.")
            return
        if not messagebox.askyesno("Go back a version", "Put back the version you had before the last update? Your settings stay as they are, and that update will not be offered again."):
            return
        restored = updater.rollback(ROOT)
        message = f"Went back to version {restored}. Close the app and open it again to use it."
        self.update_text.set(message)
        self.note.set(message)

    def build_limits(self, parent):
        parent.columnconfigure(1, weight=1)
        saved = limit_settings(self.config)
        for number, (key, limit) in enumerate(LIMITS.items()):
            var = tk.StringVar(value=str(saved[key]))
            self.limit_vars[key] = var
            Label(parent, text=limit[0]).grid(row=number * 2, column=0, sticky="w", padx=(0, 14), pady=(10, 0))
            ttk.Entry(parent, width=7, textvariable=var).grid(row=number * 2, column=1, sticky="w", pady=(10, 0))
            Label(parent, text=LIMIT_HELP[key], wraplength=720, foreground=MUTED).grid(
                row=number * 2 + 1, column=0, columnspan=2, sticky="w")
        Label(parent, text="Click save changes and the running bot uses the new numbers within a second.",
              wraplength=720).grid(row=len(LIMITS) * 2 + 1, column=0, columnspan=2, sticky="w", pady=(14, 0))

    def build_blocked(self, parent):
        parent.columnconfigure(0, weight=1)
        parent.rowconfigure(1, weight=1)
        Label(parent, wraplength=700, text=(
            "Songs listed here can't be requested. Mods block the song that is playing with "
            "!sblock, or a specific one with !sblock <link or Artist - Title>, and undo it with "
            "!sunblock <link or part of the name>.")).grid(row=0, column=0, columnspan=2, sticky="w", pady=(0, 8))
        add = ttk.Frame(parent)
        add.grid(row=3, column=0, sticky="ew", pady=(12, 0))
        add.columnconfigure(0, weight=1)
        self.block_text = tk.StringVar()
        entry = ttk.Entry(add, textvariable=self.block_text)
        entry.grid(row=0, column=0, sticky="ew")
        entry.bind("<Return>", lambda _e: self.add_blocked())
        RoundButton(add, text="Block pasted link", command=self.add_blocked).grid(row=0, column=1, padx=(6, 0))
        Label(add, text="Paste one or more Spotify track links (separate with spaces), then press enter.",
              foreground=MUTED).grid(row=1, column=0, columnspan=2, sticky="w", pady=(4, 0))
        self.blocked = tk.Listbox(parent, exportselection=False, bg=FIELD, fg=TEXT, selectbackground=TEXT, selectforeground=PANEL, relief="flat", highlightthickness=0, activestyle="none")
        self.blocked.grid(row=1, column=0, sticky="nsew")
        buttons = ttk.Frame(parent)
        buttons.grid(row=2, column=0, sticky="w", pady=(8, 0))
        RoundButton(buttons, text="Refresh", command=self.refresh_blocked).pack(side="left")
        RoundButton(buttons, text="Remove selected", command=self.remove_blocked).pack(side="left", padx=6)
        self.refresh_blocked()

    def refresh_blocked(self):
        self.blocked.delete(0, "end")
        self.blocked_rows = read_blacklist()
        for row in self.blocked_rows:
            self.blocked.insert("end", row.get("label", row.get("uri", "")))

    def add_blocked(self):
        links = self.block_text.get().split()
        if not links:
            return
        self.block_text.set("")
        self.note.set("Looking those songs up on Spotify…")

        def work():
            try:
                done = subprocess.run([sys.executable, "-X", "utf8", str(ROOT / "song_requests.py"), "block-links", *links],
                                      cwd=ROOT, capture_output=True, encoding="utf-8", errors="replace", timeout=60,
                                      creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                text = (done.stdout.strip() or done.stderr.strip() or "Nothing was added.")
            except (OSError, subprocess.SubprocessError) as error:
                text = f"Couldn't block those: {error}"
            self.window.after(0, lambda: (self.refresh_blocked(), self.note.set(text.replace("\n", "  "))))

        threading.Thread(target=work, daemon=True).start()

    def remove_blocked(self):
        selection = self.blocked.curselection()
        if not selection:
            return
        uri = self.blocked_rows[selection[0]].get("uri")
        try:
            save_json(BLACKLIST, [row for row in read_blacklist() if row.get("uri") != uri])
        except OSError as error:
            messagebox.showerror("Could not update the list", str(error))
        self.refresh_blocked()

    def field(self, parent, row, label, key, secret=False):
        Label(parent, text=label).grid(row=row, column=0, sticky="w", padx=(0, 10), pady=4)
        value = tk.StringVar(value=self.config.get(key, ""))
        self.fields[key] = value
        ttk.Entry(parent, textvariable=value, show="*" if secret else "").grid(
            row=row, column=1, sticky="ew", pady=4)

    def build_commands(self, parent):
        parent.columnconfigure(1, weight=1)
        parent.rowconfigure(0, weight=1)
        self.items = tk.Listbox(parent, exportselection=False, width=22, height=len(PERMISSIONS),
                                bg=FIELD, fg=TEXT, selectbackground=TEXT, selectforeground=PANEL, relief="flat", highlightthickness=0, activestyle="none")
        self.items.grid(row=0, column=0, sticky="nsew", padx=(0, 14))
        self.items.bind("<<ListboxSelect>>", self.select_command)
        editor = ttk.Frame(parent)
        editor.grid(row=0, column=1, sticky="nsew")
        editor.columnconfigure(1, weight=1)
        self.description = Label(editor, font=(FAMILY, 11, "bold"))
        self.description.grid(row=0, column=0, columnspan=2, sticky="w", pady=(0, 8))
        Label(editor, text="Chat command").grid(row=1, column=0, sticky="w", padx=(0, 8))
        ttk.Entry(editor, textvariable=self.name).grid(row=1, column=1, sticky="ew", pady=3)
        Label(editor, text="Who can use it").grid(row=2, column=0, sticky="w", padx=(0, 8))
        ttk.Combobox(editor, state="readonly", values=list(LEVELS.values()), textvariable=self.access).grid(
            row=2, column=1, sticky="ew", pady=3)
        ttk.Checkbutton(editor, text="enabled", variable=self.enabled).grid(row=3, column=1, sticky="w")
        editor.rowconfigure(4, weight=1)
        self.replies = Scroller(editor)
        self.replies.grid(row=4, column=0, columnspan=2, sticky="nsew", pady=(6, 3))
        self.replies_frame = self.replies.body
        self.replies_frame.columnconfigure(1, weight=1)
        actions = ttk.Frame(parent)
        actions.grid(row=1, column=0, columnspan=2, sticky="w", pady=(8, 0))
        RoundButton(actions, text="Save changes", command=self.save_all, primary=True).pack(side="left")
        RoundButton(actions, text="Reset selected command", command=self.reset_command).pack(side="left", padx=6)
        self.update_list(0)
        self.show_command(next(iter(PERMISSIONS)))

    def update_list(self, index):
        self.items.delete(0, "end")
        for row in self.commands.values():
            self.items.insert("end", row["name"] + ("" if row["enabled"] else " (off)"))
        self.items.selection_set(index)
        self.items.see(index)

    def select_command(self, _event):
        selection = self.items.curselection()
        if not selection:
            return
        key = list(PERMISSIONS)[selection[0]]
        if key != self.selected:
            self.capture_command()
            self.update_list(selection[0])
            self.show_command(key)

    def capture_command(self):
        if self.selected is None:
            return
        self.commands[self.selected] = {
            "name": self.name.get(), "enabled": self.enabled.get(),
            "access": next(key for key, label in LEVELS.items() if label == self.access.get()),
            "replies": {key: value.get() for key, value in self.reply_vars.items()},
        }

    def show_command(self, key):
        self.selected = key
        data = self.commands[key]
        self.description.configure(text=LABELS[key])
        self.name.set(data["name"])
        self.access.set(LEVELS[data["access"]])
        self.enabled.set(data["enabled"])
        for child in self.replies_frame.winfo_children():
            child.destroy()
        self.reply_vars = {}
        self.replies.canvas.yview_moveto(0)
        for index, (name, default) in enumerate(REPLIES[key].items()):
            row = index * 2
            value = tk.StringVar(value=data["replies"][name])
            self.reply_vars[name] = value
            Label(self.replies_frame, text=name.replace("_", " ").capitalize()).grid(row=row, column=0, sticky="w", padx=(0, 8))
            entry = ttk.Entry(self.replies_frame, textvariable=value)
            entry.grid(row=row, column=1, sticky="ew")
            fields = ", ".join("{" + field + "}" for field in reply_fields(default))
            if fields:
                Label(self.replies_frame, text=fields).grid(row=row + 1, column=1, sticky="w", pady=(0, 5))
        self.replies.follow_focus()

    def reset_command(self):
        self.commands[self.selected] = copy.deepcopy(command_settings({})[self.selected])
        self.update_list(list(PERMISSIONS).index(self.selected))
        self.show_command(self.selected)
        self.note.set("Default restored in the editor. Save commands to apply it.")

    def save_commands(self):
        if self.child and self.child[0] == "create-reward":
            messagebox.showinfo("Creating reward", "Wait for Twitch to finish creating the reward before saving commands.")
            return False
        self.capture_command()
        updated = {**self.config, "commands": self.commands}
        try:
            checked = command_settings(updated)
            save_json(CONFIG_PATH, {**updated, "commands": checked}, private=True)
        except (ValueError, OSError) as error:
            messagebox.showerror("Commands could not be saved", str(error))
            return False
        self.config = {**updated, "commands": checked}
        self.commands = checked
        self.update_list(list(PERMISSIONS).index(self.selected))
        self.show_command(self.selected)
        return True

    def save_all(self):
        """Save everything on every tab. A running bot notices the new file and applies it by itself."""
        running = bool(self.child and self.child[0] == "run")
        before = {key: self.config.get(key) for key in CREDENTIALS}
        if not (self.save_connections() and self.save_commands()):
            return False
        message = "Saved. The running bot is picking up the changes now." if running else \
            "Saved to config.json. The settings are used the next time the bot starts."
        if running and any(before[key] != self.config.get(key) for key in CREDENTIALS):
            message += " Your sign-in details changed, so stop and start the bot to use them."
        self.note.set(message)
        return True

    def save_connections(self):
        if self.child and self.child[0] != "run":
            messagebox.showinfo("Bot is busy", "Let the current action finish before saving.")
            return False
        values = {key: entry.get().strip() for key, entry in self.fields.items()}
        values["channel"] = values["channel"].lstrip("@").lower()
        if not values["channel"]:
            messagebox.showerror("Channel required", "Enter your Twitch channel name.")
            return False
        try:
            limits = {key: int(var.get().strip()) for key, var in self.limit_vars.items()}
        except ValueError:
            messagebox.showerror("Check limits", "Limits must be whole numbers.")
            return False
        try:
            limit_settings({"limits": limits})
        except ValueError as error:
            messagebox.showerror("Check limits", str(error))
            return False
        try:
            updated = {**self.config, **values, "limits": limits, "auto_update": bool(self.auto_update.get()),
                       "auto_start_bot": bool(self.auto_start.get())}
            save_json(CONFIG_PATH, updated, private=True)
        except OSError as error:
            messagebox.showerror("Setup could not be saved", str(error))
            return False
        self.config = updated
        return True

    def create_reward(self):
        title = self.reward_title.get().strip()
        try:
            cost = int(self.reward_cost.get())
            if not 1 <= cost <= 1_000_000_000 or not 1 <= len(title) <= 45:
                raise ValueError
        except ValueError:
            messagebox.showerror("Check reward details", "Enter a title (up to 45 characters) and a positive points cost.")
            return
        if messagebox.askyesno("Create Twitch reward", f"Create '{title}' for {cost:,} Channel Points?"):
            self.launch("create-reward", "--reward-title", title, "--reward-cost", str(cost))

    def launch(self, action, *args):
        if self.child:
            messagebox.showinfo("Bot is busy", "Stop the bot or let the current action finish first.")
            return
        if not self.save_connections():
            return
        if action == "run" and not self.save_commands():
            return
        try:
            process = subprocess.Popen(
                [sys.executable, "-X", "utf8", "-u", str(ROOT / "song_requests.py"), action, *args],
                cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                encoding="utf-8", errors="replace",
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except OSError as error:
            messagebox.showerror("Could not launch", str(error))
            return
        self.child = (action, process)
        if action == "run":
            self.connected = self.was_connected = False
            self.spotify_trouble = self.signin_problem = self.settings_problem = self.last_exit_error = False
        self.refresh_health()
        self.status.set("Starting bot…" if action == "run" else "Working…")
        if action.startswith("connect-"):
            self.note.set("Finish signing in and approving the connection in your browser.")

        def read_output():
            with process.stdout as output:
                for line in output:
                    self.events.put(("line", line.rstrip()))
            self.events.put(("end", process.wait()))

        threading.Thread(target=read_output, daemon=True).start()

    def poll_child(self):
        while True:
            try:
                kind, value = self.events.get_nowait()
            except queue.Empty:
                break
            if kind == "queue":
                self.show_queue(value)
            elif kind == "shortcut":
                self.note.set(value)
            elif kind == "update":
                self.show_update(*value)
            elif kind == "update_download":
                self.show_update(value, True)
                if value["state"] == "ready":
                    self.restart_to_update()
            elif kind == "line":
                self.log.configure(state="normal")
                tag = "warn" if (" WARNING " in value or " ERROR " in value or "Traceback" in value) else (
                    "good" if "Connected to Twitch chat" in value else "")
                self.log.insert("end", value + "\n", tag)
                if tag == "warn" and explain(value):
                    self.note.set(explain(value))
                if int(self.log.index("end-1c").split(".")[0]) > 400:
                    self.log.delete("1.0", "50.0")
                self.log.see("end")
                self.log.configure(state="disabled")
                self.track_health(value)
                if "Settings reloaded from config.json" in value:
                    self.note.set("Saved and applied to the running bot.")
                if "Connected to Twitch chat as " in value:
                    self.status.set("Bot connected to chat")
                    self.show_queue_tab()
                elif "Twitch chat disconnected:" in value:
                    self.status.set("Reconnecting to Twitch…")
            else:
                action = self.child[0]
                stopped = self.status.get() == "stopping…"
                self.child = None
                self.connected = False
                if action == "run" and value == launcher.RESTART and os.environ.get("SONG_REQUESTS_LAUNCHER") == "1":
                    # A moderator asked for an update from chat. The bot has stopped, so the app opens again, update in
                    # place, with the bot started. Nothing is asked, because there may be nobody at this computer.
                    self.exit_code = launcher.RESTART_AND_RESUME
                    self.window.destroy()
                    return
                if action == "run":
                    self.last_exit_error = value != 0 and not stopped
                self.refresh_health()
                self.status.set("Bot stopped")
                if action == "create-reward" and value == 0:
                    reward_id = read_json(CONFIG_PATH, {}).get("reward_id", "")
                    self.config["reward_id"] = reward_id
                    self.fields["reward_id"].set(reward_id)
                self.note.set("Bot stopped." if stopped else
                              ("Done. See the activity log below." if value == 0 else
                               "The action ended with an error. See the activity log below."))
        self.window.after(100, self.poll_child)

    def copy_log(self):
        path = ROOT / "bot.log"
        try:
            lines = path.read_text(encoding="utf-8", errors="replace").splitlines()[-80:]
        except OSError:
            self.note.set("There is no log file yet. It is created the first time the bot runs.")
            return
        self.window.clipboard_clear()
        self.window.clipboard_append("\n".join(lines))
        self.note.set(f"Copied the last {len(lines)} log lines. Paste them wherever you need them.")

    def open_log(self):
        path = ROOT / "bot.log"
        if not path.exists():
            self.note.set("There is no log file yet. It is created the first time the bot runs.")
            return
        try:
            if hasattr(os, "startfile"):
                os.startfile(path)
            else:
                webbrowser.open(path.as_uri())
        except OSError as error:
            messagebox.showerror("Could not open the log", str(error))

    def stop(self):
        if self.child:
            self.status.set("Stopping…")
            process = self.child[1]
            if process.poll() is None:
                process.terminate()

    def close(self):
        if self.child and not messagebox.askyesno("Close Song Requests", "Stop the current action and close the app?"):
            return
        self.stop()
        self.window.destroy()


def main():
    load_font()
    protect_files()
    root = tk.Tk()
    try:
        app = ControlPanel(root)
    except (ValueError, OSError) as error:
        messagebox.showerror("Could not open Song Requests", str(error))
        root.destroy()
        return
    # The bot starts when the app opens, as it did before an update restarted the app, or when the person has asked for that.
    if "--start-bot" in sys.argv or auto_start_ready(read_json(CONFIG_PATH, {})):
        root.after(1500, lambda: app.launch("run"))
    root.mainloop()
    sys.exit(app.exit_code)


if __name__ == "__main__":
    main()
