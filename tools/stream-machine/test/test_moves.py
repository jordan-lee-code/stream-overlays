# Copyright (c) 2026 Jordan Lee (https://ko-fi.com/journeyingjordan). Released under the MIT licence: this notice must be kept in copies and substantial portions of the code. See LICENSE.
"""Scene moves, against a pretend OBS that keeps a scene the way the real one would: whatever is moved must come back."""
import copy
import threading
import unittest

import helpers
import moves
import obs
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
        self.away, self.sent, self.batches = False, [], []
        self.scene, self.swiped = "Gaming", []
        self.transitions, self.transition, self.duration, self.direction = [("Fade", "fade_transition"), ("Slide", "slide_transition")], "Fade", 300, ""
        self.kept = {"Slide": (1500, "left")}

    def batch(self, requests):
        self.batches.append([kind for kind, _ in requests])
        for kind, data in requests:
            self.ask(kind, data)

    def run(self, work):
        """Through the app's own handling of what goes wrong, so a message is tested as it will really arrive."""
        if self.away:
            raise obs.ObsError("OBS could not be reached.")

        class Socket:
            def settimeout(self, seconds):
                pass

            def close(self):
                pass
        link = obs.Obs(None, None, connect=lambda *a, **k: Socket())
        link.address, link.hello = lambda: "", lambda *a: None
        return link.run(lambda session: work(self))

    def find(self, ident):
        return next(i for i in self.items if i["sceneItemId"] == ident)

    def ask(self, kind, data=None):
        data = data or {}
        self.sent.append((kind, data))
        if kind == "GetSceneList":
            return {"currentProgramSceneName": self.scene, "scenes": [{"sceneName": "Break"}, {"sceneName": "Chatting"}, {"sceneName": "Gaming"}]}
        if kind == "GetCurrentProgramScene":
            return {"currentProgramSceneName": self.scene}
        if kind == "GetVideoSettings":
            return {"baseWidth": 1920, "baseHeight": 1080}
        if kind == "GetSceneItemList":
            return {"sceneItems": copy.deepcopy(sorted(self.items, key=lambda i: i["sceneItemIndex"]))}
        if kind == "GetSceneItemTransform":
            return {"sceneItemTransform": copy.deepcopy(self.find(data["sceneItemId"])["sceneItemTransform"])}
        if kind == "GetSourceScreenshot":
            return {"imageData": {"Gaming": "data:image/jpeg;base64,/9j/4AAQ", "Break": "data:image/jpg;base64,/9j/4AAQ", "Chatting": "data:image/png;base64,iVBORw0K"}.get(data["sourceName"], "not a picture")}
        if kind == "GetInputList":
            return {"inputs": [{"inputName": "SM Bit Alerts"}, {"inputName": "SM Raid"}, {"inputName": "Some other page"}]}
        if kind == "GetInputSettings":
            return {"inputSettings": {"url": {"SM Bit Alerts": "http://127.0.0.1:8920/o/bit", "SM Raid": "http://127.0.0.1:8920/o/raid"}.get(data["inputName"], "http://elsewhere/")}}
        if kind == "GetSceneTransitionList":
            return {"transitions": [{"transitionName": name, "transitionKind": kind_} for name, kind_ in self.transitions]}
        if kind == "GetCurrentSceneTransition":
            return {"transitionName": self.transition, "transitionDuration": self.duration, "transitionSettings": {"direction": self.direction} if self.transition == "Slide" else {}}
        if kind == "SetCurrentSceneTransition":
            self.kept[self.transition] = (self.duration, self.direction)          # each transition keeps its own time and settings
            self.transition = data["transitionName"]
            self.duration, self.direction = self.kept.get(self.transition, (300, ""))
            return {}
        if kind == "SetCurrentSceneTransitionDuration":
            self.duration = data["transitionDuration"]
            return {}
        if kind == "SetCurrentSceneTransitionSettings":
            self.direction = data["transitionSettings"]["direction"]
            return {}
        if kind == "SetCurrentProgramScene":
            self.swiped.append((self.scene, data["sceneName"], self.transition, self.direction, self.duration))
            self.scene = data["sceneName"]
            return {}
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


class Batches(unittest.TestCase):
    """What is really sent to OBS for sources that must move in the same frame."""

    def session(self, ok):
        socket = helpers.FakeSocket([{"op": 5, "d": {}}, {"op": 9, "d": {"requestId": "1", "results": [
            {"requestStatus": {"result": True}}, {"requestStatus": {"result": ok, "comment": "no such item"}}]}}])
        return socket, obs.Session(socket)

    def test_one_batch_carried_out_by_the_frame(self):
        socket, session = self.session(True)
        session.batch([("SetSceneItemTransform", {"sceneItemId": 1}), ("SetSceneItemTransform", {"sceneItemId": 2})])
        import json
        sent = json.loads(socket.sent[0]) if isinstance(socket.sent[0], str) else socket.sent[0]
        self.assertEqual((sent["op"], sent["d"]["executionType"], [r["requestData"]["sceneItemId"] for r in sent["d"]["requests"]]), (8, 1, [1, 2]))

    def test_a_refusal_inside_it_is_not_passed_over(self):
        _, session = self.session(False)
        with self.assertRaisesRegex(obs.ObsError, "no such item"):
            session.batch([("SetSceneItemTransform", {}), ("SetSceneItemTransform", {})])


class Held(helpers.Case):
    def setUp(self):
        super().setUp()
        self.obs = PretendObs()
        self.where = self.folder()
        self.note = Document(self.where / "moves.json")
        self.made = moves.Moves(Document(self.where / "settings.json"), self.note, self.obs, sleep=lambda s: None, background=False)
        self.lists()

    def lists(self, scene="Gaming", **changed):
        """One move of each kind for a scene, between the game and the video, with any of them altered."""
        self.made.save({"scene": scene, "rows": [dict({"name": move, "move": move, "a": "Game", "b": "Media"}, **changed) for move in moves.MOVES]})

    def during(self, move, **changed):
        """Makes the move and stops short of undoing it."""
        if changed:
            self.lists(**changed)
        return self.obs.run(lambda obs: self.made.go(obs, move, self.made.config()))

    def test_every_move_puts_the_scene_back_as_it_was(self):
        before = self.obs.places()
        for move in moves.MOVES:
            self.during(move)
            self.assertNotEqual(self.obs.places(), before, move)
            self.assertTrue(self.made.put_back(slide=True), move)
            self.assertEqual(self.obs.places(), before, move)
            self.assertEqual(self.made.layouts(), {}, move)

    def test_split_screen_gives_each_half(self):
        self.during("split")
        game, media = self.obs.find(2)["sceneItemTransform"], self.obs.find(1)["sceneItemTransform"]
        self.assertEqual((game["positionX"], game["boundsWidth"], media["positionX"]), (480.0, 960.0, 1440.0))
        self.made.put_back()
        self.during("split", side="right")
        self.assertEqual((self.obs.find(2)["sceneItemTransform"]["positionX"], self.obs.find(2)["sceneItemTransform"]["cropToBounds"]), (1440.0, True))

    def test_pictures_are_trimmed_to_fill(self):
        self.during("split")
        for ident in (1, 2):
            found = self.obs.find(ident)["sceneItemTransform"]
            self.assertEqual((found["boundsType"], found["cropToBounds"]), ("OBS_BOUNDS_SCALE_OUTER", True))

    def test_the_new_picture_is_pulled_in_against_the_edge_of_the_old(self):
        seen = []
        self.made.show_edge = lambda lines: seen.append(([dict(line) for line in lines], self.obs.find(2)["sceneItemTransform"], self.obs.find(1)["sceneItemTransform"]))
        steps = []
        ask = self.obs.ask

        def watch(kind, data=None):
            answer = ask(kind, data)
            if kind == "SetSceneItemTransform" and data["sceneItemId"] == 1:
                game, media = self.obs.find(2)["sceneItemTransform"], self.obs.find(1)["sceneItemTransform"]
                steps.append((game["positionX"] + game["boundsWidth"] / 2, media["positionX"] - media["boundsWidth"] / 2))
            return answer
        self.obs.ask = watch
        self.during("split")
        self.assertEqual(len(steps), moves.STEPS)
        for right_of_game, left_of_media in steps:
            self.assertAlmostEqual(right_of_game, left_of_media, places=3)
        self.assertEqual(steps[-1], (960.0, 960.0))
        self.assertGreater(steps[0][1], 1800)
        self.assertEqual(seen[-1][0], [{"flat": False, "before": False, "at": 0.5}])
        self.made.put_back(slide=True)
        self.assertEqual(seen[-1][0], [])
        self.assertGreater(seen[-2][0][0]["at"], 0.99, "the edge leads it back out")

    def test_no_gap_opens_while_the_screen_is_being_filled(self):
        def covered():
            """Whether the shown sources leave no corner or middle of the screen empty."""
            spots = [(x, y) for x in (5, 480, 960, 1440, 1915) for y in (5, 270, 540, 810, 1075)]
            boxes = [moves.rect(i["sceneItemTransform"]) for i in self.obs.items if i["sceneItemEnabled"] and i["sourceName"] != "Camera"]
            return all(any(abs(x - bx) <= w / 2 + 0.5 and abs(y - by) <= h / 2 + 0.5 for bx, by, w, h, _ in boxes) for x, y in spots)
        ask = self.obs.ask
        for move in ("split", "stack", "pip", "squeeze"):
            holes = []

            def watch(kind, data=None, ask=ask):
                answer = ask(kind, data)
                if kind == "SetSceneItemTransform" and data["sceneItemId"] == (2 if move == "squeeze" else 1):
                    holes.append(covered())
                return answer
            self.obs.find(1)["sceneItemEnabled"] = False
            self.obs.ask = watch
            self.during(move)
            self.made.put_back(slide=True)
            self.obs.ask = ask
            self.assertTrue(holes and all(holes), f"{move}: {holes.count(False)} of {len(holes)} steps left a gap")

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

    def test_any_two_sources_can_be_a_and_b(self):
        before = self.obs.places()
        self.during("split", a="Camera", b="Game")
        camera, game = self.obs.find(3)["sceneItemTransform"], self.obs.find(2)["sceneItemTransform"]
        self.assertEqual((camera["positionX"], game["positionX"], camera["scaleX"]), (480.0, 1440.0, -0.5), "and a flipped camera stays flipped")
        self.made.put_back(slide=True)
        self.assertEqual(self.obs.places(), before)
        self.lists(a="Game", b="Game")
        with self.assertRaisesRegex(ValueError, "same source"):
            self.made.check("split")

    def test_each_scene_has_its_own_list(self):
        self.made.save({"scene": "Chatting", "rows": [{"name": "React to this", "move": "pip", "a": "Camera", "b": "Media"}]})
        self.assertIn("react-to-this", self.made.names())
        with self.assertRaisesRegex(ValueError, "Gaming has no move called react-to-this"):
            self.made.check("react-to-this")
        self.made.save({"scene": "Gaming", "rows": [{"name": "react-to-this", "move": "split", "a": "Game", "b": "Media", "side": "right"}]})
        found = self.obs.run(lambda obs: self.made.go(obs, "react-to-this", self.made.config()))
        self.assertEqual((found["move"], self.obs.find(2)["sceneItemTransform"]["positionX"]), ("split", 1440.0), "this scene's own meaning of the name")
        self.made.put_back()
        self.assertEqual(self.made.sources("Chatting")["scene"], "Chatting")
        self.assertEqual(self.made.sources("Gone")["scene"], "Gaming")
        self.made.save({"scene": "Gaming", "rows": []})
        self.assertNotIn("Gaming", self.made.config()["scenes"])
        for bad in ([{"name": "back", "move": "split"}], [{"name": "x", "move": "split"}, {"name": "x", "move": "pip"}], [{"name": "y", "move": "sideways"}]):
            with self.assertRaises(ValueError):
                self.made.save({"scene": "Gaming", "rows": bad})

    def test_swiping_goes_through_the_feed_like_flicking_a_phone(self):
        for way in ("up", "up", "up", "down"):
            self.made.swipe(way)
        self.assertEqual([(a, b, d) for a, b, _, d, _ in self.obs.swiped],
                         [("Gaming", "Chatting", "up"), ("Chatting", "Break", "up"), ("Break", "Gaming", "up"), ("Gaming", "Break", "down")])
        self.assertEqual({(t, ms) for _, _, t, _, ms in self.obs.swiped}, {("Slide", 500)})
        self.assertEqual((self.obs.transition, self.obs.duration), ("Fade", 300), "and your own transition is back afterwards")
        self.assertEqual(self.obs.kept["Slide"], (1500, "left"), "and Slide is as it was, down to its direction and time")

    def test_swiping_with_slide_already_chosen_leaves_it_as_it_was_too(self):
        self.obs.transition, self.obs.duration, self.obs.direction = "Slide", 1500, "left"
        self.made.swipe("up")
        self.assertEqual((self.obs.transition, self.obs.duration, self.obs.direction), ("Slide", 1500, "left"))

    def test_swiping_keeps_to_the_scenes_ticked_or_goes_where_named(self):
        self.made.save({"feed": ["Gaming", "Break"], "swipeMs": 400, "on": True})
        self.made.swipe("left")
        self.assertEqual(self.obs.scene, "Break")
        self.assertEqual(self.made.chat("!move", "swipe right chatting", {"moderator"}), "")
        self.assertEqual(self.obs.scene, "Chatting")
        self.made.start("swipe-up")
        self.assertEqual(self.obs.scene, "Gaming", "from outside the feed it starts at the top")
        self.assertIn("swipe up, down", self.made.chat("!move", "swipe sideways", {"moderator"}))

    def test_a_swipe_has_an_edge_on_the_side_that_leads_in(self):
        for way, side in (("up", "top"), ("down", "bottom"), ("left", "left"), ("right", "right")):
            seen = []
            self.made.show_edge = lambda lines: seen.append((list(lines), len(self.obs.swiped)))
            before = len(self.obs.swiped)
            self.made.swipe(way)
            self.assertEqual(seen[0], ([{"lip": side}], before), "drawn before the scene changes")
            self.assertEqual(seen[-1], ([], before + 1), "and gone once it has")

    def test_picture_in_picture_has_a_frame_round_the_small_one(self):
        seen = []
        self.made.show_edge = lambda lines: seen.append(list(lines))
        self.during("pip")
        frames = [lines[0]["box"] for lines in seen if lines and "box" in lines[0]]
        self.assertEqual(len(frames), moves.STEPS)
        self.assertLess(frames[0][2], frames[-1][2], "it grows with the picture")
        left, top, wide, high = frames[-1]
        self.assertAlmostEqual(left + wide + 0.015, 1.0, places=3)
        self.assertEqual((wide, high), (0.28, 0.28))
        seen.clear()
        self.made.put_back(slide=True)
        self.assertTrue(seen[0][0]["box"] and seen[-1] == [], "it leaves with it, and nothing is left behind")

    def test_without_a_slide_transition_it_says_how_to_add_one(self):
        self.obs.transitions = [("Fade", "fade_transition")]
        self.made.swipe("up")
        self.assertIn("choose Slide", self.made.problem)
        self.assertEqual((self.obs.scene, self.obs.swiped), ("Gaming", []))
        self.assertFalse(self.made.sources()["slide"])

    def stage_up(self, **more):
        self.made.save({"scene": "Gaming", "stage": dict({"main": "Game", "camera": "Camera"}, **more)})

    def test_the_camera_drops_into_any_of_the_nine_spots_and_stays(self):
        self.stage_up(size=25)
        for spot, (across, down) in moves.SPOTS.items():
            self.made.camera(spot)
            x, y, wide, high, turn = moves.rect(self.obs.find(3)["sceneItemTransform"])
            self.assertEqual((wide, round(high), turn), (480.0, 270, 0), spot)
            self.assertEqual((x, round(y, 1)), ((268.8, 960.0, 1651.2)[across], (163.8, 540.0, 916.2)[down]), spot)
            self.assertEqual((self.made.stage("Gaming")["spot"], self.made.problem), (spot, ""))
        self.assertEqual(self.obs.find(3)["sceneItemTransform"]["scaleX"], -0.5, "a flipped camera stays flipped")

    def test_it_is_picked_up_carried_and_dropped(self):
        self.stage_up()
        edge, places = [], []
        self.made.show_edge = lambda lines: edge.append(lines[0] if lines else None)
        ask = self.obs.ask

        def watch(kind, data=None):
            if kind == "SetSceneItemTransform":
                places.append(dict(data["sceneItemTransform"]))
            return ask(kind, data)
        self.obs.ask = watch
        self.made.camera("top-left")
        self.assertEqual([bool(e["held"]) for e in edge[:-1]], [True] * (moves.LIFT + moves.CARRY) + [False] * moves.DROP)
        self.assertIsNone(edge[-1], "and the pointer lets go")
        widths = [p["boundsWidth"] for p in places]
        self.assertGreater(widths[moves.LIFT - 1], widths[0], "bigger as it is lifted")
        self.assertLess(min(widths[-moves.DROP:]), widths[-1], "and a small bounce as it lands")
        self.assertLess(min(p["rotation"] for p in places), -2, "leaning the way it goes")
        self.assertEqual(places[-1]["rotation"], 0)

    def test_a_move_with_no_a_of_its_own_moves_the_main_content_and_the_camera_stays_on_top(self):
        self.stage_up()
        self.obs.ask("SetSceneItemIndex", {"sceneItemId": 3, "sceneItemIndex": 0})
        self.made.save({"scene": "Gaming", "rows": [{"name": "split", "move": "split", "a": "", "b": "Media"}]})
        self.made.start("split")
        self.assertEqual(self.made.problem, "")
        self.assertEqual(self.obs.find(2)["sceneItemTransform"]["positionX"], 480.0)
        self.assertGreater(self.obs.find(3)["sceneItemIndex"], max(self.obs.find(1)["sceneItemIndex"], self.obs.find(2)["sceneItemIndex"]))

    def test_a_camera_placed_by_hand_is_not_put_back_by_a_layout(self):
        self.stage_up()
        self.during("split", a="Camera", b="Media")
        self.made.camera("top")
        where = self.obs.find(3)["sceneItemTransform"]["positionY"]
        self.made.back()
        self.assertEqual(self.obs.find(3)["sceneItemTransform"]["positionY"], where)

    def test_the_main_content_can_fill_the_screen_and_chat_can_place_the_camera(self):
        self.stage_up()
        self.obs.find(2)["sceneItemTransform"].update(width=960.0, height=540.0)
        self.made.fill_screen()
        self.assertEqual(moves.rect(self.obs.find(2)["sceneItemTransform"])[:4], (960.0, 540.0, 1920, 1080))
        self.made.save({"on": True})
        self.assertEqual(self.made.chat("!move", "cam bottom left", {"moderator"}), "")
        self.assertEqual(self.made.stage("Gaming")["spot"], "bottom-left")
        self.assertEqual(self.made.chat("!move", "cam center", {"broadcaster"}), "")
        self.assertEqual(self.made.stage("Gaming")["spot"], "middle")
        self.assertIn("one of", self.made.chat("!move", "cam sideways", {"broadcaster"}))
        with self.assertRaisesRegex(ValueError, "two different"):
            self.stage_up(camera="Game")

    def test_two_sources_moving_together_are_moved_in_the_same_frame(self):
        self.during("split")
        self.assertEqual(self.obs.batches, [["SetSceneItemTransform"] * 2] * moves.STEPS)

    def test_a_slow_obs_skips_ahead_instead_of_taking_longer(self):
        ticks = [0.0]
        self.made.clock = lambda: ticks[0]
        self.made.sleep = lambda seconds: ticks.__setitem__(0, ticks[0] + max(seconds, 0.1))      # each answer takes a tenth
        self.during("split")
        self.assertLess(len(self.obs.batches), 10)
        self.assertLess(ticks[0], moves.SLIDE + 0.25, "not 36 steps of a tenth each")
        self.assertEqual(self.obs.find(2)["sceneItemTransform"]["positionX"], 480.0, "and it still arrives")

    def test_a_scene_gone_from_obs_does_not_stop_the_others_being_put_back(self):
        before = self.obs.places()
        self.made.start("split")
        self.made.remember("Old name", {"name": "split", "items": [], "seam": None})
        self.made.remember("Gaming", self.made.layouts()["Gaming"])
        self.assertTrue(self.made.put_back())
        self.assertEqual((self.obs.places(), self.made.layouts()), (before, {}))
        self.assertIn("Old name is no longer a scene", self.made.problem)

    def test_what_you_moved_by_hand_is_left_where_you_put_it(self):
        before = self.obs.places()
        self.made.start("split")
        self.obs.find(1)["sceneItemTransform"].update(positionX=321.0, positionY=123.0)
        self.made.back()
        self.assertEqual(self.obs.find(1)["sceneItemTransform"]["positionX"], 321.0)
        self.assertEqual(self.obs.places()["Game"], before["Game"], "the rest still goes back")
        self.assertIn("Media in Gaming had been moved by hand", self.made.problem)

    def test_a_hand_moved_source_is_where_it_goes_back_to_after_the_next_move(self):
        self.made.start("split")
        self.obs.find(2)["sceneItemTransform"].update(positionX=700.0)
        self.made.start("stack")
        self.made.back()
        self.assertEqual(self.obs.find(2)["sceneItemTransform"]["positionX"], 700.0)

    def test_a_move_can_send_the_camera_somewhere_and_back_returns_it(self):
        self.stage_up()
        before = self.obs.places()
        self.lists(cam="top-right")
        self.made.start("split")
        x, y = moves.rect(self.obs.find(3)["sceneItemTransform"])[:2]
        self.assertEqual((x, round(y, 1)), (1651.2, 163.8))
        self.assertGreater(self.obs.find(3)["sceneItemIndex"], self.obs.find(1)["sceneItemIndex"])
        self.made.start("pip")
        self.made.back()
        self.assertEqual((self.obs.places(), self.made.problem), (before, ""))

    def test_one_go_sets_a_scene_up(self):
        self.made.save({"scene": "Gaming", "rows": []})
        self.made.setup("Gaming", "Game", "Media")
        self.assertEqual([(r["name"], r["a"], r["b"]) for r in self.made.config()["scenes"]["Gaming"]], [(m, "", "Media") for m in moves.MOVES])
        self.made.setup("Gaming", "Game", "Media")
        self.assertEqual(len(self.made.config()["scenes"]["Gaming"]), len(moves.MOVES), "nothing is added twice")
        with self.assertRaisesRegex(ValueError, "two different"):
            self.made.setup("Gaming", "Game", "Game")
        self.made.save({"rename": "Gaming", "to": "Playing"})
        self.assertEqual((list(self.made.config()["scenes"]), self.made.stage("Playing")["main"]), (["Playing"], "Game"))
        self.made.save({"forget": "Playing"})
        self.assertEqual(self.made.config()["scenes"], {})

    def alert_up(self):
        """An alerts source over the whole canvas, in the scene, and the camera set up beside the game."""
        self.stage_up()
        self.obs.items.append(item(4, "SM Bit Alerts", 3, width=1920.0, height=1080.0))
        return "http://127.0.0.1:8920/o/bit"

    def where_camera(self):
        return moves.rect(self.obs.find(3)["sceneItemTransform"])

    def test_the_camera_steps_out_of_the_way_of_an_alert_and_comes_back(self):
        url = self.alert_up()
        start = self.where_camera()
        card = [0.55, 0.5, 0.4, 0.45]                                  # bottom right, over the camera
        self.made.dodge(url, card)
        x, y, wide, high, _ = self.where_camera()
        self.assertNotEqual((x, y), start[:2])
        left, top, right, bottom = x - wide / 2, y - high / 2, x + wide / 2, y + high / 2
        self.assertTrue(right < 0.55 * 1920 or bottom < 0.5 * 1080 or left > 0.95 * 1920 or top > 0.95 * 1080, "clear of the card")
        self.assertEqual((wide, high), start[2:4], "the same size")
        self.made.dodge(url, None)
        self.assertEqual(self.where_camera()[:4], start[:4], "and back where it was when the card is gone")
        self.assertEqual(self.made.stage("Gaming")["spot"], "bottom-right", "its own spot is never changed")

    def test_the_camera_is_left_alone_when_it_is_not_under_the_alert(self):
        url = self.alert_up()
        self.made.camera("top-left")
        before = self.obs.batches[:], self.where_camera()
        self.made.dodge(url, [0.55, 0.5, 0.4, 0.45])
        self.assertEqual(self.where_camera(), before[1])
        self.made.save({"dodge": False})
        self.made.camera("bottom-right")
        self.made.dodge(url, [0.55, 0.5, 0.4, 0.45])
        self.assertEqual(self.where_camera()[:2], (1651.2, 916.2), "and it can be switched off")

    def test_an_alert_that_is_not_in_the_scene_showing_moves_nothing(self):
        url = self.alert_up()
        self.obs.find(4)["sceneItemEnabled"] = False
        before = self.where_camera()
        self.made.dodge(url, [0.55, 0.5, 0.4, 0.45])
        self.made.dodge("http://elsewhere/", [0.55, 0.5, 0.4, 0.45])
        self.assertEqual(self.where_camera(), before)

    def test_it_stays_put_if_somebody_moves_it_while_the_alert_plays(self):
        url = self.alert_up()
        self.made.dodge(url, [0.55, 0.5, 0.4, 0.45])
        self.obs.find(3)["sceneItemTransform"].update(positionX=700.0, positionY=300.0)
        self.made.dodge(url, None)
        self.assertEqual(self.obs.find(3)["sceneItemTransform"]["positionX"], 700.0)

    def test_one_alert_after_another_keeps_the_first_place_to_go_back_to(self):
        url = self.alert_up()
        start = self.where_camera()
        self.made.dodge(url, [0.55, 0.5, 0.4, 0.45])
        first = self.where_camera()
        spot_blocked = [first[0] / 1920 - 0.14, first[1] / 1080 - 0.17, 0.28, 0.34]     # the next one lands where it went
        self.made.dodge(url, spot_blocked)
        self.assertNotEqual(self.where_camera()[:2], first[:2])
        self.made.dodge(url, None)
        self.assertEqual(self.where_camera()[:4], start[:4])

    def second_alert(self):
        self.obs.items.append(item(5, "SM Raid", 4, width=1920.0, height=1080.0))
        return "http://127.0.0.1:8920/o/raid"

    def test_the_camera_stays_away_while_any_card_is_still_showing(self):
        first, start = self.alert_up(), None
        second = self.second_alert()
        start = self.where_camera()
        under = [0.55, 0.5, 0.4, 0.45]
        self.made.dodge(first, under)
        away = self.where_camera()
        self.assertNotEqual(away[:2], start[:2])
        self.made.dodge(second, [away[0] / 1920 - 0.1, away[1] / 1080 - 0.1, 0.2, 0.2])      # lands where the camera went
        both = self.where_camera()
        self.assertNotEqual(both[:2], away[:2], "out of the way of both")
        self.made.dodge(first, None)
        self.assertNotEqual(self.where_camera()[:2], start[:2], "the second card is still up, so the camera does not go back under it")
        self.made.dodge(second, None)
        self.assertEqual(self.where_camera()[:4], start[:4], "and it goes back once the last has gone")

    def test_a_card_that_is_never_taken_down_stops_holding_the_camera_away(self):
        url = self.alert_up()
        start = self.where_camera()
        now = [100.0]
        self.made.clock = lambda: now[0]
        self.made.dodge(url, [0.55, 0.5, 0.4, 0.45])
        self.assertNotEqual(self.where_camera()[:2], start[:2])
        now[0] += moves.CLAIM_FOR - 1
        self.made.settle()
        self.assertNotEqual(self.where_camera()[:2], start[:2], "still claimed")
        now[0] += 2
        self.made.settle()
        self.assertEqual(self.where_camera()[:4], start[:4], "the claim lapsed, so the camera is back")

    def test_saying_again_that_a_card_is_there_keeps_the_claim_without_moving_anything(self):
        url = self.alert_up()
        now = [100.0]
        self.made.clock = lambda: now[0]
        card = [0.55, 0.5, 0.4, 0.45]
        self.made.dodge(url, card)
        asked, moved = len(self.obs.sent), self.where_camera()
        for _ in range(3):
            now[0] += 5
            self.made.dodge(url, card)
        self.assertEqual((len(self.obs.sent), self.where_camera()), (asked, moved), "asking OBS nothing more")
        now[0] += 5
        self.made.settle()
        self.assertEqual(self.where_camera(), moved, "and it is still out of the way")
        now[0] += moves.CLAIM_FOR + 1
        self.made.settle()
        self.assertEqual(self.made.claims, {})

    def overlap(self, one, two):
        a, b = moves.rect(one), moves.rect(two)
        return max(0, min(a[0] + a[2] / 2, b[0] + b[2] / 2) - max(a[0] - a[2] / 2, b[0] - b[2] / 2)) * \
            max(0, min(a[1] + a[3] / 2, b[1] + b[3] / 2) - max(a[1] - a[3] / 2, b[1] - b[3] / 2))

    def test_other_sources_step_aside_too_and_never_onto_each_other(self):
        url = self.alert_up()
        self.obs.items.append(item(6, "Chat", 5, positionX=1400.0, positionY=900.0, width=300.0, height=200.0, alignment=0, sourceWidth=300, sourceHeight=200))
        self.stage_up(dodgers=["Chat"])
        before = [moves.rect(self.obs.find(i)["sceneItemTransform"]) for i in (3, 6)]
        self.made.dodge(url, [0.55, 0.5, 0.4, 0.45])
        camera, chat = (self.obs.find(i)["sceneItemTransform"] for i in (3, 6))
        card = (0.55 * 1920, 0.5 * 1080, 0.4 * 1920, 0.45 * 1080)
        for moved in (camera, chat):
            x, y, wide, high, _ = moves.rect(moved)
            self.assertTrue(x + wide / 2 <= card[0] or y + high / 2 <= card[1] or x - wide / 2 >= card[0] + card[2] or y - high / 2 >= card[1] + card[3])
        self.assertNotEqual((moves.rect(camera)[:2], moves.rect(chat)[:2]), (before[0][:2], before[1][:2]))
        self.assertNotEqual(moves.rect(chat)[:2], before[1][:2], "the second one moved as well as the camera")
        self.assertEqual(self.overlap(camera, chat), 0, "not one on top of the other")
        self.made.dodge(url, None)
        self.assertEqual([moves.rect(self.obs.find(i)["sceneItemTransform"])[:4] for i in (3, 6)], [b[:4] for b in before])

    def test_a_source_in_obs_can_be_one_the_camera_keeps_clear_of_whenever_it_shows(self):
        self.obs.items.append(item(7, "Poll", 6, positionX=1650.0, positionY=900.0, width=500.0, height=300.0, alignment=0, sourceWidth=500, sourceHeight=300))
        self.stage_up()
        start = self.where_camera()
        self.made.poll(self.obs)
        self.assertEqual(self.where_camera(), start, "nothing is told to keep clear of yet")
        self.made.save({"keepClearSources": ["Poll", "Poll"]})
        self.assertEqual(self.made.config()["keepClearSources"], ["Poll"])
        self.made.poll(self.obs)
        self.assertNotEqual(self.where_camera()[:2], start[:2])
        self.assertEqual(self.overlap(self.obs.find(3)["sceneItemTransform"], self.obs.find(7)["sceneItemTransform"]), 0)
        self.obs.find(7)["sceneItemEnabled"] = False
        self.made.poll(self.obs)
        self.assertEqual(self.where_camera()[:4], start[:4], "and back when it goes")
        with self.assertRaises(ValueError):
            self.made.save({"keepClearSources": "Poll"})

    def test_another_program_can_claim_part_of_the_screen(self):
        self.stage_up()
        start = self.where_camera()
        self.made.claim("streamer.bot", [0.55, 0.5, 0.4, 0.45], 30)
        self.assertNotEqual(self.where_camera()[:2], start[:2])
        self.made.claim("streamer.bot", None)
        self.assertEqual(self.where_camera()[:4], start[:4])
        for bad in (("", [0, 0, 1, 1], 5), ("x", [0, 0, 1], 5), ("x", [0, 0, 1, 2], 5), ("x", [0, 0, 1, 1], 0), ("x", [0, 0, 1, 1], True)):
            with self.assertRaises(ValueError):
                self.made.claim(*bad)

    def test_one_scenes_camera_rules_can_be_copied_to_others(self):
        self.made.save({"scene": "Gaming", "stage": {"main": "Game", "camera": "Camera", "size": 30, "dodgers": ["Chat"]}})
        self.made.save({"scene": "Chatting", "stage": {"main": "Camera"}})
        self.made.save({"copyStage": {"from": "Gaming", "to": ["Chatting", "Break"]}})
        chatting, rest = self.made.stage("Chatting"), self.made.stage("Break")
        self.assertEqual((chatting["camera"], chatting["size"], chatting["dodgers"]), ("Camera", 30, ["Chat"]))
        self.assertEqual(chatting["main"], "", "its main content was the very source that is now the camera")
        self.assertEqual((rest["camera"], rest["main"]), ("Camera", ""))
        with self.assertRaises(ValueError):
            self.made.save({"copyStage": {"from": "Gaming", "to": "Break"}})
        with self.assertRaises(ValueError):
            self.made.save({"scene": "Gaming", "stage": {"dodgers": ["Game"]}})

    def test_a_scenes_picture_comes_from_obs_and_only_a_real_one_is_passed_on(self):
        self.assertEqual(self.made.preview("Gaming"), "data:image/jpeg;base64,/9j/4AAQ")
        self.assertEqual(self.made.preview("Break"), "data:image/jpeg;base64,/9j/4AAQ", "OBS may call a jpeg a jpg")
        self.assertEqual(self.made.preview("Chatting"), "", "a png, or anything else, is not shown")
        for bad in ("data:image/jpeg;base64,/9j/4AAQ\" onerror=\"x", "data:text/html;base64,PGh0bWw+", "/9j/4AAQ)", ""):
            self.assertEqual(moves.jpeg(bad), "", bad)
        with self.assertRaisesRegex(ValueError, "no scene called"):
            self.made.preview("Nowhere")

    def test_overlays_the_camera_keeps_clear_of_are_kept_and_checked(self):
        self.made.save({"keepClear": ["b", "a", "a"]})
        self.assertEqual(self.made.config()["keepClear"], ["a", "b"])
        for bad in ("a", [1], ["x" * 81], [""], ["a"] * 61):
            with self.assertRaises(ValueError):
                self.made.save({"keepClear": bad})
        self.assertEqual(self.made.config()["keepClear"], ["a", "b"])

    def test_if_obs_goes_away_the_note_is_kept_and_used_later(self):
        before = self.obs.places()
        self.during("squeeze")
        self.obs.away = True
        self.assertFalse(self.made.put_back())
        self.assertIn("put back yet", self.made.problem)
        again = moves.Moves(self.made.settings, Document(self.where / "moves.json"), self.obs, sleep=lambda s: None, background=False)
        self.obs.away = False
        self.assertTrue(again.put_back())
        self.assertEqual(self.obs.places(), before)

    def test_a_move_stays_until_something_else_is_asked_for(self):
        before = self.obs.places()
        self.made.start("split")
        split = self.obs.places()
        self.assertNotEqual(split, before)
        self.assertEqual((self.made.playing, self.made.problem), (None, ""))
        self.assertEqual(self.made.status()["moved"], {"Gaming": "split"})
        self.made.back()
        self.assertEqual((self.obs.places(), self.made.status()["moved"]), (before, {}))

    def test_one_layout_goes_straight_to_the_next_and_back_is_still_the_start(self):
        before = self.obs.places()
        for move in ("split", "stack", "pip", "squeeze", "split", "pip", "split"):
            self.made.start(move)
            self.assertEqual((self.made.status()["moved"], self.made.problem), ({"Gaming": move}, ""), move)
        self.assertEqual(self.obs.find(2)["sceneItemTransform"]["positionX"], 480.0)
        self.made.back()
        self.assertEqual(self.obs.places(), before)

    def test_moving_on_does_not_pass_through_where_it_started(self):
        self.made.start("split")
        seen = []
        ask = self.obs.ask

        def watch(kind, data=None):
            answer = ask(kind, data)
            if kind == "SetSceneItemTransform" and data["sceneItemId"] == 2:
                seen.append(moves.rect(self.obs.find(2)["sceneItemTransform"])[:4])
            return answer
        self.obs.ask = watch
        self.made.start("stack")
        self.assertEqual(len(seen), moves.STEPS)
        self.assertTrue(all(wide <= 1920 and high <= 1080 and (wide, high) != (1920, 1080) for _, _, wide, high in seen), "never full screen on the way")

    def test_what_the_new_layout_does_not_use_is_put_back(self):
        before = self.obs.places()
        self.made.start("split")
        self.lists(b="Camera")
        self.made.start("split")
        self.assertEqual(self.obs.places()["Media"], before["Media"])
        self.assertEqual([one["name"] for one in self.made.layouts()["Gaming"]["items"]], ["Game", "Camera"])

    def test_a_timed_move_returns_to_the_layout_before_it(self):
        self.made.start("split")
        split = self.obs.places()
        ended = threading.Event()
        ended.wait = lambda timeout=None: False            # the time passes at once
        self.made.play("stack", self.made.config(), 5, ended, False)
        self.assertEqual((self.obs.places(), self.made.status()["moved"]), (split, {"Gaming": "split"}))
        self.made.back()
        before = self.obs.places()
        self.made.play("stack", self.made.config(), 5, ended, False)
        self.assertEqual((self.obs.places(), self.made.status()["moved"]), (before, {}), "or to where it started, if it was the first")

    def test_swiping_away_leaves_the_layout_and_its_edge_behind(self):
        self.made.start("split")
        split = self.obs.places()
        seen = []
        self.made.show_edge = lambda lines: seen.append(list(lines))
        self.made.swipe("up")
        self.assertEqual((self.obs.places(), self.made.status()["moved"]), (split, {"Gaming": "split"}))
        self.assertEqual((seen[-1], self.made.showing), ([], "Chatting"))
        self.made.swipe("down")
        self.assertEqual(seen[-1], [{"flat": False, "before": False, "at": 0.5}], "and the edge is there again on return")
        self.assertEqual(self.made.standing(), {"Gaming": seen[-1]})

    def test_nothing_moves_when_the_game_is_not_in_the_scene(self):
        self.lists(a="Elsewhere")
        before = self.obs.places()
        self.made.start("split", 3)
        self.assertEqual(self.obs.places(), before)
        self.assertIn("not in the scene", self.made.problem)

    def test_a_source_with_no_picture_is_named_and_obs_is_not_blamed(self):
        self.obs.find(2)["sceneItemTransform"].update(sourceWidth=0, sourceHeight=0, width=0.0, height=0.0)
        before = self.obs.places()
        with self.assertRaisesRegex(ValueError, "Game has no picture"):
            self.made.check("split")
        self.made.start("split", 3)
        self.assertIn("Game has no picture", self.made.problem)
        self.assertNotIn("WebSocket", self.made.problem)
        self.assertEqual(self.obs.places(), before)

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
