"""The one dataset the live overlays are drawn from: what is counted, when it starts again, and what a live overlay is told."""
import json
import threading

import dataset
import live
from test_app import AppCase


class History(dataset.Scratch.History):
    def __init__(self, clock):
        super().__init__()
        self.clock = clock

    def live(self):
        return bool(self.streams) and self.streams[-1]["ended"] is None

    def start(self):
        self.streams.append({"started": self.clock(), "ended": None})

    def end(self):
        self.streams[-1]["ended"] = self.clock()


class Counting(AppCase):
    def setUp(self):
        super().setUp()
        self.now = 1000000.0
        self.history = History(lambda: self.now)
        self.goal = None
        self.data = dataset.Dataset(dataset.Scratch.Document(), self.history, lambda: self.goal, lambda: self.now)

    def cheer(self, amount, name="Bo"):
        self.data.event("cheer-latest", {"name": name, "amount": amount})

    def goals(self):
        return self.data.snapshot()["goals"]

    def test_everything_is_counted_once(self):
        self.cheer(300, "Bo")
        self.cheer(500, "Ann")
        self.data.event("subscriber-latest", {"name": "g", "sender": "g", "bulkGifted": True, "amount": 3, "tier": "3000"})
        for who in ("a", "b", "c"):
            self.data.event("subscriber-latest", {"name": who, "sender": "g", "gifted": True, "isCommunityGift": True, "tier": "3000"})
        self.data.event("follower-latest", {"name": "new"})
        self.data.event("tip-latest", {"name": "t", "amount": 2.5, "currency": "GBP"})
        found = self.data.snapshot()
        self.assertEqual((found["totals"]["bits"], found["totals"]["subs"], found["totals"]["gifted"], found["totals"]["follows"]), (800, 3, 3, 1))
        self.assertEqual((found["top"]["bits"]["name"], found["top"]["gifts"]["total"], found["seenT3"]), ("Ann", 3, ["a", "b", "c"]))
        self.assertEqual(found["latest"], {"name": "t", "what": "Tipped GBP 2.5"})
        self.assertEqual(found["totals"]["tips"], {"GBP": 2.5})

    def test_goals_are_per_stream(self):
        self.cheer(100)                                   # while getting ready
        self.now += 600
        self.history.start()
        self.data.tick()
        self.assertEqual(self.goals()["bits"]["count"], 100, "what came in while waiting belongs to the stream")
        self.cheer(50)
        self.history.end()
        self.now += 60
        self.data.tick()
        self.assertEqual(self.goals()["bits"]["count"], 150, "still up for the end screen")
        self.now += 20 * 60
        self.data.tick()
        self.assertEqual(self.goals()["bits"]["count"], 0)
        self.cheer(7)
        self.now += 24 * 3600
        self.history.start()
        self.data.tick()
        self.assertEqual(self.goals()["bits"]["count"], 0, "what arrived a day ago does not")
        self.cheer(9)
        self.history.end()
        self.now += 3600
        self.history.start()
        self.cheer(1)
        self.assertEqual(self.goals()["bits"]["count"], 1, "a new stream starts from nothing")

    def test_a_reached_goal_steps_on_and_can_be_put_right(self):
        self.data.configure({"bits": {"target": 1000, "step": 500}, "subs": {"target": 3, "step": 0}})
        self.cheer(1700)
        self.assertEqual(self.goals()["bits"], {"count": 1700, "target": 2000})
        self.data.event("message", {"data": {"text": "!totals set bits 20", "badges": [], "tags": {"mod": "0"}}})
        self.assertEqual(self.goals()["bits"]["count"], 1700, "not for a viewer")
        for words in ("!totals set bits 2,0", "!totals set bitsgoal 90", "!totals set subs 5"):
            self.data.event("message", {"data": {"text": words, "badges": [{"type": "moderator"}]}})
        self.assertEqual(self.goals(), {"bits": {"count": 20, "target": 90}, "subs": {"count": 5, "target": 3}})
        self.history.start()
        self.data.stream["key"] = "another"
        self.data.tick()
        self.assertEqual(self.goals()["bits"], {"count": 0, "target": 1000}, "this stream's changes go with it")

    def test_the_twitch_goal_can_be_followed(self):
        self.data.configure({"follow": True})
        self.cheer(10)
        self.assertEqual(self.goals()["bits"]["count"], 10, "with no goal running, cheers count")
        self.goal = {"amount": 0}
        self.cheer(10)
        self.data.event("goal-bits", {"amount": 75})
        self.assertEqual((self.goals()["bits"]["count"], self.data.snapshot()["totals"]["bits"]), (85, 20))


class Socket:
    def __init__(self):
        self.got = []

    def send(self, text):
        self.got.append(json.loads(text))

    def close(self):
        pass


class OnTheApp(AppCase):
    def wait(self, socket, count):
        for _ in range(100):
            if len(socket.got) >= count:
                break
            threading.Event().wait(0.02)
        return socket.got

    def test_a_live_overlay_is_told_how_things_stand_and_sent_no_events(self):
        self.app.hub.publish("cheer-latest", {"name": "early", "amount": 40})
        column = self.ask("/api/overlays", {"overlay": "live-column"})[1]["id"]
        socket = Socket()
        client = self.app.hub.join(socket, column)
        client.events = False
        self.app.hub.ready(client)
        told = self.wait(socket, 1)
        self.assertEqual((told[0]["t"], told[0]["data"]["goals"]["bits"]["count"]), ("data", 40), "right from its first moment")
        self.app.hub.publish("cheer-latest", {"name": "late", "amount": 2})
        told = self.wait(socket, 2)
        self.assertEqual([m["t"] for m in told], ["data", "data"])
        self.assertEqual(told[1]["data"]["goals"]["bits"]["count"], 42)
        self.app.live.push()
        self.assertEqual(len(self.wait(socket, 2)), 2, "nothing is said twice")
        self.app.hub.leave(client)

    def test_its_page_has_no_stand_in_for_streamelements(self):
        column = self.ask("/api/overlays", {"overlay": "live-column"})[1]["id"]
        page = self.ask(f"/o/{column}")[1].decode()
        self.assertIn("/web/native.js", page)
        self.assertNotIn("shim.js", page)
        self.assertIn("StreamLook", self.ask("/web/look.js")[1].decode())
        self.assertIn("window.StreamData", self.ask("/overlay/live-bar/widget.js")[1].decode())
        fields = self.ask("/api/fields/live-bar")[1]["fields"]
        self.assertIn("slot1", fields)
        self.assertNotIn("bitsTarget", fields)
        for name in ("live-bar", "live-column", "live-goals"):
            self.assertEqual(self.ask(f"/card/{name}.png")[0], 200, name)

    def test_chat_moves_its_cards_and_the_change_is_kept_in_its_settings(self):
        bar = self.ask("/api/overlays", {"overlay": "live-bar"})[1]["id"]

        def say(text, kind="moderator"):
            self.app.hub.publish("message", {"data": {"text": text, "badges": [{"type": kind}] if kind else [], "tags": {}}})
        say("!bar add song queue 5", "")
        self.assertEqual(self.app.instance(bar)["settings"], {})
        say("!bar add song queue 5")
        self.assertEqual(self.app.instance(bar)["settings"]["slot5"], "queue")
        self.assertTrue(self.app.live.shows(bar, "queue"))
        say("!bar remove queue")
        self.assertFalse(self.app.live.shows(bar, "queue"))
        say("!bar hide")
        self.assertTrue(self.app.instance(bar)["hidden"])
        self.assertTrue(self.app.hub.standing[bar]["data"]["bar"]["hidden"])
        say("!bar reset")
        self.assertFalse(self.app.instance(bar)["hidden"])

    def test_the_dock_can_command_one(self):
        bar = self.ask("/api/overlays", {"overlay": "live-bar"})[1]["id"]
        self.app.command(bar, "!bar add clock 5")
        self.app.command(bar, "!totals set bits 33")
        self.assertEqual((self.app.instance(bar)["settings"], self.app.dataset.snapshot()["goals"]["bits"]["count"]), ({"slot5": "clock"}, 33))
        with self.assertRaises(ValueError):
            self.app.command(bar, "!other thing")

    def test_a_unified_bar_can_be_made_live_in_place(self):
        bar = self.ask("/api/overlays", {"overlay": "unified-bar"})[1]["id"]
        self.ask(f"/api/overlays/{bar}", {"settings": {"slot4": "clock", "themePreset": "midnight", "bitsTarget": 900, "direction": "down"}})
        before = self.app.url(bar)
        self.assertEqual(self.ask(f"/api/overlays/{bar}/live", {})[0], 200)
        made = self.app.instance(bar)
        self.assertEqual((made["overlay"], made["settings"], self.app.url(bar)), ("live-bar", {"direction": "down", "slot4": "clock", "themePreset": "midnight"}, before))
        self.assertEqual(self.app.dataset.config()["bits"]["target"], 900)
        self.assertEqual(self.ask(f"/api/overlays/{bar}/live", {})[0], 400)

    def test_goals_are_set_on_one_page_and_a_preview_counts_nothing(self):
        status, found = self.ask("/api/totals", {"goals": {"bits": {"target": 200, "step": 0}}, "correct": {"subs": 4}})
        self.assertEqual((status, found["goals"]["bits"]["target"], found["data"]["goals"]["subs"]["count"]), (200, 200, 4))
        status, tried = self.ask("/api/totals/preview", {"events": [["cheer-latest", {"name": "x", "amount": 5}], ["bar-queue", {"songs": [{"title": "One"}]}], ["nonsense", {}], "x"]})
        self.assertEqual((status, tried["data"]["goals"]["bits"], tried["data"]["queue"]), (200, {"count": 5, "target": 200}, [{"title": "One"}]))
        self.assertEqual(self.ask("/api/totals")[1]["data"]["totals"]["bits"], 0)

    def test_the_card_names_match_the_overlay(self):
        script = self.app.library.read("live-bar", "widget.js")
        for name in live.CARDS:
            self.assertIn(f"{name}: 1", script)
        for word, name in live.ALIASES.items():
            self.assertIn(f'{word}: "{name}"', script)
