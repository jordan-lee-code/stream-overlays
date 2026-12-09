"""Tests for managing the queue from the app: removing songs, skipping the current one, and the request files the app leaves for the
bot. The bot is the real one, with a pretend Spotify, and the queue reader talks to the real feed server."""
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import song_requests as sr  # noqa: E402
from test_bot import BotCase, FakeSpotify, track  # noqa: E402


class RecordingSpotify(FakeSpotify):
    """Remembers the calls that skip a song, and lets a test say what is playing."""

    def __init__(self):
        super().__init__()
        self.skips = 0

    def api(self, url, method="GET", query=None, **kwargs):
        if url.replace(sr.SPOTIFY, "") == "/me/player/next":
            self.skips += 1
            return {}
        return super().api(url, method, query, **kwargs)


class QueueCase(BotCase):
    def bot(self, **limits):
        return super().bot(RecordingSpotify(), max_pending_requests=5, **limits)

    def queued(self, bot, count=3):
        for number in range(count):
            self.say(bot, str(7 + number), f"!sr song {next(self.songs)}")
        return [row["uri"] for row in self.spotify.queue]

    def command(self, action, uri=None, **more):
        sr.send_command(self.folder, {"action": action, **({"uri": uri} if uri else {}), **more})

    def feed(self, bot):
        bot.feed_asked, bot.feed_built = time.monotonic(), float("-inf")
        bot.refresh_feed()
        return bot.feed


class RemoveTests(QueueCase):
    def test_a_removed_song_leaves_the_queue_and_the_ones_after_it_move_up(self):
        bot = self.bot()
        uris = self.queued(bot)
        self.command("remove", uris[1], label="Song B")
        bot.run_commands()
        feed = self.feed(bot)
        self.assertEqual([row["uri"] for row in feed["queue"]], [uris[0], uris[2]])
        self.assertEqual([row["wait_seconds"] for row in feed["queue"]], [200, 400])      # the removed song no longer holds anyone up

    def test_a_removed_song_is_skipped_the_moment_it_starts_and_not_before(self):
        bot = self.bot()
        uris = self.queued(bot)
        self.command("remove", uris[1])
        bot.run_commands()
        self.spotify.playing = track(int(uris[0][-22:]))
        bot.skip_check = 0
        bot.check_removals()
        self.assertEqual(self.spotify.skips, 0, "a song that was not removed was skipped")
        self.spotify.playing = track(int(uris[1][-22:]))
        bot.skip_check = 0
        bot.cache.clear()
        bot.check_removals()
        self.assertEqual(self.spotify.skips, 1)

    def test_a_song_nobody_requested_can_be_removed_too(self):
        bot = self.bot()
        self.spotify.queue.append(track(77, "Own", "Pick"))
        uri = self.spotify.queue[0]["uri"]
        self.command("remove", uri, label="Own - Pick")
        bot.run_commands()
        self.assertEqual(self.feed(bot)["queue"], [])
        self.assertTrue(any(row["uri"] == uri and row.get("skip") for row in bot.state["requests"]))

    def test_removing_a_viewers_request_marks_theirs_and_does_not_add_a_second(self):
        bot = self.bot()
        uris = self.queued(bot, 1)
        self.command("remove", uris[0])
        bot.run_commands()
        self.assertEqual(len([row for row in bot.state["requests"] if row["uri"] == uris[0]]), 1)
        self.assertTrue(bot.state["requests"][0]["skip"])

    def test_the_feed_says_which_song_each_row_is(self):
        bot = self.bot()
        uris = self.queued(bot, 2)
        feed = self.feed(bot)
        self.assertEqual([row["uri"] for row in feed["queue"]], uris)
        self.assertTrue(feed["now"]["uri"].startswith("spotify:track:"))


class SkipTests(QueueCase):
    def test_skip_moves_to_the_next_song(self):
        bot = self.bot()
        self.command("skip")
        bot.run_commands()
        self.assertEqual(self.spotify.skips, 1)


class CommandFileTests(QueueCase):
    def files(self):
        folder = self.folder / "commands"
        return sorted(folder.iterdir()) if folder.is_dir() else []

    def test_each_request_is_done_once_and_its_file_deleted(self):
        bot = self.bot()
        self.command("skip")
        self.assertEqual(len(self.files()), 1)
        bot.run_commands()
        bot.run_commands()
        self.assertEqual((self.spotify.skips, self.files()), (1, []))

    def test_requests_are_done_in_the_order_they_were_made(self):
        bot = self.bot()
        uris = self.queued(bot, 2)
        self.command("remove", uris[0])
        self.command("remove", uris[1])
        bot.run_commands()
        self.assertEqual([row["uri"] for row in bot.state["requests"] if row.get("skip")], uris)

    def test_nothing_that_is_not_understood_is_done_and_it_is_deleted_anyway(self):
        bot = self.bot()
        uris = self.queued(bot, 1)
        folder = self.folder / "commands"
        folder.mkdir(exist_ok=True)
        (folder / "1-a.json").write_text("{ not json")
        (folder / "2-b.json").write_text(json.dumps([1, 2]))
        (folder / "3-c.json").write_text(json.dumps({"action": "format-the-disk"}))
        for bad in ("spotify:track:short", "spotify:album:" + "A" * 22, "../../etc/passwd", 5, None, "spotify:track:" + "A" * 22 + "x"):
            (folder / f"4-{abs(hash(str(bad)))}.json").write_text(json.dumps({"action": "remove", "uri": bad}))
        (folder / "5-big.json").write_text(json.dumps({"action": "skip", "pad": "x" * 6000}))
        before = [dict(row) for row in bot.state["requests"]]
        bot.run_commands()
        self.assertEqual(self.spotify.skips, 0)
        self.assertEqual(bot.state["requests"], before)
        self.assertEqual(self.files(), [])

    def test_an_old_request_is_deleted_and_not_done(self):
        bot = self.bot()
        self.command("skip")
        old = time.time() - sr.COMMAND_MAX_AGE - 5
        os.utime(self.files()[0], (old, old))
        bot.run_commands()
        self.assertEqual((self.spotify.skips, self.files()), (0, []))

    def test_only_a_few_are_done_at_a_time_so_the_bot_never_falls_behind_chat(self):
        bot = self.bot()
        for _ in range(30):
            self.command("skip")
        bot.run_commands()
        self.assertEqual((self.spotify.skips, len(self.files())), (20, 10))

    def test_a_half_written_file_is_never_read(self):
        folder = self.folder / "commands"
        self.command("skip")
        self.assertEqual([p.name for p in folder.iterdir() if p.name.endswith(".tmp")], [])

    def test_a_missing_folder_is_fine(self):
        self.bot().run_commands()


class ReadQueueTests(QueueCase):
    def test_the_app_reads_the_queue_from_the_bots_own_feed(self):
        bot = self.bot()
        uris = self.queued(bot, 2)
        original = sr.ThreadingHTTPServer
        sr.ThreadingHTTPServer = lambda address, handler: original(("127.0.0.1", 0), handler)
        try:
            server = sr.start_feed(bot, 1)
        finally:
            sr.ThreadingHTTPServer = original
        self.addCleanup(server.shutdown)
        port = server.server_address[1]
        sr.fetch_queue(port)                      # the first ask only wakes the feed
        bot.feed_built = float("-inf")
        bot.refresh_feed()
        data = sr.fetch_queue(port)
        self.assertEqual([row["uri"] for row in data["queue"]], uris)

    def test_a_bot_that_is_not_running_is_an_error_the_app_can_show(self):
        with self.assertRaises(OSError):
            sr.fetch_queue(1)


if __name__ == "__main__":
    unittest.main()
