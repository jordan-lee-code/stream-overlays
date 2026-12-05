"""Things found by reviewing what faces strangers, kept fixed."""
import http.client
import io
import json
import re
import zipfile

import backup
import library
import modaccess
from test_app import AppCase


class Pages(AppCase):
    def headers(self, path, port=None, cookie=""):
        connection = http.client.HTTPConnection("127.0.0.1", port or self.app.port, timeout=5)
        self.addCleanup(connection.close)
        connection.request("GET", path, headers={"Cookie": cookie} if cookie else {})
        answer = connection.getresponse()
        return answer, answer.read().decode()

    def test_only_the_apps_own_scripts_run_and_nobody_else_may_frame_it(self):
        ident = self.add("chat-poll")
        answer, text = self.headers(f"/o/{ident}")
        policy = re.search(r"script-src 'self' 'nonce-([\w-]+)'", text)
        self.assertTrue(policy)
        self.assertIn(f'<script nonce="{policy.group(1)}">', text)
        self.assertEqual(answer.getheader("X-Frame-Options"), "SAMEORIGIN")
        for path in ("/", "/dock", "/stage"):
            self.assertIn("script-src 'self';", self.headers(path)[0].getheader("Content-Security-Policy"), path)

    def test_a_colour_cannot_carry_html(self):
        field = {"type": "colorpicker", "value": "#000000"}
        for good in ("#AABBCC", "rgba(1, 2, 3, 0.5)", "hsl(10 20% 30% / 40%)", "transparent", ""):
            self.assertEqual(library.fit(field, good), good)
        for bad in ('red"><img src=x onerror=alert(1)>', "red'", "a;b", "{x}"):
            self.assertIsNone(library.fit(field, bad), bad)
        ident = self.add("chat-poll")
        self.ask(f"/api/overlays/{ident}", {"settings": {"themePreset": "custom", "colorSegA": '"><b>'}})
        self.assertNotIn("colorSegA", self.app.instances()[ident]["settings"])


class Moderators(AppCase):
    def full(self, path, body=None):
        self.app.remote_port = 0
        if not self.app.remote:
            self.app.set_remote(True)
            self.app.set_full_access(True)
            self.addCleanup(self.app.remote_close)
        return self.ask(path, body, port=self.app.remote.server_address[1], headers={"Cookie": "sm_full=" + self.app.remote_key(full=True)})

    def test_where_a_key_is_sent_stays_the_streamers(self):
        ident = self.add("spot-the-lie")
        self.ask(f"/api/overlays/{ident}", {"settings": {"serverUrl": "https://mine.example", "serverKey": "k-mine"}})
        self.assertEqual(self.full(f"/api/overlays/{ident}", {"settings": {"serverUrl": "https://theirs.example", "title": "x"}})[0], 200)
        kept = self.app.instances()[ident]["settings"]
        self.assertEqual((kept["serverUrl"], kept["serverKey"]), ("https://mine.example", "k-mine"))
        self.assertEqual(self.full(f"/api/overlays/{ident}")[1]["fields"]["serverUrl"]["type"], "hidden")

    def test_trying_a_look_gives_away_no_key(self):
        self.app.games.keep("lie", {"on": True})
        status, page = self.full("/try/spot-the-lie")
        self.assertEqual(status, 200)
        self.assertNotIn(self.app.games.secret().encode(), page)

    def test_an_encoded_slash_matches_nothing(self):
        self.assertFalse(modaccess.allows(modaccess.GET, ["api/overlays", "x"]))


class Backups(AppCase):
    def test_a_backup_holds_no_overlay_keys(self):
        ident = self.add("now-playing")
        self.ask(f"/api/overlays/{ident}", {"settings": {"spotifyRefreshToken": "very-private", "lastfmKey": "also-private"}})
        packed = zipfile.ZipFile(io.BytesIO(backup.make(self.app.data.folder)))
        text = packed.read("settings.json").decode()
        self.assertNotIn("private", text)
        self.assertIn(ident, json.loads(text)["overlays"])
