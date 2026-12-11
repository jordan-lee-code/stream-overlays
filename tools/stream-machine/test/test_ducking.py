"""Pausing the music while something plays, with a stand-in for Spotify."""
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import ducking
import store


class Music(unittest.TestCase):
    def setUp(self):
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, True)
        self.now, self.music, self.asked = [100.0], [True], []
        test = self

        class Spotify:
            def api(self, url, method="GET"):
                test.asked.append((method, url.rsplit("/", 1)[1]))
                if method == "PUT":
                    test.music[0] = url.endswith("/play")
                return {"is_playing": test.music[0]}
        self.duck = ducking.Ducking(store.Data(folder).settings, Spotify, clock=lambda: self.now[0])
        self.duck.work = lambda: None                      # the test takes the steps itself

    def pass_time(self, seconds=0.0):
        self.now[0] += seconds
        self.duck.step()

    def test_it_pauses_once_and_returns_after_a_moment_of_quiet(self):
        self.duck.say("a", "walkons", True)
        self.pass_time()
        self.duck.say("b", "bitalerts", True)
        self.pass_time(1)
        self.assertFalse(self.music[0])
        self.duck.say("a", "walkons", False)
        self.pass_time(3)
        self.assertFalse(self.music[0], "something is still playing")
        self.duck.say("b", "", False)
        self.pass_time(0.4)
        self.assertFalse(self.music[0], "another may follow")
        self.pass_time(1)
        self.assertTrue(self.music[0])
        self.assertEqual([a for a in self.asked if a[0] == "PUT"], [("PUT", "pause"), ("PUT", "play")])

    def test_the_song_bot_does_the_pausing_and_playing_when_it_can_so_that_they_fade(self):
        done = []

        def faded(action):
            done.append(action)
            self.music[0] = action == "play"
            return True
        self.duck.faded = faded
        self.duck.say("a", "walkons", True)
        self.pass_time()
        self.duck.say("a", "walkons", False)
        self.pass_time(5)
        self.assertEqual(done, ["pause", "play"])
        self.assertEqual([a for a in self.asked if a[0] == "PUT"], [], "and Spotify is not told a second time")

    def test_music_that_was_not_playing_is_left_that_way(self):
        self.music[0] = False
        self.duck.say("a", "walkons", True)
        self.pass_time()
        self.duck.say("a", "walkons", False)
        self.pass_time(5)
        self.assertEqual([a for a in self.asked if a[0] == "PUT"], [])

    def test_a_source_that_vanishes_does_not_leave_the_music_off(self):
        self.duck.say("a", "bitalerts", True)
        self.pass_time()
        self.pass_time(ducking.GONE_AFTER + 1)
        self.pass_time(2)
        self.assertTrue(self.music[0])

    def test_only_the_kinds_chosen_pause_it(self):
        self.duck.say("c", "commands", True)
        self.duck.say("x", "nonsense", True)
        self.pass_time()
        self.assertEqual(self.asked, [])
        self.duck.save({"commands": True, "walkons": False})
        self.duck.say("w", "walkons", True)
        self.pass_time()
        self.assertEqual(self.asked, [])
        self.duck.say("c", "commands", True)
        self.pass_time()
        self.assertFalse(self.music[0])
        self.duck.close()
        self.assertTrue(self.music[0], "closing the app gives the music back")

    def test_without_spotify_nothing_is_said_to_be_wrong(self):
        def none():
            raise ValueError("Connect Spotify first.")
        self.duck.spotify = none
        self.duck.say("a", "walkons", True)
        self.pass_time()
        self.assertEqual((self.duck.problem, self.duck.held), ("", False))


if __name__ == "__main__":
    unittest.main()
