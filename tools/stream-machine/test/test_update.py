"""Updating the app: only a checked release of its own goes in, the person's files are never touched, and a bad one is undone."""
import hashlib
import io
import zipfile

import helpers
from pathlib import Path

import os

import launcher
import selfupdate as up


def made(version, extra=None, top=up.TOP):
    files = {name: "x = 1\n" for name in up.REQUIRED}
    files.update({"VERSION": version + "\n", "FILES.txt": "", "web/dashboard.js": version, **(extra or {})})
    files["FILES.txt"] = "\n".join(sorted(files)) + "\n"
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w") as archive:
        for name, body in files.items():
            archive.writestr(top + name, body)
    return packed.getvalue()


class Updating(helpers.Case):
    def setUp(self):
        self.root = self.folder()
        self.put({"VERSION": "0.1.0\n", "FILES.txt": "VERSION\nFILES.txt\noverlays/gone/widget/widget.js\n",
                  "overlays/gone/widget/widget.js": "old", "data/logins.json": "mine", "web/dashboard.js": "0.1.0"})

    def put(self, files):
        for name, body in files.items():
            (self.root / name).parent.mkdir(parents=True, exist_ok=True)
            (self.root / name).write_text(body)

    def read(self, name):
        return (self.root / name).read_text()

    def published(self, version="0.2.0", data=None, digest=None):
        data = data or made(version)
        release = up.assets(version)
        answers = {up.SITE: f'{{"version": "{version}"}}'.encode(), release["zip"]: data,
                   release["sha256"]: (digest or hashlib.sha256(data).hexdigest()).encode()}
        return lambda url, *a, **k: answers[url]

    def test_a_new_release_is_fetched_put_in_at_the_next_start_and_can_be_undone(self):
        self.assertEqual(up.check(self.root, self.published(), download_now=False)["state"], "available")
        self.assertEqual(up.check(self.root, self.published())["state"], "ready")
        self.assertEqual(self.read("VERSION"), "0.1.0\n", "nothing changes while it runs")
        self.assertEqual(up.settle(self.root), "0.2.0")
        self.assertEqual((self.read("web/dashboard.js"), self.read("data/logins.json")), ("0.2.0", "mine"))
        self.assertFalse((self.root / "overlays").exists(), "a file the new version dropped was left")
        self.assertEqual(up.rollback(self.root), "0.1.0")
        self.assertEqual((self.read("web/dashboard.js"), self.read("overlays/gone/widget/widget.js")), ("0.1.0", "old"))
        self.assertFalse((self.root / "stream_machine.py").exists())
        self.assertEqual(up.check(self.root, self.published())["state"], "current", "the undone version was offered again")

    def test_a_download_that_does_not_match_its_checksum_is_refused(self):
        found = up.check(self.root, self.published(digest="0" * 64))
        self.assertEqual(found["state"], "error")
        self.assertIsNone(up.settle(self.root))

    def test_what_an_update_may_never_write(self):
        for name in ("data/logins.json", "DATA/x.json", "updates/skip.json", "../x.py", "web/../../x.py", "a/b/c/d/e/f.py",
                     "x.exe", "web/.hidden.js", "con.txt", "/etc/x.txt", "x.py.updating", "a\\b.py"):
            self.assertFalse(up.allowed(name), name)
        for data in (made("0.2.0", {"data/logins.json": "theirs"}), made("0.2.0", top="elsewhere/"),
                     made("0.3.0"), made("0.2.0", {"bad.py": "def ("})):
            with self.assertRaises(ValueError):
                up.unpack(data, "0.2.0")

    def test_the_release_list_is_the_second_opinion(self):
        found = up.assets("0.4.0")
        listing = [{"tag_name": found["tag"], "assets": [{"browser_download_url": found["zip"]},
                                                          {"browser_download_url": found["sha256"]}]},
                   {"tag_name": "song-requests-v9.9.9", "assets": []},
                   {"tag_name": "stream-machine-v9.0.0", "assets": [{"browser_download_url": "https://elsewhere/x.zip"}]}]
        self.assertEqual(up.newest(listing, "0.1.0")["version"], "0.4.0")

    def test_a_copy_of_the_project_never_updates_itself(self):
        (self.root / ".git").mkdir()
        self.assertEqual(up.check(self.root, self.published())["state"], "checkout")

    def test_a_new_version_that_cannot_start_is_put_back_by_the_launcher(self):
        up.check(self.root, self.published())
        ran = []

        def run(arguments):
            ran.append((self.read("VERSION").strip(), list(arguments)))
            return (1, 0.5) if len(ran) == 1 else (0, 60)
        self.assertEqual(launcher.main([], run=run, root=self.root), 0)
        self.assertEqual([version for version, _ in ran], ["0.2.0", "0.1.0"])

    def test_asking_to_restart_puts_the_update_in_and_opens_as_before(self):
        ran = []

        def run(arguments):
            ran.append((self.read("VERSION").strip(), list(arguments)))
            if len(ran) == 1:
                up.check(self.root, self.published())
                return launcher.RESTART, 90
            return 0, 90
        launcher.main([], run=run, root=self.root)
        self.assertEqual(ran, [("0.1.0", []), ("0.2.0", [])])
