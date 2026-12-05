"""What Twitch and the tip services send, turned into what the overlays understand. The shapes follow Twitch's EventSub
reference and the tip services' own descriptions of theirs."""
import helpers
import events


def message(**extra):
    event = {"broadcaster_user_id": "1", "chatter_user_id": "2", "chatter_user_login": "alice",
             "chatter_user_name": "Alice", "message_id": "m1", "color": "#FF0000",
             "badges": [{"set_id": "moderator", "id": "1"}],
             "message": {"text": "hi", "fragments": [{"type": "text", "text": "hi"}]}}
    event.update(extra)
    return event


def notice(kind, detail, **extra):
    return dict({"notice_type": kind, "chatter_user_name": "Dev", kind: detail}, **extra)


class Chat(helpers.Case):
    def test_a_message_carries_what_the_overlays_read(self):
        (listener, event), = events.chat(message(), {"moderator/1": "https://example.invalid/mod.png"})
        data = event["data"]
        self.assertEqual(listener, "message")
        self.assertEqual((data["text"], data["nick"], data["displayName"], data["userId"], data["msgId"]),
                         ("hi", "alice", "Alice", "2", "m1"))
        self.assertEqual(data["tags"]["mod"], "1")
        self.assertEqual(data["badges"][0]["url"], "https://example.invalid/mod.png")

    def test_an_emote_is_placed_as_a_browser_counts(self):
        fragments = [{"type": "text", "text": "\U0001F389 "}, {"type": "emote", "text": "Kappa", "emote": {"id": "25"}}]
        data = events.chat(message(message={"text": "\U0001F389 Kappa", "fragments": fragments}))[0][1]["data"]
        emote = data["emotes"][0]
        self.assertEqual((emote["start"], emote["end"], emote["name"]), (3, 7, "Kappa"))
        self.assertIn("/25/", emote["urls"]["2"])

    def test_a_me_message_is_an_action_without_its_wrapping(self):
        data = events.chat(message(message={"text": "\x01ACTION waves\x01"}))[0][1]["data"]
        self.assertEqual((data["text"], data["isAction"]), ("waves", True))

    def test_a_moderator_of_another_channel_cannot_manage_this_one(self):
        data = events.chat(message(source_broadcaster_user_id="999"))[0][1]["data"]
        self.assertEqual((data["badges"], data["tags"]["mod"]), ([], "0"))

    def test_our_own_messages_in_a_shared_chat_keep_their_badges(self):
        data = events.chat(message(source_broadcaster_user_id="1"))[0][1]["data"]
        self.assertEqual(data["tags"]["mod"], "1")


class Subs(helpers.Case):
    def one(self, kind, detail, **extra):
        (listener, event), = events.notification(notice(kind, detail, **extra))
        self.assertEqual(listener, "subscriber-latest")
        return event

    def test_a_new_sub_and_a_prime_sub(self):
        self.assertEqual(self.one("sub", {"sub_tier": "2000"})["tier"], "2000")
        self.assertEqual(self.one("sub", {"sub_tier": "1000", "is_prime": True})["tier"], "prime")

    def test_a_resub_says_how_many_months(self):
        event = self.one("resub", {"cumulative_months": 14, "sub_tier": "1000"}, message={"text": "still here"})
        self.assertEqual((event["amount"], event["gifted"], event["message"]), (14, False, "still here"))

    def test_a_gift_to_a_crowd_is_counted_once(self):
        bomb = self.one("community_sub_gift", {"id": "g", "total": 5, "sub_tier": "1000"})
        inside = self.one("sub_gift", {"recipient_user_name": "Eli", "community_gift_id": "g", "sub_tier": "1000"})
        self.assertEqual((bomb["bulkGifted"], bomb["amount"], bomb["sender"]), (True, 5, "Dev"))
        self.assertTrue(inside["isCommunityGift"])
        self.assertEqual((inside["name"], inside["sender"]), ("Eli", "Dev"))

    def test_a_lone_gift(self):
        event = self.one("sub_gift", {"recipient_user_name": "Eli", "community_gift_id": None, "sub_tier": "1000"})
        self.assertTrue(event["gifted"])
        self.assertNotIn("isCommunityGift", event)

    def test_an_anonymous_gifter(self):
        event = self.one("community_sub_gift", {"total": 1}, chatter_is_anonymous=True)
        self.assertEqual(event["sender"], "Anonymous")

    def test_another_channels_shared_chat_counts_nothing(self):
        for kind in ("shared_chat_sub", "shared_chat_community_sub_gift", "raid", "announcement"):
            self.assertEqual(events.notification(notice(kind, {})), [], kind)


class TheRest(helpers.Case):
    def test_bits_include_power_ups_with_their_amount(self):
        event = events.bits({"user_name": "Bea", "bits": 80, "type": "power_up", "message": None})[0][1]
        self.assertEqual((event["amount"], event["source"]), (80, "powerup"))
        self.assertEqual(events.bits({"bits": 0}), [])

    def test_follow_raid_and_redemption(self):
        self.assertEqual(events.follow({"user_name": "Cass"})[0][1]["name"], "Cass")
        self.assertEqual(events.raid({"from_broadcaster_user_name": "Fern", "viewers": 12})[0][1]["amount"], 12)
        listener, event = events.redemption({"user_name": "H", "user_input": "now",
                                             "reward": {"title": "Hydrate", "cost": 100}})[0]
        self.assertEqual((listener, event["title"], event["amount"], event["message"]),
                         ("redemption-latest", "Hydrate", 100, "now"))

    def test_tips_that_make_no_sense_are_dropped(self):
        for amount in ("", "abc", "-5", 0, "nan", "inf", None):
            self.assertEqual(events.tip("a", amount), [], amount)
        self.assertEqual(events.tip("a", "1,250.50")[0][1]["amount"], 1250.5)

    def test_a_streamelements_tip(self):
        data = {"_id": "x1", "approved": "allowed", "donation": {"user": {"username": "Gus"}, "amount": 5,
                "currency": "GBP", "message": "hi"}}
        ident, pairs = events.streamelements_tip(data)
        self.assertEqual((ident, pairs[0][1]["name"], pairs[0][1]["amount"]), ("x1", "Gus", 5))
        self.assertEqual(events.streamelements_tip(dict(data, approved="denied"))[1], [])

    def test_streamlabs_donations_only(self):
        payload = {"type": "donation", "event_id": "e", "message": [{"_id": "d1", "from": "G", "amount": "13.37",
                   "currency": "USD", "message": "yo"}]}
        (ident, pairs), = events.streamlabs_events(payload)
        self.assertEqual((ident, pairs[0][1]["amount"]), ("d1", 13.37))
        self.assertEqual(events.streamlabs_events({"type": "follow", "for": "twitch_account", "message": [{}]}), [])

    def test_a_private_kofi_message_stays_private(self):
        data = {"type": "Donation", "from_name": "Jo", "amount": "3.00", "currency": "GBP", "message": "secret",
                "is_public": False, "message_id": "k1"}
        ident, pairs = events.kofi_event(data)
        self.assertEqual((ident, pairs[0][1]["message"]), ("k1", ""))
        self.assertEqual(events.kofi_event(dict(data, type="Shop Order"))[1], [])


class Redemptions(helpers.Case):
    def test_a_redemption_is_found_where_each_overlay_looks_for_it(self):
        [(listener, out)] = events.redemption({"user_name": "Vee", "user_input": "go", "reward": {"id": "r1", "title": "Lock the Bar", "cost": 5000}})
        self.assertEqual((listener, out["title"], out["item"], out["amount"], out["name"]), ("redemption-latest", "Lock the Bar", "Lock the Bar", 5000, "Vee"))
        data = out["data"]
        self.assertEqual((data["title"], data["cost"], data["username"], data["userInput"]), ("Lock the Bar", 5000, "Vee", "go"))
        self.assertEqual(data["raw"]["redemption"]["reward"]["title"], "Lock the Bar")
