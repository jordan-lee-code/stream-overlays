"""The dashboard's own window: how it is opened, and when closing it stops the app."""
import helpers
import launcher
import songs
import stream_machine
import window
from test_app import AppCase


class Process:
    def __init__(self, clock, lasts):
        self.clock, self.lasts, self.done, self.ended = clock, lasts, False, False

    def wait(self):
        self.clock[0] += self.lasts
        self.done = True

    def poll(self):
        return 0 if self.done else None

    def terminate(self):
        self.ended = True


class Windows(helpers.Case):
    def make(self, lasts=100, closes="quit", back=False, browser="/usr/bin/chromium"):
        self.now, self.quits, self.parked, self.ran, self.seen = [1000.0], [], [], [], [0.0]

        def wait(seconds):
            self.now[0] += seconds
            if back:
                self.seen[0] = self.now[0]                 # the page was only reloading, and has asked again

        def park():
            self.parked.append(Process(self.now, 100))
            return self.parked[-1]

        def run(command, **_):
            self.ran.append(command)
            return Process(self.now, lasts)
        return window.Window(self.folder() / "window", lambda: closes, lambda: self.quits.append(1), park,
                             lambda: self.seen[0], browser=lambda: browser, run=run, clock=lambda: self.now[0], wait=wait)

    def closed(self, **kwargs):
        made = self.make(**kwargs)
        made.up = True
        made.closed()
        made.closed()                                       # the browser reporting the same closing
        return len(self.quits), len(self.parked)

    def test_closing_goes_to_the_taskbar_or_quits_as_chosen_and_only_once(self):
        self.assertEqual(self.closed(closes="quit"), (1, 0))
        self.assertEqual(self.closed(closes="taskbar"), (0, 1))
        self.assertEqual(self.closed(back=True), (0, 0), "a reload is not a closing")

    def test_a_browser_that_only_passed_the_window_on_says_nothing(self):
        made = self.make(lasts=1)
        made.up = True
        made.watch(Process(self.now, 1))
        self.assertEqual(self.quits, [])
        made.watch(Process(self.now, 100))
        self.assertEqual(self.quits, [1])

    def test_opening_again_takes_the_taskbar_entry_away(self):
        made = self.make(closes="taskbar", lasts=1)      # this browser only hands the new window on
        made.up = True
        made.closed()
        entry = made.parked
        made.open("http://127.0.0.1:8920/")
        self.assertTrue(entry.ended)
        self.assertIsNone(made.parked)
        self.assertTrue(self.ran[0][1].endswith("/?window=1"))

    def test_it_opens_without_an_address_bar_in_a_profile_of_its_own_on_each_system(self):
        line = window.command("/x/msedge", "http://127.0.0.1:8920/", "/data/window")
        self.assertEqual(line[:3], ["/x/msedge", "--app=http://127.0.0.1:8920/", "--user-data-dir=/data/window"])
        self.assertIsNone(window.find(["a", "b"], which=lambda name: None))
        self.assertEqual(window.find(["a", "b"], which=lambda name: name if name == "b" else None), "b")
        self.assertIn("msedge.exe", window.candidates("win32", {"ProgramFiles": "C:/P"})[0])
        mac = window.candidates("darwin", {"HOME": "/Users/j"})
        self.assertIn("/Users/j/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", mac)
        self.assertIn("chromium", window.candidates("linux", {}))

    def test_stopping_the_app_closes_its_window_and_taskbar_entry_and_asks_for_nothing_more(self):
        made = self.make()
        made.up, made.process, made.parked = True, Process(self.now, 100), Process(self.now, 100)
        window_process, entry = made.process, made.parked
        made.close()
        made.closed()
        self.assertEqual((window_process.ended, entry.ended, self.quits), (True, True, []))

    def test_only_twitch_and_spotify_are_sent_to_the_usual_browser(self):
        opened = []
        window.outside("https://www.twitch.tv/activate?device-code=X", opened.append)
        for bad in ("https://example.com/", "http://www.twitch.tv/", "file:///etc/passwd", "https://twitch.tv.evil.test/"):
            with self.assertRaises(ValueError):
                window.outside(bad, opened.append)
        self.assertEqual(len(opened), 1)


class OnEachSystem(helpers.Case):
    def test_windows_shortcuts_are_looked_for_where_windows_keeps_them(self):
        home = self.folder()
        env = {"USERPROFILE": str(home), "OneDrive": str(home / "OneDrive"), "APPDATA": str(home / "AppData")}
        self.assertEqual(stream_machine.windows_shortcuts(env), {"desktop": False, "menu": False})
        for path in ("OneDrive/Desktop", "AppData/Microsoft/Windows/Start Menu/Programs"):
            (home / path).mkdir(parents=True)
            (home / path / "Stream Machine.lnk").write_text("")
        self.assertEqual(stream_machine.windows_shortcuts(env), {"desktop": True, "menu": True})

    def test_a_mac_bundle_has_a_name_of_its_own(self):
        sr = songs.load_bot()
        self.assertIn("<string>app.stream-machine</string>", sr.mac_plist("Stream Machine"))
        self.assertIn("<string>app.song-requests</string>", sr.mac_plist("Song Requests"))

    def test_the_taskbar_entry_is_a_program_of_its_own(self):
        compile((helpers.APP / "taskbar.py").read_text(), "taskbar.py", "exec")


class ChoosingPython(helpers.Case):
    def test_a_python_with_tkinter_is_preferred_and_none_is_no_obstacle(self):
        import os
        import sys
        self.assertEqual(launcher.python_for_app(here=True), sys.executable)
        if os.name == "nt":
            return
        found = launcher.python_for_app(here=False, which=lambda c: c, run=lambda c, **_: 0 if c[0] == "/usr/local/bin/python3" else 1)
        self.assertEqual(found, "/usr/local/bin/python3")
        self.assertEqual(launcher.python_for_app(here=False, which=lambda c: None), sys.executable)


class Closing(AppCase):
    def test_closing_never_quits_while_live_and_the_choice_is_kept(self):
        self.assertEqual(self.app.on_close(), "taskbar")
        self.ask("/api/window", {"close": "quit"})
        self.assertEqual((self.app.on_close(), self.ask("/api/state")[1]["window"]["close"]), ("quit", "quit"))
        self.app.history.began()
        self.assertEqual(self.app.on_close(), "taskbar")
        self.assertEqual(self.ask("/api/alive")[0], 200)
        self.assertEqual(self.ask("/api/window", {"gone": True})[0], 200)
