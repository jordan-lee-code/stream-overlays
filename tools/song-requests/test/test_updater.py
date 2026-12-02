"""Tests for the updater and the launcher. No network: the release list and the downloads are small fakes."""
import hashlib
import io
import json
import shutil
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import launcher  # noqa: E402
import updater  # noqa: E402

REQUIRED = ("song_requests.py", "control_panel.py", "launcher.py", "updater.py")


def archive(version, extra=None, drop=(), versioned=True, source="# the new version\n"):
    files = {name: source for name in REQUIRED}
    files.update({"VERSION": version + "\n", "README.md": "new readme\n", "theme.json": "{\"name\": \"shipped\"}\n"})
    files.update(extra or {})
    if not versioned:
        files["VERSION"] = "9.9.9\n"
    for name in drop:
        files.pop(name, None)
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for name, body in files.items():
            z.writestr(name, body)
    return out.getvalue()


class Release:
    """A pretend GitHub: the release list, and the files at each address."""

    def __init__(self, version="1.1.0", zipped=None, digest=None, site=False, etags=False, **flags):
        self.version, self.site, self.etags, self.calls = version, site, etags, []
        self.zipped = zipped if zipped is not None else archive(version)
        self.digest = digest if digest is not None else hashlib.sha256(self.zipped).hexdigest()
        tag = updater.TAG_PREFIX + version
        base = f"{updater.DOWNLOADS}{tag}/song-requests-{version}.zip"
        self.urls = {base: self.zipped, base + ".sha256": f"{self.digest}  song-requests-{version}.zip\n".encode()}
        self.listing = [{"tag_name": tag, "draft": False, "prerelease": False, **flags,
                         "assets": [{"name": url.rsplit("/", 1)[1], "browser_download_url": url} for url in self.urls]}]

    def answer(self, url, headers, body):
        data = updater.Body(body)
        if self.etags:
            data.etag = '"v-' + hashlib.sha256(body).hexdigest()[:8] + '"'
            if (headers or {}).get("If-None-Match") == data.etag:
                raise updater.NotModified()
        return data

    def get(self, url, limit=0, headers=None):
        self.calls.append(url)
        if url == updater.SITE:
            if not self.site:
                raise OSError("not found: " + url)
            return self.answer(url, headers, json.dumps({"version": self.version}).encode())
        if url == updater.RELEASES:
            return self.answer(url, headers, json.dumps(self.listing).encode())
        if url not in self.urls:
            raise OSError("not found: " + url)
        return self.urls[url]


class UpdaterCase(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.install("1.0.0")

    def install(self, version, **others):
        for name in REQUIRED:
            (self.root / name).write_text(f"# the old version {version}\n")
        (self.root / "VERSION").write_text(version + "\n")
        (self.root / "README.md").write_text("old readme\n")
        for name, body in others.items():
            (self.root / name).write_text(body)

    def read(self, name):
        return (self.root / name).read_text()


class VersionTests(unittest.TestCase):
    def test_versions_are_read_and_compared(self):
        self.assertEqual(updater.parse("1.10.2"), (1, 10, 2))
        self.assertGreater(updater.parse("1.10.0"), updater.parse("1.9.9"))
        for bad in ("1.0", "v1.0.0", "1.0.0-beta", "1.0.0.1", "", None, "1.a.0"):
            self.assertIsNone(updater.parse(bad))

    def test_a_missing_or_broken_version_file_reads_as_zero(self):
        folder = Path(tempfile.mkdtemp())
        self.assertEqual(updater.read_version(folder), "0.0.0")
        (folder / "VERSION").write_text("nonsense")
        self.assertEqual(updater.read_version(folder), "0.0.0")

    def test_the_repository_has_a_valid_version(self):
        self.assertIsNotNone(updater.parse(updater.read_version(Path(__file__).resolve().parent.parent)))


class NameRuleTests(unittest.TestCase):
    def test_ordinary_new_files_are_allowed(self):
        for name in ("shortcuts.py", "notes.md", "icon2.png", "VERSION", "LICENSE", "Open-App.cmd", "start2.sh", "data.json", "help.txt", "my_module.py"):
            self.assertTrue(updater.allowed_name(name), name)

    def test_anything_that_could_reach_outside_the_folder_or_is_not_a_plain_file_is_refused(self):
        for name in ("../x.py", "sub/x.py", "sub\\x.py", "/etc/x.py", "C:\\x.py", "a:b.py", ".hidden.py", ".git", "x.py ", "x.py.", "", " ", "x" * 80 + ".py", "naïve.py", "a\x00b.py", "a\nb.py", None, 5):
            self.assertFalse(updater.allowed_name(name), repr(name))

    def test_kinds_of_file_that_could_run_something_unexpected_are_refused(self):
        for name in ("x.exe", "x.dll", "x.bat", "x.ps1", "x.vbs", "x.js", "x.lnk", "x.so", "x.app", "x.pyc", "x.zip", "x.html", "x"):
            self.assertFalse(updater.allowed_name(name), name)

    def test_the_persons_own_files_are_never_allowed_whatever_the_case(self):
        for name in ("config.json", "CONFIG.JSON", "Config.Json", "spotify-login.json", "twitch-login.json", "my-login.json", "MY-LOGIN.JSON",
                     "request-state.json", "Blacklist.json", "bot.log", "bot.log.1", "BOT.LOG"):
            self.assertFalse(updater.allowed_name(name), name)

    def test_working_files_and_windows_device_names_are_refused(self):
        for name in ("x.tmp", "x.py.updating", "con.txt", "NUL.py", "aux.md", "COM1.json", "lpt9.sh", "Con.py"):
            self.assertFalse(updater.allowed_name(name), name)

    def test_a_theme_is_allowed_but_never_replaces_the_persons_own(self):
        self.assertTrue(updater.allowed_name("theme.json"))
        self.assertIn("theme.json", updater.IF_MISSING)


class ChoosingTests(unittest.TestCase):
    def test_it_picks_the_highest_stable_release_above_the_current_one(self):
        listing = []
        for version in ("1.0.0", "1.2.0", "1.10.0", "1.3.0"):
            listing += Release(version).listing
        self.assertEqual(updater.newest(listing, "1.0.0")["version"], "1.10.0")
        self.assertIsNone(updater.newest(listing, "1.10.0"))

    def test_it_never_goes_backwards(self):
        self.assertIsNone(updater.newest(Release("1.0.0").listing, "1.2.0"))

    def test_drafts_prereleases_other_tags_and_skipped_versions_are_ignored(self):
        self.assertIsNone(updater.newest(Release("1.1.0", draft=True).listing, "1.0.0"))
        self.assertIsNone(updater.newest(Release("1.1.0", prerelease=True).listing, "1.0.0"))
        self.assertIsNone(updater.newest(Release("1.1.0").listing, "1.0.0", skipped=["1.1.0"]))
        other = Release("1.1.0").listing
        other[0]["tag_name"] = "overlays-v9.0.0"
        self.assertIsNone(updater.newest(other, "1.0.0"))
        other[0]["tag_name"] = updater.TAG_PREFIX + "1.1.0-beta"
        self.assertIsNone(updater.newest(other, "1.0.0"))

    def test_a_download_address_outside_the_release_is_refused(self):
        listing = Release("1.1.0").listing
        listing[0]["assets"][0]["browser_download_url"] = "https://evil.example/song-requests-1.1.0.zip"
        self.assertIsNone(updater.newest(listing, "1.0.0"))
        listing = Release("1.1.0").listing
        listing[0]["assets"][1]["browser_download_url"] = listing[0]["assets"][1]["browser_download_url"].replace("jordan-lee-code", "someone-else")
        self.assertIsNone(updater.newest(listing, "1.0.0"))

    def test_a_release_missing_its_checksum_is_not_offered(self):
        listing = Release("1.1.0").listing
        listing[0]["assets"] = listing[0]["assets"][:1]
        self.assertIsNone(updater.newest(listing, "1.0.0"))

    def test_nonsense_from_the_server_is_survived(self):
        for junk in (None, {}, "x", [None, 4, {"tag_name": 5}, {"tag_name": updater.TAG_PREFIX + "1.1.0", "assets": "no"}]):
            self.assertIsNone(updater.newest(junk, "1.0.0"))


class DownloadTests(UpdaterCase):
    def test_a_newer_release_is_downloaded_and_left_ready_not_installed(self):
        release = Release("1.1.0")
        result = updater.check(self.root, get=release.get)
        self.assertEqual((result["state"], result["latest"]), ("ready", "1.1.0"))
        self.assertEqual(updater.read_version(self.root), "1.0.0")           # nothing was changed yet
        self.assertIn("old version", self.read("song_requests.py"))
        self.assertTrue((self.root / "updates" / "pending" / "VERSION").is_file())

    def test_nothing_new_says_so(self):
        self.assertEqual(updater.check(self.root, get=Release("1.0.0").get)["state"], "current")

    def test_the_second_check_does_not_download_again(self):
        release = Release("1.1.0")
        updater.check(self.root, get=release.get)
        calls = []
        result = updater.check(self.root, get=lambda url, limit=0, headers=None: calls.append(url) or release.get(url))
        self.assertEqual(result["state"], "ready")
        self.assertEqual(calls, [])

    def test_a_download_that_does_not_match_its_checksum_is_refused(self):
        release = Release("1.1.0", digest="0" * 64)
        result = updater.check(self.root, get=release.get)
        self.assertEqual(result["state"], "error")
        self.assertFalse((self.root / "updates" / "pending").exists())

    def test_a_checksum_that_is_not_a_digest_is_refused(self):
        release = Release("1.1.0", digest="not-a-digest")
        self.assertEqual(updater.check(self.root, get=release.get)["state"], "error")

    def test_a_file_that_is_not_allowed_is_refused(self):
        for name in ("../escape.py", "/etc/passwd", "sub/song_requests.py", "config.json", "spotify-login.json", "evil.exe"):
            release = Release("1.1.0", zipped=archive("1.1.0", {name: "x"}))
            result = updater.check(self.root, get=release.get)
            self.assertEqual(result["state"], "error", name)
            self.assertFalse((self.root / "updates" / "pending").exists(), name)

    def test_an_update_missing_the_core_files_is_refused(self):
        release = Release("1.1.0", zipped=archive("1.1.0", drop=("launcher.py",)))
        self.assertEqual(updater.check(self.root, get=release.get)["state"], "error")

    def test_an_update_whose_version_does_not_match_its_release_is_refused(self):
        release = Release("1.1.0", zipped=archive("1.1.0", versioned=False))
        self.assertEqual(updater.check(self.root, get=release.get)["state"], "error")

    def test_an_update_with_broken_python_is_refused_without_running_it(self):
        release = Release("1.1.0", zipped=archive("1.1.0", source="def broken(:\n"))
        self.assertEqual(updater.check(self.root, get=release.get)["state"], "error")

    def test_a_download_that_is_not_a_zip_is_refused(self):
        release = Release("1.1.0", zipped=b"not a zip")
        self.assertEqual(updater.check(self.root, get=release.get)["state"], "error")

    def test_a_network_failure_is_reported_and_changes_nothing(self):
        def down(url, limit=0, headers=None):
            raise OSError("no connection")
        result = updater.check(self.root, get=down)
        self.assertEqual(result["state"], "error")
        self.assertEqual(updater.read_version(self.root), "1.0.0")

    def test_only_https_is_fetched(self):
        with self.assertRaises(ValueError):
            updater.fetch("http://github.com/x")

    def test_a_new_version_can_be_found_without_downloading_it(self):
        release = Release("1.1.0")
        calls = []
        result = updater.check(self.root, get=lambda url, limit=0, headers=None: calls.append(url) or release.get(url), download_now=False)
        self.assertEqual((result["state"], result["latest"]), ("available", "1.1.0"))
        self.assertEqual(calls, [updater.SITE, updater.RELEASES])        # only the lists were fetched, not the zip
        self.assertFalse((self.root / "updates" / "pending").exists())
        self.assertEqual(updater.check(self.root, get=release.get)["state"], "ready")   # and it can be downloaded afterwards

    def test_a_copy_of_the_repository_never_updates(self):
        tools = self.root / "tools" / "song-requests"
        tools.mkdir(parents=True)
        (self.root / ".git").mkdir()
        self.assertTrue(updater.is_checkout(tools))
        self.assertEqual(updater.check(tools, get=Release("1.1.0").get)["state"], "checkout")
        self.assertFalse(updater.is_checkout(Path(tempfile.mkdtemp())))

    def test_the_website_is_asked_first_and_githubs_list_only_when_it_cannot_say(self):
        release = Release("1.1.0", site=True)
        result = updater.check(self.root, get=release.get)
        self.assertEqual((result["state"], result["latest"]), ("ready", "1.1.0"))
        self.assertNotIn(updater.RELEASES, release.calls)               # GitHub's limited list was never used
        shutil.rmtree(self.root / "updates")
        fallback = Release("1.2.0")                                       # the website fails, so GitHub's list is used
        self.assertEqual(updater.check(self.root, get=fallback.get)["latest"], "1.2.0")
        self.assertEqual(fallback.calls[:2], [updater.SITE, updater.RELEASES])

    def test_a_website_that_says_nothing_new_costs_no_github_request(self):
        release = Release("1.0.0", site=True)
        self.assertEqual(updater.check(self.root, get=release.get)["state"], "current")
        self.assertEqual(release.calls, [updater.SITE])

    def test_a_website_file_that_is_nonsense_falls_back_to_github(self):
        release = Release("1.1.0")
        release.get_original = release.get
        def get(url, limit=0, headers=None):
            if url == updater.SITE:
                return b"<html>not json</html>"
            return release.get_original(url, limit, headers)
        self.assertEqual(updater.check(self.root, get=get)["latest"], "1.1.0")

    def test_a_version_the_website_names_before_its_files_are_published_is_not_an_error(self):
        release = Release("1.1.0", site=True)
        def get(url, limit=0, headers=None):
            if url.startswith(updater.DOWNLOADS):
                raise updater.HTTPError(url, 404, "Not Found", {}, None)
            return release.get(url, limit, headers)
        self.assertEqual(updater.check(self.root, get=get)["state"], "current")

    def test_the_website_cannot_point_the_app_anywhere_else(self):
        site = lambda version: json.dumps({"version": version}).encode()
        for bad in ("1.1.0/../../x", "1.1", "../1.1.0", "1.1.0-beta", 5, None, ["1.1.0"]):
            self.assertIsNone(updater.from_site(site(bad), "1.0.0")) if not isinstance(bad, str) or updater.parse(bad) is None else None
        found = updater.from_site(site("1.1.0"), "1.0.0")
        self.assertTrue(found["zip"].startswith(updater.DOWNLOADS + "song-requests-v1.1.0/"))
        self.assertIsNone(updater.from_site(site("1.0.0"), "1.0.0"))
        self.assertIsNone(updater.from_site(site("1.1.0"), "1.0.0", skipped=["1.1.0"]))

    def test_the_result_of_each_check_is_remembered(self):
        updater.check(self.root, get=Release("1.0.0").get, now=123)
        self.assertEqual(json.loads((self.root / "updates" / "last-check.json").read_text())["at"], 123)


class ConditionalTests(UpdaterCase):
    def test_an_unchanged_list_is_answered_from_the_copy_kept_and_downloads_nothing(self):
        release = Release("1.1.0", etags=True)
        updater.check(self.root, get=release.get, download_now=False)       # the first time: the whole list, with its ETag
        self.assertTrue((self.root / "updates" / "listing-cache.json").is_file())
        sent = []
        def get(url, limit=0, headers=None):
            sent.append((url, dict(headers or {})))
            return release.get(url, limit, headers)
        result = updater.check(self.root, get=get, download_now=False)
        self.assertEqual(result["state"], "available")
        asked = [headers for url, headers in sent if url == updater.RELEASES]
        self.assertTrue(asked and asked[0].get("If-None-Match"))             # it sent back the ETag, so GitHub answers "unchanged"

    def test_a_changed_list_replaces_the_copy_kept(self):
        updater.check(self.root, get=Release("1.1.0", etags=True).get, download_now=False)
        result = updater.check(self.root, get=Release("1.2.0", etags=True).get, download_now=False)
        self.assertEqual(result["latest"], "1.2.0")

    def test_a_damaged_copy_kept_is_ignored(self):
        (self.root / "updates").mkdir()
        (self.root / "updates" / "listing-cache.json").write_text("{ nonsense")
        self.assertEqual(updater.check(self.root, get=Release("1.1.0", etags=True).get, download_now=False)["state"], "available")

    def test_rate_limiting_is_reported_with_how_long_to_wait(self):
        def limited(url, limit=0, headers=None):
            raise updater.RateLimited(5400)
        result = updater.check(self.root, get=limited)
        self.assertEqual((result["state"], result["retry_after"]), ("error", 5400))


class RedirectTests(unittest.TestCase):
    def test_a_redirect_to_plain_http_is_refused_and_one_to_https_is_followed(self):
        handler, request = updater.HttpsOnly(), updater.Request("https://example.org/a")
        with self.assertRaises(ValueError):
            handler.redirect_request(request, None, 301, "Moved", {}, "http://example.org/b")
        followed = handler.redirect_request(request, None, 301, "Moved", {}, "https://example.org/b")
        self.assertEqual(followed.full_url, "https://example.org/b")

    def test_the_website_address_is_https_and_names_no_code_host(self):
        self.assertTrue(updater.SITE.startswith("https://"))
        self.assertNotIn("github", updater.SITE)


class DelayTests(unittest.TestCase):
    def test_the_normal_wait_is_about_an_hour_and_spread_out(self):
        low, high = updater.next_delay({"state": "current"}, 0, rand=lambda: 0), updater.next_delay({"state": "current"}, 0, rand=lambda: 1)
        self.assertAlmostEqual(low, 3600 * 0.85)
        self.assertAlmostEqual(high, 3600 * 1.15)

    def test_the_first_check_is_soon_and_spread_out(self):
        self.assertTrue(4 <= updater.first_delay(rand=lambda: 0) < updater.first_delay(rand=lambda: 1) <= 24)

    def test_errors_back_off_and_stop_at_six_hours(self):
        waits = [updater.next_delay({"state": "error"}, n, rand=lambda: 0.5) for n in (1, 2, 3, 4, 10)]
        self.assertEqual(waits, sorted(waits))
        self.assertEqual(waits[0], 7200)
        self.assertLessEqual(max(waits), 6 * 3600 * 1.0001)

    def test_it_never_asks_sooner_than_github_said_but_never_waits_more_than_six_hours(self):
        self.assertGreaterEqual(updater.next_delay({"state": "error", "retry_after": 20000}, 1, rand=lambda: 0.5), 20000)
        self.assertLessEqual(updater.next_delay({"state": "error", "retry_after": 10 ** 7}, 1, rand=lambda: 1), 6 * 3600 * 1.15)

    def test_the_wait_returns_to_normal_after_a_success(self):
        self.assertAlmostEqual(updater.next_delay({"state": "current"}, 5, rand=lambda: 0.5), 3600)


class InstallTests(UpdaterCase):
    def ready(self, version="1.1.0"):
        updater.check(self.root, get=Release(version).get)

    def test_a_release_with_a_new_file_is_accepted_installed_and_undone_completely(self):
        release = Release("1.1.0", zipped=archive("1.1.0", {"shortcuts.py": "# new module\n", "notes.md": "notes\n"}))
        self.assertEqual(updater.check(self.root, get=release.get)["state"], "ready")
        updater.settle(self.root)
        self.assertEqual(self.read("shortcuts.py"), "# new module\n")
        self.assertEqual(self.read("README.md"), "new readme\n")
        updater.rollback(self.root)
        self.assertFalse((self.root / "shortcuts.py").exists() or (self.root / "notes.md").exists(), "a file the update added was left behind")
        self.assertEqual(self.read("README.md"), "old readme\n")
        self.assertEqual(updater.read_version(self.root), "1.0.0")
        self.assertFalse((self.root / "previous.json").exists() or (self.root / "manifest.json").exists())

    def test_a_file_that_was_already_there_comes_back_as_it_was(self):
        (self.root / "extra.py").write_text("# the old extra\n")
        release = Release("1.1.0", zipped=archive("1.1.0", {"extra.py": "# the new extra\n"}))
        updater.check(self.root, get=release.get)
        updater.settle(self.root)
        self.assertEqual(self.read("extra.py"), "# the new extra\n")
        updater.rollback(self.root)
        self.assertEqual(self.read("extra.py"), "# the old extra\n")

    def test_a_release_that_ships_a_file_called_manifest_cannot_confuse_the_rollback(self):
        release = Release("1.1.0", zipped=archive("1.1.0", {"manifest.json": "{}"}))
        updater.check(self.root, get=release.get)
        updater.settle(self.root)
        updater.rollback(self.root)
        self.assertFalse((self.root / "manifest.json").exists())

    def test_a_copy_kept_by_an_older_updater_without_a_manifest_is_still_restored(self):
        self.ready()
        updater.settle(self.root)
        (self.root / "updates" / "previous.json").unlink()                  # as if an older version of the updater had made it
        updater.rollback(self.root)
        self.assertEqual(updater.read_version(self.root), "1.0.0")
        self.assertIn("old version", self.read("song_requests.py"))

    def test_an_update_is_put_in_place_and_the_old_files_are_kept(self):
        self.ready()
        self.assertEqual(updater.settle(self.root), "1.1.0")
        self.assertEqual(updater.read_version(self.root), "1.1.0")
        self.assertIn("the new version", self.read("song_requests.py"))
        self.assertTrue(updater.has_previous(self.root))
        self.assertTrue(updater.on_probation(self.root))
        self.assertFalse((self.root / "updates" / "pending").exists())

    def test_the_persons_own_files_are_never_touched(self):
        for name in ("config.json", "spotify-login.json", "twitch-login.json", "blacklist.json", "request-state.json", "bot.log"):
            (self.root / name).write_text("mine: " + name)
        (self.root / "theme.json").write_text("{\"name\": \"my own look\"}")
        (self.root / "fonts").mkdir()
        (self.root / "fonts" / "mine.ttf").write_text("font")
        self.ready()
        updater.settle(self.root)
        for name in ("config.json", "spotify-login.json", "twitch-login.json", "blacklist.json", "request-state.json", "bot.log"):
            self.assertEqual(self.read(name), "mine: " + name)
        self.assertEqual(self.read("theme.json"), "{\"name\": \"my own look\"}")
        self.assertEqual(self.read("fonts/mine.ttf"), "font")

    def test_a_missing_theme_is_added_from_the_update(self):
        self.ready()
        updater.settle(self.root)
        self.assertIn("shipped", self.read("theme.json"))

    def test_settling_with_nothing_downloaded_does_nothing(self):
        self.assertIsNone(updater.settle(self.root))
        self.assertFalse(updater.has_previous(self.root))

    def test_an_older_or_same_version_left_over_is_not_installed(self):
        self.ready()
        self.install("2.0.0")
        self.assertIsNone(updater.settle(self.root))
        self.assertEqual(updater.read_version(self.root), "2.0.0")
        self.assertFalse((self.root / "updates" / "pending").exists())

    def test_a_tampered_download_in_the_staging_folder_is_not_installed(self):
        self.ready()
        (self.root / "updates" / "pending" / "config.json").write_text("{}")
        self.assertIsNone(updater.settle(self.root))
        self.assertEqual(updater.read_version(self.root), "1.0.0")
        self.assertFalse((self.root / "config.json").exists())

    def test_a_copy_of_the_repository_is_never_changed(self):
        tools = self.root / "tools" / "song-requests"
        tools.mkdir(parents=True)
        (self.root / ".git").mkdir()
        (tools / "VERSION").write_text("1.0.0\n")
        self.assertIsNone(updater.settle(tools))

    def test_going_back_restores_the_old_files_and_stops_offering_that_version(self):
        self.ready()
        updater.settle(self.root)
        self.assertEqual(updater.rollback(self.root), "1.0.0")
        self.assertEqual(updater.read_version(self.root), "1.0.0")
        self.assertIn("old version", self.read("song_requests.py"))
        self.assertFalse(updater.has_previous(self.root))
        self.assertFalse(updater.on_probation(self.root))
        self.assertEqual(updater.check(self.root, get=Release("1.1.0").get)["state"], "current")
        self.assertEqual(updater.check(self.root, get=Release("1.2.0").get)["state"], "ready")   # a newer one is still offered

    def test_going_back_with_nothing_kept_does_nothing(self):
        self.assertIsNone(updater.rollback(self.root))

    def test_start_sh_stays_runnable(self):
        if sys.platform == "win32":
            self.skipTest("file modes are a Linux and macOS matter")
        self.install("1.0.0")
        release = Release("1.1.0", zipped=archive("1.1.0", {"start.sh": "#!/bin/sh\n"}))
        updater.check(self.root, get=release.get)
        updater.settle(self.root)
        self.assertTrue((self.root / "start.sh").stat().st_mode & 0o100)


class LauncherTests(UpdaterCase):
    def prepare(self):
        updater.check(self.root, get=Release("1.1.0").get)

    def test_an_update_is_installed_before_the_app_starts(self):
        self.prepare()
        seen = []
        launcher.main(run=lambda resume=False: (seen.append(updater.read_version(self.root)), (0, 60))[1], root=self.root)
        self.assertEqual(seen, ["1.1.0"])

    def test_a_new_version_that_runs_well_is_kept(self):
        self.prepare()
        self.assertEqual(launcher.main(run=lambda resume=False: (0, 120), root=self.root), 0)
        self.assertEqual(updater.read_version(self.root), "1.1.0")
        self.assertFalse(updater.on_probation(self.root))

    def test_a_new_version_that_crashes_at_once_is_undone_and_the_old_one_runs(self):
        self.prepare()
        versions = []

        def run(resume=False):
            versions.append(updater.read_version(self.root))
            return (1, 2) if updater.read_version(self.root) == "1.1.0" else (0, 90)

        self.assertEqual(launcher.main(run=run, root=self.root), 0)
        self.assertEqual(versions, ["1.1.0", "1.0.0"])
        self.assertEqual(updater.read_version(self.root), "1.0.0")

    def test_a_version_that_crashes_after_running_a_while_is_not_undone(self):
        self.prepare()
        self.assertEqual(launcher.main(run=lambda resume=False: (1, 600), root=self.root), 1)
        self.assertEqual(updater.read_version(self.root), "1.1.0")

    def test_the_app_can_ask_to_be_opened_again_and_an_update_goes_in_first(self):
        runs = []

        def run(resume=False):
            runs.append((updater.read_version(self.root), resume))
            if len(runs) == 1:
                updater.check(self.root, get=Release("1.1.0").get)        # an update is downloaded while the app is open
                return launcher.RESTART, 300
            return 0, 300

        self.assertEqual(launcher.main(run=run, root=self.root), 0)
        self.assertEqual(runs, [("1.0.0", False), ("1.1.0", False)])

    def test_a_running_bot_is_resumed_after_the_restart(self):
        runs = []

        def run(resume=False):
            runs.append(resume)
            return (launcher.RESTART_AND_RESUME, 300) if len(runs) == 1 else (0, 300)

        launcher.main(run=run, root=self.root)
        self.assertEqual(runs, [False, True])

    def test_an_app_that_keeps_asking_to_restart_is_not_run_forever(self):
        runs = []
        launcher.main(run=lambda resume=False: runs.append(1) or (launcher.RESTART, 5), root=self.root)
        self.assertLessEqual(len(runs), 5)

    def test_an_ordinary_start_runs_once(self):
        runs = []
        launcher.main(run=lambda resume=False: runs.append(1) or (3, 1), root=self.root)
        self.assertEqual(len(runs), 1)

    def test_the_launcher_really_opens_the_control_panel(self):
        self.assertTrue(launcher.HERE.joinpath("control_panel.py").is_file())


class ReleaseBuildTests(unittest.TestCase):
    def test_the_release_zip_holds_only_allowed_files_and_builds_the_same_every_time(self):
        sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "release"))
        import build
        first, second = Path(tempfile.mkdtemp()), Path(tempfile.mkdtemp())
        version, target, digest = build.build(first)
        build.build(second)
        self.assertEqual(target.read_bytes(), (second / target.name).read_bytes())
        self.assertEqual(hashlib.sha256(target.read_bytes()).hexdigest(), digest)
        self.assertEqual((first / (target.name + ".sha256")).read_text().split()[0], digest)
        files = updater.unpack(target.read_bytes(), version)          # the app's own checks accept what the build makes
        self.assertTrue(all(updater.allowed_name(name) for name in files))
        self.assertIn("LICENSE", files)


if __name__ == "__main__":
    unittest.main()
