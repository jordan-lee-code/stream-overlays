"""Tests for using Spotify on the same Windows computer. The Windows helper is replaced by a pretend one that speaks the same lines, so
what is checked is the bot's side: what goes to Windows, what falls back to Spotify's web service, and what must never be repeated."""
import json
import queue
import sys
import threading
import time
import unittest
import unittest.mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import local_player  # noqa: E402
import song_requests as sr  # noqa: E402
from test_bot import BotCase, track  # noqa: E402
from test_deck import Recording  # noqa: E402


class Windows:
    """Behaves like the helper for one Spotify session, and keeps a note of every line it was sent."""

    def __init__(self, title="Playing", artist="Now", status="Playing", position=30000, found=True, accept=True, answer=True):
        self.title, self.artist, self.status, self.position = title, artist, status, position
        self.found, self.accept, self.answer, self.asked = found, accept, answer, []
        self.out, self.stdin, self.stdout = queue.Queue(), self, self

    def write(self, data):
        request = json.loads(data)
        self.asked.append(request["action"])
        if not self.answer:
            return
        if not self.found:
            return self.out.put(json.dumps({"id": request["id"], "ok": True, "found": False}) + "\n")
        before, did = self.status, request["action"]
        if did == "toggle":
            did = "pause" if before == "Playing" else "play"
        if self.accept and did in {"play", "pause"}:
            self.status = "Playing" if did == "play" else "Paused"
        self.out.put(json.dumps({"id": request["id"], "ok": True, "found": True, "did": did, "before": before,
                                 "accepted": self.accept if did in {"play", "pause", "next", "previous"} else None,
                                 "status": self.status, "title": self.title, "artist": self.artist, "album": "Album",
                                 "duration_ms": 200000, "position_ms": self.position}) + "\n")

    def flush(self):
        pass

    def close(self):
        self.out.put(None)

    def kill(self):
        self.out.put(None)

    def __iter__(self):
        while True:
            line = self.out.get()
            if line is None:
                return
            yield line


class HelperTests(unittest.TestCase):
    def helper(self, windows, timeout=1.0):
        return local_player.LocalSpotify(launch=lambda: windows, timeout=timeout, first_timeout=timeout)

    def test_the_song_is_read_from_windows(self):
        song = self.helper(Windows(position=45000)).song()
        self.assertEqual(song, {"title": "Playing", "artist": "Now", "playing": True, "position_ms": 45000, "duration_ms": 200000})

    def test_spotify_not_being_open_is_not_an_error(self):
        helper = self.helper(Windows(found=False))
        self.assertIsNone(helper.song())
        self.assertIsNone(helper.command("next"))

    def test_a_pause_and_a_play_are_done_and_a_repeat_has_nothing_to_do(self):
        windows = Windows()
        helper = self.helper(windows)
        self.assertEqual(helper.command("pause"), "pause")
        self.assertEqual(helper.command("pause"), "pause")           # already paused
        self.assertEqual(helper.command("toggle"), "play")
        self.assertEqual(helper.command("play"), "play")             # already playing

    def test_a_skip_windows_refuses_is_not_called_done(self):
        self.assertIsNone(self.helper(Windows(accept=False)).command("next"))

    def test_no_answer_makes_a_command_uncertain_and_a_read_certain(self):
        helper = self.helper(Windows(answer=False), timeout=0.1)
        with self.assertRaises(local_player.LocalError) as read:
            helper.song()
        self.assertFalse(read.exception.uncertain)
        with self.assertRaises(local_player.LocalError) as skip:
            helper.command("next")
        self.assertTrue(skip.exception.uncertain)

    def test_a_helper_that_cannot_start_is_a_plain_error(self):
        def refuse():
            raise OSError("no PowerShell")
        with self.assertRaises(local_player.LocalError) as error:
            local_player.LocalSpotify(launch=refuse).song()
        self.assertFalse(error.exception.uncertain)

    def test_a_late_answer_to_an_old_request_is_ignored(self):
        windows = Windows()
        windows.out.put(json.dumps({"id": "0", "ok": True, "found": True, "status": "Paused", "title": "Old"}) + "\n")
        self.assertEqual(self.helper(windows).song()["title"], "Playing")

    def test_only_known_requests_can_be_sent(self):
        with self.assertRaises(ValueError):
            self.helper(Windows()).ask("volume")

    def test_the_script_fits_in_a_windows_command_line(self):
        import base64
        encoded = base64.b64encode(local_player.HELPER.encode("utf-16-le"))
        self.assertLess(len(encoded), 24000)           # Windows refuses a command line past 32,767 characters

    def test_the_first_answer_may_take_longer_than_the_rest(self):
        helper = local_player.LocalSpotify(launch=lambda: Windows(answer=False), timeout=0.05, first_timeout=0.4)
        began = time.monotonic()
        with self.assertRaises(local_player.LocalError):
            helper.song()
        self.assertGreaterEqual(time.monotonic() - began, 0.35)

    def test_the_helper_is_only_sent_the_words_it_knows(self):
        for word in local_player.ACTIONS:
            self.assertIn(f"'{word}'", local_player.HELPER)

    def test_songs_are_matched_by_title_and_loosely_by_artist(self):
        item = {"name": "Animals", "artists": [{"name": "Kesha"}, {"name": "Someone"}]}
        self.assertTrue(local_player.same_song({"title": "Animals", "artist": "Kesha"}, item))
        self.assertTrue(local_player.same_song({"title": "animals", "artist": "Kesha, Someone"}, item))
        self.assertTrue(local_player.same_song({"title": "Animals", "artist": ""}, item))
        self.assertFalse(local_player.same_song({"title": "Animals", "artist": "Maroon 5"}, item))
        self.assertFalse(local_player.same_song({"title": "Other", "artist": "Kesha"}, item))
        self.assertFalse(local_player.same_song(None, item))


class FakeLocal:
    """What the bot sees of the helper, so the bot's choices can be tested without a thread behind them."""

    def __init__(self, windows):
        self.windows, self.calls = windows, []

    def song(self):
        self.calls.append("song")
        if self.windows.found is None:
            raise local_player.LocalError("Windows didn't answer in time.")
        return None if not self.windows.found else {
            "title": self.windows.title, "artist": self.windows.artist, "playing": self.windows.status == "Playing",
            "position_ms": self.windows.position, "duration_ms": 200000}

    def command(self, action):
        self.calls.append(action)
        if self.windows.answer is None:
            raise local_player.LocalError("Windows didn't answer in time.", uncertain=True)
        if not self.windows.found or not self.windows.accept:
            return None
        did = ("pause" if self.windows.status == "Playing" else "play") if action == "toggle" else action
        if did in {"play", "pause"}:
            self.windows.status = "Playing" if did == "play" else "Paused"
        return did


class UseCase(BotCase):
    def bot_with(self, windows=None, spotify=None, **limits):
        bot = self.bot(spotify or Recording(), **limits)
        self.windows = windows or Windows()
        bot.local = FakeLocal(self.windows)
        return bot

    def web(self):
        return self.spotify.sent()


class ButtonTests(UseCase):
    def test_a_skip_goes_to_windows_and_costs_the_web_service_nothing(self):
        bot = self.bot_with()
        bot.control("next")
        self.assertEqual(self.web(), [])
        self.assertEqual(bot.local.calls, ["next"])

    def test_play_pause_toggles_through_windows(self):
        bot = self.bot_with()
        self.assertEqual(bot.control("playpause"), "Paused.")
        self.assertEqual(bot.control("playpause"), "Playing.")
        self.assertEqual(self.web(), [])
        self.assertEqual(self.spotify.calls, [])

    def test_chat_commands_use_windows_too(self):
        bot = self.bot_with()
        self.say(bot, "9", "!snext", mod="1")
        self.say(bot, "9", "!spause", mod="1")
        self.say(bot, "9", "!splay", mod="1")
        self.assertEqual(bot.local.calls, ["next", "pause", "play"])
        self.assertEqual(self.web(), [])

    def test_the_buttons_work_through_a_rate_limit(self):
        bot = self.bot_with()
        bot.blocked_until = time.time() + 900
        self.assertEqual(bot.control("next"), "Skipped to the next song.")
        self.assertEqual(self.web(), [])

    def test_when_spotify_is_not_open_on_this_computer_the_web_service_is_used(self):
        bot = self.bot_with(Windows(found=False))
        bot.control("next")
        self.assertEqual(self.web(), [("POST", "/me/player/next", None)])

    def test_a_refused_press_falls_back_and_three_in_a_row_stop_windows_being_tried(self):
        bot = self.bot_with(Windows(accept=False))
        with self.assertLogs("song-requests", "WARNING") as logs:
            for _ in range(4):
                bot.control("next")
        self.assertEqual(bot.local.calls if bot.local else "gone", "gone")
        self.assertEqual(len(self.web()), 4)
        self.assertTrue(any("stops using it" in line for line in logs.output))

    def test_a_good_press_clears_the_count_of_refusals(self):
        bot = self.bot_with(Windows(accept=False))
        bot.control("next")
        bot.control("next")
        self.windows.accept = True
        bot.control("next")
        self.assertEqual(bot.local_refused, 0)

    def test_a_skip_that_may_have_happened_is_never_sent_again_another_way(self):
        windows = Windows()
        windows.answer = None
        bot = self.bot_with(windows)
        with self.assertRaises(sr.ChatError):
            bot.control("next")
        self.assertEqual(self.web(), [])

    def test_a_pause_that_may_have_happened_can_be_sent_again(self):
        windows = Windows()
        windows.answer = None
        bot = self.bot_with(windows)
        with self.assertLogs("song-requests", "WARNING"):
            bot.control("pause")
        self.assertEqual(self.web(), [("PUT", "/me/player/pause", None)])

    def test_turning_it_off_on_the_limits_tab_uses_the_web_service(self):
        bot = self.bot_with(local_control=0)
        bot.control("next")
        self.assertEqual(bot.local.calls, [])
        self.assertEqual(self.web(), [("POST", "/me/player/next", None)])

    def test_volume_always_uses_the_web_service(self):
        bot = self.bot_with()
        bot.control("volume-up")
        bot.send_volume(force=True)
        self.assertEqual(bot.local.calls, [])
        self.assertEqual(self.web(), [("PUT", "/me/player/volume", 60)])

    def test_what_the_bot_knows_of_the_player_is_updated_without_asking(self):
        bot = self.bot_with()
        bot.player()
        bot.control("pause")
        calls = len(self.spotify.calls)
        self.assertFalse(bot.player(max_age=60).get("is_playing"))
        self.assertEqual(len(self.spotify.calls), calls)


class PlayerTests(UseCase):
    def setUp(self):
        super().setUp()
        self.clock = [1000.0]
        patch = unittest.mock.patch.object(sr.time, "monotonic", lambda: self.clock[0])
        patch.start()
        self.addCleanup(patch.stop)

    def test_the_same_song_is_followed_by_windows_for_as_long_as_it_plays(self):
        bot = self.bot_with(Windows(position=10000))
        bot.player()
        reads = len(self.spotify.calls)
        self.clock[0] += 600                       # long past any age limit
        self.windows.position = 123000
        playback = bot.player(max_age=30)
        self.assertEqual(len(self.spotify.calls), reads)
        self.assertEqual(playback["progress_ms"], 123000)

    def test_a_pause_in_the_spotify_app_is_seen_without_asking(self):
        bot = self.bot_with()
        bot.player()
        reads = len(self.spotify.calls)
        self.clock[0] += 120
        self.windows.status = "Paused"
        self.assertFalse(bot.player(max_age=30)["is_playing"])
        self.assertEqual(len(self.spotify.calls), reads)

    def test_a_new_song_is_read_from_spotify(self):
        bot = self.bot_with()
        bot.player()
        reads = len(self.spotify.calls)
        self.spotify.playing = track(5, "Next Artist", "Next Song")
        self.windows.title, self.windows.artist = "Next Song", "Next Artist"
        self.clock[0] += 5
        self.assertEqual(bot.player(max_age=60)["item"]["name"], "Next Song")
        self.assertGreater(len(self.spotify.calls), reads)

    def test_a_song_that_has_ended_is_read_again(self):
        bot = self.bot_with(Windows(position=200000))
        bot.player()
        reads = len(self.spotify.calls)
        bot.player(max_age=60)
        self.assertGreater(len(self.spotify.calls), reads)

    def test_without_windows_nothing_changes(self):
        bot = self.bot(Recording())
        bot.player()
        reads = len(self.spotify.calls)
        bot.player(max_age=30)
        self.assertEqual(len(self.spotify.calls), reads)
        self.clock[0] += 31
        bot.player(max_age=30)
        self.assertEqual(len(self.spotify.calls), reads + 1)

    def test_windows_not_answering_falls_back_and_says_so_once(self):
        windows = Windows(found=None)
        bot = self.bot_with(windows)
        bot.player()
        with self.assertLogs("song-requests", "WARNING") as logs:
            for _ in range(3):
                bot.player(max_age=30)
        self.assertEqual(len([line for line in logs.output if "couldn't be read" in line]), 1)


class VolumeCommandTests(UseCase):
    def test_everyone_can_ask_for_the_volume(self):
        bot = self.bot_with()
        self.assertIn("50%", self.say(bot, "5", "!svol"))
        self.assertEqual(self.web(), [])

    def test_only_a_mod_or_the_broadcaster_can_set_it(self):
        bot = self.bot_with()
        self.assertIn("only moderators", self.say(bot, "5", "!svol 35"))
        self.assertIn("only moderators", self.say(bot, "5", "!svol 35", subscriber="1", badges="vip/1"))
        self.assertEqual(self.web(), [])
        self.assertIn("35%", self.say(bot, "6", "!svol 35", mod="1"))
        self.assertIn("20%", self.say(bot, "7", "!svol 20", badges="broadcaster/1"))
        self.assertIn("10%", self.say(bot, CHANNEL_ID, "!svol 10"))
        self.assertEqual([call[2] for call in self.web()], [35, 20, 10])

    def test_a_viewer_is_told_nothing_is_wrong_with_the_number_before_being_told_no(self):
        bot = self.bot_with()
        self.assertIn("only moderators", self.say(bot, "5", "!svol loud"))
        self.assertIn("0 to 100", self.say(bot, "6", "!svol loud", mod="1"))

    def test_help_and_the_list_of_commands_say_it_is_for_everyone(self):
        bot = self.bot_with()
        self.assertIn("moderator", self.say(bot, "5", "!svol help"))
        self.assertIn("!svol", self.say(bot, "5", "!scommands"))


CHANNEL_ID = "1"

if __name__ == "__main__":
    unittest.main()
