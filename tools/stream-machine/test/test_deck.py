"""The Stream Deck keys: one for nearly everything the app can do, drawn in an overlay theme's colours."""
import importlib
import io
import json
import re
import zipfile

import helpers  # noqa: F401  puts the app on the path
import deck
from test_app import AppCase

THEME = json.dumps({"stream-overlays-design": 1, "settings": {"cAccent": "#ff00aa", "colorPanel": "#101820", "cText": "#eeeeee", "cWarn": "#ffaa00"}})
ACTIONS = [("stop", "Stop everything"), ("skip-bits", "Skip the bit alert that is playing"), ("clip", "Make a clip"),
           ("song-volume-up", "Volume up"), ("song-playpause", "Play / pause"), ("move-back", "Put the scene back"),
           ("move:Zoom In", "Scene move: Zoom In"), ("move:Duo!", "Scene move: Duo!"), ("move:cam-top-left", "Camera to the top left"),
           ("move:swipe-up", "Swipe to the next scene, up"), ("sound:Air Horn", "Play the sound Air Horn")]


class Keys(AppCase):
    def setUp(self):
        super().setUp()
        self.icons = importlib.import_module("deck_icons")
        deck.register(self.icons)
        self.keys = deck.buttons(ACTIONS)

    def test_every_key_has_a_name_stream_deck_takes_a_picture_and_a_group(self):
        slugs = [k["slug"] for k in self.keys]
        self.assertEqual(len(slugs), len(set(slugs)), "no two keys share a name")
        for key in self.keys:
            self.assertRegex(key["slug"], r"^[a-z0-9.-]+$")
            self.assertIn(key["glyph"], self.icons.SHAPES)
            self.assertIn(key["group"], [g for g, _ in deck.GROUPS])
        by = {k["id"]: k for k in self.keys}
        self.assertEqual(by["song-volume-up"]["slug"], "volume-up")
        self.assertEqual(by["move:Zoom In"]["label"], "Zoom In")
        self.assertEqual(by["sound:Air Horn"]["label"], "Air Horn", "a sound is named for itself and not for what it does")
        self.assertEqual(by["move:cam-top-left"]["slug"], "move.cam-top-left")
        self.assertTrue(by["song-playpause"]["song"] and not by["stop"]["song"])

    def test_each_of_the_nine_camera_spots_has_its_own_picture(self):
        import moves
        self.assertEqual(set(deck.SPOTS), set(moves.SPOTS), "the pictures are named for the spots the app has")
        looks = deck.look({}, None, {"primary": "#6a4cb8", "accent": "#8f6fe0"})
        every = deck.buttons([("move:cam-" + name, "Camera to the " + name) for name in moves.SPOTS])
        self.assertEqual(len({deck.picture(self.icons, k["glyph"], looks, 48) for k in every}), 9)

    def test_a_theme_gives_the_colours_and_a_theme_without_any_leaves_the_apps(self):
        app = {"primary": "#6a4cb8", "accent": "#8f6fe0"}
        name, theme = __import__("themes").read("Neon", THEME)
        shown = dict(deck.look({}, theme, app))
        self.assertEqual((shown["field"], shown["green"], shown["text"], shown["red"]), ("#101820", "#ff00aa", "#eeeeee", "#ffaa00"))
        plain = dict(deck.look({}, {"settings": {"themePreset": "neon"}}, app))
        self.assertEqual(plain["green"], "#8f6fe0")
        self.assertNotEqual(deck.picture(self.icons, "sm-stop", deck.look({}, theme, app), 48), deck.picture(self.icons, "sm-stop", deck.look({}, None, app), 48))

    def test_shape_and_a_colour_for_each_kind_change_the_picture(self):
        app = {"primary": "#6a4cb8", "accent": "#8f6fe0"}
        make = lambda chosen, **k: deck.picture(self.icons, "sm-stop", deck.look(chosen, None, app), 48, **k)
        self.assertEqual(len({make({"shape": s}) for s in deck.SHAPES_ALLOWED}), 3)
        self.assertNotEqual(make({"groups": True}, group="scenes"), make({"groups": False}, group="scenes"))
        self.assertEqual(make({"groups": True}, group="music"), make({"groups": True}, group="music"))
        self.assertEqual(dict(deck.look({"shape": "nonsense"}, None, app))["shape"], "rounded")
        circle = make({"shape": "circle"})
        self.assertTrue(circle.startswith(b"\x89PNG"))

    def test_the_plugin_has_every_key_with_its_pictures_and_runs_the_apps_actions(self):
        script = deck.plugin_script(importlib.import_module("deck_plugin").PLUGIN_JS)
        self.assertIn(deck.PLUGIN_UUID, script)
        self.assertNotIn("NAMES", script)
        shown = deck.look({"labels": False}, None, {"primary": "#6a4cb8", "accent": "#8f6fe0"})
        raw = deck.build(self.keys, shown, self.icons, "http://127.0.0.1:1", "t" * 24, "k" * 24, script)
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            names = set(archive.namelist())
            root = deck.FOLDER + "/"
            manifest = json.loads(archive.read(root + "manifest.json"))
            kept = json.loads(archive.read(root + "bin/config.json"))
        self.assertEqual(len(manifest["Actions"]), len(self.keys))
        for action in manifest["Actions"]:
            slug = action["UUID"][len(deck.PLUGIN_UUID) + 1:]
            self.assertIn(slug, kept["actions"])
            self.assertIn(f"{root}imgs/keys/{slug}.png", names)
            self.assertIn(f"{root}imgs/keys/{slug}@2x.png", names)
            self.assertIn(f"{root}imgs/actions/{slug}.png", names)
            self.assertEqual(len(action["States"]), 2 if kept["actions"][slug]["song"] else 1)
            self.assertFalse(action["States"][0]["ShowTitle"])
        self.assertIn(root + "imgs/keys/volume-up-limited.png", names)
        self.assertEqual((kept["base"], kept["key"], kept["actions"]["move.cam-top-left"]["id"]), ("http://127.0.0.1:1", "k" * 24, "move:cam-top-left"))

    def test_an_updated_song_plugin_script_that_no_longer_fits_is_refused_loudly(self):
        with self.assertRaises(ValueError):
            deck.plugin_script("const PREFIX = 'something else';")

    def test_the_keys_cap_is_kept(self):
        many = [(f"sound:s{i}", f"Play the sound s{i}") for i in range(200)]
        self.assertEqual(len(deck.buttons(many)), deck.MOST_KEYS)


class OnThePage(AppCase):
    def test_the_page_lists_the_keys_and_the_choice_is_kept_and_checked(self):
        page = self.ask("/api/deck")[1]
        self.assertIn("stop", [k["slug"] for k in page["keys"]])
        key = next(k for k in page["keys"] if k["id"] == "clip")
        self.assertRegex(key["address"], r"^http://127\.0\.0\.1:\d+/key/[^/]+/clip$")
        self.assertEqual(page["settings"], {"theme": "", "shape": "rounded", "groups": False, "labels": True})
        self.app.themes.add("Neon", THEME)
        saved = self.ask("/api/deck", {"theme": "Neon", "shape": "circle", "groups": True, "labels": False})[1]["settings"]
        self.assertEqual(saved, {"theme": "Neon", "shape": "circle", "groups": True, "labels": False})
        self.assertEqual(self.ask("/api/deck", {"theme": "Nothing"})[0], 400)
        self.assertEqual(self.ask("/api/deck", {"shape": "star"})[0], 400)

    def test_a_key_address_from_the_page_presses_that_key(self):
        pressed = []
        self.app.do_shortcut = lambda action: pressed.append(action)
        page = self.ask("/api/deck")[1]
        for wanted in ("marker", "hold-bits"):
            address = next(k["address"] for k in page["keys"] if k["id"] == wanted)
            self.assertEqual(self.ask(address[address.index("/key/"):])[0], 200)
        self.assertEqual(pressed, ["marker", "hold-bits"])

    def test_the_pictures_the_plugin_and_the_button_zip_download(self):
        status, raw = self.ask("/deck/icon/stop.png", wait=60)
        self.assertEqual((status, raw[:4]), (200, b"\x89PNG"))
        self.assertEqual(self.ask("/deck/icon/nothing.png", wait=60)[0], 404)
        status, raw = self.ask("/deck/plugin", wait=60)
        self.assertEqual(status, 200)
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            self.assertIn(deck.FOLDER + "/imgs/keys/stop.png", archive.namelist())
            kept = json.loads(archive.read(deck.FOLDER + "/bin/config.json"))
        self.assertEqual(kept["base"], f"http://127.0.0.1:{self.app.port}")
        self.assertEqual(kept["key"], self.app.hotkeys.key())
        status, raw = self.ask("/deck/pictures", wait=60)
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            self.assertIn("stop.png", archive.namelist())
            self.assertTrue(all(re.fullmatch(r"[a-z0-9.-]+\.png", n) for n in archive.namelist()))

    def test_every_key_the_app_offers_has_a_picture_the_dock_can_show_and_press(self):
        import moves
        pressed = []
        self.app.do_shortcut = lambda action: pressed.append(action)
        keys = self.ask("/api/control")[1]["found"]["deck"]
        self.assertIn("clip", [k["id"] for k in keys])
        self.assertEqual({k["group"] for k in keys} - {"music", "alerts", "scenes", "sounds"}, set())
        for key in keys:
            self.assertEqual(self.ask("/deck/icon/" + key["slug"] + ".png")[0], 200, key["id"])
        self.assertEqual(self.ask("/api/control/deck", {"id": "marker"})[0], 200)
        self.assertEqual(pressed, ["marker"])
        self.assertIn("deck", [s["key"] for s in self.ask("/api/control")[1]["found"]["sections"]])
        self.assertTrue(moves.SPOTS)


class KeepingClear(AppCase):
    def test_a_page_is_told_to_say_where_it_shows_only_when_the_camera_keeps_clear_of_it(self):
        ident = self.add("chat-poll")
        asked = lambda: json.loads(re.search(r"window\.__streamMachine = (\{.*?\});</script>", self.ask(f"/o/{ident}")[1].decode(), re.S).group(1))
        self.assertNotIn("keepClear", asked())
        self.ask("/api/moves", {"keepClear": [ident]})
        self.assertTrue(asked()["keepClear"])
        self.assertNotIn("keepClear", json.loads(re.search(r"window\.__streamMachine = (\{.*?\});</script>", self.ask(f"/o/{ident}?preview=1")[1].decode(), re.S).group(1)))


class TheButtons(AppCase):
    def keys(self):
        return self.ask("/api/deck")[1]["keys"]

    def test_hiding_renaming_and_ordering_apply_to_the_dock_and_the_plugin_but_not_the_list(self):
        self.app.themes.add("Neon", THEME)
        self.ask("/api/deck", {"theme": "Neon", "shape": "circle"})
        ids = [k["id"] for k in self.keys()]
        self.assertTrue({"clip", "marker", "stop"} <= set(ids))
        wanted = ["marker"] + [i for i in ids if i != "marker"]
        saved = self.ask("/api/deck", {"buttons": {"order": wanted, "hide": ["stop"], "label": {"clip": "Clip it!", "marker": "  "}}})[1]
        self.assertEqual(saved["settings"]["theme"], "Neon", "a save about the buttons leaves the theme alone")
        self.assertEqual(saved["settings"]["shape"], "circle")
        every = {k["id"]: k for k in saved["keys"]}
        self.assertTrue(every["stop"]["hidden"], "still in the list, so it can be shown again")
        self.assertEqual((every["clip"]["label"], every["clip"]["auto"]), ("Clip it!", "Clip"))
        self.assertEqual(every["marker"]["label"], every["marker"]["auto"], "a blank name is the usual one")
        self.assertEqual(saved["keys"][0]["id"], "marker")
        dock = [k["id"] for k in self.ask("/api/control")[1]["found"]["deck"]]
        self.assertNotIn("stop", dock)
        self.assertEqual(dock[0], "marker")
        self.assertEqual(self.ask("/deck/icon/stop.png")[0], 200, "its picture is still there for the list")
        status, raw = self.ask("/deck/plugin")
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            manifest = json.loads(archive.read(deck.FOLDER + "/manifest.json"))
        names = [a["Name"] for a in manifest["Actions"]]
        self.assertNotIn("Stop everything", names)
        self.assertEqual([a for a in manifest["Actions"] if a["Name"] == "Make a clip"][0]["States"][0]["Title"], "Clip it!")

    def test_choices_that_are_not_choices_are_refused(self):
        for bad in ("x", {"order": "marker"}, {"hide": [1]}, {"label": {"clip": 5}}, {"order": ["a"] * 301}):
            self.assertEqual(self.ask("/api/deck", {"buttons": bad})[0], 400, bad)
