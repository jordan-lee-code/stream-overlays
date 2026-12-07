# Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE.
"""Scene moves, against a pretend OBS that keeps a scene the way the real one would: whatever is moved must come back."""
import copy
import threading
import unittest

import helpers
import moves
import turns
from store import Document


def item(ident, name, index, **place):
    transform = {"positionX": 0.0, "positionY": 0.0, "rotation": 0.0, "scaleX": 1.0, "scaleY": 1.0, "alignment": 5,
                 "boundsType": "OBS_BOUNDS_NONE", "boundsAlignment": 0, "boundsWidth": 0.0, "boundsHeight": 0.0, "cropLeft": 0,
                 "cropRight": 0, "cropTop": 0, "cropBottom": 0, "width": 1920.0, "height": 1080.0, "sourceWidth": 1920, "sourceHeight": 1080}
    transform.update(place)
    return {"sceneItemId": ident, "sourceName": name, "sceneItemIndex": index, "sceneItemEnabled": True, "sceneItemTransform": transform}


class PretendObs:
    def __init__(self):
        self.items = [item(1, "Media", 0, width=640.0, height=360.0), item(2, "Game", 1),
                      item(3, "Camera", 2, positionX=1800.0, positionY=900.0, width=400.0, height=225.0, scaleX=-0.5, alignment=0)]
        self.away, self.sent = False, []

    def run(self, work):
        if self.away:
            raise ValueError("OBS could not be reached.")
        return work(self)

    def find(self, ident):
        return next(i for i in self.items if i["sceneItemId"] == ident)

    def ask(self, kind, data=None):
        data = data or {}
        self.sent.append((kind, data))
        if kind == "GetCurrentProgramScene":
            return {"currentProgramSceneName": "Gaming"}
        if kind == "GetVideoSettings":
            return {"baseWidth": 1920, "baseHeight": 1080}
        if kind == "GetSceneItemList":
            return {"sceneItems": copy.deepcopy(sorted(self.items, key=lambda i: i["sceneItemIndex"]))}
        if kind == "GetSceneItemTransform":
            return {"sceneItemTransform": copy.deepcopy(self.find(data["sceneItemId"])["sceneItemTransform"])}
        one = self.find(data["sceneItemId"])
        if kind == "SetSceneItemTransform":
            for key in ("boundsWidth", "boundsHeight"):
                if data["sceneItemTransform"].get(key, 1) < 1:
                    raise ValueError("boundsWidth is below the minimum of 1")
            one["sceneItemTransform"].update(data["sceneItemTransform"])
        elif kind == "SetSceneItemEnabled":
            one["sceneItemEnabled"] = data["sceneItemEnabled"]
        elif kind == "SetSceneItemIndex":
            others = [i for i in sorted(self.items, key=lambda i: i["sceneItemIndex"]) if i is not one]
            others.insert(data["sceneItemIndex"], one)
            for number, each in enumerate(others):
                each["sceneItemIndex"] = number
        return {}

    def places(self):
        return {i["sourceName"]: (i["sceneItemIndex"], i["sceneItemEnabled"], {k: i["sceneItemTransform"].get(k) for k in moves.KEPT
                                                                               if k not in ("boundsWidth", "boundsHeight", "cropToBounds")}) for i in self.items}


class Held(helpers.Case):
    def setUp(self):
        super().setUp()
        self.obs = PretendObs()
        self.where = self.folder()
        self.note = Document(self.where / "moves.json")
        self.made = moves.Moves(Document(self.where / "settings.json"), self.note, self.obs, sleep=lambda s: None, background=False)
        self.made.save({"game": "Game", "camera": "Camera", "media": "Media"})

    def during(self, move, config=None, media="Media"):
        """Makes the move and stops short of undoing it."""
        config = dict(self.made.config(), **(config or {}), media=media)
        return self.obs.run(lambda obs: self.made.go(obs, move, config))

    def test_every_move_puts_the_scene_back_as_it_was(self):
        before = self.obs.places()
        for move in moves.MOVES:
            self.during(move)
            self.assertNotEqual(self.obs.places(), before, move)
            self.assertTrue(self.made.put_back(slide=True), move)
            self.assertEqual(self.obs.places(), before, move)
            self.assertEqual(self.note.get("items"), [], move)

    def test_split_screen_gives_each_half(self):
        self.during("split")
        game, media = self.obs.find(2)["sceneItemTransform"], self.obs.find(1)["sceneItemTransform"]
        self.assertEqual((game["positionX"], game["boundsWidth"], media["positionX"]), (480.0, 960.0, 1440.0))
        self.made.put_back()
        self.during("split", {"side": "right", "fill": True})
        self.assertEqual((self.obs.find(2)["sceneItemTransform"]["positionX"], self.obs.find(2)["sceneItemTransform"]["cropToBounds"]), (1440.0, True))

    def test_picture_in_picture_lifts_the_game_above_the_media(self):
        self.obs.ask("SetSceneItemIndex", {"sceneItemId": 2, "sceneItemIndex": 0})
        before = self.obs.places()
        self.during("pip")
        self.assertGreater(self.obs.find(2)["sceneItemIndex"], self.obs.find(1)["sceneItemIndex"])
        self.made.put_back()
        self.assertEqual(self.obs.places(), before)

    def test_a_hidden_source_is_shown_for_the_move_and_hidden_again(self):
        self.obs.find(1)["sceneItemEnabled"] = False
        before = self.obs.places()
        self.during("split")
        self.assertTrue(self.obs.find(1)["sceneItemEnabled"])
        self.made.put_back(slide=True)
        self.assertEqual(self.obs.places(), before)

    def test_a_flipped_camera_stays_flipped_while_it_moves(self):
        self.during("camera")
        self.assertEqual(self.obs.find(3)["sceneItemTransform"]["scaleX"], -0.5)

    def test_if_obs_goes_away_the_note_is_kept_and_used_later(self):
        before = self.obs.places()
        self.during("tiny")
        self.obs.away = True
        self.assertFalse(self.made.put_back())
        self.assertIn("not been put back", self.made.problem)
        again = moves.Moves(self.made.settings, Document(self.where / "moves.json"), self.obs, sleep=lambda s: None, background=False)
        self.obs.away = False
        self.assertTrue(again.put_back())
        self.assertEqual(self.obs.places(), before)

    def test_a_whole_move_runs_and_ends_by_itself(self):
        before = self.obs.places()
        ended = threading.Event()
        ended.wait = lambda timeout=None: False            # the time passes at once
        self.made.play("split", self.made.config(), 5, ended, False)
        self.assertEqual(self.obs.places(), before)
        self.assertTrue(any(kind == "SetSceneItemTransform" for kind, _ in self.obs.sent))

    def test_nothing_moves_when_the_game_is_not_in_the_scene(self):
        self.made.save({"game": "Elsewhere"})
        before = self.obs.places()
        self.made.start("split", 3)
        self.assertEqual(self.obs.places(), before)
        self.assertIn("not in the scene", self.made.problem)

    def test_a_move_goes_with_a_bit_alert_and_ends_with_it(self):
        self.made.save({"bits": "split"})
        started = []
        self.made.start = lambda move, **more: started.append((move, more))
        line = turns.Turns()
        line.watch = self.made.turn
        line.ask("player", "bitalerts", "bitalerts bits|Mossy|101")
        self.assertEqual([(move, more["queue"]) for move, more in started], [("split", False)])
        ended = started[0][1]["until"]
        self.assertFalse(ended.is_set())
        line.done("player")
        self.assertTrue(ended.is_set())
        line.ask("other", "alerts", "alerts follow|Pip")
        self.assertEqual(len(started), 1)

    def test_only_you_and_moderators_can_ask_in_chat(self):
        self.assertIsNone(self.made.chat("!move", "split", {"moderator"}))
        self.made.save({"on": True})
        before = self.obs.sent[:]
        self.assertEqual(self.made.chat("!move", "split", {"subscriber"}), "")
        self.assertEqual(self.obs.sent, before)
        self.assertIn("Moves are", self.made.chat("!move", "sideways", {"broadcaster"}))
        with self.assertRaises(ValueError):
            self.made.save({"word": "move"})


if __name__ == "__main__":
    unittest.main()
