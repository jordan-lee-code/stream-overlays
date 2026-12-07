"""Overlays of your own code, and that they are sealed off."""
import base64
import http.client
import json
import unittest

from test_app import AppCase

import backup
import custom


class Sealed(AppCase):
    def setUp(self):
        super().setUp()
        self.ident = self.ask("/api/code", {"name": "Mine"})[1]["id"]

    def fetch(self, path, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.app.port, timeout=5)
        connection.request("GET", path, headers=headers or {})
        answer = connection.getresponse()
        body = answer.read() if answer.status != 101 else b""
        found = (answer.status, dict(answer.getheaders()), body)
        connection.close()
        return found

    def test_its_page_is_sandboxed_and_the_app_takes_nothing_from_it(self):
        status, headers, body = self.fetch("/custom/" + self.ident)
        policy = headers["Content-Security-Policy"]
        self.assertEqual(status, 200)
        self.assertIn("sandbox allow-scripts", policy)
        self.assertNotIn("allow-same-origin", policy)
        for path, sent in (("/api/stop", {}), ("/api/code/" + self.ident, {"js": "x"}), ("/api/overlays", {"overlay": "counter"})):
            self.assertEqual(self.ask(path, sent, headers={"Origin": "null", "Content-Type": "application/json"})[0], 403, path)
        self.assertEqual(self.fetch("/api/state", {"Origin": "null"})[0], 403)
        self.assertNotIn(self.app.custom.get(self.ident)["token"].encode(), self.fetch(f"/custom/{self.ident}?preview=1")[2], "a preview has no connection")

    def test_the_connection_needs_the_secret_made_for_it(self):
        upgrade = {"Upgrade": "websocket", "Connection": "Upgrade", "Sec-WebSocket-Key": base64.b64encode(b"the sample nonce").decode(), "Origin": "null"}
        other = self.ask("/api/code", {})[1]["id"]
        for token in ("", "wrong", self.app.custom.get(other)["token"]):
            self.assertEqual(self.fetch(f"/custom/{self.ident}/ws?t={token}", upgrade)[0], 403)
        right = self.app.custom.get(self.ident)["token"]
        self.assertEqual(self.fetch(f"/custom/{self.ident}/ws?t={right}", dict(upgrade, Origin="https://evil.example"))[0], 403)
        self.assertEqual(self.fetch(f"/custom/{self.ident}/ws?t={right}", upgrade)[0], 101)

    def test_settings_are_written_into_the_code_and_what_it_keeps_is_its_own(self):
        self.ask("/api/code/" + self.ident, {"js": "var c = '{{colour}}', n = {size}; var o = {a:1};", "html": "<b>{colour}</b>",
                                             "fields": json.dumps({"colour": {"type": "text", "value": "red"}, "size": {"type": "number", "value": 4}}),
                                             "css": "x{content:'</style><script>'}"})
        self.ask("/api/code/" + self.ident, {"settings": {"colour": "blue", "unknown": "x"}})
        page = self.app.custom_page(self.ident, False)
        for expected in ("var c = 'blue', n = 4; var o = {a:1};", "<b>blue</b>", "<\\/style>"):
            self.assertIn(expected, page)
        self.app.custom.keep(self.ident, "count", 3)
        other = self.ask("/api/code", {})[1]["id"]
        self.assertEqual((self.app.custom.kept(self.ident, "count"), self.app.custom.kept(other, "count")), (3, None))
        self.assertEqual(self.ask("/api/code/" + self.ident, {"fields": "[1]"})[0], 400)

    def test_it_is_in_a_backup_and_can_be_removed(self):
        self.assertIn("custom.json", backup.FILES)
        self.assertEqual(self.ask("/api/code/" + self.ident, method="DELETE")[0], 200)
        self.assertEqual(self.ask("/api/code")[1]["overlays"], [])
        self.assertEqual(self.fetch("/custom/" + self.ident)[0], 404)
        self.assertIn("onWidgetLoad", custom.STARTER["js"] + (self.app.custom_page(self.ask("/api/code", {})[1]["id"], True)))

    def test_it_can_go_on_a_canvas_and_comes_off_when_removed(self):
        board = self.ask("/api/canvases", {"name": "Main"})[1]["id"]
        found = self.ask("/api/canvases/" + board, {"items": [{"overlay": self.ident, "x": 0, "y": 0, "w": 400, "h": 200}]})
        self.assertEqual(found[0], 200, found)
        self.assertEqual([c["id"] for c in self.ask("/api/state")[1]["code"]], [self.ident])
        self.ask("/api/code/" + self.ident, method="DELETE")
        self.assertEqual(self.app.canvases.get(board)["items"], [])

    def test_its_turn_is_its_own_choice(self):
        self.assertEqual({k: self.ask("/api/code/" + self.ident)[1][k] for k in custom.TURNING}, custom.TURNING)
        changed = self.ask("/api/code/" + self.ident, {"turns": False, "turnSeconds": 20, "quietMusic": False})[1]
        self.assertEqual((changed["turns"], changed["turnSeconds"], changed["quietMusic"]), (False, 20, False))
        self.assertIn('"turns": false', self.app.custom_page(self.ident, False))


class Raids(AppCase):
    def test_a_raid_welcome_gets_their_picture_and_the_alert_box_leaves_it_alone(self):
        box = self.ask("/api/overlays", {"overlay": "alert-box"})[1]["id"]
        welcome = self.ask("/api/overlays", {"overlay": "raid-welcome"})[1]["id"]
        self.assertFalse(self.app.alert_box_is_quiet(box, "raid-latest", {"amount": 5}), "nothing open to welcome them")
        told = []
        self.app.hub.tell = lambda m, instance=None, but=None: told.append((instance, m["listener"], m["event"]))
        self.app.hub.open_counts = lambda: {welcome: 1, box: 1}
        self.assertTrue(self.app.alert_box_is_quiet(box, "raid-latest", {"amount": 5}))
        self.assertFalse(self.app.alert_box_is_quiet(welcome, "raid-latest", {"amount": 5}))
        self.app.account.saved = lambda: {"user_id": "1"}
        self.app.account.helix = lambda path, method="GET", body=None: {"data": [{"id": "9", "profile_image_url": "https://static-cdn.jtvnw.net/x.png"}]} if path.startswith("users") else {"data": [{"game_name": "Stardew"}]}
        self.app.raid_extra("raid-latest", {"name": "Kit", "amount": 5}, background=False)
        self.assertEqual(told, [(welcome, "raid-extra", {"name": "Kit", "avatar": "https://static-cdn.jtvnw.net/x.png", "game": "Stardew"})])


if __name__ == "__main__":
    unittest.main()
