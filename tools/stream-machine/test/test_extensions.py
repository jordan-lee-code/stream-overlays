"""Bits spent through Blerp and Tangia, and Power-ups, each counted once in every overlay."""
import urllib.parse

import helpers
import events
import extensions
import twitch
from test_app import AppCase

SAID = "Borgdorf shared 33 Max Verstappen for 100 bits (sound)"


def chat(text, who="blerp", **extra):
    return dict({"broadcaster_user_id": "1", "chatter_user_login": who, "chatter_user_name": who, "message_id": "m",
                 "message": {"text": text}}, **extra)


class Blerp(helpers.Case):
    def setUp(self):
        kept = self.data()
        self.hub = helpers.FakeHub()
        self.ext = extensions.Extensions(kept.settings, kept.logins, self.hub)

    def one(self, event):
        found = self.ext.from_chat(event)
        return [(e["name"], e["amount"]) for _, e in found]

    def test_the_viewer_and_the_bits_are_read_and_not_the_other_number(self):
        self.assertEqual(self.one(chat(SAID)), [("Borgdorf", 100)])
        self.assertEqual(self.one(chat("blerp: " + SAID)), [("Borgdorf", 100)])
        self.assertEqual(self.one(chat("Ann shared Rick for 1,250 bits")), [("Ann", 1250)])

    def test_only_blerp_itself_counts(self):
        self.assertEqual(self.one(chat(SAID, who="viewer")), [])
        self.assertEqual(self.one(chat(SAID, source_broadcaster_user_id="999")), [])
        for text in ("Ann shared a sound", "Send 100 bits to play a sound", "for 0 bits"):
            self.assertEqual(self.one(chat(text)), [], text)

    def test_the_account_and_the_switch(self):
        self.ext.set_blerp(True, "@MyBlerp")
        self.assertEqual((self.one(chat(SAID)), len(self.one(chat(SAID, who="myblerp")))), ([], 1))
        self.ext.set_blerp(False, "blerp")
        self.assertEqual(self.one(chat(SAID)), [])
        with self.assertRaises(ValueError):
            self.ext.set_blerp(True, "not a name!")

    def test_it_reaches_the_overlays_beside_the_chat_message(self):
        sub = twitch.EventSub(None, self.hub, extensions=self.ext)
        sub.deliver("channel.chat.message", chat(SAID))
        self.assertEqual([p[0] for p in self.hub.published], ["message", "cheer-latest"])


class PowerUps(helpers.Case):
    def test_a_power_up_counts_its_exact_bits_once(self):
        hub = helpers.FakeHub()
        sub = twitch.EventSub(None, hub)
        sub.deliver("channel.bits.use", {"user_name": "A", "bits": 120, "type": "power_up"})
        sub.deliver("channel.chat.message", chat("hi", who="a", message_type="power_ups_message_effect"))
        self.assertEqual([p[0] for p in hub.published], ["cheer-latest", "message"])
        tags = hub.published[1][1]["data"]["tags"]
        self.assertNotIn("bits", tags)
        self.assertNotIn("msg-id", tags, "an overlay would add its own price on top")
        self.assertEqual(events.bits({"bits": 50, "type": "custom_power_up"})[0][1]["source"], "powerup")


class Tangia(AppCase):
    def call(self, query, key=None, port=None):
        key = key or self.app.extensions.tangia_key()
        return self.ask(f"/tangia/{key}?{query}", port=port)

    def cheers(self):
        return [(e["event"]["name"], e["event"]["amount"], e["event"]["source"]) for e in self.app.hub.recent()][::-1]

    def test_an_alert_counts_as_a_cheer_once(self):
        query = urllib.parse.urlencode({"displayName": "Ann", "price": "250", "item": "confetti"})
        self.assertEqual(self.call(query)[0], 200)
        self.assertEqual(self.call(query)[0], 200)
        self.assertEqual(self.cheers(), [("Ann", 250, "tangia")])

    def test_it_can_come_through_the_tunnel(self):
        self.assertEqual(self.call("bits=10", port=self.app.public.server_address[1])[0], 200)
        self.assertEqual(self.cheers(), [("Tangia", 10, "tangia")])

    def test_without_the_secret_nothing_is_counted(self):
        for port in (None, self.app.public.server_address[1]):
            self.assertEqual(self.call("bits=1000", key="guess", port=port)[0], 403)
        self.assertEqual(self.cheers(), [])

    def test_what_arrived_is_shown_when_no_bits_are_found(self):
        status, page = self.call("thing=confetti&price=2.50&debug=1")
        self.assertEqual(status, 200)
        self.assertIn(b"thing=confetti", page)
        self.assertEqual(self.cheers(), [])
        self.assertNotIn(b"confetti", self.call("thing=confetti")[1], "something showed on stream")
        self.assertNotIn(b"<script>", self.call("x=<script>&debug=1")[1])


class OnlyOnce(AppCase):
    def test_stream_goals_stops_reading_blerp_for_itself(self):
        ident = self.add("stream-goals")
        self.assertIn(b'"blerpBits": false', self.ask(f"/o/{ident}")[1])
        self.assertIn(b'"blerpBits": true', self.ask(f"/o/{ident}?preview=1")[1])
        before = self.app.instance(ident)["rev"]
        self.assertEqual(self.ask("/api/blerp", {"on": False, "name": "blerp"})[0], 200)
        self.assertIn(b'"blerpBits": true', self.ask(f"/o/{ident}")[1])
        self.assertNotEqual(self.app.instance(ident)["rev"], before)
        self.assertNotIn("blerpBits", self.app.instance(ident).get("settings", {}))
