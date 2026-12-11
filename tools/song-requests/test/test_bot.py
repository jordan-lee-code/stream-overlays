"""Offline tests for the song request bot. Spotify and Twitch are replaced by small fakes, and every file the
bot writes goes to a temporary folder, so nothing here touches the network or a real config."""
import contextlib
import io
import itertools
import json
import os
import sys
import tempfile
import time
import unittest
import unittest.mock
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import song_requests as sr  # noqa: E402

CHANNEL_ID = "1"


def track(number, artist="Artist", title=None, popularity=10, album="Album", milliseconds=200000):
    return {"uri": f"spotify:track:{number:022d}", "name": title or f"Song {number}",
            "artists": [{"name": artist}], "popularity": popularity, "album": {"name": album},
            "duration_ms": milliseconds}


class FakeSpotify:
    """Answers searches with the tracks it was given, and keeps a queue like the real one."""

    def __init__(self, results=None):
        self.results, self.queue, self.counter = results, [], 100
        self.playing = track(0, "Now", "Playing")

    def api(self, url, method="GET", query=None, **_):
        path = url.replace(sr.SPOTIFY, "")
        if path == "/search":
            if self.results is not None:
                return {"tracks": {"items": list(self.results)}}
            self.counter += 1
            return {"tracks": {"items": [track(self.counter)]}}
        if path == "/me/player":
            return {"is_playing": True, "progress_ms": 0, "item": self.playing}
        if path == "/me/player/queue" and method == "GET":
            return {"currently_playing": self.playing, "queue": self.queue}
        if path == "/me/player/queue":
            self.queue.append(track(int(query["uri"][-22:]), "Queued", "Queued"))
            return {}
        if path.startswith("/tracks/"):
            return {**track(0, "Kesha", "Animals"), "uri": "spotify:track:" + path[-22:]}
        return {}


class FakeTwitch:
    def api(self, *_a, **_k):
        return {"data": [{"followed_at": "2020-01-01T00:00:00Z"}]}


class BotCase(unittest.TestCase):
    def setUp(self):
        self.folder = Path(tempfile.mkdtemp())
        # Whatever computer these run on, none of them may start a real Windows helper. The ones about it hand the bot a pretend one.
        patch = unittest.mock.patch.object(sr.local_player, "available", lambda: False)
        patch.start()
        self.addCleanup(patch.stop)
        self.saved = (sr.ROOT, sr.BLACKLIST)
        sr.ROOT, sr.BLACKLIST = self.folder, self.folder / "blacklist.json"

    def tearDown(self):
        sr.ROOT, sr.BLACKLIST = self.saved

    def bot(self, spotify=None, **limits):
        config = {"channel": "channel", "limits": {"search_choices": 0, "fade_playback": 0, **limits}}
        (self.folder / "config.json").write_text(json.dumps(config))
        self.spotify = spotify or FakeSpotify()
        return sr.Bot(config, self.spotify, FakeTwitch(), {"user_id": CHANNEL_ID, "login": "channel"})

    def say(self, bot, user_id, text, **tags):
        bot.cooldown.clear()
        tags = {"user-id": user_id, "badges": "", **tags}
        try:
            return bot.handle(tags, "viewer" + user_id, text)
        except sr.ChatError as error:  # the bot turns these into a chat reply, so the tests read them the same way
            return str(error)

    songs = itertools.count()

    def accepted(self, bot, user_id, count, **tags):
        """One letter for each request: Y when it was queued, - when the bot refused it."""
        return "".join("Y" if "added" in (self.say(bot, user_id, f"!sr song {next(self.songs)}", **tags) or "") else "-"
                       for _ in range(count))


class LimitTests(BotCase):
    def test_a_viewer_is_held_to_the_viewer_limit(self):
        self.assertEqual(self.accepted(self.bot(max_pending_requests=2), "7", 5), "YY---")

    def test_a_vip_has_their_own_limit(self):
        bot = self.bot(max_pending_requests=2, max_pending_vip=4)
        self.assertEqual(self.accepted(bot, "8", 6, badges="vip/1"), "YYYY--")

    def test_a_vip_limit_of_zero_means_no_limit(self):
        bot = self.bot(max_pending_requests=1, max_pending_vip=0)
        self.assertEqual(self.accepted(bot, "8", 6, badges="vip/1"), "YYYYYY")

    def test_mods_and_the_broadcaster_are_not_limited(self):
        bot = self.bot(max_pending_requests=1, max_pending_vip=1)
        self.assertEqual(self.accepted(bot, "9", 4, mod="1"), "YYYY")
        self.assertEqual(self.accepted(bot, "10", 4, badges="broadcaster/1"), "YYYY")
        self.assertEqual(self.accepted(bot, CHANNEL_ID, 4), "YYYY")

    def test_a_reward_redemption_is_not_limited(self):
        bot = self.bot(max_pending_requests=1)
        bot.config["reward_id"] = "reward"
        answers = [self.say(bot, "11", f"redeemed song {next(self.songs)}", **{"custom-reward-id": "reward"})
                   for _ in range(4)]
        self.assertTrue(all("added" in answer for answer in answers))

    def test_a_vip_who_is_also_a_mod_is_never_limited(self):
        bot = self.bot(max_pending_requests=1, max_pending_vip=1)
        self.assertEqual(self.accepted(bot, "12", 4, badges="vip/1,moderator/1"), "YYYY")

    def test_the_limit_is_per_person(self):
        bot = self.bot(max_pending_requests=1)
        self.assertEqual(self.accepted(bot, "7", 2), "Y-")
        self.assertEqual(self.accepted(bot, "8", 2), "Y-")


class SettingsTests(BotCase):
    def test_defaults_are_valid(self):
        limits = sr.limit_settings({})
        self.assertEqual((limits["max_pending_requests"], limits["max_pending_vip"]), (3, 5))

    def test_a_value_out_of_range_is_refused(self):
        for bad in (-1, 999, "3", 2.5, True):
            with self.assertRaises(ValueError):
                sr.limit_settings({"limits": {"max_pending_requests": bad}})

    def write_config(self, **changes):
        config = {"channel": "channel", "limits": {"search_choices": 0}, **changes}
        path = self.folder / "config.json"
        path.write_text(json.dumps(config))
        later = time.time() + 5 + len(str(changes))  # a file's time can repeat within one second
        os.utime(path, (later, later))

    def test_a_saved_change_is_applied_without_a_restart(self):
        bot = self.bot(max_pending_requests=1)
        self.assertEqual(self.accepted(bot, "7", 3), "Y--")
        self.write_config(limits={"search_choices": 0, "max_pending_requests": 5})
        bot.reload_settings()
        self.assertEqual(bot.limits["max_pending_requests"], 5)
        self.assertEqual(self.accepted(bot, "7", 5), "YYYY-")  # one was already waiting

    def test_a_renamed_command_is_applied(self):
        bot = self.bot()
        self.write_config(commands={"!sr": {"name": "!request"}})
        bot.reload_settings()
        self.assertIn("!request", bot.chat_commands)
        self.assertNotIn("!sr", bot.chat_commands)

    def test_a_bad_save_keeps_the_old_settings(self):
        bot = self.bot(max_pending_requests=2)
        self.write_config(limits={"max_pending_requests": 999})
        with self.assertLogs("song-requests", "WARNING"):
            bot.reload_settings()
        self.assertEqual(bot.limits["max_pending_requests"], 2)

    def test_a_broken_file_keeps_the_old_settings(self):
        bot = self.bot(max_pending_requests=2)
        path = self.folder / "config.json"
        path.write_text("{ not json")
        os.utime(path, (time.time() + 9, time.time() + 9))
        with self.assertLogs("song-requests", "WARNING"):
            bot.reload_settings()
        self.assertEqual(bot.limits["max_pending_requests"], 2)

    def test_sign_in_details_are_not_swapped_into_a_running_bot(self):
        bot = self.bot()
        self.write_config(channel="someone_else", twitch_client_secret="new")
        bot.reload_settings()
        self.assertEqual(bot.config["channel"], "channel")
        self.assertNotIn("twitch_client_secret", bot.config)


class BlockedSongTests(BotCase):
    def test_a_blocked_song_cannot_be_requested(self):
        spotify = FakeSpotify([track(5, "Band", "Loud")])
        bot = self.bot(spotify)
        sr.save_json(sr.BLACKLIST, [{"uri": track(5)["uri"], "label": "Band - Loud"}])
        answer = self.say(bot, "7", "!sr Band - Loud")
        self.assertIn("blocked by the streamer", answer)
        self.assertEqual(spotify.queue, [])

    def test_block_links_adds_a_song_once_and_skips_bad_links(self):
        ident = "3439OLNIeD3y68kVuoZUO5"
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed):
            sr.block_links(FakeSpotify(), [f"https://open.spotify.com/track/{ident}?si=x", "https://example.com/x",
                                           f"https://open.spotify.com/intl-de/track/{ident}"])
        rows = sr.read_blacklist()
        self.assertEqual([row["label"] for row in rows], ["Kesha - Animals"])
        self.assertEqual(rows[0]["uri"], "spotify:track:" + ident)
        self.assertIn("Not a Spotify track link", printed.getvalue())
        self.assertIn("Already blocked", printed.getvalue())


class BlockLinksWaitTests(BotCase):
    def links(self, *numbers):
        return [f"https://open.spotify.com/track/{number:022d}" for number in numbers]

    def block(self, spotify, links):
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed), self.assertLogs("song-requests", "WARNING") as seen:
            sr.LOG.warning("(keeps assertLogs happy when nothing is logged)")
            sr.block_links(spotify, links)
        return printed.getvalue(), "\n".join(seen.output)

    def wait(self, seconds):
        (self.folder / "request-state.json").write_text(json.dumps({"blocked_until": time.time() + seconds}))

    def test_nothing_is_looked_up_while_the_bot_is_waiting(self):
        looked = []
        spotify = FakeSpotify()
        spotify.api = lambda url, **_k: looked.append(url) or {}
        self.wait(2000)
        said, log = self.block(spotify, self.links(1, 2))
        self.assertEqual(looked, [])
        self.assertEqual(sr.read_blacklist(), [])
        self.assertIn("33 minutes", said)
        self.assertIn("Blocking links stopped", log)

    def test_a_finished_wait_does_not_stop_it(self):
        self.wait(-5)
        said, _ = self.block(FakeSpotify(), self.links(1))
        self.assertIn("Blocked:", said)
        self.assertEqual(len(sr.read_blacklist()), 1)

    def test_no_state_file_or_a_broken_one_does_not_stop_it(self):
        self.assertEqual(sr.saved_wait(), 0.0)
        (self.folder / "request-state.json").write_text("{not json")
        self.assertEqual(sr.saved_wait(), 0.0)
        (self.folder / "request-state.json").write_text(json.dumps({"blocked_until": "soon"}))
        self.assertEqual(sr.saved_wait(), 0.0)

    def test_a_rate_limit_while_blocking_stops_the_rest_and_keeps_what_was_done(self):
        spotify = FakeSpotify()
        real, calls = spotify.api, []

        def api(url, **kwargs):
            calls.append(url)
            if len(calls) == 2:
                raise sr.ApiError(429, {"Retry-After": "600"}, {})
            return real(url, **kwargs)
        spotify.api = api
        said, log = self.block(spotify, self.links(1, 2, 3))
        self.assertEqual(len(calls), 2)                    # the third link was never asked about
        self.assertEqual(len(sr.read_blacklist()), 1)      # and the first one is kept
        self.assertIn("10 minutes", said)
        self.assertIn("600s", log)


class ChoiceTests(BotCase):
    def test_a_vague_name_offers_choices_and_pick_queues_the_one_chosen(self):
        spotify = FakeSpotify([track(1, "A", "Animals"), track(2, "B", "Animals (Remix)"), track(3, "C", "Animal")])
        bot = self.bot(spotify, search_choices=3, auto_queue=0)
        offer = self.say(bot, "7", "!sr animals")
        self.assertIn("!pick", offer)
        self.assertEqual(spotify.queue, [])
        self.say(bot, "7", "!pick 2")
        self.assertEqual(spotify.queue[0]["uri"], track(2)["uri"])

    def test_a_certain_match_is_queued_without_asking(self):
        spotify = FakeSpotify([track(1, "Kesha", "Animals")])
        bot = self.bot(spotify, search_choices=3, auto_queue=1)
        self.assertIn("added", self.say(bot, "7", "!sr Kesha - Animals"))
        self.assertEqual(len(spotify.queue), 1)

    def test_a_song_already_in_the_queue_is_not_added_twice(self):
        spotify = FakeSpotify([track(1, "Kesha", "Animals")])
        bot = self.bot(spotify, auto_queue=1)
        self.say(bot, "7", "!sr Kesha - Animals")
        self.assertIn("already", self.say(bot, "8", "!sr Kesha - Animals"))
        self.assertEqual(len(spotify.queue), 1)

    def test_pick_with_nothing_to_pick_says_so(self):
        self.assertTrue(self.say(self.bot(), "7", "!pick 1"))


class Counting(FakeSpotify):
    """A fake Spotify that remembers every request it was asked."""

    def __init__(self):
        super().__init__()
        self.calls = []

    def api(self, url, method="GET", query=None, **kwargs):
        self.calls.append((method, url.replace(sr.SPOTIFY, "")))
        return super().api(url, method, query, **kwargs)

    def count(self, method, path):
        return self.calls.count((method, path))


class Clock:
    """Stands in for time.monotonic, so a test can let a minute pass without waiting."""

    def __init__(self, test):
        self.now = time.monotonic()
        patcher = unittest.mock.patch("time.monotonic", lambda: self.now)
        patcher.start()
        test.addCleanup(patcher.stop)

    def pass_seconds(self, seconds):
        self.now += seconds


class RequestCostTests(BotCase):
    def test_a_request_costs_at_most_four_spotify_requests(self):
        spotify = Counting()
        bot = self.bot(spotify)
        self.assertIn("added", self.say(bot, "7", "!sr some song"))
        self.assertLessEqual(len(spotify.calls), 4)           # the search, the queue, the add and the player

    def test_the_wait_is_worked_out_without_asking_again_after_the_add(self):
        spotify = Counting()
        bot = self.bot(spotify, max_pending_requests=5)
        self.say(bot, "7", "!sr first")
        self.say(bot, "8", "!sr second")
        spotify.calls.clear()
        answer = self.say(bot, "9", "!sr third")
        self.assertIn("10 minutes", answer)                   # 200s left, plus two songs of 200s each
        add = spotify.calls.index(("POST", "/me/player/queue"))
        self.assertEqual([call for call in spotify.calls[add:] if call[0] == "GET"], [])

    def test_a_song_the_streamer_queued_before_a_request_is_counted(self):
        spotify = Counting()
        bot = self.bot(spotify, max_pending_requests=5)
        self.say(bot, "7", "!sr first")
        spotify.queue.insert(0, track(77, "Own", "Pick"))     # queued by hand, ahead of the request
        answer = self.say(bot, "8", "!sr second")
        self.assertIn("10 minutes", answer)

    def test_information_commands_share_a_read_for_a_few_seconds(self):
        spotify = Counting()
        clock = Clock(self)
        bot = self.bot(spotify)
        for command in ("!song", "!queue", "!next", "!pos"):
            self.say(bot, "9", command, mod="1")
            clock.pass_seconds(2)
        self.assertEqual(spotify.count("GET", "/me/player/queue"), 1)
        clock.pass_seconds(sr.QUEUE_TTL)
        self.say(bot, "9", "!queue", mod="1")
        self.assertEqual(spotify.count("GET", "/me/player/queue"), 2)


class PlayerClockTests(BotCase):
    def read(self, spotify):
        bot = self.bot(spotify)
        bot.playback(fresh=True)
        return bot

    def test_progress_moves_on_with_the_clock_and_nothing_is_asked(self):
        spotify, clock = Counting(), None
        clock = Clock(self)
        bot = self.read(spotify)
        clock.pass_seconds(30)
        self.assertEqual(bot.player(max_age=60)["progress_ms"], 30000)
        self.assertEqual(spotify.count("GET", "/me/player"), 1)

    def test_an_old_read_is_replaced(self):
        spotify, clock = Counting(), None
        clock = Clock(self)
        bot = self.read(spotify)
        clock.pass_seconds(61)
        bot.player(max_age=60)
        self.assertEqual(spotify.count("GET", "/me/player"), 2)

    def test_a_different_song_in_the_queue_means_a_new_read(self):
        spotify = Counting()
        bot = self.read(spotify)
        bot.player(max_age=60, expect=spotify.playing["uri"])
        self.assertEqual(spotify.count("GET", "/me/player"), 1)
        bot.player(max_age=60, expect=track(99)["uri"])
        self.assertEqual(spotify.count("GET", "/me/player"), 2)

    def test_a_song_that_should_have_ended_means_a_new_read(self):
        spotify = Counting()
        clock = Clock(self)
        bot = self.read(spotify)
        clock.pass_seconds(201)                                # the song is 200 seconds long
        bot.player(max_age=600)
        self.assertEqual(spotify.count("GET", "/me/player"), 2)

    def test_pausing_and_playing_from_chat_update_it_without_asking(self):
        spotify = Counting()
        bot = self.read(spotify)
        self.say(bot, "9", "!spause", mod="1")
        self.assertFalse(bot.player()["is_playing"])
        self.say(bot, "9", "!splay", mod="1")
        self.assertTrue(bot.player()["is_playing"])
        self.assertEqual(spotify.count("GET", "/me/player"), 1)

    def test_skipping_forgets_it_but_adding_a_song_does_not(self):
        spotify = Counting()
        bot = self.read(spotify)
        self.say(bot, "7", "!sr some song")
        self.assertIsNotNone(bot.player_state)
        self.say(bot, "9", "!snext", mod="1")
        self.assertIsNone(bot.player_state)

    def test_a_paused_song_does_not_move_on(self):
        spotify = Counting()
        clock = Clock(self)
        bot = self.read(spotify)
        self.say(bot, "9", "!spause", mod="1")
        clock.pass_seconds(40)
        self.assertEqual(bot.player(max_age=60)["progress_ms"], 0)


class QueueViewCostTests(BotCase):
    def view(self, bot):
        bot.feed_asked = time.monotonic()
        bot.refresh_feed()

    def test_the_player_is_read_once_a_minute_and_the_queue_every_time(self):
        spotify = Counting()
        clock = Clock(self)
        bot = self.bot(spotify)
        for _ in range(3):
            self.view(bot)
            clock.pass_seconds(sr.FEED_EVERY + 1)           # a clock's float can fall a hair short of exactly twenty seconds
        self.assertEqual(spotify.count("GET", "/me/player/queue"), 3)
        self.assertEqual(spotify.count("GET", "/me/player"), 1)

    def test_the_view_waits_while_chat_is_busy_and_then_carries_on(self):
        spotify = Counting()
        clock = Clock(self)
        bot = self.bot(spotify, background_budget=5)
        self.view(bot)
        for _ in range(6):
            bot.count_request("POST", "/me/player/queue")        # a burst of chat requests
        clock.pass_seconds(sr.FEED_EVERY + 1)
        before = len(spotify.calls)
        with self.assertLogs("song-requests", "INFO") as seen:
            self.view(bot)
            self.view(bot)
        self.assertEqual(len(spotify.calls), before)
        self.assertEqual(len([line for line in seen.output if "queue view is waiting" in line]), 1)   # said once
        clock.pass_seconds(sr.BUDGET_WINDOW + 1)
        with self.assertLogs("song-requests", "INFO") as seen:
            self.view(bot)
        self.assertGreater(len(spotify.calls), before)
        self.assertIn("refreshing again", "\n".join(seen.output))

    def test_a_budget_of_zero_never_holds_the_view_back(self):
        spotify = Counting()
        clock = Clock(self)
        bot = self.bot(spotify, background_budget=0)
        for _ in range(50):
            bot.count_request("GET", "/me/player")
        self.view(bot)
        clock.pass_seconds(sr.FEED_EVERY + 1)
        self.view(bot)
        self.assertGreaterEqual(spotify.count("GET", "/me/player/queue"), 2)

    def test_chat_commands_are_never_held_back_by_the_budget(self):
        spotify = Counting()
        bot = self.bot(spotify, background_budget=1)
        for _ in range(5):
            bot.count_request("GET", "/me/player")
        self.assertIn("added", self.say(bot, "7", "!sr some song"))

    def test_the_budget_has_sensible_limits(self):
        self.assertEqual(sr.limit_settings({})["background_budget"], 12)
        for bad in (-1, 301, "12"):
            with self.assertRaises(ValueError):
                sr.limit_settings({"limits": {"background_budget": bad}})


class BeforeTheLimitTests(BotCase):
    def test_a_rate_limit_says_how_much_the_bot_had_asked_just_before(self):
        bot = self.bot()
        for _ in range(3):
            bot.cache.clear()
            self.say(bot, "9", "!song", mod="1")
        self.spotify.api = lambda *a, **k: (_ for _ in ()).throw(sr.ApiError(429, {"Retry-After": "60"}, {}))
        bot.cache.clear()
        with self.assertLogs("song-requests", "WARNING") as seen:
            self.say(bot, "9", "!song", mod="1")
        line = next(line for line in seen.output if "Including the refused one" in line)
        self.assertRegex(line, r"asked Spotify \d+ times in the 30 seconds before, and \d+ times in the 5 minutes before")
        self.assertIn("GET /me/player", line)
        self.assertIn("developer account", line)

    def test_only_the_last_five_minutes_are_counted(self):
        bot = self.bot()
        self.say(bot, "9", "!song", mod="1")
        bot.recent = sr.collections.deque((when - 400, label) for when, label in bot.recent)
        bot.cache.clear()
        self.say(bot, "9", "!queue", mod="1")     # asking again drops what is older than five minutes
        self.assertTrue(all(when > time.monotonic() - 300 for when, _ in bot.recent))


class FeedWaitTests(BotCase):
    def test_a_wait_counting_down_is_logged_once(self):
        bot = self.bot()
        bot.feed_asked = time.monotonic()
        with self.assertLogs("song-requests", "WARNING") as seen:
            for minutes in (4, 3, 2):
                bot.blocked_until = time.time() + minutes * 60
                bot.feed_built = float("-inf")
                bot.refresh_feed()
        self.assertEqual(len([line for line in seen.output if "couldn't be refreshed" in line]), 1)
        self.assertIn("2 minutes", bot.feed["problem"])    # the app still shows the time that is left

    def test_a_different_problem_is_logged_again(self):
        bot = self.bot()
        bot.feed_asked = time.monotonic()
        with self.assertLogs("song-requests", "WARNING") as seen, unittest.mock.patch("time.sleep"):
            bot.blocked_until = time.time() + 240
            bot.refresh_feed()
            bot.blocked_until, bot.feed_built = 0, float("-inf")
            self.spotify.api = lambda *a, **k: (_ for _ in ()).throw(sr.ApiError(503))
            bot.refresh_feed()
        self.assertEqual(len([line for line in seen.output if "couldn't be refreshed" in line]), 2)


class RateLimitTests(BotCase):
    BODY = {"error": {"status": 429, "message": "Too many requests", "reason": "QUOTA_EXCEEDED"}}

    def limited(self, headers=None, **limits):
        bot = self.bot(**limits)
        self.calls = 0

        def refuse(*_a, **_k):
            self.calls += 1
            raise sr.ApiError(429, headers or {}, self.BODY)
        self.spotify.api = refuse
        return bot

    def wait(self, bot):
        return round(bot.blocked_until - time.time())

    def test_spotifys_own_wait_is_honoured_in_full(self):
        bot = self.limited({"Retry-After": "7200"})
        with self.assertLogs("song-requests", "WARNING") as seen:
            answer = self.say(bot, "9", "!song", mod="1")
        self.assertIn("2 hours", answer)
        self.assertAlmostEqual(self.wait(bot), 7200, delta=3)
        log = "\n".join(seen.output)
        self.assertIn("QUOTA_EXCEEDED", log)
        self.assertIn("7200s", log)
        self.assertIn("Retry-After", log)

    def test_nothing_is_sent_to_spotify_while_waiting(self):
        bot = self.limited({"Retry-After": "600"})
        with self.assertLogs("song-requests", "WARNING"):
            self.say(bot, "9", "!song", mod="1")
        for _ in range(5):
            self.assertIn("rate-limiting", self.say(bot, "9", "!queue", mod="1"))
        self.assertEqual(self.calls, 1)

    def test_a_wait_with_no_time_given_doubles_each_time_up_to_an_hour(self):
        bot = self.limited()
        waits = []
        for _ in range(6):
            bot.blocked_until = 0
            with self.assertLogs("song-requests", "WARNING"):
                self.say(bot, "9", "!song", mod="1")
            waits.append(round(self.wait(bot) / 60))
        self.assertEqual(waits, [5, 10, 20, 40, 60, 60])

    def test_a_good_answer_ends_the_run_of_rate_limits(self):
        bot = self.limited()
        for _ in range(2):
            bot.blocked_until = 0
            with self.assertLogs("song-requests", "WARNING"):
                self.say(bot, "9", "!song", mod="1")
        bot.blocked_until, self.spotify.api = 0, FakeSpotify().api
        with self.assertLogs("song-requests", "INFO") as seen:
            self.say(bot, "9", "!song", mod="1")
        self.assertIn("answering again after 2", "\n".join(seen.output))
        self.assertEqual(bot.rate_strikes, 0)

    def test_a_wait_survives_a_restart(self):
        bot = self.limited({"Retry-After": "7200"})
        with self.assertLogs("song-requests", "WARNING"):
            self.say(bot, "9", "!song", mod="1")
        again = sr.Bot(bot.config, FakeSpotify(), FakeTwitch(), bot.identity)
        self.assertAlmostEqual(again.blocked_until - time.time(), 7200, delta=3)

    def test_the_rate_limit_note_without_the_nested_reason_still_waits(self):
        bot = self.bot()
        self.spotify.api = lambda *a, **k: (_ for _ in ()).throw(sr.ApiError(429, {"Retry-After": "90"}, {}))
        with self.assertLogs("song-requests", "WARNING"):
            self.say(bot, "9", "!song", mod="1")
        self.assertAlmostEqual(self.wait(bot), 90, delta=3)


class LoggingTests(BotCase):
    def test_spotify_requests_are_counted_each_minute(self):
        bot = self.bot()
        self.say(bot, "9", "!song", mod="1")
        bot.sent_since -= 61
        bot.cache.clear()
        with self.assertLogs("song-requests", "INFO") as seen:
            self.say(bot, "9", "!queue", mod="1")
        line = next(line for line in seen.output if "times in the last minute" in line)
        self.assertIn("GET /me/player", line)

    def test_each_spotify_answer_says_how_long_it_took(self):
        with self.assertLogs("song-requests", "INFO") as seen:
            self.say(self.bot(), "9", "!song", mod="1")
        self.assertTrue(any("-> ok in " in line and " ms" in line for line in seen.output))


class DropTests(BotCase):
    def queued(self):
        bot = self.bot()
        self.accepted(bot, "7", 2)
        self.accepted(bot, "8", 1)
        return bot

    def skipped(self, bot):
        return [bool(row.get("skip")) for row in bot.state["requests"]]

    def test_a_mod_removes_the_named_persons_latest_request(self):
        bot = self.queued()
        self.assertIn("removed", self.say(bot, "9", "!sdrop @Viewer7", mod="1"))
        self.assertEqual(self.skipped(bot), [False, True, False])

    def test_the_broadcaster_removes_a_song_by_its_number(self):
        bot = self.queued()
        self.assertIn("removed", self.say(bot, CHANNEL_ID, "!sdrop 3"))
        self.assertEqual(self.skipped(bot), [False, False, True])

    def test_a_song_nobody_requested_can_be_removed_by_its_number(self):
        spotify = FakeSpotify()
        spotify.queue.append(track(5))
        bot = self.bot(spotify)
        self.say(bot, "9", "!sdrop 1", mod="1")
        self.assertEqual([(row["uri"], row["skip"]) for row in bot.state["requests"]], [(track(5)["uri"], True)])

    def test_viewers_vips_and_subs_cannot_use_it(self):
        bot = self.queued()
        for badges in ("", "vip/1", "subscriber/1"):
            self.assertIn("permission", self.say(bot, "8", "!sdrop viewer7", badges=badges))
        self.assertEqual(self.skipped(bot), [False, False, False])

    def test_nothing_is_removed_when_there_is_no_match(self):
        bot = self.queued()
        self.assertIn("no pending request", self.say(bot, "9", "!sdrop @nobody", mod="1"))
        self.assertIn("nothing waiting matches", self.say(bot, "9", "!sdrop nobody", mod="1"))
        self.assertIn("no song at number", self.say(bot, "9", "!sdrop 0", mod="1"))
        self.assertIn("no song at number", self.say(bot, "9", "!sdrop 4", mod="1"))
        self.assertIn("followed by", self.say(bot, "9", "!sdrop", mod="1"))
        self.assertEqual(self.skipped(bot), [False, False, False])


class DropBySongTests(BotCase):
    def setUp(self):
        super().setUp()
        self.spotify_queue = FakeSpotify()
        self.spotify_queue.queue = [track(1, "Kesha", "Animals"), track(2, "Adele", "Hello"),
                                    track(3, "The Beatles", "Hello Goodbye"), track(4, "Beyonc\u00e9", "Halo"),
                                    track(5, "\u7c73\u6d25\u7384\u5e2b", "\u611f\u96fb")]
        self.dropper = self.bot(self.spotify_queue)

    def drop(self, what):
        answer = self.say(self.dropper, "9", "!sdrop " + what, mod="1")
        return answer, [int(row["uri"][-22:]) for row in self.dropper.state["requests"] if row.get("skip")]

    def test_part_of_a_name_removes_the_one_song_it_fits(self):
        self.assertEqual(self.drop("anim")[1], [1])

    def test_an_exact_title_wins_over_a_longer_one(self):
        self.assertEqual(self.drop("hello")[1], [2])

    def test_a_name_that_fits_several_songs_removes_none(self):
        answer, removed = self.drop("hel")
        self.assertIn("2. Adele - Hello", answer)
        self.assertIn("3. The Beatles", answer)
        self.assertEqual(removed, [])

    def test_accents_are_forgiven_and_other_alphabets_still_match(self):
        self.assertEqual(self.drop("beyonce halo")[1], [4])
        self.assertEqual(self.drop("\u611f\u96fb")[1], [4, 5])

    def test_punctuation_alone_matches_nothing(self):
        self.assertEqual(self.drop("???")[1], [])

    def test_a_spotify_link_removes_that_track(self):
        self.assertEqual(self.drop(f"https://open.spotify.com/track/{3:022d}?si=x")[1], [3])

    def test_a_link_to_a_song_that_is_not_waiting_removes_nothing(self):
        answer, removed = self.drop(f"https://open.spotify.com/track/{77:022d}")
        self.assertIn("nothing waiting matches", answer)
        self.assertEqual(removed, [])

    def test_a_link_from_another_service_is_matched_by_artist_and_title(self):
        self.dropper.youtube_info = lambda _video: {"title": "Kesha - Animals (Official Video)", "author_name": "Kesha"}
        self.assertEqual(self.drop("https://youtu.be/abcdefghijk")[1], [1])

    def test_a_link_we_cannot_read_says_so(self):
        answer, removed = self.drop("https://tidal.com/track/1")
        self.assertIn("can't read", answer)
        self.assertEqual(removed, [])


class HelpTests(BotCase):
    def test_a_viewer_is_only_told_about_commands_they_can_use(self):
        answer = self.say(self.bot(), "7", "!scommands")
        self.assertIn("!sr", answer)
        self.assertNotIn("!sdrop", answer)
        self.assertNotIn("!sremove", answer)

    def test_a_mod_is_told_about_every_command(self):
        answer = self.say(self.bot(), "9", "!scommands", mod="1")
        for command in sr.PERMISSIONS:
            self.assertIn(command, answer)

    def test_every_command_explains_itself_and_does_nothing_else(self):
        spotify = FakeSpotify()
        bot = self.bot(spotify)
        for command in sr.PERMISSIONS:
            answer = self.say(bot, "9", command + " HELP", mod="1")
            self.assertIn(command, answer)
            self.assertTrue(answer.startswith("@viewer9 "))
        self.assertEqual((spotify.queue, bot.state["requests"], bot.state["enabled"]), ([], [], True))

    def test_help_is_only_for_people_allowed_to_use_the_command(self):
        self.assertIn("permission", self.say(self.bot(), "7", "!sdrop help"))

    def test_asking_for_help_does_not_hold_up_the_next_request(self):
        bot = self.bot()
        tags = {"user-id": "7", "badges": ""}
        bot.handle(tags, "viewer7", "!sr help")
        self.assertIn("added", bot.handle(tags, "viewer7", "!sr a song"))


class HelperTests(unittest.TestCase):
    def test_spotify_track_links(self):
        ident = "3439OLNIeD3y68kVuoZUO5"
        for text in (f"https://open.spotify.com/track/{ident}?si=abc", f"spotify:track:{ident}",
                     f"https://open.spotify.com/intl-de/track/{ident}"):
            self.assertEqual(sr.track_id(text), ident)
        for text in ("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M", "https://example.com/track/" + ident):
            with self.assertRaises(sr.ChatError):
                sr.track_id(text)
        self.assertIsNone(sr.track_id("just a song name"))

    def test_other_services_are_recognised(self):
        self.assertEqual(sr.youtube_id("https://youtu.be/dQw4w9WgXcQ?t=3"), "dQw4w9WgXcQ")
        self.assertEqual(sr.youtube_id("https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=x"), "dQw4w9WgXcQ")
        self.assertIsNone(sr.youtube_id("https://example.com/watch?v=dQw4w9WgXcQ"))
        self.assertIsNone(sr.external_link("a song name"))
        self.assertEqual(sr.external_link("https://tidal.com/track/1110454/u")[0], "unsupported")

    def test_waits_are_said_in_plain_words(self):
        self.assertEqual(sr.format_wait(10), "under a minute")
        self.assertEqual(sr.format_wait(60), "about 1 minute")
        self.assertEqual(sr.format_wait(14 * 60), "about 14 minutes")
        self.assertEqual(sr.format_wait(3600), "about 1 hour")
        self.assertEqual(sr.format_wait(3600 + 25 * 60), "about 1 hour 25 minutes")

    def test_hidden_characters_are_removed(self):
        self.assertEqual(sr.clean_text("!sr song \U000e0000​͏"), "!sr song")

    def test_junk_versions_are_ranked_last_unless_asked_for(self):
        items = [track(1, "Band", "Song (Karaoke Version)", popularity=90), track(2, "Band", "Song", popularity=10)]
        self.assertEqual(sr.rank_tracks("Band Song", items)[0]["uri"], track(2)["uri"])
        self.assertEqual(sr.rank_tracks("Band Song karaoke", items)[0]["uri"], track(1)["uri"])

    def test_certainty_needs_the_right_artist_and_title(self):
        top = [track(1, "Kesha", "Animals")]
        self.assertTrue(sr.is_certain("Kesha - Animals", top))
        self.assertFalse(sr.is_certain("Someone Else - Animals", top))
        self.assertFalse(sr.is_certain("Kesha - Animals", [track(1, "Kesha", "Animals (Live)")]))
        self.assertFalse(sr.is_certain("Kesha - Animals", []))


class FeedTests(BotCase):
    def feed_for(self, bot):
        bot.feed_asked = time.monotonic()
        bot.refresh_feed()
        return bot.feed

    def test_the_feed_names_who_asked_for_each_song_and_when_it_plays(self):
        bot = self.bot(max_pending_requests=5)
        self.say(bot, "7", "!sr first")
        self.say(bot, "8", "!sr second")
        feed = self.feed_for(bot)
        self.assertTrue(feed["ok"])
        self.assertEqual((feed["now"]["title"], feed["now"]["artist"]), ("Playing", "Now"))
        self.assertEqual([row["requested_by"] for row in feed["queue"]], ["viewer7", "viewer8"])
        self.assertEqual([row["wait_seconds"] for row in feed["queue"]], [200, 400])

    def test_a_song_the_streamer_queued_has_no_requester(self):
        bot = self.bot()
        self.spotify.queue.append(track(77, "Own", "Pick"))
        self.assertIsNone(self.feed_for(bot)["queue"][0]["requested_by"])

    def test_a_blocked_request_is_left_out(self):
        bot = self.bot()
        self.say(bot, "7", "!sr first")
        bot.state["requests"][0]["skip"] = True
        self.assertEqual(self.feed_for(bot)["queue"], [])

    def test_nothing_is_fetched_until_the_overlay_asks(self):
        bot = self.bot()
        bot.refresh_feed()
        self.assertFalse(bot.feed["ok"])

    def test_a_spotify_failure_keeps_the_last_feed_and_says_it_is_stale(self):
        bot = self.bot()
        self.say(bot, "7", "!sr first")
        self.feed_for(bot)
        def fail(*_a, **_k):
            raise sr.ApiError(503)
        self.spotify.api = fail
        bot.feed_built, bot.cache = float("-inf"), {}
        with self.assertLogs("song-requests", "WARNING"):
            bot.refresh_feed()
        self.assertFalse(bot.feed["ok"])
        self.assertEqual(len(bot.feed["queue"]), 1)

    def serve(self, bot):
        original = sr.ThreadingHTTPServer  # let the system choose a free port, so the test never clashes with a real one
        sr.ThreadingHTTPServer = lambda address, handler: original(("127.0.0.1", 0), handler)
        try:
            server = sr.start_feed(bot, 1)
        finally:
            sr.ThreadingHTTPServer = original
        self.addCleanup(server.shutdown)
        return server, f"http://127.0.0.1:{server.server_address[1]}"

    def test_the_feed_is_served_to_the_app_on_this_computer_only(self):
        bot = self.bot()
        self.say(bot, "7", "!sr first")
        server, base = self.serve(bot)
        self.assertEqual(server.server_address[0], "127.0.0.1")
        with urllib.request.urlopen(base + "/queue.json") as answer:
            self.assertIsNone(answer.headers["Access-Control-Allow-Origin"])
            self.assertEqual(json.loads(answer.read())["ok"], False)  # the first ask only starts the refresh
        bot.feed_built = float("-inf")
        bot.refresh_feed()
        with urllib.request.urlopen(base + "/queue.json?x=1") as answer:
            self.assertEqual(json.loads(answer.read())["queue"][0]["requested_by"], "viewer7")
        with self.assertRaises(urllib.error.HTTPError) as caught:
            urllib.request.urlopen(base + "/config.json")
        self.assertEqual(caught.exception.code, 404)

    def test_a_browser_is_not_given_the_feed(self):
        server, base = self.serve(self.bot())
        for headers in ({"Origin": "https://overlay.example"}, {"Origin": "null"}, {"Host": "evil.example"}):
            with self.assertLogs("song-requests", "WARNING"):
                with self.assertRaises(urllib.error.HTTPError) as caught:
                    urllib.request.urlopen(urllib.request.Request(base + "/queue.json", headers=headers))
            self.assertEqual(caught.exception.code, 403)
            sr_handler = server.RequestHandlerClass
            sr_handler.refused = float("-inf")   # the warning is limited to one a minute, and each case should be seen
        preflight = urllib.request.Request(base + "/queue.json", method="OPTIONS")
        with self.assertRaises(urllib.error.HTTPError):
            urllib.request.urlopen(preflight)

    def test_spotify_is_asked_for_the_queue_slowly_and_only_while_the_app_asks(self):
        bot = self.bot()
        calls = []
        real = self.spotify.api
        self.spotify.api = lambda *a, **k: calls.append(a[0]) or real(*a, **k)
        self.feed_for(bot)
        asked = len(calls)
        self.assertGreater(asked, 0)
        bot.feed_asked = time.monotonic()
        bot.refresh_feed()                                    # too soon after the last rebuild
        self.assertEqual(len(calls), asked)
        bot.feed_built -= sr.FEED_EVERY + 1
        bot.cache.clear()
        bot.refresh_feed()
        self.assertGreater(len(calls), asked)
        asked = len(calls)
        bot.feed_asked -= sr.FEED_IDLE + 1                    # the app stopped asking
        bot.feed_built -= sr.FEED_EVERY + 1
        with self.assertLogs("song-requests", "INFO") as seen:
            bot.refresh_feed()
        self.assertEqual(len(calls), asked)
        self.assertIn("no longer asked", "\n".join(seen.output))

    def test_waking_the_feed_does_not_show_a_stale_queue(self):
        bot = self.bot()
        self.say(bot, "7", "!sr first")
        server, base = self.serve(bot)
        self.feed_for(bot)
        bot.feed_asked -= sr.FEED_IDLE + 1
        with urllib.request.urlopen(base + "/queue.json") as answer:
            data = json.loads(answer.read())
        self.assertEqual((data["ok"], data["queue"]), (False, []))

    def test_a_feed_problem_is_logged_once_and_shown_to_the_app(self):
        bot = self.bot()
        self.feed_for(bot)
        self.spotify.api = lambda *a, **k: (_ for _ in ()).throw(sr.ApiError(503))
        with self.assertLogs("song-requests", "WARNING") as seen, unittest.mock.patch("time.sleep"):  # Spotify reads are retried
            for _ in range(3):
                bot.feed_built, bot.cache = float("-inf"), {}
                bot.refresh_feed()
        self.assertEqual(len([line for line in seen.output if "couldn't be refreshed" in line]), 1)
        self.assertIn("trouble", bot.feed["problem"])
        self.spotify.api = FakeSpotify().api
        bot.feed_built, bot.cache = float("-inf"), {}
        with self.assertLogs("song-requests", "INFO") as seen:
            bot.refresh_feed()
        self.assertIn("again", "\n".join(seen.output))
        self.assertNotIn("problem", bot.feed)

    def test_port_zero_turns_the_feed_off_and_a_bad_port_falls_back(self):
        self.assertIsNone(sr.start_feed(self.bot(), 0))
        self.assertEqual(sr.feed_port({"feed_port": 0}), 0)
        for bad in (-1, 70000, "8784", True):
            with self.assertLogs("song-requests", "WARNING"):
                self.assertEqual(sr.feed_port({"feed_port": bad}), sr.FEED_PORT)


@unittest.skipUnless(os.name == "posix", "file permissions are a Linux and macOS matter")
class PrivateFileTests(unittest.TestCase):
    def test_a_private_file_is_readable_by_its_owner_only(self):
        path = Path(tempfile.mkdtemp()) / "config.json"
        sr.save_json(path, {"secret": "x"}, private=True)
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(json.loads(path.read_text()), {"secret": "x"})

    def test_saving_over_a_readable_file_makes_it_private(self):
        path = Path(tempfile.mkdtemp()) / "config.json"
        path.write_text("{}")
        path.chmod(0o644)
        sr.save_json(path, {"a": 1}, private=True)
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)

    def test_old_files_are_tightened_on_start(self):
        folder = Path(tempfile.mkdtemp())
        saved, sr.ROOT = sr.ROOT, folder
        try:
            for name in sr.PRIVATE_FILES:
                (folder / name).write_text("{}")
                (folder / name).chmod(0o664)
            (folder / "blacklist.json").write_text("[]")
            (folder / "blacklist.json").chmod(0o664)
            sr.protect_files()
            for name in sr.PRIVATE_FILES:
                self.assertEqual((folder / name).stat().st_mode & 0o777, 0o600, name)
            self.assertEqual((folder / "blacklist.json").stat().st_mode & 0o777, 0o664)
        finally:
            sr.ROOT = saved


class AutoStartTests(unittest.TestCase):
    CONFIG = {"channel": "c", "spotify_client_id": "s", "twitch_client_id": "t", "twitch_client_secret": "x"}

    def folder(self, logins=("spotify-login.json", "twitch-login.json")):
        folder = Path(tempfile.mkdtemp())
        for name in logins:
            (folder / name).write_text("{}")
        return folder

    def test_it_starts_by_default_once_setup_is_complete(self):
        self.assertTrue(sr.auto_start_ready(self.CONFIG, self.folder()))

    def test_it_can_be_turned_off(self):
        self.assertFalse(sr.auto_start_ready({**self.CONFIG, "auto_start_bot": False}, self.folder()))

    def test_a_setting_that_is_not_true_or_false_means_the_default(self):
        for odd in ("no", 0, None, [], "false"):
            self.assertTrue(sr.auto_start_ready({**self.CONFIG, "auto_start_bot": odd}, self.folder()), repr(odd))

    def test_a_new_install_that_has_not_been_set_up_is_left_alone(self):
        self.assertFalse(sr.auto_start_ready({}, self.folder()))
        self.assertFalse(sr.auto_start_ready({"channel": "c"}, self.folder()))

    def test_every_detail_is_needed(self):
        for key in self.CONFIG:
            self.assertFalse(sr.auto_start_ready({**self.CONFIG, key: ""}, self.folder()), key)
            self.assertFalse(sr.auto_start_ready({**self.CONFIG, key: "  "}, self.folder()), key)
            self.assertFalse(sr.auto_start_ready({**self.CONFIG, key: 5}, self.folder()), key)

    def test_both_sign_ins_are_needed(self):
        self.assertFalse(sr.auto_start_ready(self.CONFIG, self.folder(("spotify-login.json",))))
        self.assertFalse(sr.auto_start_ready(self.CONFIG, self.folder(("twitch-login.json",))))
        self.assertFalse(sr.auto_start_ready(self.CONFIG, self.folder(())))


if __name__ == "__main__":
    unittest.main()
