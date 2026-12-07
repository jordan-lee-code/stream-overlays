"""The central record, and the live versions of overlays that are played from it."""
import json
import threading
from pathlib import Path

import ledger
from test_app import AppCase
from test_dataset import Socket


def chat(text, name="viewer", **tags):
    return {"data": {"text": text, "nick": name, "displayName": name, "emotes": [{"name": "x"}], "badges": [], "tags": tags}}


class Record(AppCase):
    def setUp(self):
        super().setUp()
        self.path = Path(self.folder()) / "ledger.jsonl"
        self.now = 1000.0
        self.record = ledger.Ledger(self.path, lambda: self.now)

    def test_what_counts_is_written_and_ordinary_chat_is_not(self):
        self.record.record("cheer-latest", {"name": "Bo", "amount": 5})
        self.record.record("message", chat("!goals add subs 2", "Bo"))
        self.record.record("message", chat("my secret thoughts", "Cass"))
        self.record.record("message", chat("and more of them", "Cass"))
        self.record.record("delete-message", {"msgId": "1"})
        self.record.record("message", chat("cheer100 hi", "Cass", bits="100"))
        kept = self.record.since(0)
        self.assertEqual([f["listener"] for f in kept], ["cheer-latest", "message", "message", "message"])
        self.assertEqual((kept[2]["event"]["data"]["text"], kept[2]["event"]["data"]["nick"]), ("", "Cass"), "only that they spoke")
        self.assertNotIn("secret", self.path.read_text())

    def test_it_is_read_back_and_survives_a_torn_line(self):
        self.record.record("cheer-latest", {"amount": 1})
        with self.path.open("a") as out:
            out.write('{"n": 9, "at": ')
        again = ledger.Ledger(self.path, lambda: self.now)
        self.assertEqual(len(again.since(0)), 1)
        self.assertEqual(again.record("cheer-latest", {"amount": 2}), 2)

    def test_what_is_for_one_overlay_is_only_for_it(self):
        self.record.record("widget-button", {"field": "a"}, to="one")
        self.assertEqual((len(self.record.since(0, to="one")), len(self.record.since(0, to="two")), len(self.record.since(0))), (1, 0, 0))


class LiveVersions(AppCase):
    def listeners(self, ident):
        return [f["listener"] for f in self.app.facts_for(ident)]

    def join(self, ident):
        socket = Socket()
        client = self.app.hub.join(socket, ident)
        client.replay = lambda: self.app.facts_for(ident)
        self.app.hub.ready(client)
        return socket, client

    def told(self, socket, count):
        for _ in range(100):
            if len(socket.got) >= count:
                break
            threading.Event().wait(0.02)
        return socket.got

    def test_one_added_halfway_through_is_played_everything_then_follows_along(self):
        self.app.hub.publish("cheer-latest", {"name": "early", "amount": 40})
        ident = self.add("live-stream-goals")
        socket, client = self.join(ident)
        self.app.hub.publish("cheer-latest", {"name": "late", "amount": 2})
        got = self.told(socket, 2)
        self.assertEqual((got[0]["t"], [f["event"]["name"] for f in got[0]["facts"]]), ("ledger", ["early"]))
        self.assertEqual((got[1]["event"]["name"], got[1]["n"]), ("late", got[0]["facts"][0]["n"] + 1))
        self.app.hub.leave(client)

    def test_per_stream_or_until_started_again(self):
        stream, long = self.add("live-sub-goals"), self.add("live-subathon")
        self.app.hub.publish("subscriber-latest", {"name": "a", "tier": "1000"})
        self.app.dataset.reset()
        self.app.hub.publish("subscriber-latest", {"name": "b", "tier": "1000"})
        self.assertEqual((len(self.listeners(stream)), len(self.listeners(long))), (1, 2))
        self.ask(f"/api/overlays/{long}", {"settings": {"keepFor": "stream"}})
        self.assertEqual(len(self.listeners(long)), 1)
        self.ask(f"/api/overlays/{long}", {"settings": {}})
        self.assertEqual(self.ask(f"/api/overlays/{long}/again", {})[0], 200)
        self.assertEqual(self.listeners(long), [])
        self.assertEqual(self.ask(f"/api/overlays/{self.add()}/again", {})[0], 400)

    def test_its_buttons_and_commands_are_its_own_and_are_remembered(self):
        one, two = self.add("live-stream-goals"), self.add("live-stream-goals")
        self.app.press(one, "btnReset")
        self.app.command(one, "!goals add subs 1")
        self.assertEqual((self.listeners(one), self.listeners(two)), (["widget-button", "message"], []))

    def test_a_count_put_right_is_passed_on(self):
        ident = self.add("live-stream-goals")
        self.ask("/api/totals", {"correct": {"subs": 12}})
        self.assertEqual(self.app.facts_for(ident)[-1]["event"]["data"]["text"], "!goals set subs 12")

    def test_a_stream_that_begins_takes_in_what_was_waiting_everywhere(self):
        self.app.hub.publish("cheer-latest", {"name": "Bo", "amount": 30})
        self.app.history.began()
        self.app.dataset.tick()
        self.assertEqual(self.app.history.streams[-1]["bits"], 30)
        row = self.app.tally.people["bo"]
        self.assertEqual((row["bits"], row["now"]["bits"]), (30, 30), "once all along, and in this stream")

    def test_any_overlay_with_a_live_version_can_be_turned_in_place(self):
        ident = self.add("stream-goals")
        self.ask(f"/api/overlays/{ident}", {"settings": {"themePreset": "midnight", "resetMode": "load", "targetSubs": 9}})
        listed = next(o for o in self.ask("/api/state")[1]["overlays"] if o["id"] == ident)
        self.assertEqual(listed["liveForm"], "live-stream-goals")
        self.assertEqual(self.ask(f"/api/overlays/{ident}/live", {})[0], 200)
        made = self.app.instance(ident)
        self.assertEqual((made["overlay"], made["settings"]), ("live-stream-goals", {"themePreset": "midnight"}))
        self.assertEqual(self.app.live_field_data(made)["resetMode"], "manual")
        self.assertEqual(self.app.live_field_data(made)["targetSubs"], 9, "its goals became the shared ones, none having been set")
        page = self.ask(f"/o/{ident}")[1]
        self.assertIn(b"/web/replay.js", page)
        self.assertNotIn(b"/web/shim.js", page)
        self.assertIn(b"/web/shim.js", self.ask(f"/o/{ident}?preview=1")[1])

    def test_live_stream_goals_takes_its_goals_from_this_stream(self):
        ident = self.add("live-stream-goals")
        before = self.app.instance(ident)["rev"]
        self.ask("/api/totals", {"goals": {"subs": {"target": 80, "step": 5}, "follow": True}})
        values = self.app.live_field_data(self.app.instance(ident))
        self.assertEqual((values["targetSubs"], values["raiseSubs"], values["growthSubs"], values["targetBits"]), (80, 5, 1, 5000))
        self.assertIn(ident, self.app.followers())
        self.ask("/api/totals", {"correct": {"subsTarget": 12}})
        self.assertEqual(self.app.live_field_data(self.app.instance(ident))["targetSubs"], 12)
        for _ in range(100):
            if self.app.instance(ident)["rev"] != before:
                break
            threading.Event().wait(0.02)
        self.assertNotEqual(self.app.instance(ident)["rev"], before, "open ones load again")
        self.ask("/api/totals", {"goals": {"follow": False}})
        self.assertNotIn(ident, self.app.followers())

    def test_only_what_the_app_does_not_already_cover_is_offered(self):
        found = self.ask("/api/state")[1]
        offered = {o["name"] for o in found["library"] if not o["replaced"]}
        for gone in ("stream-goals", "sub-goals", "unified-bar", "counter", "task-list", "reminder", "subathon", "chat-poll", "spot-the-lie"):
            self.assertNotIn(gone, offered)
        for kept in ("live-bar", "live-counter", "live-task-list", "live-reminder", "camera", "socials-bar", "alert-box", "live-chat-poll", "live-spot-the-lie", "giveaway-wheel"):
            self.assertIn(kept, offered)
        self.assertEqual([o["title"] for o in found["library"] if o["title"].startswith("Live ")], [])
        self.add("stream-goals")                                 # one already added, or restored from a backup, still works

    def test_tidying_never_takes_what_a_long_count_is_built_from(self):
        counter = self.ask("/api/overlays", {"overlay": "live-counter"})[1]["id"]
        word = self.app.field_data(self.app.instance(counter))["command"]
        record = self.app.ledger
        say = lambda text: record.record("message", {"data": {"text": text, "nick": "me"}})
        say(word + " +")
        kept = record.facts[-1]["n"]
        most, ledger.MOST = ledger.MOST, 20
        self.addCleanup(setattr, ledger, "MOST", most)
        for number in range(60):
            say(f"!other {number}")
        record.tidy()
        self.assertEqual(len(record.facts), 20)
        self.assertEqual(record.facts[0]["n"], kept, "the counter's own command is still there")

    def test_votes_are_kept_while_a_poll_is_open_and_nothing_else_of_chat(self):
        poll = self.ask("/api/overlays", {"overlay": "live-chat-poll"})[1]["id"]
        record = self.app.ledger
        def say(text, who, boss=False):
            self.app.hub.publish("message", {"data": {"text": text, "nick": who, "badges": [{"type": "broadcaster"}] if boss else []}})
        kept = lambda: [f["event"]["data"]["text"] for f in self.app.facts_for(poll) if f["listener"] == "message" and f["event"]["data"]["text"]]
        for who in ("ann", "bea", "cal"):
            say("1", who)
        self.assertEqual(kept(), [], "no poll is open")
        say("!poll start Pizza, Tacos", "ann")                    # a viewer cannot open one
        say("pizza", "ann")
        say("!poll start 30s Pizza, Tacos", "me", boss=True)
        for text, who in (("tacos", "ann"), ("B", "bea"), ("#1", "cal"), ("i love pizza so much", "cal"), ("3", "cal"), ("hello there", "bea")):
            say(text, who)
        self.assertEqual(kept(), ["!poll start Pizza, Tacos", "!poll start 30s Pizza, Tacos", "tacos", "B", "#1"])
        now = self.app.ballot.clock
        self.app.ballot.clock = lambda: now() + 200
        say("pizza", "bea")
        self.assertEqual(kept()[-1], "#1", "the poll has long since closed")
        self.assertEqual(record.facts[-1]["n"], record.facts[-1]["n"])

    def test_two_truths_is_fed_each_step_and_keeps_the_votes_cast_on_it(self):
        ident = self.ask("/api/overlays", {"overlay": "live-spot-the-lie"})[1]["id"]
        page = self.ask(f"/o/{ident}")[1].decode()
        self.assertNotIn(self.app.games.secret(), page, "it has no key, so replaying old chat can never move the round on")
        self.app.games.save_order([{"number": 1, "username": "Ann", "letter": "B", "a": "I fly kites", "b": "I eat soap", "c": "I knit"}])
        before = len(self.app.hub.recent(200))
        self.app.games.lie_command("reset")
        self.app.games.lie_command("step")
        for text in ("b", "i knit", "hello all"):
            self.app.hub.publish("message", {"data": {"text": text, "nick": "viewer-" + text, "badges": []}})
        self.app.games.lie_command("step")
        facts = self.app.facts_for(ident)
        steps = [f["event"] for f in facts if f["listener"] == "lie-state"]
        self.assertEqual([(s["who"], s["letter"]) for s in steps], [("", ""), ("Ann", ""), ("Ann", "B")])
        self.assertEqual([f["event"]["data"]["text"] for f in facts if f["listener"] == "message" and f["event"]["data"]["text"]], ["b", "i knit"])
        self.assertEqual(len(self.app.hub.recent(200)), before, "the steps are not part of the activity list")

    def test_every_counting_overlay_has_a_live_version(self):
        bases = {made["base"] for made in self.app.library.natives().values()}
        for name in self.app.library.names():
            if self.app.library.native(name) or name in ("alert-box", "tier3-spotlight"):      # one shows events, one the roster the app already holds
                continue
            script = self.app.library.read(name, "widget.js")
            if any(f'"{kind}-latest"' in script for kind in ("subscriber", "cheer", "tip")):
                self.assertIn(name, bases)
