"""The connection to Twitch: signing in, asking Helix for things, and the EventSub WebSocket that delivers chat, subs,
bits, follows, raids and redemptions as they happen.

Signing in uses Twitch's device code flow: the person approves a short code on Twitch's own page. With an application
registered as a public client there is no secret to keep. One registered as confidential, such as the application the Song
Request Bot uses, works too when its client secret is given, which is then kept with the sign-in."""
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import events as translate
import ws

AUTH = "https://id.twitch.tv/oauth2"
HELIX = "https://api.twitch.tv/helix"
EVENTSUB = "wss://eventsub.wss.twitch.tv/ws"
# The chat and redemption permissions are for song requests: the bot answers in chat, and can pause its own reward.
SCOPES = ["user:read:chat", "bits:read", "moderator:read:followers", "channel:manage:redemptions", "channel:read:goals",
          "chat:read", "chat:edit",
          "user:write:chat", "moderator:manage:shoutouts", "moderator:manage:announcements",
          "channel:manage:polls", "channel:manage:predictions", "channel:edit:commercial", "moderator:read:chatters", "channel:read:subscriptions", "user:manage:whispers", "channel:read:hype_train", "clips:edit", "channel:manage:broadcast",
          "moderator:manage:chat_settings", "moderator:manage:shield_mode", "moderator:manage:chat_messages", "moderator:manage:banned_users",
          "channel:read:ads", "channel:manage:ads"]
GRANT = "urn:ietf:params:oauth:grant-type:device_code"
NOT_PUBLIC = ("This Twitch application's client type is not Public, so without its client secret the sign-in cannot be "
              "renewed and ends after about four hours. Sign in again with the client secret filled in, or use an application "
              "with the client type set to Public.")
WRONG_SECRET = "Twitch did not accept that client secret. Copy it again from your application, and sign in again."


class TwitchError(Exception):
    def __init__(self, message, status=0, detail=""):
        super().__init__(message)
        self.status, self.detail = status, detail


def request(url, method="GET", headers=None, form=None, body=None, timeout=15):
    headers = dict(headers or {})
    data = None
    if form is not None:
        data = urllib.parse.urlencode(form).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    elif body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=headers, method=method),  # nosec B310  # only fixed https addresses are passed in
                                    timeout=timeout) as answer:
            raw = answer.read(4 * 1024 * 1024)
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as error:
        try:
            detail = str(json.loads(error.read(65536)).get("message", ""))[:200]
        except (ValueError, AttributeError, OSError):
            detail = ""
        raise TwitchError(f"Twitch answered {error.code}. {detail}".strip(), error.code, detail) from None
    except (urllib.error.URLError, OSError, ValueError) as error:
        raise TwitchError(f"Twitch could not be reached. {getattr(error, 'reason', error)}") from None


class Account:
    """Who is signed in, and a token that works. Twitch's refresh tokens for apps like this can only be used once, so
    each new one is saved the moment it arrives, and only one refresh happens at a time."""

    def __init__(self, logins, http=request, clock=time.time):
        self.logins, self.http, self.clock = logins, http, clock
        self.lock = threading.RLock()
        self.pending = None                       # the code waiting to be approved
        self.problem = ""
        self.changed = threading.Event()

    def saved(self):
        return self.logins.get("twitch", {})

    def status(self):
        saved = self.saved()
        return {"signedIn": bool(saved.get("access")), "login": saved.get("login", ""),
                "name": saved.get("name", ""), "clientId": saved.get("client_id", ""),
                "code": {k: self.pending[k] for k in ("user_code", "verification_uri")} if self.pending else None,
                "problem": self.problem}

    @staticmethod
    def with_secret(form, secret):
        return dict(form, client_secret=secret) if secret else form

    def start(self, client_id, wait=time.sleep, background=True, secret=""):
        client_id, secret = str(client_id).strip(), str(secret or "").strip()
        if secret and not (secret.isalnum() and 10 <= len(secret) <= 64):
            raise TwitchError("That does not look like a client secret.")
        if not client_id.isalnum() or not 10 <= len(client_id) <= 64:
            raise TwitchError("That does not look like a Client ID. Copy it from your app in the Twitch developer console.")
        try:
            answer = self.http(f"{AUTH}/device", "POST", form={"client_id": client_id, "scopes": " ".join(SCOPES)})
        except TwitchError as error:
            raise TwitchError(f"{error} Check the Client ID, and that the app's client type is Public.") from None
        pending = {"client_id": client_id, "secret": secret, "device_code": answer["device_code"], "user_code": answer["user_code"],
                   "verification_uri": answer["verification_uri"], "interval": max(1, int(answer.get("interval", 5))),
                   "until": self.clock() + int(answer.get("expires_in", 1800))}
        with self.lock:
            self.pending, self.problem = pending, ""
        if background:
            threading.Thread(target=self.wait_for_approval, args=(pending, wait), daemon=True).start()
        return pending

    def wait_for_approval(self, pending, wait=time.sleep):
        while self.pending is pending:
            if self.clock() > pending["until"]:
                self.problem, self.pending = "The code ran out before it was approved. Start signing in again.", None
                return False
            wait(pending["interval"])
            if self.pending is not pending:
                return False
            try:
                token = self.http(f"{AUTH}/token", "POST", form=self.with_secret({
                    "client_id": pending["client_id"], "scopes": " ".join(SCOPES),
                    "device_code": pending["device_code"], "grant_type": GRANT}, pending.get("secret")))
                self.keep(pending["client_id"], token, pending.get("secret", ""))
                self.check_it_renews()
                self.pending = None
                self.changed.set()
                return True
            except TwitchError as error:
                if "authorization_pending" in error.detail or error.status == 0 or error.status >= 500:
                    continue
                self.problem, self.pending = f"Signing in did not finish. {error}", None
        return False

    def keep(self, client_id, token, secret=""):
        who = self.http(f"{AUTH}/validate", headers={"Authorization": f"OAuth {token['access_token']}"})
        with self.lock:
            saved = {"client_id": client_id, "access": token["access_token"], "refresh": token.get("refresh_token", ""),
                     "user_id": who["user_id"], "login": who["login"], "name": who["login"], "secret": secret}
            self.logins.set("twitch", saved)
        try:
            people = self.helix("users").get("data") or []
            if people:
                saved = self.saved()
                saved["name"] = people[0].get("display_name", saved["login"])
                self.logins.set("twitch", saved)
        except TwitchError:
            pass

    def check_it_renews(self):
        """Renew once straight away. An application registered the wrong way signs in perfectly well and only fails hours
        later, in the middle of a stream, so it is much kinder to find that out now."""
        try:
            self.refresh(self.saved().get("access"), keep_if_refused=True)
        except TwitchError as error:
            if "client secret" in error.detail.lower():
                self.problem = self.secret_trouble()

    def secret_trouble(self):
        return WRONG_SECRET if self.saved().get("secret") else NOT_PUBLIC

    def refresh(self, used, keep_if_refused=False):
        """Swap an access token that has stopped working for a new one. `used` is the one that failed, so that two
        threads finding that out together only refresh once."""
        with self.lock:
            saved = self.saved()
            if not saved:
                raise TwitchError("Sign in to Twitch first.", 401)
            if saved["access"] != used:
                return saved["access"]
            try:
                token = self.http(f"{AUTH}/token", "POST", form=self.with_secret({
                    "client_id": saved["client_id"], "grant_type": "refresh_token", "refresh_token": saved["refresh"]},
                    saved.get("secret")))
            except TwitchError as error:
                # Twitch answers 403 to a wrong secret, and 400 or 401 to the rest.
                secret_refused = "client secret" in error.detail.lower()
                if (error.status in (400, 401) or secret_refused) and not keep_if_refused:
                    trouble = self.secret_trouble()
                    self.logins.set("twitch", None)
                    self.problem = (trouble if secret_refused
                                    else "Twitch has ended the sign-in. Please sign in again.")
                    self.changed.set()
                raise
            saved.update(access=token["access_token"], refresh=token.get("refresh_token", saved["refresh"]))
            self.logins.set("twitch", saved)
            return saved["access"]

    def helix(self, path, method="GET", body=None):
        saved = self.saved()
        if not saved:
            raise TwitchError("Sign in to Twitch first.", 401)
        token = saved["access"]
        for attempt in (1, 2):
            try:
                return self.http(f"{HELIX}/{path}", method, body=body,
                                 headers={"Authorization": f"Bearer {token}", "Client-Id": saved["client_id"]})
            except TwitchError as error:
                # A permission that was never given is also a 401, and a new token would not have it either.
                if error.status != 401 or attempt == 2 or "scope" in error.detail.lower():
                    raise
                token = self.refresh(token)

    def validate(self):
        """Twitch asks apps to check their sign-in every hour."""
        saved = self.saved()
        if not saved:
            return
        try:
            self.http(f"{AUTH}/validate", headers={"Authorization": f"OAuth {saved['access']}"})
        except TwitchError as error:
            if error.status == 401:
                self.refresh(saved["access"])

    def sign_out(self):
        with self.lock:
            saved, self.pending, self.problem = self.saved(), None, ""
            self.logins.set("twitch", None)
        if saved:
            try:
                self.http(f"{AUTH}/revoke", "POST", form={"client_id": saved["client_id"], "token": saved["access"]})
            except TwitchError:
                pass
        self.changed.set()


class EventSub:
    def __init__(self, account, hub, connect=ws.connect, clock=time.time, extensions=None, goals=None,
                 watch=None, decorate=None):
        self.account, self.hub, self.connect, self.clock = account, hub, connect, clock
        self.extensions, self.goals = extensions, goals
        self.watch, self.decorate = watch, decorate
        self.state, self.detail = "off", ""
        self.kinds = {}                       # kind of event -> "" when Twitch is sending it, or why not
        self.badges = {}
        self.chat_ids = []                    # recent chat messages, so clearing chat can take them off the screen
        self.followers = {}
        self.socket = None
        self.stopped = threading.Event()

    def status(self):
        return {"state": self.state, "detail": self.detail,
                "events": [{"name": label, "ok": not self.kinds[kind], "problem": self.kinds[kind]}
                           for kind, _, _, _, label in translate.TWITCH if kind in self.kinds]}

    def load_badges(self):
        found = {}
        user = self.account.saved().get("user_id", "")
        for path in ("chat/badges/global", f"chat/badges?broadcaster_id={user}"):
            try:
                for kind in self.account.helix(path).get("data") or []:
                    for version in kind.get("versions") or []:
                        found[f"{kind.get('set_id')}/{version.get('id')}"] = version.get("image_url_2x", "")
            except TwitchError:
                pass                          # chat still works, without the little pictures
        self.badges = found

    def subscribe(self, session):
        user = self.account.saved().get("user_id", "")
        self.kinds = {}
        for kind, version, condition, _, _ in translate.TWITCH:
            try:
                self.account.helix("eventsub/subscriptions", "POST", {
                    "type": kind, "version": version, "condition": {key: user for key in condition},
                    "transport": {"method": "websocket", "session_id": session}})
                self.kinds[kind] = ""
            except TwitchError as error:
                self.kinds[kind] = str(error)

    def tell(self, kind, event):
        if self.watch:
            try:
                self.watch(kind, event)
            except Exception:              # the chat bot or the like going wrong must not cost the overlays their events
                pass

    def deliver(self, kind, event):
        self.tell(kind, event)
        if kind == "channel.chat.clear":
            ids, self.chat_ids = self.chat_ids, []
            for ident in ids:
                self.hub.publish("delete-message", {"msgId": ident})
            return
        if str(kind).startswith("channel.goal."):
            if self.goals:
                self.goals.event(kind, event)
            return
        entry = next((e for e in translate.TWITCH if e[0] == kind), None)
        if not entry or not entry[3]:
            return
        if kind == "channel.chat.message":
            self.chat_ids = (self.chat_ids + [str(event.get("message_id", ""))])[-150:]
            pairs = translate.chat(event, self.badges)
            if self.decorate:
                self.decorate(pairs[0][1]["data"])
            if self.extensions:
                pairs += self.extensions.from_chat(event)
        else:
            pairs = entry[3](event)
        if kind == "channel.follow":
            # Somebody who unfollows and follows again would otherwise be thanked, and counted, every time.
            who, now = str(event.get("user_id", "")), self.clock()
            if now - self.followers.get(who, -1e12) < 12 * 3600:
                return
            self.followers[who] = now
        for listener, out in pairs:
            self.hub.publish(listener, out)

    def handle(self, message):
        """One message from the socket. Returns ("welcome", session), ("reconnect", url) or None."""
        meta, payload = message.get("metadata") or {}, message.get("payload") or {}
        kind = meta.get("message_type")
        if kind == "session_welcome":
            return "welcome", payload["session"]
        if kind == "session_reconnect":
            return "reconnect", payload["session"]["reconnect_url"]
        if kind == "notification" and self.hub.fresh("twitch:" + str(meta.get("message_id", ""))):
            self.deliver((payload.get("subscription") or {}).get("type"), payload.get("event") or {})
        elif kind == "revocation":
            gone = payload.get("subscription") or {}
            self.kinds[gone.get("type")] = f"Twitch stopped sending this ({gone.get('status')}). Sign in again."
        return None

    def open(self, url):
        socket = self.connect(url)
        socket.settimeout(30)
        step = self.handle(json.loads(socket.recv()))
        if not step or step[0] != "welcome":
            socket.close()
            raise ws.Closed(1002, "Twitch did not say hello")
        # Twitch promises a message at least this often. A few seconds of grace, and then the line is taken to be dead.
        socket.settimeout(int(step[1].get("keepalive_timeout_seconds") or 10) + 8)
        return socket, step[1]

    def session(self):
        """One connection, from hello until it drops."""
        self.socket, hello = self.open(EVENTSUB + "?keepalive_timeout_seconds=30")
        try:
            self.subscribe(hello["id"])
            if not any(not problem for problem in self.kinds.values()):
                raise TwitchError(next(iter(self.kinds.values()), "Twitch accepted nothing."))
            self.state, self.detail = "connected", ""
            if self.goals:
                self.goals.refresh()
            self.tell("connected", {})
            while not self.stopped.is_set() and not self.account.changed.is_set():
                step = self.handle(json.loads(self.socket.recv()))
                if step and step[0] == "reconnect":
                    # The new connection is opened before the old one is let go, so nothing falls between them.
                    new, _ = self.open(step[1])
                    self.socket.close()
                    self.socket = new
        finally:
            self.socket.close()

    def run(self):
        wait = 1
        while not self.stopped.is_set():
            self.account.changed.clear()
            if not self.account.saved():
                self.state, self.detail, self.kinds = "off", "", {}
                if self.goals:
                    self.goals.clear()
                self.account.changed.wait(5)
                continue
            self.state = "connecting"
            began = self.clock()
            try:
                self.account.validate()
                self.load_badges()
                self.session()
            except (ws.Closed, TwitchError, OSError, ValueError, KeyError) as error:
                if self.account.changed.is_set() or self.stopped.is_set():
                    continue
                self.state, self.detail = "retrying", str(error)
                wait = 1 if self.clock() - began > 60 else min(wait * 2, 60)
                self.account.changed.wait(wait)

    def start(self):
        threading.Thread(target=self.run, daemon=True).start()

        def hourly():
            while not self.stopped.wait(3600):
                try:
                    self.account.validate()
                    if self.goals:
                        self.goals.refresh()
                except TwitchError:
                    pass
        threading.Thread(target=hourly, daemon=True).start()

        def watch():
            # A change of sign-in has to interrupt a connection that is quietly waiting.
            while not self.stopped.wait(1):
                if self.account.changed.is_set() and self.socket:
                    self.socket.close()
        threading.Thread(target=watch, daemon=True).start()
