"""The app as the dashboard and OBS see it: a real server on a spare port, with the overlays from this project."""
import http.client
import json
import threading
import urllib.parse

import helpers
import library
import stream_machine
import ws


def refuse_obs(*arguments, **more):
    raise ConnectionRefusedError("tests do not talk to a real OBS")


class AppCase(helpers.Case):
    def setUp(self):
        self.app = stream_machine.App(self.folder(), library.find_folder(), 0, 0)
        # Nothing here may reach a real OBS on the computer running the tests, which may be busy, or may be somebody's live stream.
        self.app.obs.connect = refuse_obs
        for server in (self.app.web, self.app.public):
            threading.Thread(target=server.serve_forever, args=(0.05,), daemon=True).start()
            self.addCleanup(server.server_close)
            self.addCleanup(server.shutdown)

    # No test here is about speed, and a busy test machine can take well over a few seconds to draw and zip the Stream Deck's
    # keys, so the wait only has to be short enough to end a test that has truly hung.
    def ask(self, path, body=None, method=None, headers=None, port=None, wait=60):
        connection = http.client.HTTPConnection("127.0.0.1", port or self.app.port, timeout=wait)
        self.addCleanup(connection.close)
        headers = dict(headers or {})
        if body is not None and not isinstance(body, bytes):
            body = json.dumps(body).encode()
            headers.setdefault("Content-Type", "application/json")
        connection.request(method or ("GET" if body is None else "POST"), path, body, headers)
        answer = connection.getresponse()
        raw = answer.read()
        kind = answer.getheader("Content-Type", "")
        return answer.status, json.loads(raw) if kind.startswith("application/json") else raw

    def add(self, name="sub-goals"):
        return self.ask("/api/overlays", {"overlay": name})[1]["id"]


class TwitchGoal(AppCase):
    def test_choosing_it_is_kept_and_open_sources_are_told_before_what_they_missed(self):
        bar = self.add("stream-goals")
        self.assertEqual(self.ask(f"/api/overlays/{self.add()}/follow", {"on": True})[0], 400)
        self.assertEqual(self.ask(f"/api/overlays/{bar}/follow", {"on": True})[0], 200)
        listed = {o["id"]: o for o in self.ask("/api/state")[1]["overlays"]}
        self.assertEqual((listed[bar]["followable"], listed[bar]["follow"]), (True, True))
        copied = self.ask("/api/overlays", {"copy": bar})[1]["id"]
        self.assertEqual(self.app.followers(), [bar, copied])

        class Socket:
            def __init__(self):
                self.got = []

            def send(self, text):
                self.got.append(json.loads(text))

            def close(self):
                pass
        socket = Socket()
        client = self.app.hub.join(socket, bar)
        self.app.hub.publish("goal-bits", {"amount": 5})
        self.app.hub.stand(bar, self.app.goals.message(True))
        self.app.hub.ready(client)
        for _ in range(100):
            if len(socket.got) == 2:
                break
            threading.Event().wait(0.02)
        self.assertEqual([m["listener"] for m in socket.got], ["goal-feed", "goal-bits"])
        self.app.hub.leave(client)
        self.ask(f"/api/overlays/{bar}/follow", {"on": False})
        self.assertNotIn(bar, self.app.hub.standing)


class Themes(AppCase):
    def test_a_design_file_is_kept_by_its_name_and_can_be_removed(self):
        design = json.dumps({"stream-overlays-design": 1, "from": "Chat Counter",
                             "settings": {"themePreset": "midnight", "radius": 8, "odd": {"nested": 1}}})
        status, said = self.ask("/api/themes", {"name": "Kateooo_.json", "text": "\ufeff" + design})
        self.assertEqual((status, said["name"]), (200, "Kateooo_"))
        kept = self.ask("/api/themes")[1]["themes"]["Kateooo_"]
        self.assertEqual(kept["settings"], {"themePreset": "midnight", "radius": 8})
        self.assertEqual(self.ask("/api/themes/Kateooo_", method="DELETE")[0], 200)
        self.assertEqual(self.ask("/api/themes")[1]["themes"], {})

    def test_one_theme_can_be_the_default_until_it_is_removed(self):
        design = json.dumps({"stream-overlays-design": 1, "settings": {"themePreset": "midnight"}})
        self.ask("/api/themes", {"name": "A", "text": design})
        self.assertEqual(self.ask("/api/themes")[1]["default"], "")
        self.assertEqual(self.ask("/api/themes/default", {"name": "nobody"})[0], 404)
        self.assertEqual(self.ask("/api/themes/default", {"name": "A"})[0], 200)
        self.assertEqual(self.ask("/api/themes")[1]["default"], "A")
        self.ask("/api/themes/default", {"name": ""})
        self.assertEqual(self.ask("/api/themes")[1]["default"], "")
        self.ask("/api/themes/default", {"name": "A"})
        self.ask("/api/themes/A", method="DELETE")
        self.ask("/api/themes", {"name": "A", "text": design})
        self.assertEqual(self.ask("/api/themes")[1]["default"], "", "a new theme took over an old default")

    def test_what_is_not_a_design_is_refused(self):
        empty = json.dumps({"stream-overlays-design": 1, "settings": {}})
        for name, text in (("a", "not json"), ("a", '{"themePreset": "x"}'), ("a", empty), ("...", empty)):
            self.assertEqual(self.ask("/api/themes", {"name": name, "text": text})[0], 400, (name, text))

    def test_any_overlay_can_be_tried_without_being_added(self):
        status, page = self.ask("/try/chat-poll")
        self.assertEqual(status, 200)
        self.assertIn(b'"preview": true', page)
        self.assertIn("themePreset", self.ask("/api/fields/chat-poll")[1]["fields"])
        self.assertEqual((self.ask("/try/nothing")[0], self.ask("/api/fields/nothing")[0]), (404, 404))
        self.assertEqual(self.app.instances(), {})

    def test_the_dashboard_is_given_the_dev_pages_design_code(self):
        status, code = self.ask("/web/design.js")
        self.assertEqual(status, 200)
        self.assertIn(b"window.StreamDesign", code)
        self.assertIn(b"function partsFor", code)


class AlertBox(AppCase):
    def test_pictures_can_be_added_but_nothing_that_can_carry_a_script(self):
        send = {"Content-Type": "application/octet-stream"}
        status, said = self.ask("/api/media?name=party.gif", b"GIF89a", headers=send)
        self.assertEqual(status, 200)
        self.assertEqual(self.ask(said["url"])[0], 200)
        self.assertEqual(self.ask("/api/media?name=x.svg", b"<svg/>", headers=send)[0], 415)

    def test_old_alerts_are_not_all_played_when_the_source_opens(self):
        now = [1000.0]
        self.app.hub.clock = lambda: now[0]

        class Socket:
            def send(self, _):
                pass

            def close(self):
                pass
        counts = {}
        for window, ident in ((120, "alerts"), (None, "goals")):
            self.app.hub.cursors[ident] = self.app.hub.seq
        self.app.hub.publish("follower-latest", {"name": "a"})
        now[0] += 600
        for window, ident in ((120, "alerts"), (None, "goals")):
            client = self.app.hub.join(Socket(), ident, window)
            counts[ident] = self.app.hub.ready(client)
            self.app.hub.leave(client)
        self.assertEqual(counts, {"alerts": 0, "goals": 1})


class Overlays(AppCase):
    def test_every_overlay_gets_a_page_with_its_own_files(self):
        names = self.app.library.names()
        self.assertGreaterEqual(len(names), 25)
        for name in names:
            ident = self.add(name)
            status, page = self.ask(f"/o/{ident}")
            self.assertEqual(status, 200, name)
            feeding = (b"/web/replay.js" if self.app.library.replayed(name) else                  # a live one is fed from the app's own numbers
                       b"/web/native.js" if self.app.library.native(name) and not self.app.library.native(name).get("own") else b"/web/shim.js")
            for part in (feeding, f"/overlay/{name}/widget.js".encode(), f"/overlay/{name}/widget.css".encode()):
                self.assertIn(part, page, name)
            self.assertEqual(self.ask(f"/overlay/{name}/widget.js")[0], 200)
            self.assertTrue(self.app.library.describe(name)["category"], name)

    def test_the_overlay_files_are_served_untouched(self):
        self.assertEqual(self.ask("/overlay/sub-goals/widget.js")[1],
                         (self.app.library.folder / "sub-goals" / "widget" / "widget.js").read_bytes())

    def test_only_changed_settings_are_kept(self):
        ident = self.add()
        fields = self.app.library.fields("sub-goals")
        settings = self.app.library.defaults("sub-goals")
        settings.update(themePreset="rose", countGifts="false", nonsense=1)
        kept = self.ask(f"/api/overlays/{ident}", {"settings": settings})[1]["settings"]
        self.assertEqual(kept, {k: v for k, v in (("themePreset", "rose"), ("countGifts", False)) if k in fields})
        data = self.ask(f"/api/overlays/{ident}")[1]["fieldData"]
        self.assertEqual(data["themePreset"], "rose")

    def test_copies_are_separate_and_can_be_removed(self):
        first = self.add()
        self.ask(f"/api/overlays/{first}", {"settings": {"themePreset": "rose"}})
        second = self.ask("/api/overlays", {"copy": first})[1]["id"]
        self.assertNotEqual(first, second)
        self.assertEqual(self.app.instance(second)["settings"], {"themePreset": "rose", "command": "!subgoals2"})   # two never share a word
        self.assertEqual(self.ask(f"/api/overlays/{first}", method="DELETE")[0], 200)
        self.assertEqual(self.ask(f"/o/{first}")[0], 404)
        self.assertEqual(self.ask(f"/o/{second}")[0], 200)

    def test_settings_come_across_from_streamelements(self):
        ident = self.add()
        text = json.dumps({"themePreset": "midnight", "countGifts": False, "somethingElse": 4})
        found = self.ask(f"/api/overlays/{ident}/import", {"text": text})[1]
        self.assertEqual(found["settings"]["themePreset"], "midnight")
        self.assertEqual(found["skipped"], 1)
        self.assertEqual(self.ask(f"/api/overlays/{ident}/import", {"text": "[]"})[0], 400)

    def test_a_name_cannot_break_out_of_the_page(self):
        ident = self.ask("/api/overlays", {"overlay": "sub-goals", "name": "</script><script>x()"})[1]["id"]
        page = self.ask(f"/o/{ident}")[1]
        self.assertNotIn(b"<script>x()", page)

    def test_only_an_overlays_buttons_can_be_pressed(self):
        ident = self.add()
        fields = self.app.library.fields("sub-goals")
        button = next(k for k, v in fields.items() if v["type"] == "button")
        self.assertEqual(self.ask(f"/api/overlays/{ident}/button", {"field": button})[1], {"sent": 0})
        self.assertEqual(self.ask(f"/api/overlays/{ident}/button", {"field": "themePreset"})[0], 400)

    def test_what_an_overlay_keeps(self):
        self.assertEqual(self.ask("/api/store/goals_v1")[1], {"value": None})
        self.ask("/api/store/goals_v1", {"value": {"subs": 3}, "from": "page1"})
        self.assertEqual(self.ask("/api/store/goals_v1")[1], {"value": {"subs": 3}})


class Safety(AppCase):
    def test_another_website_cannot_use_the_app(self):
        evil = {"Origin": "https://evil.example"}
        self.assertEqual(self.ask("/api/overlays", {"overlay": "sub-goals"}, headers=evil)[0], 403)
        self.assertEqual(self.ask("/api/state", headers={"Host": "evil.example"})[0], 403)
        self.assertEqual(self.ask("/api/overlays", b'{"overlay":"sub-goals"}',
                                  headers={"Content-Type": "text/plain"})[0], 415)
        self.assertEqual(self.app.instances(), {})

    def test_nothing_hands_out_a_sign_in(self):
        self.app.data.logins.set("twitch", {"access": "SECRET-A", "refresh": "SECRET-R", "client_id": "cid"})
        for name in ("streamelements", "streamlabs", "kofi"):
            self.ask(f"/api/tips/{name}", {"token": f"SECRET-{name}"})
        ident = self.add()
        for path in ("/api/state", f"/api/overlays/{ident}", f"/o/{ident}", "/api/activity", "/api/store/logins"):
            self.assertNotIn("SECRET", json.dumps(str(self.ask(path)[1])), path)

    def test_only_the_apps_own_files_are_served(self):
        for path in ("/web/../stream_machine.py", "/web/%2e%2e%2fstore.py", "/media/../logins.json",
                     "/overlay/sub-goals/fields.json", "/overlay/..%2f..%2fdata/widget.js", "/data/logins.json"):
            self.assertEqual(self.ask(path)[0], 404, path)

    def test_the_kofi_address_does_one_thing(self):
        port = self.app.public.server_address[1]
        self.app.tips["kofi"].set_token("tok")
        for path in ("/", "/api/state"):
            self.assertNotEqual(self.ask(path, port=port)[0], 200, path)
        form = urllib.parse.urlencode({"data": json.dumps({"verification_token": "tok", "type": "Donation",
                                                          "amount": "2.50", "from_name": "Jo", "message_id": "1"})}).encode()
        headers = {"Content-Type": "application/x-www-form-urlencoded"}
        self.assertEqual(self.ask("/api/overlays", form, headers=headers, port=port)[0], 404)
        self.assertEqual(self.ask("/kofi", form, headers=headers, port=port)[0], 200)
        self.assertEqual(self.ask("/kofi", b"data=nonsense", headers=headers, port=port)[0], 400)
        self.assertEqual(self.app.hub.recent()[0]["event"]["amount"], 2.5)

    def test_sounds_can_be_added_and_nothing_else(self):
        headers = {"Content-Type": "application/octet-stream"}
        status, made = self.ask("/api/media?name=../../Ta%20da.mp3", b"ID3data", headers=headers)
        self.assertEqual(status, 200)
        self.assertEqual(made["url"], "/assets/Sounds/ta-da.mp3")
        self.assertEqual(self.ask(made["url"])[1], b"ID3data")
        self.assertEqual(self.ask("/api/media?name=x.html", b"<script>", headers=headers)[0], 415)

    def test_a_damaged_settings_file_is_kept_aside(self):
        folder = self.folder()
        (folder / "settings.json").write_text("{half")
        helpers.store.Data(folder)
        self.assertEqual((folder / "settings.json.unreadable").read_text(), "{half")


class BrowserSource(AppCase):
    def open(self, ident):
        socket = ws.connect(f"ws://127.0.0.1:{self.app.port}/ws?overlay={ident}")
        socket.settimeout(5)
        self.addCleanup(socket.close)
        return socket

    @staticmethod
    def next(socket):
        return json.loads(socket.recv())

    def test_events_reach_it_and_a_saved_change_reloads_it(self):
        ident = self.add()
        socket = self.open(ident)
        first = self.next(socket)
        self.assertEqual(first["t"], "hello")
        self.app.hub.publish("cheer-latest", {"amount": 9, "message": "x" * 70000})
        socket.send(json.dumps({"t": "ready"}))
        got = self.next(socket)
        self.assertEqual((got["event"]["amount"], got["missed"]), (9, True))
        self.app.hub.publish("follower-latest", {"name": "n"})
        self.assertEqual(self.next(socket)["listener"], "follower-latest")
        self.ask(f"/api/overlays/{ident}", {"settings": {"themePreset": "midnight"}})
        again = self.next(socket)
        self.assertEqual(again["t"], "hello")
        self.assertNotEqual(again["rev"], first["rev"])

    def test_another_website_cannot_listen_in(self):
        ident = self.add()
        status, _ = self.ask(f"/ws?overlay={ident}", headers={
            "Origin": "https://evil.example", "Upgrade": "websocket", "Sec-WebSocket-Key": "x"})
        self.assertEqual(status, 403)
