"""Song requests inside the app: the song bot's own code, run with the app's Twitch sign-in against a pretend chat and Spotify."""
import json
import os
import queue
import threading
import time
import types

import helpers
import songs
import twitch
from test_app import AppCase


class FakeSpotify:
    queued = []

    def __init__(self, *_):
        pass

    def access(self, rejected=None):
        return "spotify"

    def api(self, url, method="GET", query=None, **_):
        path = url.split("/v1", 1)[1]
        one = {"uri": "spotify:track:" + "A" * 22, "name": "Animals", "artists": [{"name": "Kesha"}], "duration_ms": 200000}
        if path == "/search":
            return {"tracks": {"items": [one]}}
        if path == "/me/player":
            return {"is_playing": True, "progress_ms": 0, "item": dict(one, uri="spotify:track:" + "B" * 22, name="Now")}
        if path == "/me/player/queue" and method == "POST":
            self.queued.append(query["uri"])
            return {}
        if path == "/me/player/queue":
            return {"currently_playing": {}, "queue": [one] if self.queued else []}
        return {}


class Line:
    """Twitch chat's end of the connection: what is put in `incoming` is read by the bot, until the line is shut."""

    def __init__(self):
        self.incoming, self.sent = queue.Queue(), []

    def say(self, text):
        self.incoming.put((text + "\r\n").encode())

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def settimeout(self, _):
        pass

    def sendall(self, data):
        self.sent.append(data.decode())

    def shutdown(self, _):
        self.incoming.put(None)

    def makefile(self, _):
        line = self

        class Lines:
            def __enter__(self):
                return iter(line.incoming.get, None)

            def __exit__(self, *_):
                return False
        return Lines()


def until(test, seconds=8):
    end = time.time() + seconds
    while time.time() < end:
        if test():
            return True
        time.sleep(0.02)
    return False


class InTheApp(AppCase):
    def setUp(self):
        super().setUp()
        self.scopes = list(twitch.SCOPES)
        self.app.account.logins.set("twitch", {"client_id": "c" * 20, "access": "a", "refresh": "r", "user_id": "42",
                                               "login": "streamer", "name": "Streamer"})
        self.app.account.http = lambda url, *a, **k: {"user_id": "42", "login": "streamer", "scopes": self.scopes,
                                                      "expires_in": 5000}
        sr = self.sr = self.app.songs.sr
        self.line = Line()
        FakeSpotify.queued = []
        saved = (sr.OAuth, sr.request, sr.socket, sr.ssl)
        sr.OAuth = FakeSpotify
        sr.request = lambda *a, **k: {"user_id": "42", "login": "streamer", "expires_in": 5000}
        # Only the bot's own view of these is swapped, so the app's real connections are left alone.
        sr.socket = types.SimpleNamespace(create_connection=lambda *a, **k: object(), SHUT_RDWR=2)
        line = self.line

        class Context:
            def wrap_socket(self, *_, **__):
                return line
        sr.ssl = types.SimpleNamespace(create_default_context=Context, TLSVersion=types.SimpleNamespace(TLSv1_2="1.2"))

        def back():
            sr.OAuth, sr.request, sr.socket, sr.ssl = saved
            self.app.songs.close()
        self.addCleanup(back)

    def ready(self):
        self.ask("/api/songs/settings", {"clientId": "s" * 32, "on": True, "limits": {"search_choices": 0}})
        (self.app.songs.folder / "spotify-login.json").write_text('{"refresh_token": "x"}')

    def test_a_request_in_chat_is_queued_and_answered_and_shown_and_stops_when_turned_off(self):
        self.ready()
        running = threading.Thread(target=self.app.songs.run_once, daemon=True)
        running.start()
        self.assertTrue(until(lambda: any(s.startswith("JOIN #streamer") for s in self.line.sent)))
        self.line.say(":tmi.twitch.tv 001 streamer :Welcome")
        self.assertTrue(until(lambda: self.app.songs.state == "connected"))
        self.line.say("@user-id=7;badges=broadcaster/1 :v!v@v PRIVMSG #streamer :!sr Kesha - Animals")
        self.assertTrue(until(lambda: any("PRIVMSG #streamer" in s and "Animals" in s for s in self.line.sent)), self.line.sent)
        self.assertEqual(FakeSpotify.queued, ["spotify:track:" + "A" * 22])
        self.assertTrue(until(lambda: self.ask("/queue.json")[1].get("queue")))
        self.assertEqual(self.ask("/queue.json")[1]["queue"][0]["title"], "Animals")
        self.assertEqual(self.ask("/api/songs/queue", {"action": "remove", "uri": "spotify:track:" + "A" * 22})[0], 200)
        self.assertTrue(until(lambda: any(r.get("skip") for r in self.app.songs.bot.state["requests"])))
        self.ask("/api/songs/settings", {"on": False})
        running.join(8)
        self.assertFalse(running.is_alive(), "the bot carried on after being turned off")
        self.assertIsNone(self.app.songs.bot)

    def connected(self):
        """A bot running, signed in to the pretend chat, with what a Stream Deck key asks it to do swapped for a note of what it was."""
        self.ready()
        threading.Thread(target=self.app.songs.run_once, daemon=True).start()
        self.assertTrue(until(lambda: any(s.startswith("JOIN #streamer") for s in self.line.sent)))
        self.line.say(":tmi.twitch.tv 001 streamer :Welcome")
        self.assertTrue(until(lambda: self.app.songs.state == "connected"))
        done = []
        self.app.songs.bot.control = lambda action: done.append(action) or f"Did {action}."
        self.addCleanup(lambda: self.ask("/api/songs/settings", {"on": False}))
        return done, self.app.songs.control_token()

    def test_a_stream_deck_key_is_answered_through_the_running_bot(self):
        done, token = self.connected()
        status, said = self.ask(f"/control/{token}/status")
        self.assertEqual((status, said["ok"], said["waiting"], said["volume"]), (200, True, 0, None))
        status, said = self.ask(f"/control/{token}/volume-up")
        self.assertEqual((status, said["ok"], said["message"], done), (200, True, "Did volume-up.", ["volume-up"]))

    def test_updating_from_chat_updates_this_app_and_never_restarts_it_while_live(self):
        self.connected()
        bot = self.app.songs.bot
        self.app.updates.look = lambda download_now=None: {"state": "ready", "version": "1.0.0", "latest": "1.1.0"}
        self.app.updates.status = lambda: {"version": "1.0.0", "canRestart": True}
        self.app.history.live = lambda: True
        self.assertEqual(bot.update_app(), ("later", "1.1.0"))
        self.assertIsNone(bot.after_reply)
        self.app.history.live = lambda: False
        self.assertEqual(bot.update_app(), ("now", "1.1.0"))
        self.assertEqual(bot.after_reply, self.app.restart)

    def test_a_moderators_update_is_answered_in_chat_before_anything_restarts(self):
        self.connected()
        order = []
        self.app.updates.look = lambda download_now=None: {"state": "ready", "version": "1.0.0", "latest": "1.1.0"}
        self.app.updates.status = lambda: {"version": "1.0.0", "canRestart": True}
        self.app.history.live = lambda: False
        self.app.restart = lambda: order.append(any("Updating to 1.1.0" in line for line in self.line.sent))
        self.line.say("@user-id=7;badges=moderator/1 :m!m@m PRIVMSG #streamer :!supdate")
        self.assertTrue(until(lambda: order), self.line.sent)
        self.assertEqual(order, [True], "chat had been told first")

    def test_play_and_pause_from_the_app_go_through_the_bot_so_that_they_fade(self):
        self.connected()
        bot, done = self.app.songs.bot, []
        bot.press = lambda action, method: done.append((action, method, threading.current_thread()))
        self.assertEqual(self.ask("/api/songs/queue", {"action": "pause"})[0], 200)
        self.assertTrue(until(lambda: done))
        self.assertTrue(self.app.songs.faded("play"), "waited for, and done")
        self.assertEqual([one[:2] for one in done], [("pause", "PUT"), ("play", "PUT")])
        self.assertNotIn(threading.current_thread(), [one[2] for one in done], "the bot's own thread moves the volume")

    def test_the_version_given_in_chat_is_this_apps(self):
        self.connected()
        self.assertEqual(self.app.songs.bot.running_version(), ("Stream Machine", self.app.updates.status()["version"]))

    def test_without_a_running_bot_the_caller_presses_for_itself(self):
        self.assertFalse(self.app.songs.faded("pause"))

    def test_a_key_with_the_wrong_secret_or_an_unknown_action_gets_nothing(self):
        done, token = self.connected()
        self.assertEqual(self.ask("/control/" + "x" * 32 + "/next")[0], 404)
        self.assertEqual(self.ask(f"/control/{token}/explode")[0], 404)
        self.assertEqual(self.ask(f"/control/{token}/next", headers={"Origin": "http://elsewhere.example"})[0], 403)
        self.assertEqual(done, [])

    def test_the_keys_say_so_when_the_bot_is_not_running_and_when_spotify_has_it_waiting(self):
        token = self.app.songs.control_token()
        status, said = self.ask(f"/control/{token}/playpause")
        self.assertEqual((status, said["ok"], said["message"]), (503, False, "The song bot is not running."))
        self.assertEqual(self.ask(f"/control/{token}/status")[0], 200, "and a key can still ask how it should look")
        done, token = self.connected()
        self.app.songs.bot.blocked_until = time.time() + 300
        status, said = self.ask(f"/control/{token}/status")
        self.assertTrue(299 <= said["waiting"] <= 300 and status == 200)
        found = {x["name"]: x for x in self.ask("/api/ready")[1]["found"]}
        self.assertEqual(found["Song requests"]["state"], "warn")
        self.assertIn("waiting", found["Song requests"]["detail"])
        self.assertTrue(self.app.songs.summary()["waiting"] > 290)

    def test_the_secret_is_made_once_and_kept_private(self):
        first = self.app.songs.control_token()
        self.assertEqual(self.app.songs.control_token(), first)
        self.assertEqual(self.app.songs.config()["control_token"], first)
        if os.name != "nt":
            self.assertEqual((self.app.songs.folder / "config.json").stat().st_mode & 0o077, 0, "only its owner can read it")

    def test_the_song_keys_are_shortcuts_too_once_requests_are_on(self):
        names = lambda: [a["id"] for a in self.ask("/api/shortcuts")[1]["actions"]]
        self.assertFalse([n for n in names() if n.startswith("song-")])
        done, _ = self.connected()
        self.assertEqual([n for n in names() if n.startswith("song-")], ["song-previous", "song-playpause", "song-next", "song-volume-down", "song-volume-up"])
        self.app.do_shortcut("song-next")
        self.assertEqual(done, ["next"])

    def test_a_sign_in_from_before_song_requests_is_asked_to_sign_in_again(self):
        self.ready()
        self.scopes = ["user:read:chat"]
        self.app.songs.run_once()
        self.assertEqual((self.app.songs.state, self.app.songs.detail), ("problem", songs.SIGN_IN_AGAIN))

    def test_it_says_what_it_is_waiting_for(self):
        self.assertEqual(self.app.songs.waiting_for(), ("off", ""))
        self.ask("/api/songs/settings", {"on": True})
        self.assertIn("Spotify", self.app.songs.waiting_for()[1])

    def test_the_song_queue_overlay_reads_from_the_app_while_requests_are_on(self):
        ident = self.add("song-queue")
        self.assertIn(b"127.0.0.1:8784/queue.json", self.ask(f"/o/{ident}")[1])
        self.ask("/api/songs/settings", {"on": True})
        self.assertIn(f"127.0.0.1:{self.app.port}/queue.json".encode(), self.ask(f"/o/{ident}")[1])
        self.assertEqual(self.ask("/queue.json")[1], songs.EMPTY)

    def test_bringing_the_old_bot_across_leaves_its_twitch_secret_behind(self):
        old = {"channel": "x", "twitch_client_secret": "SECRET", "spotify_client_id": "s" * 32, "limits": {"max_pending_vip": 9}}
        files = {"config.json": "﻿" + json.dumps(old), "spotify-login.json": '{"refresh_token": "t"}',
                 "blacklist.json": '[{"uri": "u", "label": "L"}]'}
        status, said = self.ask("/api/songs/bring", {"files": files})
        self.assertEqual((status, len(said["taken"])), (200, 3))
        self.assertNotIn("SECRET", (self.app.songs.folder / "config.json").read_text())
        found = self.ask("/api/songs")[1]
        self.assertEqual((found["clientId"], found["spotify"]["connected"], found["blocked"]), ("s" * 32, True, [{"uri": "u", "label": "L"}]))
        self.assertNotIn("refresh_token", json.dumps(found))
        self.assertEqual(self.ask("/api/songs/bring", {"files": {"config.json": "[]"}})[0], 400)

    def test_settings_the_bot_would_refuse_are_refused(self):
        for bad in ({"limits": {"max_pending_vip": 999}}, {"commands": {"!sr": {"name": "no mark"}}}, {"commands": 5},
                    {"clientId": "has spaces"}):
            self.assertEqual(self.ask("/api/songs/settings", bad)[0], 400, bad)

    def test_changing_the_spotify_application_forgets_its_sign_in(self):
        self.ready()
        self.ask("/api/songs/settings", {"clientId": "n" * 32})
        self.assertFalse(self.app.songs.signed_in_to_spotify())


class Adapter(helpers.Case):
    def test_twitch_refusals_become_what_the_bot_understands(self):
        sr = songs.load_bot()

        class Account:
            def helix(self, path, method, body):
                if path.startswith("channels/followers?"):
                    raise twitch.TwitchError("no", 403, "nope")
                raise twitch.TwitchError("down")
        adapter = songs.Twitch(sr, Account())
        with self.assertRaises(sr.ApiError):
            adapter.api(sr.HELIX + "/channels/followers", query={"user_id": "1"})
        with self.assertRaises(OSError):
            adapter.api(sr.HELIX + "/users")


class OnThisComputer(AppCase):
    """Now Playing reading Spotify on the same computer, with Windows and Spotify's web service both pretended."""
    def setUp(self):
        super().setUp()
        self.sr = sr = self.app.songs.sr
        self.song = {"title": "Animals", "artist": "Kesha", "playing": True, "position_ms": 5000, "duration_ms": 200000}
        self.web_asked = 0
        local = self
        lp = sr.local_player
        saved = (lp.available, lp.LocalSpotify)

        class Windows:
            def song(self):
                if isinstance(local.song, Exception):
                    raise local.song
                return local.song
        lp.available, lp.LocalSpotify = (lambda: True), Windows
        self.addCleanup(lambda: setattr(lp, "available", saved[0]) or setattr(lp, "LocalSpotify", saved[1]))
        self.web = {"is_playing": True, "progress_ms": 1, "item": {"name": "Animals", "artists": [{"name": "Kesha"}], "duration_ms": 200000,
                                                                   "album": {"name": "Animal", "images": [{"url": "https://cover.example/a.jpg", "width": 300}]}}}

        def ask(*_a, **_k):
            self.web_asked += 1
            return self.web
        self.app.songs.signed_in_to_spotify = lambda: True
        self.app.songs.spotify = lambda: types.SimpleNamespace(api=ask)

    def look(self, clock=[0]):
        clock[0] += 10                                   # past the few seconds one look is shared
        return self.app.songs.now_playing(clock=lambda: clock[0])

    def test_play_state_and_position_come_from_this_computer_and_the_cover_from_spotify_once(self):
        first = self.look()
        self.assertEqual((first["is_playing"], first["progress_ms"], self.web_asked), (True, 5000, 1))
        self.assertEqual(first["item"]["album"]["images"][0]["url"], "https://cover.example/a.jpg")
        self.song = dict(self.song, position_ms=65000, playing=False)
        again = self.look()
        self.assertEqual((again["is_playing"], again["progress_ms"], self.web_asked), (False, 65000, 1), "no second question for the same song")

    def test_a_new_song_asks_spotify_for_its_cover_again(self):
        self.look()
        self.song = dict(self.song, title="Tik Tok")
        self.web = {"is_playing": True, "item": {"name": "Tik Tok", "artists": [{"name": "Kesha"}], "album": {"name": "Animal", "images": []}}}
        self.assertEqual(self.look()["item"]["name"], "Tik Tok")
        self.assertEqual(self.web_asked, 2)

    def test_without_a_spotify_sign_in_the_title_and_artist_still_show(self):
        self.app.songs.signed_in_to_spotify = lambda: False
        self.assertTrue(self.app.songs.reads_music())
        found = self.look()
        self.assertEqual((found["item"]["name"], found["item"]["artists"][0]["name"], self.web_asked), ("Animals", "Kesha", 0))

    def test_when_windows_cannot_say_the_web_service_is_used_and_windows_is_left_alone_for_a_while(self):
        self.song = self.sr.local_player.LocalError("Windows did not answer")
        self.assertEqual(self.look()["item"]["name"], "Animals")
        self.assertEqual(self.web_asked, 1)
        self.song = dict(self.web["item"] and {"title": "Other", "artist": "X", "playing": True, "position_ms": 0, "duration_ms": 1})
        self.assertEqual(self.look()["item"]["name"], "Animals", "still the web service, as Windows is not asked again yet")

    def test_it_is_not_used_when_the_bots_limit_turns_it_off(self):
        self.app.songs.keep({"limits": {"local_control": 0}})
        self.assertIsNone(self.app.songs.local_song())
        self.assertEqual(self.look()["progress_ms"], 1)

    def test_a_running_bot_shares_its_windows_helper_and_one_it_has_given_up_on_is_not_replaced(self):
        mine = types.SimpleNamespace(song=lambda: dict(self.song, title="From the bot"))
        bot = types.SimpleNamespace(local=mine, local_ready=lambda: True)
        self.app.songs.bot = bot
        self.addCleanup(setattr, self.app.songs, "bot", None)
        self.assertEqual(self.look()["item"]["name"], "From the bot")
        self.assertIsNone(self.app.songs.local, "no second helper was started")
        bot.local_ready = lambda: False
        self.assertIsNone(self.app.songs.local_song())
