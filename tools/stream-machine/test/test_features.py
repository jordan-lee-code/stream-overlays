"""OBS, rewards, extra emotes, backups, sticky ports, the control page and the moderators' page."""
import http.client
import io
import json
import threading
import zipfile

import helpers
import actions
import backup
import dock
import emotes
import obs
import server
import stream_machine
import twitch
import ws
from test_app import AppCase


class PretendObs:
    def __init__(self, password="pw", inputs=()):
        self.password, self.inputs, self.asked, self.scene, self.queue = password, list(inputs), [], "Game", []
        self.items = []

    def __call__(self, url, timeout=0):
        self.queue = [{"op": 0, "d": {"authentication": {"challenge": "c", "salt": "s"}}}]
        return self

    def settimeout(self, _):
        pass

    def close(self):
        pass

    def recv(self):
        if not self.queue:
            raise ws.Closed(4009)
        return json.dumps(self.queue.pop(0))

    def send(self, text):
        sent = json.loads(text)
        if sent["op"] == 1:
            if sent["d"].get("authentication") == obs.answer(self.password, "c", "s"):
                self.queue.append({"op": 2, "d": {}})
            return
        kind, data = sent["d"]["requestType"], sent["d"]["requestData"]
        self.asked.append((kind, data))
        out = {"GetInputList": {"inputs": [{"inputName": n} for n in self.inputs]},
               "GetSceneItemList": {"sceneItems": [{"sourceName": n} for n in self.items]},
               "GetCurrentProgramScene": {"currentProgramSceneName": self.scene}}.get(kind, {})
        if kind == "SetCurrentProgramScene":
            self.scene = data["sceneName"]
        self.queue.append({"op": 7, "d": {"requestId": sent["d"]["requestId"], "requestStatus": {"result": True},
                                          "responseData": out}})


class Obs(helpers.Case):
    def make(self, pretend, password="pw"):
        kept = self.data()
        found = obs.Obs(kept.settings, kept.logins, connect=pretend)
        found.save("ws://127.0.0.1:4455", password)
        return found

    def test_the_password_is_proved_and_a_source_added_or_updated(self):
        pretend = PretendObs()
        found = self.make(pretend)
        self.assertIn("Added", found.add_source("Game", "SM Goals", "http://127.0.0.1:8920/o/g", 640, 480))
        self.assertEqual(pretend.asked[-1][0], "CreateInput")
        pretend.inputs = ["SM Goals"]
        found.add_source("Chat", "SM Goals", "http://127.0.0.1:8920/o/g", 640, 480)
        self.assertEqual(pretend.asked[-1], ("CreateSceneItem", {"sceneName": "Chat", "sourceName": "SM Goals"}))
        pretend.items = ["SM Goals"]
        found.add_source("Chat", "SM Goals", "http://127.0.0.1:8920/o/g", 640, 480)
        self.assertEqual(pretend.asked[-1][0], "GetSceneItemList")

    def test_a_wrong_password_or_an_address_elsewhere(self):
        with self.assertRaisesRegex(obs.ObsError, "password"):
            self.make(PretendObs(), "wrong").switch("x")
        for bad in ("ws://example.com:4455", "wss://127.0.0.1:1", "http://127.0.0.1"):
            with self.assertRaises(obs.ObsError):
                self.make(PretendObs()).save(bad)


class Rewards(helpers.Case):
    def test_a_redemption_plays_says_and_changes_scene_and_back(self):
        kept, told, said, later = self.data(), [], [], []
        pretend = PretendObs()
        link = obs.Obs(kept.settings, kept.logins, connect=pretend)
        link.save(None, "pw")

        class Hub:
            def tell(self, message, instance=None):
                told.append((instance, message))
        found = actions.Actions(kept.settings, Hub(), link, said.append, later=lambda s, work: later.append((s, work)))
        found.save([{"reward": "Party", "sound": "/assets/Sounds/x.mp3", "words": "{user} says {input}", "message": "thanks {user}",
                     "scene": "Confetti", "back": True, "seconds": 4}])
        found.redeemed({"reward": {"title": "party"}, "user_name": "Vee", "user_input": "woo"}, background=False)
        self.assertEqual((told[0][0], told[0][1]["words"], said, pretend.scene), ("stage", "Vee says woo", ["thanks Vee"], "Confetti"))
        later[0][1]()
        self.assertEqual((later[0][0], pretend.scene), (4, "Game"))

    def test_a_picture_has_to_be_a_file_or_a_secure_address(self):
        for bad in ("javascript:alert(1)", "/media/../logins.json", "http://x/y.png"):
            with self.assertRaises(ValueError):
                actions.tidy([{"reward": "a", "picture": bad}])


class ExtraEmotes(helpers.Case):
    def test_only_what_is_switched_on_is_asked_for_and_words_are_named(self):
        asked = []

        def get(url):
            asked.append(url)
            if "users/twitch" in url:
                raise twitch.TwitchError("none", 404)
            return {"emotes": [{"id": "abc", "name": "peepo"}, {"id": "../x", "name": "bad"}]}

        class Account:
            def saved(self):
                return {"user_id": "42"}
        found = emotes.Emotes(self.data().settings, Account(), get)
        found.refresh()
        self.assertEqual(asked, [])
        found.choose({"7tv": True})
        found.refresh()
        self.assertEqual((len(asked), found.note, list(found.found)), (2, "", ["peepo"]))
        data = {"text": "hi peepo peepo bad", "emotes": []}
        found.add_to(data)
        self.assertEqual([(e["name"], e["urls"]["1"][:24]) for e in data["emotes"]], [("peepo", "https://cdn.7tv.app/emot")])

    def test_the_other_two_services_answers(self):
        self.assertEqual(emotes.better({"channelEmotes": [{"id": "1a", "code": "A"}], "sharedEmotes": [{"id": "2b", "code": "B"}]})[1][0], "B")
        answer = {"default_sets": [3], "sets": {"3": {"emoticons": [{"name": "Z", "urls": {"1": "//cdn.frankerfacez.com/z/1"}}]},
                                                "4": {"emoticons": [{"name": "no", "urls": {"1": "https://x/1"}}]}}}
        self.assertEqual([n for n, _ in emotes.franker(answer, {3})], ["Z"])


class Backups(helpers.Case):
    def test_everything_but_sign_ins_goes_in_and_comes_back_at_the_next_start(self):
        old, new = self.folder(), self.folder()
        for name, body in (("settings.json", '{"overlays": 1}'), ("logins.json", "SECRET"), ("songs/spotify-login.json", "SECRET"),
                           ("assets/Sounds/a-1.mp3", "noise"), ("songs/blacklist.json", "[]")):
            (old / name).parent.mkdir(parents=True, exist_ok=True)
            (old / name).write_text(body)
        packed = backup.make(old)
        self.assertNotIn(b"SECRET", b"".join(zipfile.ZipFile(io.BytesIO(packed)).read(n) for n in zipfile.ZipFile(io.BytesIO(packed)).namelist()))
        (new / "settings.json").write_text('{"overlays": 2}')
        (new / "logins.json").write_text("mine")
        self.assertEqual(backup.stage(new, packed), 3)
        self.assertIn("2", (new / "settings.json").read_text(), "changed while running")
        self.assertTrue(backup.take_up(new))
        self.assertEqual(((new / "settings.json").read_text(), (new / "logins.json").read_text(), (new / "assets/Sounds/a-1.mp3").read_text()),
                         ('{"overlays": 1}', "mine", "noise"))
        self.assertIn("2", (new / "before-restore/settings.json").read_text())
        self.assertFalse(backup.take_up(new))

    def test_a_backup_holding_anything_else_is_not_used(self):
        for extra in ("logins.json", "../x.json", "assets/Sounds/x.exe"):
            packed = io.BytesIO()
            with zipfile.ZipFile(packed, "w") as archive:
                for name in (backup.MARK, "settings.json", extra):
                    archive.writestr(name, "{}")
            with self.assertRaises(ValueError):
                backup.stage(self.folder(), packed.getvalue())


class Ports(helpers.Case):
    def test_a_port_once_used_is_never_changed_by_the_app(self):
        taken = lambda port: False
        self.assertEqual(stream_machine.first_port(8920, 0, is_free=taken, is_ours=taken), 8920)
        self.assertEqual(stream_machine.first_port(8920, 9000), 9000)
        self.assertEqual(stream_machine.first_port(None, 0, is_free=lambda p: p == 8931, is_ours=taken), 8931)
        self.assertEqual(stream_machine.first_port(None, 0, is_free=lambda p: True, is_ours=taken), 8920)


class Running(AppCase):
    class Source:
        def __init__(self):
            self.got = []

        def send(self, text):
            self.got.append(json.loads(text))

        def close(self):
            pass

    def open(self, ident):
        source = self.Source()
        client = self.app.hub.join(source, ident, 0)
        self.app.hub.ready(client)
        self.addCleanup(self.app.hub.leave, client)
        return source

    def wait(self, source, count=1):
        for _ in range(200):
            if len(source.got) >= count:
                return source.got
            threading.Event().wait(0.02)
        return source.got

    def test_a_command_reaches_one_overlay_only_and_a_replay_reaches_alert_boxes_only(self):
        boxes, goals = self.add("alert-box"), self.add("stream-goals")
        box, goal = self.open(boxes), self.open(goals)
        self.assertEqual(self.ask("/api/control/command", {"id": goals, "text": "!goals add bits 5"})[1], {"sent": 1})
        self.assertEqual(self.wait(goal)[0]["event"]["data"]["text"], "!goals add bits 5")
        self.app.hub.publish("cheer-latest", {"name": "a", "amount": 5})
        self.wait(goal, 2), self.wait(box)
        before = len(goal.got)
        entry = self.app.hub.recent(1)[0]["id"]
        self.assertEqual(self.ask("/api/control/replay", {"event": entry})[0], 200)
        self.assertTrue(self.wait(box, 2)[-1]["event"]["replayed"])
        self.assertEqual(len(goal.got), before, "the goal would have counted it twice")
        view = self.ask("/api/control")[1]["found"]
        self.assertEqual({o["id"] for o in view["overlays"]}, {boxes, goals})

    def test_the_dock_starts_with_little_never_offers_trials_and_remembers_choices(self):
        boxes, goals = self.add("alert-box"), self.add("stream-goals")
        look = lambda: {o["id"]: o for o in self.ask("/api/control")[1]["found"]["overlays"]}
        on = lambda ident: {b["field"] for b in look()[ident]["buttons"] if b["show"]}
        self.assertEqual((on(boxes), on(goals)), ({"btnSkip"}, {"btnPause", "btnResume"}))
        self.assertFalse(look()[goals]["showCommand"])
        for kind in self.app.library.names():
            offered = dock.buttons(self.app.library.fields(kind))
            self.assertFalse([k for k, label in offered if "test" in (k + label).lower() or "demo" in k.lower()], kind)
            self.assertTrue(set(dock.FIRST.get(kind, ())) <= {k for k, _ in offered}, kind)
        sections = lambda: {s["key"]: s["show"] for s in self.ask("/api/control")[1]["found"]["sections"]}
        self.assertFalse(sections()["chat"])
        for key in ("section:chat", f"button:{goals}:btnReset", f"command:{goals}"):
            self.assertEqual(self.ask("/api/control/dock", {"key": key, "on": True})[0], 200)
        self.assertEqual((sections()["chat"], "btnReset" in on(goals), look()[goals]["showCommand"]), (True, True, True))
        self.assertEqual(self.ask("/api/control/dock", {"key": "overlays", "on": True})[0], 400)
        self.ask("/api/control/dock", {"reset": True})
        self.assertEqual((sections()["chat"], "btnReset" in on(goals)), (False, False))

    def test_the_dock_starts_and_stops_the_bots_without_reloading_the_song_queue(self):
        queue = self.add("song-queue")
        look = lambda: self.ask("/api/control")[1]["found"]
        self.assertEqual((look()["bots"]["song"]["on"], look()["bots"]["chat"]["on"]), (False, True))
        self.ask("/api/control/songbot", {"on": True})
        rev = self.app.instances()[queue]["rev"]
        self.ask("/api/control/songbot", {"on": False})
        self.assertEqual(self.app.instances()[queue]["rev"], rev)
        self.assertIn(f"127.0.0.1:{self.app.port}/queue.json".encode(), self.ask(f"/o/{queue}")[1])
        self.ask("/api/control/chatbot", {"on": False})
        self.assertFalse(look()["bots"]["chat"]["on"])
        self.app.chatbot.save({"commands": [{"name": "!a", "reply": "b"}], "timers": []})
        self.app.chatbot.chat({"message": {"text": "!a"}, "badges": []})
        self.assertFalse(self.app.chatbot.outbox)
        for what in ("requests", "music", "marker", "clip"):
            self.assertEqual(self.ask(f"/api/control/{what}", {"on": True})[0], 400, what)

    def test_the_dock_holds_every_alert_box_and_marks_and_clips(self):
        boxes = self.add("alert-box")
        box = self.open(boxes)
        self.assertEqual(self.ask("/api/control/alerts", {"hold": True})[1], {"sent": 1})
        self.assertEqual(self.wait(box)[-1]["event"], {"field": "btnPause"})
        self.app.account.logins.set("twitch", {"access": "a", "user_id": "42", "client_id": "c"})
        asked = []

        def helix(path, method="GET", body=None):
            asked.append(path)
            return {"data": [{"edit_url": "https://clips.twitch.tv/x/edit"}]}
        self.app.account.helix = helix
        self.assertEqual(self.ask("/api/control/marker", {})[0], 200)
        self.assertEqual(self.ask("/api/control/clip", {})[1]["link"], "https://clips.twitch.tv/x/edit")
        self.assertEqual(asked, ["streams/markers", "clips?broadcaster_id=42"])

    def test_the_moderators_page_needs_the_secret_and_allows_very_little(self):
        boxes, goals = self.add("alert-box"), self.add("stream-goals")
        self.app.remote_port = 0
        self.ask("/api/mod", {"on": True})
        self.addCleanup(self.app.remote_close)
        port = self.app.remote.server_address[1]
        key = self.app.remote_key()
        server.ModHandler.wrong.clear()

        def mod(path, body=None, given=key):
            return self.ask(path, body, headers={"X-Mod-Key": given, "Host": "tunnel.example"}, port=port)
        self.assertEqual(mod("/api/mod/state", given="no")[0], 403)
        status, seen = mod("/api/mod/state")
        self.assertEqual((status, [o["id"] for o in seen["found"]["overlays"]]), (200, [boxes]))
        self.assertNotIn(key, json.dumps(seen))
        self.assertEqual((seen["found"]["bots"], seen["found"]["rewards"]), (None, []))
        self.assertEqual(mod("/api/mod/do", {"action": "songbot", "on": False})[0], 400)
        self.assertEqual(mod("/api/mod/do", {"action": "press", "id": boxes, "field": "btnSkip"})[0], 200)
        for refused in ({"action": "press", "id": goals, "field": "btnReset"}, {"action": "press", "id": boxes, "field": "testRaid"},
                        {"action": "command", "id": boxes, "text": "!alert clear"}):
            self.assertEqual(mod("/api/mod/do", refused)[0], 400, refused)
        for path in ("/api/state", "/api/control", "/o/" + boxes, "/web/dashboard.js"):
            self.assertEqual(mod(path)[0], 404, path)
        for _ in range(25):
            mod("/api/mod/state", given="guess")
        self.assertEqual(mod("/api/mod/state")[0], 429)
        server.ModHandler.wrong.clear()
        self.ask("/api/mod", {"on": False})
        self.assertIsNone(self.app.remote)

    def test_the_new_pages_and_their_answers(self):
        for path in ("/dock", "/stage", "/web/control.js", "/web/tools.js", "/web/stage.js"):
            self.assertEqual(self.ask(path)[0], 200, path)
        for name in ("control", "chatbot", "history", "actions", "obs", "ready"):
            self.assertEqual(self.ask(f"/api/{name}")[0], 200, name)
        status, packed = self.ask("/api/backup", {})
        self.assertEqual((status, packed[:2]), (200, b"PK"))
        self.assertEqual(self.ask("/api/state")[1]["port"], self.app.port)
        self.assertEqual(self.ask("/api/backup", {}, headers={"Origin": "https://elsewhere.example"})[0], 403)

    def test_a_finished_stream_is_offered_until_its_report_is_opened(self):
        self.app.history.began()
        self.app.history.finished()
        ident = self.ask("/api/state")[1]["report"]
        self.assertEqual(self.ask("/api/control")[1]["found"]["report"]["id"], ident)
        self.assertEqual(self.ask("/api/history/report", {"id": ident})[1]["found"]["id"], ident)
        self.assertIsNone(self.ask("/api/state")[1]["report"])

    def test_shortcuts_are_made_in_the_persons_own_folders_seen_and_removed(self):
        import os
        if os.name == "nt" or __import__("sys").platform == "darwin":
            self.skipTest("this computer keeps shortcuts another way")
        home = self.folder()
        saved = {k: os.environ.get(k) for k in ("HOME", "XDG_DATA_HOME")}
        os.environ["HOME"] = str(home)
        os.environ.pop("XDG_DATA_HOME", None)

        def back():
            for key, value in saved.items():
                os.environ.pop(key, None) if value is None else os.environ.__setitem__(key, value)
        self.addCleanup(back)
        self.app.songs.sr.run_quietly = lambda *a, **k: None
        there = lambda: self.ask("/api/state")[1]["shortcuts"]
        self.assertEqual(there(), {"desktop": False, "menu": False})
        for kind in ("desktop", "menu"):
            self.assertEqual(self.ask("/api/shortcut", {"action": "add", "kind": kind})[0], 200)
        self.assertEqual(there(), {"desktop": True, "menu": True})
        entry = (home / ".local/share/applications/stream-machine.desktop").read_text()
        self.assertIn("launcher.py", entry)
        self.assertIn("Name=Stream Machine", entry)
        self.ask("/api/shortcut", {"action": "remove"})
        self.assertEqual(there(), {"desktop": False, "menu": False})

    def full(self):
        self.app.remote_port = 0
        self.ask("/api/mod", {"on": True, "address": "https://abc.trycloudflare.com/"})
        self.addCleanup(self.app.remote_close)
        self.ask("/api/mod", {"full": True})
        server.ModHandler.wrong.clear()
        port = self.app.remote.server_address[1]
        key = self.app.remote_key(full=True)
        cookie = {"Cookie": f"sm_full={key}", "Host": "abc.trycloudflare.com"}

        def mod(path, body=None, method=None, headers=cookie):
            return self.ask(path, body, method=method, headers=headers, port=port)
        return mod, key, port

    def test_whole_links_can_be_copied_once_the_tunnel_is_known(self):
        mod, key, _ = self.full()
        seen = self.ask("/api/state")[1]["mod"]
        self.assertEqual(seen["fullLink"], f"https://abc.trycloudflare.com/full#{key}")
        self.assertEqual(seen["link"], f"https://abc.trycloudflare.com/#{self.app.remote_key()}")
        self.assertNotEqual(key, self.app.remote_key())
        self.assertEqual(self.ask("/api/mod", {"address": "https://x.test/path?q=1"})[0], 400)

    def test_full_access_signs_in_by_its_own_secret_and_ends_when_switched_off(self):
        mod, key, port = self.full()
        stranger = {"Host": "abc.trycloudflare.com"}
        for path in ("/app", "/api/state", "/dock"):
            self.assertEqual(mod(path, headers=stranger)[0], 404, path)
        self.assertEqual(mod("/api/mod/login", {"key": self.app.remote_key()}, headers=stranger)[0], 403)
        self.assertEqual(mod("/api/mod/login", {"key": key}, headers=stranger)[0], 200)
        self.assertEqual(mod("/app")[0], 200)
        self.assertEqual(mod("/api/state")[1]["remote"], True)
        self.ask("/api/mod", {"full": False})
        self.assertEqual((mod("/app")[0], mod("/api/mod/login", {"key": key}, headers=stranger)[0]), (404, 404))
        self.ask("/api/mod", {"full": True})
        self.assertEqual(mod("/app")[0], 404, "an old link came back to life")

    def test_a_moderator_can_set_up_overlays_but_never_sees_or_loses_a_private_key(self):
        playing = self.add("now-playing")
        self.ask(f"/api/overlays/{playing}", {"settings": {"spotifyRefreshToken": "TOPSECRET", "lastfmKey": "ALSOSECRET"}})
        self.app.data.widgets.set("nowplaying_v1", {"hidden": False, "spotify": {"token": "ROTATED"}})
        self.app.account.logins.set("twitch", {"access": "SIGNIN", "user_id": "1", "login": "s", "name": "S", "client_id": "CLIENT"})
        mod, key, _ = self.full()
        seen = []
        for path in ("/api/state", f"/api/overlays/{playing}", f"/o/{playing}?preview=1", "/api/songs", "/api/control",
                     "/api/store/nowplaying_v1", "/api/themes", "/api/chatbot", "/api/actions", "/api/ready"):
            status, said = mod(path)
            self.assertEqual(status, 200, path)
            seen.append(said.decode() if isinstance(said, bytes) else json.dumps(said))
        everything = " ".join(seen)
        for secret in ("TOPSECRET", "ALSOSECRET", "ROTATED", "SIGNIN", "CLIENT", self.app.remote_key(), key,
                       self.app.extensions.tangia_key()):
            self.assertNotIn(secret, everything)
        status, _ = mod(f"/api/overlays/{playing}", {"settings": {"themePreset": "midnight", "spotifyRefreshToken": "mine", "lastfmKey": ""}})
        self.assertEqual(status, 200)
        self.assertEqual(self.app.instance(playing)["settings"], {"themePreset": "midnight", "spotifyRefreshToken": "TOPSECRET", "lastfmKey": "ALSOSECRET"})
        self.assertEqual(mod("/api/overlays", {"overlay": "alert-box"})[0], 200)

    def test_what_stays_the_streamers_alone(self):
        ident = self.add()
        mod, _, _ = self.full()
        for path, body, method in (("/api/twitch/signout", {}, None), ("/api/twitch/signin", {"clientId": "x" * 20}, None),
                                   ("/api/tips/streamlabs", {"token": "t"}, None), ("/api/mod", {"on": False}, None),
                                   ("/api/mod/newkey", {}, None), ("/api/obs", {}, None), ("/api/obs/add", {}, None),
                                   ("/api/backup", {}, None), ("/api/quit", {}, None), ("/api/window", {"gone": True}, None),
                                   ("/api/update/now", {}, None), ("/api/shortcut", {}, None), ("/api/emotes", {}, None),
                                   ("/api/blerp", {}, None), ("/api/restore", {}, None), ("/api/media", {}, None),
                                   (f"/api/overlays/{ident}", None, "DELETE"), ("/api/control/dock", {"reset": True}, None)):
            self.assertIn(mod(path, body, method)[0], (403, 404), path)
        for path in (f"/o/{ident}", "/api/obs", "/api/mod/state2", "/overlay/../../logins.json", "/web/../logins.json"):
            self.assertIn(mod(path)[0], (403, 404), path)
        self.assertEqual(mod("/api/control/say", {"text": "hi"}, headers={"Cookie": f"sm_full={self.app.remote_key(full=True)}", "Host": "abc.trycloudflare.com", "Origin": "https://evil.example"})[0], 403)
        self.assertTrue(self.app.account.saved() == {} and ident in self.app.instances() and self.app.remote_settings())
        self.ask("/api/songs/settings", {"clientId": "s" * 32})
        mod("/api/songs/settings", {"clientId": "n" * 32, "limits": {"max_pending_vip": 2}})
        self.assertEqual((self.app.songs.config()["spotify_client_id"], self.app.songs.config()["limits"]), ("s" * 32, {"max_pending_vip": 2}))

    def test_ready_tells_what_is_wrong_from_what_is_only_unused(self):
        ident = self.add("alert-box")
        found = {x["name"]: x["state"] for x in self.ask("/api/ready")[1]["found"]}
        self.assertEqual((found["Twitch"], found[self.app.instances()[ident]["name"]]), ("bad", "off"))
