"""Storing a clip, serving a video a piece at a time, and backups that can always be put back."""
import shutil
import subprocess
import unittest
from pathlib import Path

from test_app import AppCase

import backup
import cutting
import server


class Storing(AppCase):
    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "needs FFmpeg")
    def test_a_file_can_be_stored_as_the_clip_and_the_original_is_kept(self):
        made = self.folder() / "tone.wav"
        subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-f", "lavfi", "-i", "sine=duration=6", str(made)], check=True, timeout=60)
        url = self.app.assets.add("tone.wav", made.read_bytes(), "sounds")
        self.assertEqual(self.ask("/api/media/cut", {"url": url, "start": 2, "end": 4})[0], 200)
        kept = self.app.assets.root() / "Sounds" / "tone.wav"

        def seconds(path):
            return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                                        capture_output=True, check=True, timeout=60).stdout)
        self.assertAlmostEqual(seconds(kept), 2, delta=0.1)
        self.assertAlmostEqual(seconds(self.app.assets.root() / ".originals" / "Sounds" / "tone.wav"), 6, delta=0.1)
        self.assertEqual(self.app.imports.trims(), {}, "it needs no trim now")
        self.assertEqual([f for f in self.app.assets.files() if "original" in str(f)], [], "the original is not offered anywhere")

    def test_a_cut_that_fails_leaves_the_file_alone(self):
        url = self.app.assets.add("a.mp4", b"not really a video", "videos")
        self.app.cutter.run = lambda *a, **k: type("Done", (), {"returncode": 1, "stderr": b"bad"})()
        self.app.cutter.which = lambda name: "/usr/bin/ffmpeg"
        self.assertEqual(self.ask("/api/media/cut", {"url": url, "start": 1, "end": 2})[0], 400)
        self.assertEqual((self.app.assets.root() / "Videos" / "a.mp4").read_bytes(), b"not really a video")
        for build in cutting.BUILDS.values():
            self.assertEqual(len(build[2]), 64)

    def test_a_video_is_read_a_piece_at_a_time(self):
        url = self.app.assets.add("big.mp4", bytes(server.PIECE + 100), "videos")
        status, data = self.ask(url, headers={"Range": "bytes=0-"})
        self.assertEqual((status, len(data)), (206, server.PIECE))
        status, data = self.ask(url, headers={"Range": f"bytes={server.PIECE}-"})
        self.assertEqual((status, len(data)), (206, 100))
        self.assertEqual(len(self.ask(url)[1]), server.PIECE + 100)

    def test_a_backup_too_full_for_everything_says_so_and_still_restores(self):
        for n in range(3):
            self.app.assets.add(f"{n}.mp4", bytes([n]) * 1000, "videos")
        self.app.data.settings.set("something", 1)
        before = backup.ASSETS
        self.addCleanup(setattr, backup, "ASSETS", before)
        backup.ASSETS = Path(self.app.data.folder, "settings.json").stat().st_size + 1500
        left = []
        made = backup.make(self.app.data.folder, left=left)
        self.assertEqual(len(left), 2)
        self.assertGreater(backup.stage(self.folder(), made), 0)
        self.assertLess(backup.ASSETS, backup.LARGEST)


if __name__ == "__main__":
    unittest.main()
