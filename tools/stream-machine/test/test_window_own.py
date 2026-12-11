"""The app's own window, with stand-ins for Windows."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import native_window
import window


class Process:
    def __init__(self, code=0):
        self.code, self.ended = code, False

    def poll(self):
        return self.code if self.ended else None

    def wait(self):
        return self.code

    def terminate(self):
        self.ended = True


class Own(unittest.TestCase):
    def make(self, native=True, code=0, now=(0,)):
        self.ran, self.did, self.times = [], [], list(now)
        self.process = Process(code)
        return window.Window(Path(self.folder), lambda: "quit", lambda: self.did.append("quit"), lambda: None, lambda: 0,
                             browser=lambda: "/usr/bin/browser", run=lambda line, **k: self.ran.append(line) or self.process,
                             clock=lambda: self.times.pop(0) if len(self.times) > 1 else self.times[0], wait=lambda s: None,
                             native=lambda: native, front=lambda: True)

    def setUp(self):
        import shutil
        import tempfile
        self.folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.folder, True)
        real = window.threading.Thread
        self.addCleanup(setattr, window.threading, "Thread", real)
        window.threading.Thread = lambda target, args=(), daemon=True: type("T", (), {"start": lambda s: None})()

    def test_it_is_used_where_it_can_be_and_not_opened_twice(self):
        own = self.make()
        self.assertTrue(own.open("http://127.0.0.1:1/"))
        self.assertTrue(own.open("http://127.0.0.1:1/"))
        self.assertEqual(len(self.ran), 1, "the open one is brought to the front")
        self.assertEqual(self.ran[0][3].rsplit("native_window", 1)[1], ".py")
        self.assertEqual(self.ran[0][4], "http://127.0.0.1:1/?window=1")

    def test_a_browser_draws_it_where_it_cannot(self):
        other = self.make(native=False)
        other.open("http://127.0.0.1:1/")
        self.assertEqual(self.ran[0][0], "/usr/bin/browser")

    def test_closing_it_does_what_closing_is_set_to(self):
        own = self.make(now=(0, 100, 200))
        own.open("http://127.0.0.1:1/")
        own.watch_own(self.process, "http://127.0.0.1:1/")
        self.assertEqual(self.did, ["quit"])

    def test_one_that_never_opens_falls_back_to_a_browser(self):
        own = self.make(code=1, now=(0, 1))
        own.open("http://127.0.0.1:1/")
        own.watch_own(self.process, "http://127.0.0.1:1/")
        self.assertEqual((self.ran[-1][0], self.did), ("/usr/bin/browser", []))

    def test_it_needs_windows_its_libraries_and_the_runtime(self):
        yes, no = (lambda name: object()), (lambda name: None)
        self.assertTrue(native_window.available("win32", yes, lambda: True))
        for platform, find, has in (("linux", yes, True), ("win32", no, True), ("win32", yes, False)):
            self.assertFalse(native_window.available(platform, find, lambda: has))
        self.assertFalse(native_window.runtime(type("R", (), {"HKEY_LOCAL_MACHINE": 1, "HKEY_CURRENT_USER": 2, "OpenKey": staticmethod(self.missing)})))

    @staticmethod
    def missing(*_):
        raise OSError("no such key")


if __name__ == "__main__":
    unittest.main()
