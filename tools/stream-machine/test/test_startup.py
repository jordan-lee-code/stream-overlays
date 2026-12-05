"""Starting by itself, and the tunnel."""
import io

import helpers
import startup
import tunnel
from test_app import AppCase


class Starting(helpers.Case):
    def test_linux_and_mac_get_a_file_that_starts_it_quietly_and_it_can_be_taken_away(self):
        home = self.folder()
        for platform, mark in (("linux", "Exec="), ("darwin", "RunAtLoad")):
            env = {"HOME": str(home / platform)}
            startup.turn(True, "/apps/Stream Machine", platform, env)
            text = startup.where(platform, env).read_text()
            self.assertIn(mark, text)
            self.assertIn("--background", text)
            self.assertTrue(startup.on(platform, env))
            startup.turn(False, "/apps", platform, env)
            self.assertFalse(startup.on(platform, env))

    def test_windows_is_asked_with_nothing_pasted_into_the_script(self):
        asked = []

        def runner(command, env=None, **_):
            asked.append((command, env))
            return type("Done", (), {"returncode": 0, "stderr": ""})()
        startup.turn(True, "C:/Apps/it's here", "win32", {"APPDATA": str(self.folder())}, runner)
        command, env = asked[0]
        self.assertNotIn("it's here", command[-1])
        self.assertIn("it's here", env["SM_LAUNCHER"])

    def test_the_obs_script_cannot_be_broken_out_of_by_a_folder_name(self):
        script = startup.obs_script("/a]=]b/c'd", python="/usr/bin/python3", windows=False)
        self.assertIn("os.execute([==[", script)
        self.assertIn("--background", script)
        self.assertTrue(startup.obs_script("C:/x", windows=True).count('start "" ') == 1)


class Process:
    def __init__(self, lines):
        self.stderr, self.ended = io.BytesIO(lines), False

    def poll(self):
        return 0 if self.ended else None

    def terminate(self):
        self.ended = True


class Tunnels(helpers.Case):
    def test_the_address_is_read_from_what_cloudflared_says(self):
        found, ran = [], []

        def run(command, **_):
            ran.append(command)
            return Process(b"INF starting\nINF |  https://quiet-river-12.trycloudflare.com  |\n")
        made = tunnel.Tunnel(self.folder(), found.append, find=lambda f: "/bin/cloudflared", run=run)
        made.start(8922)
        for _ in range(100):
            if found:
                break
            __import__("time").sleep(0.02)
        self.assertEqual(found, ["https://quiet-river-12.trycloudflare.com"])
        self.assertEqual(ran[0][-1], "http://127.0.0.1:8922")
        process = made.process
        made.stop()
        self.assertTrue(process.ended)
        self.assertEqual(made.status()["address"], "")

    def test_without_cloudflared_it_says_how_to_get_it(self):
        made = tunnel.Tunnel(self.folder(), find=lambda f: None)
        with self.assertRaisesRegex(ValueError, "not installed"):
            made.start(1)


class InTheApp(AppCase):
    def test_a_moderators_tunnel_needs_the_page_on_and_never_points_at_the_dashboard(self):
        ran = []
        self.app.tunnels["mod"].find = lambda f: "/bin/cloudflared"
        self.app.tunnels["mod"].run = lambda command, **_: ran.append(command) or Process(b"")
        self.assertEqual(self.ask("/api/tunnel/mod", {"on": True})[0], 400)
        self.app.remote_port = 0
        self.ask("/api/mod", {"on": True})
        self.addCleanup(self.app.remote_close)
        self.assertEqual(self.ask("/api/tunnel/mod", {"on": True})[0], 200)
        self.assertEqual(ran[0][-1], f"http://127.0.0.1:{self.app.remote.server_address[1]}")
        self.assertNotIn(str(self.app.port), ran[0][-1])
        self.app.tunnel_found("https://a-b.trycloudflare.com")
        self.assertTrue(self.ask("/api/state")[1]["mod"]["link"].startswith("https://a-b.trycloudflare.com/#"))
        self.ask("/api/mod", {"on": False})
        self.assertEqual(self.app.data.settings.get("mod")["address"], "")
