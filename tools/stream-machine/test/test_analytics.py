"""The report on a stream: figures beside the recent average, charts, busiest moments, and sentences that are true."""
import helpers
import history


class Account:
    def __init__(self):
        self.viewers = 0

    def saved(self):
        return {"user_id": "42"}

    def helix(self, path):
        return {"data": [{"viewer_count": self.viewers, "title": "Cosy", "game_name": "Chatting"}]}


class Report(helpers.Case):
    def setUp(self):
        self.now, self.account = [100000.0], Account()
        self.history = history.History(self.data().history, clock=lambda: self.now[0])

    def say(self, who):
        self.history.chat({"chatter_user_name": who, "message": {"text": "a secret"}})

    def stream(self, viewers=(10,), messages=("a",), subs=5, minutes=60, raid=False):
        self.history.began()
        for minute in range(minutes):
            self.account.viewers = viewers[min(minute * len(viewers) // minutes, len(viewers) - 1)]
            if raid and minute == 30:
                self.history.event("raid-latest", {"name": "Gus", "amount": 40})
            if minute == 40:
                for who in messages:
                    self.say(who)
                for _ in range(subs):
                    self.history.event("subscriber-latest", {"name": "s"})
            self.history.sample(self.account)
            self.now[0] += 60
        self.history.finished()
        self.now[0] += 3600

    def test_figures_charts_moments_and_what_stands_out(self):
        for _ in range(2):
            self.stream(subs=4, messages=("a", "b"))
        self.stream(viewers=(20, 70), messages=("a", "c", "c", "d"), subs=10, raid=True)
        found = self.history.report()
        figures = {m["key"]: (m["value"], m["usual"]) for m in found["measures"]}
        self.assertEqual((figures["subs"], figures["peak"], figures["messages"], figures["chatters"]), ((10, 4), (70, 10), (4, 2), (3, 2)))
        self.assertEqual((found["length"], found["bucket"], found["category"]), ("1h 00m", 2, "Chatting"))
        charts = {c["key"]: c for c in found["charts"]}
        self.assertEqual((sum(charts["chat"]["values"]), sum(charts["subs"]["values"]), charts["viewers"]["form"]), (4, 10, "line"))
        self.assertEqual((found["moments"][0]["at"], found["moments"][0]["messages"], found["moments"][0]["happened"]), ("40m", 4, "10 subs"))
        said = " ".join(found["notes"])
        for part in ("busiest from 40m in", "did well", "Gus raided with 40. Viewers went from", "2 people chatted who had not"):
            self.assertIn(part, said)
        self.assertEqual(found["top"]["chat"][0], ("c", 2))
        self.assertEqual(self.history.sheet(found["index"]).count("subscriber") + self.history.sheet(found["index"]).count(",sub,"), 10, "the spreadsheet is another stream's")

    def test_nothing_is_made_up_for_a_first_or_empty_stream(self):
        self.history.began()
        self.history.finished()
        found = self.history.report()
        self.assertEqual((found["notes"], found["charts"], found["moments"]), ([], [], []))
        self.assertTrue(all(m["usual"] is None and m["key"] not in ("peak", "messages") for m in found["measures"]))

    def test_what_was_said_is_never_kept_and_the_summary_stays_small(self):
        self.stream()
        self.assertNotIn("secret", self.history.document.path.read_text())
        self.assertFalse(set(history.HEAVY) & set(self.history.summary()[0]))

    def test_a_report_is_news_for_a_while_after_the_stream(self):
        self.assertIsNone(self.history.news())
        self.stream()
        self.assertEqual(self.history.news()["id"], self.history.summary()[0]["id"])
        self.now[0] += 13 * 3600
        self.assertIsNone(self.history.news())
        with self.assertRaises(KeyError):
            self.history.report(1)
