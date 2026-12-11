"""Shortcut keys and Stream Deck addresses."""
import io
import json
import unittest
from urllib.parse import urlsplit

from test_app import AppCase

import shortcuts


class Keys(AppCase):
    def test_every_action_has_a_private_address_that_does_it(self):
        found = self.ask("/api/shortcuts")[1]
        stop = next(a for a in found["actions"] if a["id"] == "stop")
        stopped = []
        self.app.stop_everything = lambda: stopped.append(True)
        path = urlsplit(stop["url"]).path
        self.assertEqual(self.ask(path)[0], 200)
        self.assertEqual(stopped, [True])
        self.assertEqual(self.ask("/key/wrong/stop")[0], 404)
        self.assertEqual(self.ask(path.rsplit("/", 1)[0] + "/nothing")[0], 404)
        self.assertEqual(stopped, [True])
        self.assertNotIn(self.app.hotkeys.key(), json.dumps(self.app.data.settings.data), "kept with the sign-ins, so it is in no backup")

    def test_only_a_shortcut_that_leaves_the_game_its_keys(self):
        for good, read in (("Ctrl+Alt+S", "ctrl+alt+s"), ("super+f5", "super+f5"), ("f13", "f13"), ("shift+ctrl+numpad1", "ctrl+shift+numpad1")):
            mods, key = shortcuts.parse(good)
            self.assertEqual("+".join(mods + (key,)), read)
        for bad in ("s", "shift+s", "f5", "ctrl+", "ctrl+banana", "ctrl+ctrl+s", ""):
            with self.assertRaises(ValueError, msg=bad):
                shortcuts.parse(bad)
        self.assertEqual(self.ask("/api/shortcuts", {"keys": {"stop": "ctrl+alt+s", "clip": "ctrl+alt+s"}})[0], 400)

    def test_where_keys_can_be_heard(self):
        self.assertEqual([shortcuts.system("win32", {}), shortcuts.system("linux", {"DISPLAY": ":0"}),
                          shortcuts.system("linux", {"DISPLAY": ":0", "WAYLAND_DISPLAY": "w"}), shortcuts.system("darwin", {})], ["windows", "x11", "", ""])

    def test_a_press_the_listener_reports_is_carried_out(self):
        done = []

        class Program:
            def __init__(self, line, **kw):
                self.stdin = io.StringIO()
                self.stdout = io.StringIO('{"failed": ["clip"]}\n{"pressed": "stop"}\n{"pressed": "made-up"}\n')

            def kill(self):
                pass

            def wait(self, timeout=None):
                pass
        keys = shortcuts.Shortcuts(self.app.data.settings, self.app.data.logins, done.append, start=Program, where=lambda: "x11")
        keys.save({"stop": "ctrl+alt+s", "clip": "ctrl+alt+c"})
        keys.hear(Program([]))
        self.assertEqual((done, keys.failed), (["stop"], ["clip"]))


if __name__ == "__main__":
    unittest.main()
