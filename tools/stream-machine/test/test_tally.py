"""Who has given how many subs and bits, and what chat is told."""
import events
import modaccess
import tally
import twitch
from test_app import AppCase


def notice(kind, who="Ann", anonymous=False, **detail):
    return {"notice_type": kind, "chatter_user_name": who, "chatter_is_anonymous": anonymous, kind: detail}


class Counting(AppCase):
    def setUp(self):
        super().setUp()
        self.count = self.app.tally

    def twitch(self, event):
        for listener, out in events.notification(event):
            self.app.hub.publish(listener, out)

    def cheer(self, who, amount):
        self.app.hub.publish("cheer-latest", {"name": who, "amount": amount})

    def test_subs_count_for_whoever_paid_once_each(self):
        self.twitch(notice("sub"))
        self.twitch(notice("resub", cumulative_months=14))
        self.twitch(notice("community_sub_gift", "Bo", total=5))
        for n in range(5):
            self.twitch(notice("sub_gift", "Bo", community_gift_id="g", recipient_user_name=f"v{n}"))
        self.twitch(notice("sub_gift", "Cy", recipient_user_name="Ann"))
        self.twitch(notice("community_sub_gift", anonymous=True, total=50))
        self.assertEqual([(r["name"], r["amount"]) for r in self.count.top("subs")], [("Bo", 5), ("Ann", 2), ("Cy", 1)])
        self.assertEqual((self.count.of("bo")["gifted"], self.count.of("ann")["gifted"], self.count.total("subs")), (5, 0, 8))

    def test_bits_add_up_and_the_top_ten_is_ten(self):
        for n in range(1, 14):
            self.cheer(f"p{n:02}", n * 100)
        self.cheer("p01", 5000)
        self.cheer("Anonymous", 99999)
        top = self.count.top("bits")
        self.assertEqual((len(top), top[0]["name"], top[0]["amount"], top[-1]["name"]), (10, "p01", 5100, "p05"))

    def test_this_stream_is_counted_apart_and_starts_afresh(self):
        self.cheer("Ann", 100)
        self.app.history.began()
        self.cheer("Ann", 50)
        self.assertEqual((self.count.of("Ann")["bits"], self.count.of("Ann")["now"]["bits"]), (150, 50))
        self.assertIn("150 bits, 50 of them this stream", self.count.reply("bits", "ann"))
        self.app.history.finished()
        self.app.history.clock = lambda: __import__("time").time() + 100000
        self.app.history.began()
        self.assertEqual(self.count.top("bits", now=True), [])

    def test_chat_asks_and_is_answered(self):
        self.cheer("Ann", 1500)
        self.twitch(notice("community_sub_gift", "Ann", total=3))
        bot, said = self.app.chatbot, []
        bot.say = lambda text: text and said.append(text)          # as the real one, which sends nothing for nothing

        def ask(text, who="Bo", badges=("moderator",)):
            bot.chat({"message_id": text + who, "chatter_user_id": "5", "chatter_user_name": who, "broadcaster_user_id": "1",
                      "badges": [{"set_id": b} for b in badges], "message": {"text": text}})
            return said[-1] if said else ""
        self.assertEqual(ask("!bits Ann"), "Ann has given 1,500 bits. That is number 1 on the list.")
        self.assertEqual(ask("!bit @ann"), ask("!bits Ann"))
        self.assertEqual(ask("!subs", "Ann"), "Ann has given 3 subs (3 gifted). That is number 1 on the list.")
        self.assertEqual(ask("!subs"), "Bo has given 0 subs.")
        self.assertEqual(ask("!topbits"), "Top bits: 1. Ann 1,500")
        self.assertEqual(ask("!topsubs"), "Top subs: 1. Ann 3")
        before = len(said)
        ask("!topsubs", badges=())
        ask("!subs /ban", badges=())
        self.assertEqual(len(said), before, "a viewer asked again at once, or had words said back")
        self.ask("/api/tally", {"on": False})
        ask("!topbits", badges=("broadcaster",))
        self.assertEqual(len(said), before)

    def test_watch_time_is_counted_only_while_live_and_not_for_bots_or_you(self):
        now, there = [1000.0], [("1", "Me", "me"), ("2", "Ann", "ann"), ("3", "Nightbot", "nightbot")]
        self.app.account.logins.set("twitch", {"access": "a", "user_id": "1"})
        self.count.clock, self.count.chatters = lambda: now[0], lambda: there

        def minute(times=1):
            for _ in range(times):
                now[0] += 60
                self.count.watch()
        minute(3)
        self.assertEqual(self.count.top("watch"), [])
        self.app.history.began()
        minute(91)
        self.assertEqual(self.count.top("watch"), [{"name": "Ann", "amount": 5400}])
        now[0] += 7200                                                     # the computer slept
        self.count.watch()
        self.assertEqual(self.count.of("ann")["watch"], 5550)
        self.assertEqual(self.count.reply("watch", "Ann"), "Ann has watched for 1 hour and 32 minutes, 1 hour and 32 minutes of it this stream. That is number 1 on the list.")
        self.assertIn("no watch time", self.count.reply("watch", "Zed"))

        def refused():
            raise twitch.TwitchError("no", 401, "Missing scope: moderator:read:chatters")
        self.count.chatters = refused
        minute()
        self.assertIn("sign in again", self.count.status()["problem"])

    def test_past_bits_come_from_twitch_without_lowering_anything(self):
        self.cheer("Ann", 900)
        self.app.account.logins.set("twitch", {"access": "a", "user_id": "1"})
        self.app.account.helix = lambda *_: {"data": [{"user_name": "Ann", "score": 500}, {"user_name": "Zed", "score": 4000}]}
        self.assertEqual(self.ask("/api/tally/bits", {})[1]["changed"], 1)
        self.assertEqual([(r["name"], r["amount"]) for r in self.count.top("bits")], [("Zed", 4000), ("Ann", 900)])
        self.assertEqual(tally.Tally(self.app.data.tally, self.app.data.settings, self.app.account, self.app.history).of("zed")["bits"], 4000)
        self.assertFalse(modaccess.allows(modaccess.POST, ["api", "tally", "forget"]))
