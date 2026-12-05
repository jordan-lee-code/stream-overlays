"""Canvases: where overlays sit on one browser source."""
import json

import modaccess
import ws
from test_app import AppCase


class Boards(AppCase):
    def board(self, **more):
        return self.ask("/api/canvases", dict({"name": "Main"}, **more))[1]["id"]

    def item(self, overlay, **more):
        return dict({"overlay": overlay, "x": 0, "y": 0, "w": 400, "h": 200}, **more)

    def test_made_at_1080p_or_any_size_and_named_once(self):
        ident = self.board()
        found = self.ask(f"/api/canvases/{ident}")[1]
        self.assertEqual((found["canvas"]["width"], found["canvas"]["height"]), (1920, 1080))
        self.assertTrue(found["url"].endswith(f"/c/{ident}"))
        self.board(name="Tall", width=1080, height=1920)
        for bad in ({"name": "main"}, {"name": ""}, {"name": "x", "width": 20}, {"name": "y", "width": "big"}):
            self.assertEqual(self.ask("/api/canvases", bad)[0], 400, bad)
        self.assertEqual(self.ask(f"/c/{ident}")[0], 200)
        self.assertEqual(self.ask("/c/canvas-nope")[0], 404)

    def test_an_overlay_is_on_a_canvas_once_by_name_and_leaves_when_removed(self):
        ident, one = self.board(), self.add("counter")
        twin = self.ask("/api/overlays", {"copy": one, "name": self.app.instances()[one]["name"]})[1]["id"]
        for bad in ([self.item(one), self.item(one)], [self.item(one), self.item(twin)], [self.item("gone")], [self.item(one, w=1)]):
            self.assertEqual(self.ask(f"/api/canvases/{ident}", {"items": bad})[0], 400, bad)
        self.assertEqual(self.ask(f"/api/canvases/{ident}", {"items": [self.item(one)]})[0], 200)
        self.assertEqual(self.ask("/api/state")[1]["canvases"][0]["items"], [one])
        self.ask(f"/api/overlays/{one}", method="DELETE")
        self.assertEqual(self.app.canvases.get(ident)["items"], [])
        self.ask(f"/api/canvases/{ident}", method="DELETE")
        self.assertIn(twin, self.app.instances())

    def test_a_stretched_picture_keeps_the_size_it_was_laid_out_at(self):
        ident, one = self.board(), self.add("counter")
        kept = self.ask(f"/api/canvases/{ident}", {"items": [self.item(one, w=800, sw=400, sh=200)]})[1]["canvas"]["items"][0]
        self.assertEqual((kept["w"], kept["sw"], kept["sh"]), (800, 400, 200))
        self.assertNotIn("sw", self.ask(f"/api/canvases/{ident}", {"items": [self.item(one)]})[1]["canvas"]["items"][0])
        for bad in ({"sw": 400}, {"sw": 400, "sh": 1}, {"sw": "x", "sh": 200}):
            self.assertEqual(self.ask(f"/api/canvases/{ident}", {"items": [self.item(one, **bad)]})[0], 400, bad)

    def test_an_open_source_is_sent_the_layout_and_again_when_it_changes(self):
        ident, one = self.board(), self.add("counter")
        socket = ws.connect(f"ws://127.0.0.1:{self.app.port}/ws?overlay={ident}")
        self.addCleanup(socket.close)
        socket.settimeout(5)
        self.assertEqual(json.loads(socket.recv())["canvas"]["items"], [])
        self.ask(f"/api/canvases/{ident}", {"items": [self.item(one, x=-5)]})
        self.assertEqual(json.loads(socket.recv())["canvas"]["items"][0]["x"], -5)

    def test_a_moderator_may_arrange_but_only_see_the_preview(self):
        self.assertTrue(modaccess.allows(modaccess.POST, ["api", "canvases", "canvas-1"]))
        self.assertTrue(modaccess.allows(modaccess.GET, ["c", "canvas-1"]))
