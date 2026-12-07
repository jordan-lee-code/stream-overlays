"""The files folder: what it holds, where things go, and that nothing outside it can be reached."""
import io
import os
import zipfile
from pathlib import Path

import assets
import backup
import modaccess
import stream_machine
from test_app import AppCase

SEND = {"Content-Type": "application/octet-stream"}


class Links(AppCase):
    def test_media_is_a_file_here_never_a_link(self):
        ident = self.ask("/api/overlays", {"overlay": "alert-box"})[1]["id"]
        fields = self.app.library.fields("alert-box")
        sound = next(k for k, f in fields.items() if f.get("type") == "sound-input")
        here = self.app.assets.add("ding.mp3", b"x", "sounds")
        for link in ("https://example.com/a.mp3", "http://example.com/a.mp3", "//example.com/a.mp3"):
            status, said = self.ask(f"/api/overlays/{ident}", {"settings": {sound: link}})
            self.assertEqual(status, 400, link)
            self.assertIn("not a web address", str(said))
        self.assertEqual(self.ask(f"/api/overlays/{ident}", {"settings": {sound: here}})[0], 200)
        found = self.ask(f"/api/overlays/{ident}/import", {"text": '{"%s": "https://cdn.example.com/s.mp3", "themePreset": "midnight"}' % sound})[1]
        self.assertEqual((found["settings"], found["skipped"]), ({"themePreset": "midnight"}, 1))
        status, said = self.ask("/api/sounds/command", {"name": "!boo", "sound": "https://example.com/boo.mp3", "volume": 50, "cooldown": 0})
        self.assertEqual(status, 400, said)


class Folder(AppCase):
    def send(self, name, body=b"data", purpose=""):
        return self.ask(f"/api/media?name={name}&for={purpose}", body, headers=SEND)

    def test_bit_alerts_have_a_folder_of_their_own_listed_first(self):
        kept = self.app.assets
        kept.prepare()
        note = kept.root() / assets.NOTE
        kept.add("hello.mp3", b"x", "sounds")
        url = kept.add("clip.mp4", b"y", "bitalerts:101")
        self.assertEqual(url, "/assets/Bit%20alerts/101/clip.mp4")
        self.assertIn("Bit alerts", note.read_text(encoding="utf-8"))
        self.assertEqual(kept.listing("any", "bitalerts:101")[0]["folder"], "Bit alerts/101")
        opened = []
        usual, stream_machine.subprocess.Popen = stream_machine.subprocess.Popen, lambda line, **_: opened.append(line[-1])
        self.addCleanup(setattr, stream_machine.subprocess, "Popen", usual)
        if hasattr(os, "startfile"):                       # Windows opens folders another way
            native, os.startfile = os.startfile, opened.append
            self.addCleanup(setattr, os, "startfile", native)
        self.assertEqual(self.ask("/api/assets/open", {"for": "bitalerts"})[0], 200)
        self.assertEqual(self.ask("/api/assets/open", {"for": "../.."})[0], 200)
        self.assertEqual(opened, [str(kept.root() / "Bit alerts"), str(kept.root())], "nothing sent is ever part of the path")
        counter = self.ask("/api/overlays", {"overlay": "alert-box"})[1]["id"]
        del opened[:]
        for purpose in ("sounds", "rewards", "walkons", "walkons:ann", f"overlay:{counter}", "overlay:nothing", "walkons:../../x"):
            self.assertEqual(self.ask("/api/assets/open", {"for": purpose})[0], 200, purpose)
        root = kept.root()
        self.assertEqual(opened, [str(root / "Sounds"), str(root / "Rewards"), str(root / "Walk-ons"), str(root / "Walk-ons" / "ann"),
                                  str(root / "Overlays" / "Alert Box"), str(root), str(root / "Walk-ons")])
        note.write_text("my own notes", encoding="utf-8")
        kept.prepare()
        self.assertEqual(note.read_text(encoding="utf-8"), "my own notes")

    def test_it_comes_ready_organised(self):
        root = self.app.assets.root()
        for name in assets.TOP + (assets.NOTE,):
            self.assertTrue((root / name).exists(), name)

    def test_files_go_where_they_belong_and_keep_their_names(self):
        overlay = self.add("socials-bar")
        for name, purpose, url in (("Air%20Horn.mp3", "sounds", "/assets/Sounds/Air%20Horn.mp3"), ("in.mp4", "walkons:@Bea", "/assets/Walk-ons/bea/in.mp4"),
                                   ("p.png", "rewards", "/assets/Rewards/p.png"), ("logo.png", f"overlay:{overlay}", "/assets/Overlays/Socials%20Bar/logo.png"),
                                   ("x.gif", "", "/assets/Pictures/x.gif"), ("x.mp4", "walkons:../..", "/assets/Walk-ons/x.mp4")):
            status, made = self.send(name, name.encode(), purpose)
            self.assertEqual((status, made.get("url")), (200, url), name)
            self.assertEqual(self.ask(url)[0], 200, url)
        self.assertEqual(self.send("Air%20Horn.mp3", b"Air%20Horn.mp3", "sounds")[1]["url"], "/assets/Sounds/Air%20Horn.mp3", "the same file is kept once")
        self.assertEqual(self.send("Air%20Horn.mp3", b"another", "sounds")[1]["url"], "/assets/Sounds/Air%20Horn%20%282%29.mp3")

    def test_what_is_dropped_in_by_hand_can_be_picked_and_used(self):
        (self.app.assets.root() / "Walk-ons" / "bea").mkdir(parents=True)
        (self.app.assets.root() / "Walk-ons" / "bea" / "my song.mp3").write_bytes(b"x")
        (self.app.assets.root() / "Sounds" / "a.mp3").write_bytes(b"x")
        found = self.ask("/api/assets?kind=sound&for=walkons:Bea")[1]["files"]
        self.assertEqual(found[0]["url"], "/assets/Walk-ons/bea/my%20song.mp3")
        self.assertEqual(self.ask("/api/walkons", {"on": True, "people": [{"login": "bea", "sound": found[0]["url"]}]})[0], 200)
        self.assertEqual(self.ask("/api/sounds/command", {"name": "!song", "sound": found[0]["url"]})[0], 200)
        self.ask("/api/walkons", {"on": True, "people": [{"login": "cal"}]})
        self.assertTrue((self.app.assets.root() / "Walk-ons" / "cal").is_dir(), "a folder is ready for each person")

    def test_nothing_outside_it_can_be_reached(self):
        secret = self.app.data.folder / "secret.mp3"
        secret.write_bytes(b"secret")
        os.symlink(secret, self.app.assets.root() / "Sounds" / "link.mp3")
        (self.app.assets.root() / "Sounds" / "notes.txt").write_text("no")
        for path in ("/assets/../secret.mp3", "/assets/%2e%2e/secret.mp3", "/assets/Sounds/%2e%2e%2f%2e%2e%2fsecret.mp3", "/assets/Sounds/link.mp3",
                     "/assets/Sounds/notes.txt", "/assets/" + assets.quote(str(secret), safe="")):
            self.assertEqual(self.ask(path)[0], 404, path)

    def test_another_folder_can_be_chosen_and_the_files_come_along(self):
        self.send("a.mp3", b"one", "sounds")
        new = Path(self.folder()) / "Mine"
        (new / "Sounds").mkdir(parents=True)
        (new / "Sounds" / "b.mp3").write_bytes(b"already")
        status, found = self.ask("/api/assets/folder", {"path": str(new)})
        self.assertEqual((status, found["folder"], found["copied"] >= 1, found["chosen"]), (200, str(new), True, True))
        self.assertEqual(self.ask("/assets/Sounds/a.mp3")[0], 200)
        self.assertEqual((new / "Sounds" / "b.mp3").read_bytes(), b"already")
        self.assertTrue((new / "Walk-ons").is_dir())
        self.assertTrue(self.ask("/api/state")[1]["assets"]["chosen"])
        for bad in ("relative/path", str(Path.home()), "/", str(new / "inside")):
            self.assertEqual(self.ask("/api/assets/folder", {"path": bad})[0], 400, bad)
        self.assertEqual(self.ask("/api/assets/folder", {"path": ""})[1]["chosen"], False)

    def test_a_chosen_folder_that_has_gone_is_not_made_again(self):
        gone = Path(self.folder()) / "drive"
        self.app.data.settings.set("assets", str(gone))
        self.assertEqual(self.send("a.mp3")[0], 400)
        self.assertFalse(gone.exists())

    def test_moderators_may_look_and_play_but_not_move_it(self):
        self.assertTrue(modaccess.allows(modaccess.GET, ["assets", "Walk-ons", "bea", "my song.mp3"]))
        self.assertTrue(modaccess.allows(modaccess.GET, ["api", "assets"]))
        for rules, parts in ((modaccess.GET, ["api", "folders"]), (modaccess.GET, ["api", "assets", "folder"]), (modaccess.POST, ["api", "assets", "folder"]), (modaccess.POST, ["api", "assets", "open"])):
            self.assertFalse(modaccess.allows(rules, parts), parts)

    def test_a_backup_carries_the_files_and_nothing_can_slip_in(self):
        self.send("a.mp3", b"one", "walkons:bea")
        self.app.data.settings.set("setup_done", True)
        packed = backup.make(self.app.data.folder)
        self.assertIn("assets/Walk-ons/bea/a.mp3", zipfile.ZipFile(io.BytesIO(packed)).namelist())
        other = Path(self.folder())
        backup.stage(other, packed)
        self.assertTrue(backup.take_up(other))
        self.assertEqual((other / "assets" / "Walk-ons" / "bea" / "a.mp3").read_bytes(), b"one")
        for name in ("assets/../x.mp3", "assets/a/../../x.mp3", "assets/x.py", "assets/.hidden/x.mp3"):
            self.assertFalse(backup.asset(name), name)
