"""Tests for the Stream Deck buttons: the bot's answers to them, and the pictures the app draws for them."""
import json
import struct
import sys
import threading
import time
import unittest
import unittest.mock
import urllib.error
import urllib.request
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import deck_icons  # noqa: E402
import song_requests as sr  # noqa: E402
from test_bot import BotCase, FakeSpotify  # noqa: E402

TOKEN = "abcdefghijklmnopqrstuvwxyz012345"


class Recording(FakeSpotify):
    """Remembers what it was asked, and reports a device with a volume."""

    def __init__(self, volume=50, playing=True):
        super().__init__()
        self.calls, self.volume, self.is_playing = [], volume, playing

    def api(self, url, method="GET", query=None, **kwargs):
        path = url.replace(sr.SPOTIFY, "")
        self.calls.append((method, path, (query or {}).get("volume_percent")))
        if path == "/me/player" and method == "GET":
            return {"is_playing": self.is_playing, "progress_ms": 0, "item": self.playing, "device": {"volume_percent": self.volume}}
        if path == "/me/player/volume":
            self.volume = int(query["volume_percent"])
        return super().api(url, method, query, **kwargs)

    def sent(self):
        return [call for call in self.calls if call[0] != "GET"]


class ControlCase(BotCase):
    def deck(self, spotify=None, **limits):
        bot = self.bot(spotify or Recording(), **limits)
        bot.config["control_token"] = TOKEN
        return bot


class ButtonTests(ControlCase):
    def test_next_and_previous_skip(self):
        bot = self.deck()
        bot.control("next")
        bot.control("previous")
        self.assertEqual(self.spotify.sent(), [("POST", "/me/player/next", None), ("POST", "/me/player/previous", None)])

    def test_play_and_pause(self):
        bot = self.deck()
        bot.control("pause")
        bot.control("play")
        self.assertEqual([call[1] for call in self.spotify.sent()], ["/me/player/pause", "/me/player/play"])

    def test_play_pause_does_whichever_is_needed(self):
        bot = self.deck(Recording(playing=True))
        bot.control("playpause")
        self.assertEqual(self.spotify.sent()[-1][1], "/me/player/pause")
        bot = self.deck(Recording(playing=False))
        bot.control("playpause")
        self.assertEqual(self.spotify.sent()[-1][1], "/me/player/play")

    def test_a_second_play_pause_press_costs_one_request(self):
        bot = self.deck(Recording(playing=True))
        bot.control("playpause")
        bot.control("playpause")
        bot.control("playpause")
        self.assertEqual([call[1] for call in self.spotify.sent()], ["/me/player/pause", "/me/player/play", "/me/player/pause"])
        self.assertEqual(len([call for call in self.spotify.calls if call[:2] == ("GET", "/me/player")]), 1)

    def test_volume_moves_by_the_step_and_stays_between_0_and_100(self):
        bot = self.deck(Recording(volume=95), volume_step=10)
        self.assertEqual(bot.control("volume-up"), "Volume 100%.")
        self.assertEqual(bot.control("volume-up"), "Volume 100%.")          # already there, so it only counts as a tap
        bot.send_volume(force=True)
        self.assertEqual([call[2] for call in self.spotify.sent()], [100])
        bot = self.deck(Recording(volume=5), volume_step=10)
        self.assertEqual(bot.control("volume-down"), "Volume 0%.")

    def test_a_second_volume_press_does_not_ask_spotify_for_the_volume_again(self):
        bot = self.deck(Recording(volume=50), volume_step=10)
        for action in ("volume-up", "volume-up", "volume-down"):
            bot.control(action)
        bot.send_volume(force=True)
        self.assertEqual([call[2] for call in self.spotify.sent()], [60])
        self.assertEqual(len([call for call in self.spotify.calls if call[:2] == ("GET", "/me/player")]), 1)

    def test_no_volume_from_spotify_is_said_plainly(self):
        bot = self.deck(FakeSpotify())
        with self.assertRaises(sr.ChatError):
            bot.control("volume-up")

    def test_the_step_can_be_changed(self):
        bot = self.deck(Recording(volume=50), volume_step=25, volume_fade_steps=1)
        bot.control("volume-down")
        bot.send_volume(force=True)
        self.assertEqual(self.spotify.sent()[-1][2], 25)
        self.assertEqual(sr.limit_settings({})["volume_step"], 10)
        with self.assertRaises(ValueError):
            sr.limit_settings({"limits": {"volume_step": 0}})


class TapTests(ControlCase):
    def test_many_taps_cost_one_request_and_it_is_sent_once_they_stop(self):
        bot = self.deck(Recording(volume=90), volume_step=10, volume_fade_steps=1)
        for _ in range(5):
            bot.control("volume-down")
        bot.send_volume()
        self.assertEqual(self.spotify.sent(), [], "it was sent while the taps could still be going")
        bot.send_volume(force=True)
        self.assertEqual([call[2] for call in self.spotify.sent()], [40])
        self.assertEqual(len([call for call in self.spotify.calls if call[:2] == ("GET", "/me/player")]), 1)

    def test_it_waits_for_a_quiet_moment_after_the_last_tap(self):
        bot = self.deck(Recording(volume=50), volume_step=10, volume_fade_steps=1)
        clock = [100.0]
        with unittest.mock.patch.object(sr.time, "monotonic", lambda: clock[0]):
            bot.control("volume-up")
            clock[0] += sr.VOLUME_SETTLE - 0.1
            bot.control("volume-up")                      # another tap starts the quiet moment again
            clock[0] += sr.VOLUME_SETTLE - 0.1
            bot.send_volume()
            self.assertEqual(self.spotify.sent(), [])
            clock[0] += 0.2
            bot.send_volume()
        self.assertEqual([call[2] for call in self.spotify.sent()], [70])

    def test_the_key_shows_each_tap_at_once(self):
        bot = self.deck(Recording(volume=90), volume_step=10)
        shown = []
        for _ in range(3):
            bot.control("volume-down")
            shown.append(bot.deck_status()["volume"])
        self.assertEqual(shown, [80, 70, 60])
        self.assertEqual(self.spotify.sent(), [])

    def test_tapping_back_to_where_it_began_asks_spotify_nothing(self):
        bot = self.deck(Recording(volume=50), volume_step=10)
        bot.control("volume-up")
        bot.control("volume-down")
        with self.assertLogs("song-requests", "INFO"):
            bot.send_volume(force=True)
        self.assertEqual(self.spotify.sent(), [])

    def test_a_volume_lookup_says_where_the_taps_have_got_to(self):
        bot = self.deck(Recording(volume=50), volume_step=10)
        bot.control("volume-up")
        bot.control("volume-up")
        self.assertEqual(bot.control("volume"), "Volume 70%.")

    def test_taps_after_a_send_start_from_what_was_sent(self):
        bot = self.deck(Recording(volume=50), volume_step=10)
        bot.control("volume-up")
        bot.send_volume(force=True)
        bot.control("volume-up")
        bot.send_volume(force=True)
        self.assertEqual([call[2] for call in self.spotify.sent()], [60, 70])
        self.assertEqual(len([call for call in self.spotify.calls if call[:2] == ("GET", "/me/player")]), 1)

    def test_a_volume_typed_in_chat_replaces_the_taps(self):
        bot = self.deck(Recording(volume=50), volume_step=10, volume_fade_steps=1)
        bot.control("volume-up")
        self.say(bot, "9", "!svol 20", mod="1")
        bot.send_volume(force=True)
        self.assertEqual([call[2] for call in self.spotify.sent()], [20])

    def test_a_volume_spotify_would_not_take_stops_being_shown(self):
        bot = self.deck(Recording(volume=50), volume_step=10)
        bot.control("volume-up")
        bot.blocked_until = time.time() + 600
        with self.assertLogs("song-requests", "WARNING"):
            bot.send_volume(force=True)
        self.assertEqual(self.spotify.sent(), [])
        self.assertIsNone(bot.deck_status()["volume"])
        self.assertIsNone(bot.volume_pending)


class FadeTests(ControlCase):
    def settle(self, bot):
        bot.send_volume(force=True)
        bot.run_fade(force=True)

    def levels(self):
        return [call[2] for call in self.spotify.sent()]

    def test_a_big_change_is_made_in_steps(self):
        bot = self.deck(Recording(volume=90), volume_step=10, volume_fade_steps=4, volume_fade_curve=0)
        for _ in range(5):
            bot.control("volume-down")
        bot.send_volume(force=True)
        self.assertEqual(self.levels(), [78], "only the first step goes at once")
        bot.run_fade(force=True)
        self.assertEqual(self.levels(), [78, 65, 52, 40])
        self.assertEqual(self.spotify.volume, 40)

    def test_the_steps_wait_for_their_moment(self):
        bot = self.deck(Recording(volume=90), volume_step=10, volume_fade_steps=4, volume_fade_curve=0)
        clock = [100.0]
        with unittest.mock.patch.object(sr.time, "monotonic", lambda: clock[0]):
            for _ in range(5):
                bot.control("volume-down")
            bot.send_volume(force=True)
            bot.run_fade()
            self.assertEqual(len(self.levels()), 1)
            clock[0] += sr.FADE_GAP + 0.01
            bot.run_fade()
            self.assertEqual(len(self.levels()), 2)
            clock[0] += sr.FADE_GAP * 3
            bot.run_fade()
        self.assertEqual(self.levels(), [78, 65, 52, 40])

    def test_a_small_change_is_made_at_once(self):
        bot = self.deck(Recording(volume=50), volume_step=10, volume_fade_steps=4, volume_fade_curve=0)
        bot.control("volume-up")
        self.settle(bot)
        self.assertEqual(self.levels(), [60])

    def test_a_fade_of_one_step_is_no_fade(self):
        bot = self.deck(Recording(volume=90), volume_step=50, volume_fade_steps=1)
        bot.control("volume-down")
        self.settle(bot)
        self.assertEqual(self.levels(), [40])

    def test_the_keys_show_where_the_fade_is_going_not_each_step(self):
        bot = self.deck(Recording(volume=90), volume_step=10, volume_fade_steps=4, volume_fade_curve=0)
        for _ in range(5):
            bot.control("volume-down")
        bot.send_volume(force=True)
        self.assertEqual(bot.deck_status()["volume"], 40)
        bot.run_fade(force=True)
        self.assertEqual(bot.deck_status()["volume"], 40)

    def test_tapping_during_a_fade_carries_on_from_where_it_had_got_to(self):
        bot = self.deck(Recording(volume=90), volume_step=10, volume_fade_steps=4, volume_fade_curve=0)
        for _ in range(5):
            bot.control("volume-down")
        bot.send_volume(force=True)                    # 78 sent, 65, 52 and 40 still to come
        bot.control("volume-down")                     # the key said 40, so this is 30
        self.assertEqual(list(bot.fading), [])
        self.assertEqual(bot.volume_pending[:2], (30, 78))
        self.settle(bot)
        self.assertEqual(self.levels()[0], 78)
        self.assertEqual(self.spotify.volume, 30)

    def test_a_volume_typed_in_chat_fades_too_and_says_so_at_once(self):
        bot = self.deck(Recording(volume=80), volume_fade_steps=4, volume_fade_curve=0)
        self.assertIn("20%", self.say(bot, "9", "!svol 20", mod="1"))
        self.assertEqual(len(self.levels()), 1)
        bot.run_fade(force=True)
        self.assertEqual(self.levels(), [65, 50, 35, 20])

    def test_a_chat_volume_cancels_a_fade_on_its_way(self):
        bot = self.deck(Recording(volume=90), volume_step=10, volume_fade_steps=4, volume_fade_curve=0)
        for _ in range(5):
            bot.control("volume-down")
        bot.send_volume(force=True)
        self.say(bot, "9", "!svol 85", mod="1")
        bot.run_fade(force=True)
        self.assertEqual(self.spotify.volume, 85)

    def test_a_fade_stops_if_spotify_stops_taking_the_steps(self):
        bot = self.deck(Recording(volume=90), volume_step=10, volume_fade_steps=4, volume_fade_curve=0)
        for _ in range(5):
            bot.control("volume-down")
        bot.send_volume(force=True)
        bot.blocked_until = time.time() + 600
        with self.assertLogs("song-requests", "WARNING"):
            bot.run_fade(force=True)
        self.assertEqual(len(bot.fading), 0)
        self.assertEqual(len(self.levels()), 1)
        self.assertIsNone(bot.deck_status()["volume"])

    def test_the_setting_is_checked(self):
        self.assertEqual(sr.limit_settings({})["volume_fade_steps"], 4)
        for bad in (0, 11):
            with self.assertRaises(ValueError):
                sr.limit_settings({"limits": {"volume_fade_steps": bad}})


    def test_the_curve_starts_and_finishes_gently(self):
        bot = self.deck(Recording(volume=90), volume_step=10, volume_fade_steps=4, volume_fade_curve=1)
        for _ in range(5):
            bot.control("volume-down")
        self.settle(bot)
        levels = self.levels()
        self.assertEqual(levels, [82, 65, 48, 40])
        gaps = [abs(b - a) for a, b in zip([90] + levels, levels)]
        self.assertLess(gaps[0], gaps[1])
        self.assertLess(gaps[-1], gaps[-2])

    def test_the_curve_works_upwards_and_in_chat_and_never_overshoots(self):
        bot = self.deck(Recording(volume=20), volume_fade_steps=6, volume_fade_curve=1)
        self.say(bot, "9", "!svol 90", mod="1")
        bot.run_fade(force=True)
        levels = self.levels()
        self.assertEqual(levels[-1], 90)
        self.assertTrue(all(20 <= a <= b <= 90 for a, b in zip(levels, levels[1:])), levels)

    def test_the_curve_can_be_turned_off_and_is_on_by_default(self):
        self.assertEqual(sr.limit_settings({})["volume_fade_curve"], 1)
        with self.assertRaises(ValueError):
            sr.limit_settings({"limits": {"volume_fade_curve": 2}})


class PlaybackFadeTests(ControlCase):
    def faded(self, volume=80, playing=True, **limits):
        bot = self.deck(Recording(volume=volume, playing=playing), **{"fade_playback": 1, "fade_playback_steps": 4, "volume_fade_steps": 4, "volume_fade_curve": 0, **limits})
        self.slept = []
        bot.sleep = self.slept.append
        return bot

    def did(self):
        return [call[1].rsplit("/", 1)[1] if call[2] is None else call[2] for call in self.spotify.sent()]

    def refuse(self, when):
        """Spotify turns down any request for which when(path, volume) is true."""
        usual = self.spotify.api

        def api(url, method="GET", query=None, **kwargs):
            if method != "GET" and when(url.replace(sr.SPOTIFY, ""), (query or {}).get("volume_percent")):
                raise sr.ApiError(403, {})
            return usual(url, method, query, **kwargs)
        self.spotify.api = api

    def test_pause_fades_out_and_leaves_the_volume_as_it_was(self):
        bot = self.faded()
        self.assertEqual(bot.control("pause"), "Paused.")
        self.assertEqual(self.did(), [60, 40, 20, 0, "pause", 80])
        self.assertEqual(self.spotify.volume, 80)
        self.assertEqual(bot.deck_status()["volume"], 80)

    def test_play_starts_silent_and_fades_in(self):
        bot = self.faded(playing=False)
        bot.control("play")
        self.assertEqual(self.did(), [0, "play", 20, 40, 60, 80])

    def test_a_skip_fades_out_and_in_again(self):
        for action in ("next", "previous"):
            bot = self.faded()
            bot.control(action)
            self.assertEqual(self.did(), [60, 40, 20, 0, action, 20, 40, 60, 80])
            self.assertEqual(len(self.slept), 7)                  # three gaps down, a moment to land, three gaps up
            self.assertLess(sum(self.slept), 2)

    def test_play_pause_fades_whichever_way_it_goes(self):
        bot = self.faded(playing=False)
        self.assertEqual(bot.control("playpause"), "Playing.")
        self.assertEqual(self.did()[:2], [0, "play"])

    def test_chat_commands_fade_too(self):
        bot = self.faded()
        self.assertIn("skipped", self.say(bot, "1", "!snext", badges="moderator/1"))
        self.assertEqual(self.did(), [60, 40, 20, 0, "next", 20, 40, 60, 80])

    def test_nothing_is_faded_when_there_is_nothing_to_fade(self):
        for playing, action in ((False, "pause"), (False, "next"), (True, "play")):
            bot = self.faded(playing=playing)
            bot.control(action)
            self.assertEqual(self.did(), [action])
        bot = self.faded(volume=0)
        bot.control("next")
        self.assertEqual(self.did(), ["next"])

    def test_it_can_be_switched_off(self):
        for limits in ({"fade_playback": 0},):
            bot = self.faded(**limits)
            bot.control("next")
            self.assertEqual(self.did(), ["next"])

    def test_a_pause_straight_after_a_skip_still_fades(self):
        bot = self.faded()                              # with the usual busy limit
        bot.control("next")
        bot.control("previous")
        del self.spotify.calls[:]
        bot.control("pause")
        self.assertEqual(self.did(), [60, 40, 20, 0, "pause", 80])

    def test_the_music_has_time_to_reach_silence_before_it_is_paused(self):
        bot = self.faded()
        bot.sleep = lambda seconds: self.spotify.calls.append(("sleep", seconds, None))
        bot.control("pause")
        order = [call[:2] for call in self.spotify.calls]
        pause = order.index(("PUT", "/me/player/pause"))
        self.assertEqual(order[pause - 1], ("sleep", sr.FADE_LAND))

    def test_the_usual_fade_takes_smaller_steps_than_a_volume_change(self):
        self.assertEqual(sr.limit_settings({})["fade_playback_steps"], 7)
        bot = self.faded(fade_playback_steps=7, volume_fade_curve=1)
        bot.control("pause")
        levels = [80] + self.did()[:self.did().index("pause")]
        self.assertEqual(levels[-1], 0)
        self.assertLess(max(a - b for a, b in zip(levels, levels[1:])), 20)

    def test_a_busy_bot_just_presses(self):
        bot = self.faded(background_budget=3)
        for _ in range(3):
            bot.count_request("GET", "/me/player")
            bot.recent.append((time.monotonic(), "GET /me/player"))
        bot.control("next")
        self.assertEqual(self.did(), ["next"])

    def test_a_device_without_volume_control_is_still_pressed(self):
        bot = self.faded()
        self.refuse(lambda path, volume: path == "/me/player/volume")
        bot.control("next")
        self.assertEqual(self.did(), ["next"])
        self.assertIsNone(bot.state.get("volume_owed"))

    def test_the_volume_comes_back_when_the_press_fails(self):
        bot = self.faded()
        self.refuse(lambda path, volume: path == "/me/player/next")
        with self.assertRaises(sr.ChatError):
            bot.control("next")
        self.assertEqual(self.spotify.volume, 80)

    def test_a_volume_that_could_not_be_given_back_is_tried_again(self):
        bot = self.faded()
        usual = self.spotify.api
        self.refuse(lambda path, volume: volume == 80)
        bot.control("pause")
        self.assertEqual((self.spotify.volume, bot.state["volume_owed"]), (0, 80))
        self.spotify.api = usual
        bot.run_fade()                                  # not straight away
        self.assertEqual(self.spotify.volume, 0)
        bot.owed_after = 0
        bot.run_fade()
        self.assertEqual((self.spotify.volume, bot.state.get("volume_owed")), (80, None))

    def test_stopping_part_way_down_still_presses_and_owes_the_volume(self):
        bot = self.faded()
        usual = self.spotify.api
        self.refuse(lambda path, volume: volume == 40)
        bot.control("next")
        self.assertEqual(self.did(), [60, "next"])
        self.assertEqual(bot.state["volume_owed"], 80)
        self.spotify.api = usual
        bot.owed_after = 0
        bot.run_fade()
        self.assertEqual(self.spotify.volume, 80)


class UpdateFromChatTests(ControlCase):
    def asked(self, found, launcher="1", badges="moderator/1", checkout=False):
        bot = self.deck()
        looked = []

        def check(root, download_now=False, **_):
            looked.append(download_now)
            return found
        with unittest.mock.patch.object(sr.updater, "check", check), \
                unittest.mock.patch.object(sr.updater, "is_checkout", lambda root: checkout), \
                unittest.mock.patch.dict(sr.os.environ, {"SONG_REQUESTS_LAUNCHER": launcher}):
            said = self.say(bot, "9", "!supdate", badges=badges)
        return bot, said, looked

    def test_a_moderator_updates_and_the_app_is_asked_to_open_again_after_the_reply(self):
        bot, said, looked = self.asked({"state": "ready", "version": "1.0.0", "latest": "1.1.0"})
        self.assertEqual((said, looked), ("/me Updating to 1.1.0. The bot will be back in about ten seconds.", [True]))
        self.assertFalse(bot.restart_wanted, "not until chat has been told")
        stopped = []
        bot.stop = lambda: stopped.append(True)
        bot.after_reply()
        self.assertEqual((bot.restart_wanted, stopped), (True, [True]))

    def test_a_moderator_can_ask_which_version_is_running(self):
        bot = self.deck()
        said = self.say(bot, "9", "!sversion", badges="moderator/1")
        self.assertEqual(said, f"/me Song Requests {bot.version}.")
        self.assertRegex(bot.version, r"^\d+\.\d+\.\d+$")

    def test_viewers_cannot(self):
        bot, said, looked = self.asked({"state": "ready", "version": "1.0.0", "latest": "1.1.0"}, badges="")
        self.assertIn("permission", said)
        self.assertEqual((looked, bot.after_reply), ([], None))

    def test_nothing_restarts_when_there_is_nothing_newer_or_it_cannot(self):
        for found, extra, words in (({"state": "current", "version": "1.0.0"}, {}, "up to date, on 1.0.0"),
                                    ({"state": "error", "version": "1.0.0", "message": "no network"}, {}, "couldn't update"),
                                    ({"state": "ready", "version": "1.0.0", "latest": "1.1.0"}, {"launcher": ""}, "next time"),
                                    ({"state": "ready", "version": "1.0.0", "latest": "1.1.0"}, {"checkout": True}, "couldn't update")):
            bot, said, _ = self.asked(found, **extra)
            self.assertIn(words, said)
            self.assertIsNone(bot.after_reply)


class AddressTests(ControlCase):
    def start(self, bot):
        original = sr.ThreadingHTTPServer
        sr.ThreadingHTTPServer = lambda address, handler: original(("127.0.0.1", 0), handler)
        try:
            server = sr.start_feed(bot, 1)
        finally:
            sr.ThreadingHTTPServer = original
        self.addCleanup(server.shutdown)
        self.server = server
        stop = threading.Event()

        def chat_thread():                      # stands in for the thread that does what the buttons ask
            while not stop.is_set():
                bot.run_controls()
                bot.send_volume()
                time.sleep(0.01)
        threading.Thread(target=chat_thread, daemon=True).start()
        self.addCleanup(stop.set)
        return f"http://127.0.0.1:{server.server_address[1]}"

    def press(self, base, path, headers=None):
        try:
            with urllib.request.urlopen(urllib.request.Request(base + path, headers=headers or {})) as answer:
                return answer.status, json.loads(answer.read()), answer.headers
        except urllib.error.HTTPError as error:
            raw = error.read()
            return error.code, json.loads(raw) if raw else None, error.headers

    def test_the_right_address_presses_the_button(self):
        bot = self.deck()
        base = self.start(bot)
        status, body, _ = self.press(base, f"/control/{TOKEN}/next")
        self.assertEqual((status, body["ok"]), (200, True))
        self.assertEqual(self.spotify.sent(), [("POST", "/me/player/next", None)])

    def test_a_wrong_secret_or_action_does_nothing(self):
        bot = self.deck()
        base = self.start(bot)
        for path in (f"/control/{TOKEN[:-1]}x/next", f"/control/{TOKEN}/explode", "/control/next", "/control", f"/control/{TOKEN}"):
            self.server.RequestHandlerClass.refused_press = float("-inf")   # a refusal is logged once a minute, and each should be seen here
            with self.assertLogs("song-requests", "WARNING"):
                self.assertEqual(self.press(base, path)[0], 404)
        self.assertEqual(self.spotify.sent(), [])

    def test_nothing_works_before_a_secret_has_been_made(self):
        bot = self.bot(Recording())
        base = self.start(bot)
        with self.assertLogs("song-requests", "WARNING"):
            self.assertEqual(self.press(base, f"/control/{TOKEN}/next")[0], 404)
        self.assertEqual(self.spotify.sent(), [])

    def test_a_web_page_cannot_press_a_button_even_with_the_address(self):
        bot = self.deck()
        base = self.start(bot)
        with self.assertLogs("song-requests", "WARNING"):
            self.assertEqual(self.press(base, f"/control/{TOKEN}/next", {"Origin": "https://evil.example"})[0], 403)
        self.assertEqual(self.press(base, f"/control/{TOKEN}/next", {"Host": "evil.example"})[0], 403)
        self.assertEqual(self.spotify.sent(), [])

    def test_a_rate_limit_wait_is_held_and_reported(self):
        bot = self.deck()
        base = self.start(bot)
        bot.blocked_until = time.time() + 600
        status, body, headers = self.press(base, f"/control/{TOKEN}/next")
        self.assertEqual(status, 429)
        self.assertIn("rate-limiting", body["message"])
        self.assertTrue(500 < int(headers["Retry-After"]) <= 600)
        self.assertEqual(self.spotify.sent(), [])

    def test_a_secret_in_the_config_is_picked_up_without_a_restart(self):
        bot = self.bot(Recording())
        self.assertIsNone(bot.control_token())
        path = self.folder / "config.json"
        path.write_text(json.dumps({"channel": "channel", "control_token": TOKEN, "limits": {"search_choices": 0}}))
        later = time.time() + 30
        import os
        os.utime(path, (later, later))
        bot.reload_settings()
        self.assertEqual(bot.control_token(), TOKEN)

    def test_a_secret_that_is_too_short_is_not_accepted(self):
        bot = self.bot(Recording())
        bot.config["control_token"] = "short"
        self.assertIsNone(bot.control_token())

    def test_presses_are_answered_even_when_the_bot_is_slow(self):
        bot = self.deck()
        self.assertEqual(bot.request_control("next", timeout=0.05)[0], 504)      # no chat thread is running here


def decode(png):
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    position, data, width, height = 8, b"", 0, 0
    while position < len(png):
        length, tag = struct.unpack(">I4s", png[position:position + 8])
        body = png[position + 8:position + 8 + length]
        assert zlib.crc32(tag + body) & 0xFFFFFFFF == struct.unpack(">I", png[position + 8 + length:position + 12 + length])[0]
        if tag == b"IHDR":
            width, height = struct.unpack(">II", body[:8])
        if tag == b"IDAT":
            data += body
        position += 12 + length
    raw, stride = zlib.decompress(data), width * 4 + 1
    return width, height, [raw[row * stride + 1:(row + 1) * stride] for row in range(height)]


class PictureTests(unittest.TestCase):
    COLOURS = {"field": "#222222", "track": "#444444", "green": "#5fd38d", "text": "#ffffff"}

    def test_every_button_is_a_valid_square_png(self):
        for kind, _, _ in deck_icons.BUTTONS:
            width, height, rows = decode(deck_icons.render(kind, self.COLOURS, 72))
            self.assertEqual((width, height, len(rows)), (72, 72, 72))

    def test_the_corners_are_see_through_and_the_middle_is_not(self):
        _, _, rows = decode(deck_icons.render("next", self.COLOURS, 144))
        self.assertEqual(rows[0][3], 0)
        self.assertEqual(rows[72][72 * 4 + 3], 255)

    def test_there_are_no_dots_on_the_tile(self):
        _, _, rows = decode(deck_icons.render("next", {**self.COLOURS, "green": "#00ff00"}, 144))
        for u, v in ((0.2, 0.18), (0.78, 0.82), (0.9, 0.35), (0.12, 0.7), (0.55, 0.9)):    # where the dots used to be
            x, y = int(u * 144), int(v * 144)
            here, beside = rows[y][x * 4:x * 4 + 3], rows[y][(x + 4) * 4:(x + 4) * 4 + 3]
            self.assertTrue(all(abs(a - b) <= 8 for a, b in zip(here, beside)), (u, v, tuple(here), tuple(beside)))

    def test_each_button_draws_something_different(self):
        pictures = {kind: deck_icons.render(kind, self.COLOURS, 72) for kind, _, _ in deck_icons.BUTTONS}
        self.assertEqual(len(set(pictures.values())), len(pictures))

    def test_the_shape_is_the_themes_text_colour(self):
        _, _, rows = decode(deck_icons.render("playpause", {**self.COLOURS, "text": "#ff0000"}, 144))
        middle = rows[72][38 * 4:38 * 4 + 4]            # inside the triangle
        self.assertEqual(tuple(middle[:3]), (255, 0, 0))

    def test_the_limited_picture_has_a_red_circle_and_a_dimmer_shape(self):
        colours = {**self.COLOURS, "red": "#ff0000"}
        _, _, normal = decode(deck_icons.render("next", colours, 144))
        _, _, limited = decode(deck_icons.render("next", colours, 144, limited=True))
        corner = limited[29][115 * 4:115 * 4 + 4]               # where the circle's middle is, at 80 by 20 percent
        self.assertEqual(tuple(corner[:3]), (255, 0, 0))
        self.assertNotEqual(tuple(normal[29][115 * 4:115 * 4 + 3]), (255, 0, 0))
        self.assertLess(limited[72][50 * 4], normal[72][50 * 4])  # a point on the shape is dimmer
        self.assertNotEqual(deck_icons.render("next", colours, 72), deck_icons.render("next", colours, 72, limited=True))

    def test_the_note_is_only_there_during_a_wait(self):
        self.assertEqual(deck_icons.limited_note(0, str), "")
        self.assertIn("33 minutes", deck_icons.limited_note(2000, lambda seconds: "33 minutes"))

    def test_a_bad_colour_falls_back_instead_of_failing(self):
        self.assertTrue(deck_icons.render("next", {"field": "nope", "green": None}, 72))

    def test_an_unknown_button_is_refused(self):
        with self.assertRaises(ValueError):
            deck_icons.render("explode", self.COLOURS)

    def test_pictures_can_be_saved_to_a_new_folder(self):
        import tempfile
        folder = Path(tempfile.mkdtemp()) / "new" / "buttons"
        written = deck_icons.write_icons(folder, self.COLOURS, 72)
        self.assertEqual(sorted(path.name for path in written),
                         ["next.png", "playpause.png", "previous.png", "volume-down.png", "volume-up.png"])
        self.assertTrue(all(path.stat().st_size > 200 for path in written))


if __name__ == "__main__":
    unittest.main()
