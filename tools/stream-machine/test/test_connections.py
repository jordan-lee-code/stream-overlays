"""Signing in to Twitch, listening to it, and listening to the tip services, all against stand-ins."""
import base64
import json

import helpers
import events
import tips
import twitch
import ws

CLIENT = "abc123abc123abc123"


class FakeTwitch:
    def __init__(self):
        self.calls, self.pending, self.expired, self.refuse, self.refresh_fails = [], 0, set(), set(), False
        self.issued = 0
        self.confidential = False

    def token(self):
        self.issued += 1
        return {"access_token": f"access{self.issued}", "refresh_token": f"refresh{self.issued}"}

    def __call__(self, url, method="GET", headers=None, form=None, body=None, timeout=15):
        self.calls.append((method, url, headers, form, body))
        if url.endswith("/device"):
            return {"device_code": "dev", "user_code": "ABCD-EFGH", "interval": 5, "expires_in": 100,
                    "verification_uri": "https://www.twitch.tv/activate?device-code=ABCD-EFGH"}
        if url.endswith("/token"):
            if form["grant_type"] == "refresh_token":
                if self.confidential:
                    raise twitch.TwitchError("no", 400, "missing client secret")
                if self.refresh_fails:
                    raise twitch.TwitchError("no", 400, "Invalid refresh token")
                return self.token()
            if self.pending:
                self.pending -= 1
                raise twitch.TwitchError("wait", 400, "authorization_pending")
            return self.token()
        if url.endswith("/validate"):
            return {"user_id": "42", "login": "streamer"}
        if url.endswith("/revoke"):
            return {}
        bearer = headers["Authorization"].split()[1]
        if bearer in self.expired:
            raise twitch.TwitchError("expired", 401)
        if url.endswith("/users"):
            return {"data": [{"display_name": "Streamer"}]}
        if url.endswith("eventsub/subscriptions") and body["type"] in self.refuse:
            raise twitch.TwitchError("Twitch answered 403. missing scope", 403)
        return {"data": []}


class SignIn(helpers.Case):
    def signed_in(self):
        kept, fake = self.data(), FakeTwitch()
        account = twitch.Account(kept.logins, http=fake)
        fake.pending = 2
        pending = account.start(CLIENT, background=False)
        self.assertEqual(account.status()["code"]["user_code"], "ABCD-EFGH")
        self.assertTrue(account.wait_for_approval(pending, wait=lambda s: None))
        return kept, fake, account

    def test_signing_in_with_a_code(self):
        kept, fake, account = self.signed_in()
        status = account.status()
        self.assertEqual((status["signedIn"], status["name"], status["code"]), (True, "Streamer", None))
        asked = fake.calls[0][3]
        self.assertEqual(asked["scopes"].split(), twitch.SCOPES)
        self.assertNotIn("client_secret", json.dumps([c[3] for c in fake.calls]))

    def test_the_status_never_carries_a_token(self):
        _, _, account = self.signed_in()
        self.assertNotIn("access1", json.dumps(account.status()))
        self.assertNotIn("refresh1", json.dumps(account.status()))

    def test_the_sign_in_file_is_private(self):
        kept, _, _ = self.signed_in()
        if helpers.sys.platform != "win32":
            self.assertEqual(kept.logins.path.stat().st_mode & 0o777, 0o600)

    def test_an_expired_token_is_swapped_and_the_new_refresh_token_kept(self):
        kept, fake, account = self.signed_in()               # which renews once, to be sure that it can
        fake.expired.add("access2")
        account.helix("users")
        self.assertEqual(kept.logins.get("twitch")["refresh"], "refresh3")
        self.assertEqual(account.refresh("access2"), "access3", "a second thread refreshed again")
        self.assertEqual(fake.issued, 3)

    def test_an_application_that_is_not_public_is_said_at_once_and_still_works_for_now(self):
        kept, fake = self.data(), FakeTwitch()
        fake.confidential = True
        account = twitch.Account(kept.logins, http=fake)
        self.assertTrue(account.wait_for_approval(account.start(CLIENT, background=False), wait=lambda s: None))
        status = account.status()
        self.assertTrue(status["signedIn"])
        self.assertIn("not Public", status["problem"])

    def test_a_permission_never_given_does_not_cost_the_sign_in(self):
        _, fake, account = self.signed_in()

        def refused(url, method="GET", headers=None, form=None, body=None, timeout=15):
            if url.endswith("/goals"):
                raise twitch.TwitchError("no", 401, "Missing scope: channel:read:goals")
            return fake(url, method, headers, form, body, timeout)
        account.http = refused
        issued = fake.issued
        with self.assertRaises(twitch.TwitchError):
            account.helix("goals")
        self.assertEqual((fake.issued, account.status()["signedIn"]), (issued, True))

    def test_a_sign_in_twitch_has_ended_is_forgotten_and_said(self):
        kept, fake, account = self.signed_in()
        fake.expired.add("access2")
        fake.refresh_fails = True
        with self.assertRaises(twitch.TwitchError):
            account.helix("users")
        self.assertFalse(account.status()["signedIn"])
        self.assertIn("sign in again", account.status()["problem"])

    def test_a_confidential_application_works_with_its_secret(self):
        kept, fake = self.data(), FakeTwitch()
        fake.confidential = True
        forms = []

        def http(url, method="GET", headers=None, form=None, body=None, timeout=15):
            if url.endswith("/token"):
                forms.append(form)
                if form.get("client_secret") == "rightsecret123":
                    return fake.token()
                if form["grant_type"] == "refresh_token":
                    raise twitch.TwitchError("no", 403, "invalid client secret" if form.get("client_secret") else "missing client secret")
            return fake(url, method, headers, form, body, timeout)
        account = twitch.Account(kept.logins, http=http)
        pending = account.start(CLIENT, background=False, secret=" rightsecret123 ")
        self.assertTrue(account.wait_for_approval(pending, wait=lambda s: None))
        self.assertEqual((account.problem, [f["client_secret"] for f in forms]), ("", ["rightsecret123"] * 2))
        self.assertNotIn("rightsecret123", json.dumps(account.status()))
        account.refresh(account.saved()["access"])
        self.assertTrue(account.status()["signedIn"])
        pending = account.start(CLIENT, background=False, secret="wrongsecret123")
        account.wait_for_approval(pending, wait=lambda s: None)
        self.assertEqual(account.problem, twitch.WRONG_SECRET)
        with self.assertRaises(twitch.TwitchError):
            account.start(CLIENT, background=False, secret="has spaces")

    def test_nonsense_for_a_client_id(self):
        account = twitch.Account(self.data().logins, http=FakeTwitch())
        for bad in ("", "short", "has spaces in it ok", "a" * 90):
            with self.assertRaises(twitch.TwitchError):
                account.start(bad, background=False)

    def eventsub(self, connect=None):
        _, fake, account = self.signed_in()
        hub = helpers.FakeHub()
        return fake, hub, twitch.EventSub(account, hub, connect=connect, clock=lambda: 100.0)

    def test_everything_is_asked_for_about_this_channel(self):
        fake, _, sub = self.eventsub()
        fake.refuse.add("channel.follow")
        sub.subscribe("session1")
        asked = {c[4]["type"]: c[4] for c in fake.calls if c[1].endswith("eventsub/subscriptions")}
        self.assertEqual(set(asked), {e[0] for e in events.TWITCH})
        self.assertEqual(asked["channel.raid"]["condition"], {"to_broadcaster_user_id": "42"})
        self.assertEqual(asked["channel.follow"]["version"], "2")
        self.assertEqual(asked["channel.chat.message"]["transport"], {"method": "websocket", "session_id": "session1"})
        problems = [e for e in sub.status()["events"] if not e["ok"]]
        self.assertEqual([p["name"] for p in problems], ["Follows"])

    @staticmethod
    def note(ident, kind, event):
        return {"metadata": {"message_type": "notification", "message_id": ident},
                "payload": {"subscription": {"type": kind}, "event": event}}

    def test_a_message_twitch_sends_twice_counts_once(self):
        _, hub, sub = self.eventsub()
        for _ in range(2):
            sub.handle(self.note("n1", "channel.bits.use", {"bits": 5, "user_name": "a"}))
        self.assertEqual(len(hub.published), 1)

    def test_following_again_is_not_counted_again(self):
        _, hub, sub = self.eventsub()
        for ident in ("a", "b"):
            sub.handle(self.note(ident, "channel.follow", {"user_id": "7", "user_name": "C"}))
        self.assertEqual(len(hub.published), 1)

    def test_clearing_chat_takes_recent_messages_off(self):
        _, hub, sub = self.eventsub()
        sub.handle(self.note("a", "channel.chat.message", {"message_id": "m9", "message": {"text": "x"}}))
        sub.handle(self.note("b", "channel.chat.clear", {}))
        self.assertEqual(hub.published[-1], ("delete-message", {"msgId": "m9"}))

    def test_a_reconnect_opens_the_new_line_before_closing_the_old(self):
        def welcome(session):
            return {"metadata": {"message_type": "session_welcome"},
                    "payload": {"session": {"id": session, "keepalive_timeout_seconds": 30}}}
        old = helpers.FakeSocket([welcome("s1"), {"metadata": {"message_type": "session_reconnect"},
                                                  "payload": {"session": {"reconnect_url": "wss://next"}}}])
        new = helpers.FakeSocket([welcome("s1"), self.note("z", "channel.follow", {"user_id": "1", "user_name": "Z"})])
        opened = []

        def connect(url):
            opened.append((url, old.closed))
            return old if len(opened) == 1 else new
        fake, hub, sub = self.eventsub(connect)
        sub.account.changed.clear()           # as run() does before each connection
        with self.assertRaises(ws.Closed):
            sub.session()
        self.assertEqual(opened[1], ("wss://next", False))
        self.assertTrue(old.closed and new.closed)
        self.assertEqual(len([c for c in fake.calls if c[1].endswith("eventsub/subscriptions")]), len(events.TWITCH))
        self.assertEqual(hub.published[0][0], "follower-latest")
        self.assertIn(38, old.timeouts, "silence is not noticed")


def jwt(claims):
    middle = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=")
    return f"head.{middle}.sign"


class Tips(helpers.Case):
    def test_streamelements_subscribes_to_the_account_in_the_token(self):
        kept, hub = self.data(), helpers.FakeHub()
        tip = {"type": "message", "topic": "channel.tips",
               "data": {"_id": "t1", "donation": {"user": {"username": "G"}, "amount": 4}}}
        socket = helpers.FakeSocket([{"type": "welcome"}, {"type": "response", "data": {}}, tip, tip])
        listener = tips.StreamElements(kept.logins, hub, connect=lambda url: socket)
        with self.assertRaises(ws.Closed):
            listener.session(jwt({"channel": "chan9"}))
        asked = json.loads(socket.sent[0])
        self.assertEqual((asked["data"]["room"], asked["data"]["token_type"], asked["data"]["topic"]),
                         ("chan9", "jwt", "channel.tips"))
        self.assertEqual(len(hub.published), 1)

    def test_a_refused_or_wrong_streamelements_token(self):
        listener = tips.StreamElements(self.data().logins, helpers.FakeHub())
        with self.assertRaises(ValueError):
            listener.handle({"type": "response", "error": "err_unauthorized"})
        with self.assertRaises(ValueError):
            listener.session("not-a-token")

    def test_a_reconnect_token_goes_in_the_address(self):
        listener = tips.StreamElements(self.data().logins, helpers.FakeHub())
        self.assertEqual(listener.handle({"type": "reconnect", "data": {"reconnect_token": "a b"}}),
                         tips.STREAMELEMENTS + "?reconnect_token=a%20b")

    def test_streamlabs_frames(self):
        hub = helpers.FakeHub()
        listener = tips.Streamlabs(self.data().logins, hub)
        listener.handle("40")
        self.assertEqual(listener.state, "connected")
        listener.handle("3")
        payload = {"type": "donation", "message": [{"_id": "d", "from": "G", "amount": "2"}]}
        listener.handle("42" + json.dumps(["event", payload]))
        self.assertEqual(hub.published[0][1]["amount"], 2)
        with self.assertRaises(ValueError):
            listener.handle("44\"Invalid token\"")

    def test_kofi_takes_only_the_right_token(self):
        kept, hub = self.data(), helpers.FakeHub()
        kofi = tips.Kofi(kept.logins, hub)
        data = {"verification_token": "right", "type": "Donation", "amount": "3", "from_name": "J", "message_id": "k"}
        self.assertEqual(kofi.receive(data), 403, "accepted with no token saved")
        kofi.set_token("right")
        self.assertEqual(kofi.receive(dict(data, verification_token="wrong")), 403)
        self.assertEqual(kofi.receive(dict(data, verification_token="ñ")), 403)
        self.assertEqual((kofi.receive(data), kofi.receive(data)), (200, 200))
        self.assertEqual(len(hub.published), 1)
        self.assertNotIn("right", json.dumps(kofi.status()))
