"""Tests for the shortcuts the app can make. Linux is made for real, in a temporary home. The Windows and Mac pieces are checked
as far as a Linux computer allows: the files and scripts they write are built here and read back, but not run."""
import os
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import song_requests as sr  # noqa: E402

NAME = "Song Requests"


def read_exec_argument(line):
    """What a desktop environment makes of one quoted Exec argument, by the rules of the Desktop Entry Specification."""
    value = line.split("=", 1)[1]
    value = re.sub(r"\\(.)", lambda m: {"s": " ", "n": "\n", "t": "\t", "r": "\r", "\\": "\\"}.get(m.group(1), m.group(1)), value)   # the file's own escapes
    arguments, current, quoted, i = [], "", False, 0
    while i < len(value):
        c = value[i]
        if quoted and c == "\\" and i + 1 < len(value):
            current, i = current + value[i + 1], i + 1
        elif c == '"':
            quoted = not quoted
        elif c == " " and not quoted:
            arguments.append(current)
            current = ""
        else:
            current += c
        i += 1
    arguments.append(current)
    return [a.replace("%%", "%") for a in arguments]


class BuilderTests(unittest.TestCase):
    TRICKY = ["/home/jo's \"fun\" $HOME/100%/a\\b `x`/python3", "/plain/python3", "/with space/py thon"]

    def test_exec_lines_survive_awkward_characters(self):
        for python in self.TRICKY:
            for launcher in self.TRICKY:
                line = sr.desktop_entry(NAME, python, launcher, "/r", "/r/i.png").split("\n")[4]
                self.assertTrue(line.startswith("Exec="))
                self.assertEqual(read_exec_argument(line), [python, launcher], line)

    def test_a_desktop_entry_has_what_a_menu_needs_and_the_marker(self):
        text = sr.desktop_entry(NAME, "/usr/bin/python3", "/opt/app/launcher.py", "/opt/app", "/opt/app/icon.png")
        for need in ("[Desktop Entry]", "Type=Application", "Name=Song Requests", "Path=/opt/app", "Icon=/opt/app/icon.png", "Terminal=false", "Categories=AudioVideo;Audio;", "X-SongRequestsShortcut=1"):
            self.assertIn(need, text.split("\n"))

    def test_file_names_are_made_safe(self):
        self.assertEqual(sr.file_name("kateooo_ song requests"), "kateooo_ song requests")
        self.assertEqual(sr.file_name("a/b\\c:d*e?\"f<g>h|i"), "abcdefghi")
        self.assertEqual(sr.file_name("///"), "Song Requests")

    def test_the_mac_script_starts_the_launcher_whatever_the_path_holds(self):
        folder = Path(tempfile.mkdtemp())
        script = folder / "run"
        launcher = "/tmp/it's a \"folder\"/$HOME/launcher.py"
        script.write_text(sr.mac_script("/bin/echo", launcher, str(folder)))
        done = subprocess.run(["sh", str(script)], capture_output=True, text=True)
        self.assertEqual(done.stdout.strip(), launcher)

    def test_the_mac_plist_is_valid_and_marked(self):
        data = plistlib.loads(sr.mac_plist("A & B <app>").encode())
        self.assertEqual((data["CFBundleName"], data["CFBundleExecutable"], data[sr.MARKER]), ("A & B <app>", "run", True))

    def test_the_windows_script_holds_no_name_or_path_of_its_own(self):
        for kind in ("desktop", "menu"):
            script = sr.windows_script(kind)
            self.assertIn("$env:SR_NAME", script)
            self.assertIn("DesktopDirectory" if kind == "desktop" else "Programs", script)
            self.assertNotIn(str(Path.home()), script)
            self.assertNotIn("Song Requests", script)

    def test_windows_prefers_the_windowless_python(self):
        fake = Path(tempfile.mkdtemp())
        (fake / "python.exe").write_text("")
        (fake / "pythonw.exe").write_text("")
        python, launcher = sr.launch_command("/app", python=fake / "python.exe", windows=True)
        self.assertEqual(Path(python).name, "pythonw.exe")
        self.assertEqual(Path(launcher).name, "launcher.py")
        self.assertEqual(Path(sr.launch_command("/app", python=fake / "python.exe", windows=False)[0]).name, "python.exe")


@unittest.skipUnless(sys.platform == "linux", "this makes Linux shortcuts for real")
class LinuxTests(unittest.TestCase):
    def setUp(self):
        self.home = Path(tempfile.mkdtemp())
        self.root = Path(tempfile.mkdtemp())
        (self.root / "icon.png").write_bytes(b"png")
        self.saved = os.environ.get("XDG_DATA_HOME")
        os.environ.pop("XDG_DATA_HOME", None)
        (self.home / "Desktop").mkdir()

    def test_every_folder_it_uses_is_inside_the_home_it_was_given(self):
        menu, desktop = sr.linux_folders(self.home)
        self.assertTrue(str(menu).startswith(str(self.home)) and str(desktop).startswith(str(self.home)), (menu, desktop))

    def test_the_desktop_is_read_from_the_persons_user_dirs(self):
        (self.home / ".config").mkdir()
        (self.home / ".config" / "user-dirs.dirs").write_text('# comment\nXDG_DOWNLOAD_DIR="$HOME/Downloads"\nXDG_DESKTOP_DIR="$HOME/Skrivbord"\n')
        self.assertEqual(sr.linux_folders(self.home)[1], self.home / "Skrivbord")
        (self.home / ".config" / "user-dirs.dirs").write_text('XDG_DESKTOP_DIR="$HOME/"\n')
        self.assertEqual(sr.linux_folders(self.home)[1], self.home / "Desktop")     # a Desktop that is the home itself is not used

    def tearDown(self):
        if self.saved is not None:
            os.environ["XDG_DATA_HOME"] = self.saved

    def test_a_desktop_shortcut_and_a_menu_entry_are_made_and_valid(self):
        desktop = Path(sr.create_shortcut("desktop", NAME, self.root, self.home))
        menu = Path(sr.create_shortcut("menu", NAME, self.root, self.home))
        self.assertEqual(menu, self.home / ".local" / "share" / "applications" / "song-requests.desktop")
        self.assertTrue(desktop.is_file() and menu.is_file())
        self.assertTrue(desktop.stat().st_mode & 0o100, "the desktop file has to be runnable")
        for path in (desktop, menu):
            exec_line = next(line for line in path.read_text().split("\n") if line.startswith("Exec="))
            python, launcher = read_exec_argument(exec_line)
            self.assertEqual(Path(launcher), self.root / "launcher.py")
            if shutil.which("desktop-file-validate"):
                done = subprocess.run(["desktop-file-validate", str(path)], capture_output=True, text=True)
                self.assertEqual(done.returncode, 0, done.stdout + done.stderr)

    def test_making_it_again_replaces_it_and_does_not_pile_up(self):
        sr.create_shortcut("menu", NAME, self.root, self.home)
        sr.create_shortcut("menu", NAME, self.root, self.home)
        self.assertEqual(len(list((self.home / ".local" / "share" / "applications").iterdir())), 1)

    def test_it_follows_xdg_data_home(self):
        elsewhere = Path(tempfile.mkdtemp())
        os.environ["XDG_DATA_HOME"] = str(elsewhere)
        self.assertEqual(Path(sr.create_shortcut("menu", NAME, self.root, self.home)).parent, elsewhere / "applications")

    def test_a_missing_desktop_folder_is_made(self):
        shutil.rmtree(self.home / "Desktop")
        self.assertTrue(Path(sr.create_shortcut("desktop", NAME, self.root, self.home)).is_file())

    def test_removing_takes_away_only_what_was_made(self):
        sr.create_shortcut("desktop", NAME, self.root, self.home)
        sr.create_shortcut("menu", NAME, self.root, self.home)
        mine = self.home / "Desktop" / "song-requests.desktop"
        other = self.home / "Desktop" / "other.desktop"
        other.write_text("[Desktop Entry]\nName=Other\n")
        self.assertEqual(sr.remove_shortcuts(NAME, self.home), 2)
        self.assertFalse(mine.exists())
        self.assertTrue(other.exists())

    def test_a_file_of_someone_elses_with_the_same_name_is_not_removed(self):
        stranger = self.home / "Desktop" / "song-requests.desktop"
        stranger.write_text("[Desktop Entry]\nName=Mine, not the app's\n")
        self.assertEqual(sr.remove_shortcuts(NAME, self.home), 0)
        self.assertTrue(stranger.exists())


class MacTests(unittest.TestCase):
    """The Mac app is built on any computer, since it is only files, and read back."""

    def test_the_app_bundle_is_complete(self):
        home, root = Path(tempfile.mkdtemp()), Path(tempfile.mkdtemp())
        bundle = home / "Applications" / f"{NAME}.app"
        sr.make_mac_app(bundle, NAME, "/usr/bin/python3", str(root / "launcher.py"), root, root / "icon.png")
        self.assertTrue((bundle / "Contents" / "Info.plist").is_file())
        run = bundle / "Contents" / "MacOS" / "run"
        self.assertTrue(run.is_file() and run.stat().st_mode & 0o100)
        self.assertIn(str(root / "launcher.py"), run.read_text())
        self.assertIn(sr.MARKER, (bundle / "Contents" / "Info.plist").read_text())


if __name__ == "__main__":
    unittest.main()
