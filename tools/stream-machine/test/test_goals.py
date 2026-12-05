"""Counting bits from a goal set on Twitch: only what is newly spent is passed on, and never twice."""
import helpers
import twitch
import goals


class Hub(helpers.FakeHub):
    def __init__(self):
        super().__init__()
        self.stood = []

    def stand(self, instance, message, keep=True):
        self.stood.append((instance, message["event"]["on"], keep))

    def bits(self):
        return [e["amount"] for listener, e in self.published if listener == "goal-bits"]


class Account:
    def __init__(self):
        self.who, self.running, self.error = {"user_id": "42"}, [], None

    def saved(self):
        return self.who

    def helix(self, path):
        if self.error:
            raise self.error
        return {"data": self.running}


def goal(amount, ident="g1", started="2026-12-05T10:00:00Z", kind="new_bit"):
    return {"id": ident, "type": kind, "current_amount": amount, "target_amount": 1000, "description": "",
            "created_at": started, "started_at": started}


class Counting(helpers.Case):
    def setUp(self):
        self.kept, self.account, self.hub, self.now = self.data(), Account(), Hub(), [1000.0]
        self.goals = self.make()

    def make(self):
        return goals.Goals(self.account, self.hub, self.kept.settings, lambda: ["bar"], clock=lambda: self.now[0])

    def running(self, *found):
        self.account.running = list(found)
        self.goals.refresh()

    def moved(self, amount, kind="progress", **more):
        self.goals.event("channel.goal." + kind, goal(amount, **more))

    def test_what_was_there_to_begin_with_is_not_counted_and_each_rise_is(self):
        self.running(goal(800), goal(5, "subs", kind="new_subscription_count"))
        self.assertEqual((self.hub.bits(), self.hub.stood[-1]), ([], ("bar", True, True)))
        self.moved(900)
        self.moved(925)
        self.assertEqual(self.hub.bits(), [100, 25])

    def test_a_late_older_figure_is_not_counted_again(self):
        self.running(goal(800))
        for amount in (900, 850, 900, 910):
            self.moved(amount)
        self.moved(0, "begin")
        self.assertEqual(self.hub.bits(), [100, 10])

    def test_after_a_reset_on_twitch_it_counts_from_nothing(self):
        self.running(goal(800))
        self.moved(0)
        self.moved(30)
        self.assertEqual(self.hub.bits(), [30])

    def test_a_goal_that_replaces_another_is_counted_from_its_start(self):
        self.running(goal(800))
        self.moved(1000, "end")
        self.assertEqual((self.hub.bits(), self.hub.stood[-1][1]), ([200], False))
        self.moved(1100)                                      # arriving after the end
        new = {"ident": "g2", "started": "2026-12-05T12:00:00Z"}
        self.moved(40, **new)                                 # progress can come before the beginning
        self.moved(0, "begin", **new)
        self.moved(50, **new)
        self.assertEqual(self.hub.bits(), [200, 40, 10])

    def test_two_goals_for_the_same_bits_count_them_once(self):
        old, new = goal(500), goal(0, "g2", "2026-12-05T11:00:00Z")
        self.running(old, new)
        self.moved(600)
        self.moved(100, ident="g2", started="2026-12-05T11:00:00Z")
        self.assertEqual(self.hub.bits(), [100])

    def test_bits_spent_while_the_app_was_closed_are_counted_if_it_was_not_long(self):
        self.running(goal(800))
        self.now[0] += 3600
        self.goals = self.make()
        self.running(goal(950))
        self.assertEqual(self.hub.bits(), [150])
        self.now[0] += 13 * 3600
        self.goals = self.make()
        self.running(goal(5000))
        self.assertEqual(self.hub.bits(), [150])

    def test_another_channel_starts_afresh(self):
        self.running(goal(800))
        self.account.who = {"user_id": "7"}
        self.running(goal(900))
        self.assertEqual(self.hub.bits(), [])

    def test_a_sign_in_without_the_permission_says_so_and_a_passing_fault_changes_nothing(self):
        self.running(goal(800))
        self.account.error = twitch.TwitchError("down", 500)
        self.goals.refresh()
        self.assertEqual(self.goals.current()["amount"], 800)
        self.account.error = twitch.TwitchError("no", 401, "Missing scope: channel:read:goals")
        self.goals.refresh()
        self.assertEqual((self.goals.current(), self.goals.problem, self.hub.stood[-1][1]), (None, goals.ALLOW, False))

    def test_signing_out_lets_the_overlays_go_back_to_counting(self):
        self.running(goal(800))
        self.account.who = {}
        self.goals.refresh()
        self.assertEqual((self.goals.current(), self.hub.stood[-1][1]), (None, False))

    def test_before_twitch_has_been_asked_a_goal_already_running_is_not_counted_whole(self):
        later = {"ident": "g2", "started": "2026-12-05T11:00:00Z"}
        self.moved(500)
        self.moved(700, **later)
        self.assertEqual(self.hub.bits(), [])
        self.moved(720, **later)
        self.assertEqual(self.hub.bits(), [20])

    def test_the_connection_asks_what_is_running_and_passes_on_what_moves(self):
        self.running(goal(100))
        listening = twitch.EventSub(self.account, self.hub, goals=self.goals)
        listening.deliver("channel.goal.progress", goal(160))
        self.assertEqual(self.hub.bits(), [60])
