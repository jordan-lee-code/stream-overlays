"""The dashboard's own window: how it is opened, and when closing it stops the app."""
import helpers
import window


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
    def make(self, lasts=100, live=False, seen=0.0, browser="/usr/bin/chromium"):
        self.now, self.quits, self.ran = [1000.0], [], []
        made = window.Window(self.folder() / "window", lambda: live, lambda: self.quits.append(1),
                             lambda: self.now[0] + 3 if seen == "later" else seen, browser=lambda: browser,
                             run=lambda command, **_: self.ran.append(command), clock=lambda: self.now[0], wait=lambda s: None)
        made.process_for = Process(self.now, lasts)
        return made

    def closed(self, **kwargs):
        made = self.make(**kwargs)
        made.watch(made.process_for)
        return bool(self.quits)

    def test_closing_it_stops_the_app_unless_live_or_another_dashboard_is_open(self):
        self.assertTrue(self.closed())
        self.assertFalse(self.closed(live=True))
        self.assertFalse(self.closed(seen="later"), "a dashboard open elsewhere")
        self.assertFalse(self.closed(lasts=1), "a browser that only passed the window on")

    def test_it_opens_without_an_address_bar_in_a_profile_of_its_own(self):
        line = window.command("/x/msedge", "http://127.0.0.1:8920/", "/data/window")
        self.assertEqual(line[:3], ["/x/msedge", "--app=http://127.0.0.1:8920/", "--user-data-dir=/data/window"])
        self.assertIsNone(window.find(["a", "b"], which=lambda name: None))
        self.assertEqual(window.find(["a", "b"], which=lambda name: name if name == "b" else None), "b")
        found = window.candidates("win32", {"ProgramFiles": "C:/P"})
        self.assertIn("msedge.exe", found[0])

    def test_stopping_the_app_closes_its_window_and_does_not_ask_to_quit_again(self):
        made = self.make()
        made.process = Process(self.now, 100)
        made.close()
        made.watch(made.process_for)
        self.assertEqual((made.process.ended, self.quits), (True, []))

    def test_only_twitch_and_spotify_are_sent_to_the_usual_browser(self):
        opened = []
        window.outside("https://www.twitch.tv/activate?device-code=X", opened.append)
        for bad in ("https://example.com/", "http://www.twitch.tv/", "file:///etc/passwd", "https://twitch.tv.evil.test/"):
            with self.assertRaises(ValueError):
                window.outside(bad, opened.append)
        self.assertEqual(len(opened), 1)
