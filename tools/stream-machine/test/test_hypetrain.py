"""Hype Trains: what Twitch says of them, the wait between, and the count towards starting one."""
import events
import hypetrain
import modaccess
import twitch
from test_app import AppCase


def iso(seconds):
    return __import__("datetime").datetime.fromtimestamp(seconds, __import__("datetime").timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.123456789Z")


class Trains(AppCase):
    def setUp(self):
        super().setUp()
        self.now = [1_800_000_000.0]
        self.train = self.app.hypetrain
        self.train.clock = lambda: self.now[0]
        self.said = []
        self.train.say = self.said.append

    def give(self, who, what="sub", amount=100):
        if what == "bits":
            self.app.hub.publish("cheer-latest", {"name": who, "amount": amount})
        elif what == "tip":
            self.app.hub.publish("tip-latest", {"name": who, "amount": 5})
        else:
            self.app.hub.publish("subscriber-latest", {"name": who, "sender": who, "bulkGifted": what == "gifts", "amount": 5 if what == "gifts" else 1})

    def event(self, level=1, total=1000, ident="t1", **more):
        return dict({"id": ident, "level": level, "total": total, "progress": 400, "goal": 1600, "type": "regular",
                     "started_at": iso(self.now[0]), "expires_at": iso(self.now[0] + 300),
                     "top_contributions": [{"user_name": "Ann", "type": "bits", "total": 500}]}, **more)

    def test_different_people_within_the_window_count(self):
        self.assertEqual(self.train.status()["phase"], "ready")
        self.give("Ann")
        self.give("ann", "bits", 500)
        self.give("Bo", "gifts")
        self.give("Cy", "bits", 99)
        self.give("Dee", "tip")
        k = self.train.status()["kickoff"]
        self.assertEqual((self.train.status()["phase"], k["count"]), ("building", 2))
        self.assertIn("2 of 3. 1 more person", self.train.words())
        self.give("Cy", "bits", 100)
        self.assertIn("waiting for Twitch", self.train.words())
        self.now[0] += 301
        self.assertEqual((self.train.status()["phase"], self.train.status()["kickoff"]["count"]), ("ready", 0))
        self.ask("/api/hypetrain", {"tips": True, "needed": 1})
        self.give("Dee", "tip")
        self.assertEqual(self.train.status()["kickoff"]["count"], 1)

    def test_a_train_runs_ends_and_twitch_says_when_the_next_may_start(self):
        self.app.history.began()
        self.app.heard("channel.hype_train.begin", self.event(all_time_high_level=6, all_time_high_total=90000))
        self.app.heard("channel.hype_train.progress", self.event(3, 5000))
        self.app.heard("channel.hype_train.progress", self.event(2, 3000))        # late
        found = self.train.status()
        self.assertEqual((found["phase"], found["train"]["level"], found["best"]["level"]), ("running", 3, 6))
        self.assertIn("level 3, 25% to the next", self.train.words())
        until = self.now[0] + 3600
        self.app.heard("channel.hype_train.end", dict(self.event(4, 7000), ended_at=iso(self.now[0]), cooldown_ends_at=iso(until)))
        found = self.train.status()
        self.assertEqual((found["phase"], round(found["until"]), found["estimated"], found["stream"]), ("cooldown", round(until), False, {"trains": 1, "level": 4}))
        self.give("Ann")
        self.assertEqual(self.train.status()["kickoff"]["count"], 0, "nothing builds during a cooldown")
        self.app.heard("channel.hype_train.progress", self.event(4, 7100))          # after its own end
        self.assertEqual(self.train.status()["phase"], "cooldown")

    def test_the_wait_over_is_said_once_only_if_wanted_and_live(self):
        self.ask("/api/hypetrain", {"say": True})
        self.app.history.began()
        self.train.twitch("channel.hype_train.end", dict(self.event(), cooldown_ends_at=iso(self.now[0] + 60)))
        self.train.tick()
        self.assertEqual(self.said, [])
        self.now[0] += 61
        self.train.tick()
        self.train.tick()
        self.assertEqual(len(self.said), 1)
        self.assertIn("3 different people within 5 minutes", self.said[0])

    def test_a_train_that_ends_unheard_is_reckoned_with_the_usual_wait(self):
        self.train.twitch("channel.hype_train.begin", self.event())
        self.now[0] += 400
        self.train.tick()
        found = self.train.status()
        self.assertEqual((found["phase"], found["estimated"]), ("cooldown", True))
        self.assertEqual(round(found["until"] - self.now[0]), 90 * 60 - 100)
        self.assertIn("about", self.train.words())
        again = hypetrain.HypeTrain(self.app.data.hypetrain, self.app.data.settings, self.app.account, self.app.history, clock=lambda: self.now[0])
        self.assertEqual(again.status()["phase"], "cooldown")

    def test_asking_twitch_finds_a_train_already_running(self):
        self.app.account.logins.set("twitch", {"access": "a", "user_id": "9"})
        self.app.account.helix = lambda path, *_: {"data": [{"current": self.event(2, 2000, "t9"), "all_time_high": {"level": 8, "total": 1}}]}
        self.train.check()
        self.assertEqual((self.train.status()["phase"], self.train.status()["best"]["level"]), ("running", 8))
        self.app.account.helix = lambda path, *_: {"data": [{"current": None}]}
        self.train.check()
        self.assertEqual(self.train.status()["phase"], "cooldown")

        def refused(*_):
            raise twitch.TwitchError("no", 401, "Missing scope: channel:read:hype_train")
        self.app.account.helix = refused
        self.train.check()
        self.assertIn("sign in again", self.train.problem)

    def test_the_pages_the_command_and_who_may_change_the_rules(self):
        self.assertEqual(self.ask("/api/hypetrain", {"needed": 40})[0], 400)
        versions = {kind: version for kind, version, *_ in events.TWITCH if kind.startswith("channel.hype_train.")}
        self.assertEqual(set(versions.values()), {"2"})
        answers = []
        self.app.chatbot.answer = lambda how, text, event: answers.append(text)
        self.app.chatbot.chat({"message_id": "m", "chatter_user_id": "5", "chatter_user_name": "Bo", "broadcaster_user_id": "1", "badges": [], "message": {"text": "!hypetrain"}})
        self.assertIn("A Hype Train is ready", answers[0])
        self.assertTrue(modaccess.allows(modaccess.GET, ["api", "hypetrain"]))
        self.assertFalse(modaccess.allows(modaccess.POST, ["api", "hypetrain"]))

    def test_the_overlay_is_told_how_things_stand_and_again_as_they_change(self):
        ident = self.ask("/api/overlays", {"overlay": "hype-train"})[1]["id"]
        stood = lambda: self.app.hub.standing[ident]["hype-train"]["event"]
        self.assertEqual((list(self.app.hub.standing[ident]), stood()["phase"]), (["hype-train"], "ready"))
        self.give("Ann")
        self.assertEqual((stood()["phase"], stood()["kickoff"]["count"]), ("building", 1))
        self.now[0] += 301
        self.train.tick()
        self.assertEqual(stood()["phase"], "ready")
        self.train.twitch("channel.hype_train.begin", self.event(2))
        self.assertEqual(stood()["train"]["level"], 2)
