"""Now Playing reading Spotify through the app, which is the only holder of the sign-in."""
import json

import modaccess
import server
from test_app import AppCase


class Held:
    client_id = "cid"

    def __init__(self):
        self.asked, self.error = 0, None

    def api(self, url, **_):
        self.asked += 1
        if self.error:
            raise self.error
        return {"item": {"id": "t", "name": "A Song"}, "is_playing": True}


class ThroughTheApp(AppCase):
    def connect(self):
        songs = self.app.songs
        songs.folder.mkdir(parents=True, exist_ok=True)
        songs.keep({"spotify_client_id": "cid"})
        (songs.folder / "spotify-login.json").write_text(json.dumps({"refresh_token": "very-private"}))
        songs.held = Held()
        return songs

    def test_the_overlay_is_never_given_the_sign_in(self):
        ident = self.add("now-playing")
        self.ask(f"/api/overlays/{ident}", {"settings": {"source": "spotify", "spotifyRefreshToken": "mine-too", "spotifyClientId": "abc"}})
        self.assertIn("mine-too", server.overlay_page(self.app, ident, False), "without the app connected, your own is used")
        self.connect()
        page = server.overlay_page(self.app, ident, False)
        self.assertIn("/web/spotify.js", page)
        self.assertNotIn("mine-too", page)
        self.assertNotIn("very-private", page)
        self.assertNotIn("/web/spotify.js", server.overlay_page(self.app, ident, True), "the preview keeps its pretend music")
        self.assertEqual(self.ask(f"/api/overlays/{ident}")[1]["fields"]["spotifyRefreshToken"]["type"], "hidden")
        self.ask(f"/api/overlays/{ident}", {"settings": {"source": "lastfm"}})
        self.assertNotIn("/web/spotify.js", server.overlay_page(self.app, ident, False))

    def test_one_question_serves_everybody_for_a_moment_and_trouble_is_said(self):
        songs = self.connect()
        for _ in range(3):
            self.assertEqual(self.ask("/spotify/now")[1]["item"]["name"], "A Song")
        self.assertEqual(songs.held.asked, 1)
        songs.looked = (-1e9, None, None)
        songs.held.error = SystemExit("Run setup to sign in to spotify.")
        status, said = self.ask("/spotify/now")
        self.assertEqual(status, 400)
        self.assertNotIn("very-private", json.dumps(said))
        self.assertFalse(modaccess.allows(modaccess.GET, ["spotify", "now"]))

    def test_disconnecting_lets_go_of_it(self):
        songs = self.connect()
        songs.forget_spotify()
        self.assertEqual(self.ask("/spotify/now")[0], 400)
        self.assertIsNone(songs.held)
