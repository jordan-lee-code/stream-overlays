"""Tips, which Twitch knows nothing about. StreamElements and Streamlabs are listened to over their own live
connections. Ko-fi can only send a web request, which is taken by the small public listener in server.py."""
import base64
import hmac
import json
import threading
import time
from urllib.parse import quote

import events as translate
import ws

STREAMELEMENTS = "wss://astro.streamelements.com/"
STREAMLABS = "wss://sockets.streamlabs.com/socket.io/?EIO=3&transport=websocket&token="


def account_in(token):
    """The StreamElements account a JWT token is for, which is written inside the token."""
    try:
        middle = token.split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(middle + "=" * (-len(middle) % 4)))
        return str(claims.get("channel") or "")
    except (IndexError, ValueError, AttributeError):
        return ""


class Listener:
    """Keeps one live connection to a tip service open, for as long as there is a token for it."""
    name = ""

    def __init__(self, logins, hub, connect=ws.connect):
        self.logins, self.hub, self.connect = logins, hub, connect
        self.state, self.detail = "off", ""
        self.changed, self.stopped = threading.Event(), threading.Event()
        self.socket = None

    def token(self):
        return self.logins.get(self.name, {}).get("token", "")

    def set_token(self, token):
        token = str(token or "").strip()
        self.logins.set(self.name, {"token": token} if token else None)
        self.state, self.detail = ("connecting" if token else "off"), ""
        self.changed.set()
        if self.socket:
            self.socket.close()

    def status(self):
        return {"state": self.state, "detail": self.detail, "set": bool(self.token())}

    def run(self):
        wait = 2
        while not self.stopped.is_set():
            self.changed.clear()
            token = self.token()
            if not token:
                self.state, self.detail = "off", ""
                self.changed.wait(5)
                continue
            self.state = "connecting"
            began = time.time()
            try:
                self.session(token)
            except (ws.Closed, OSError, ValueError, KeyError, TypeError, AttributeError) as error:
                if self.changed.is_set() or self.stopped.is_set():
                    continue
                self.state, self.detail = "retrying", str(error)
                wait = 2 if time.time() - began > 60 else min(wait * 2, 120)
                self.changed.wait(wait)

    def start(self):
        threading.Thread(target=self.run, daemon=True).start()


class StreamElements(Listener):
    name = "streamelements"

    def handle(self, message):
        """Returns an address to move to, when asked to."""
        kind, data = message.get("type"), message.get("data") or {}
        if kind == "response":
            if message.get("error"):
                raise ValueError(f"StreamElements would not accept the token ({message['error']}).")
            self.state, self.detail = "connected", ""
        elif kind == "message" and message.get("topic") == "channel.tips":
            ident, pairs = translate.streamelements_tip(data)
            self.hub.publish_all(pairs, "se:" + ident if ident else "")
        elif kind == "reconnect":
            return STREAMELEMENTS + "?reconnect_token=" + quote(str(data.get("reconnect_token", "")), safe="")
        return None

    def session(self, token):
        room = account_in(token)
        if not room:
            raise ValueError("That is not a StreamElements JWT token.")
        self.socket = self.connect(STREAMELEMENTS)
        try:
            self.socket.settimeout(80)           # the server pings every 30 seconds, so silence this long means it is gone
            self.socket.send(json.dumps({"type": "subscribe", "nonce": "tips", "data": {
                "topic": "channel.tips", "room": room, "token": token, "token_type": "jwt"}}))
            while not self.stopped.is_set() and not self.changed.is_set():
                move = self.handle(json.loads(self.socket.recv()))
                if move:
                    new = self.connect(move)
                    new.settimeout(80)
                    self.socket.close()
                    self.socket = new
        finally:
            self.socket.close()


class Streamlabs(Listener):
    """Streamlabs speaks socket.io, version 2, which over a WebSocket is a short number in front of each message."""
    name = "streamlabs"

    def handle(self, text):
        if text.startswith("40"):
            self.state, self.detail = "connected", ""
        elif text.startswith("42"):
            parts = json.loads(text[2:])
            if len(parts) > 1 and parts[0] == "event":
                for ident, pairs in translate.streamlabs_events(parts[1]):
                    self.hub.publish_all(pairs, "sl:" + ident if ident else "")
        elif text.startswith(("41", "44")):
            raise ValueError("Streamlabs would not accept the token.")

    def session(self, token):
        socket = self.socket = self.connect(STREAMLABS + quote(token, safe=""))
        over = threading.Event()
        try:
            socket.settimeout(30)
            first = socket.recv()
            if not first.startswith("0"):
                raise ValueError("Streamlabs did not say hello.")
            hello = json.loads(first[1:])
            every = max(1.0, hello.get("pingInterval", 25000) / 1000)
            socket.settimeout(every + hello.get("pingTimeout", 5000) / 1000 + 10)

            def beat():
                while not over.wait(every):
                    try:
                        socket.send("2")
                    except ws.Closed:
                        return
            threading.Thread(target=beat, daemon=True).start()
            while not self.stopped.is_set() and not self.changed.is_set():
                self.handle(socket.recv())
        finally:
            over.set()
            socket.close()


class Kofi:
    """Checks what arrives at the Ko-fi address, and passes real tips on."""

    def __init__(self, logins, hub):
        self.logins, self.hub = logins, hub
        self.last = ""

    def token(self):
        return self.logins.get("kofi", {}).get("token", "")

    def set_token(self, token):
        token = str(token or "").strip()
        self.logins.set("kofi", {"token": token} if token else None)
        self.last = ""

    def status(self):
        return {"set": bool(self.token()), "detail": self.last}

    def receive(self, data):
        """`data` is the webhook's JSON. Returns the status to answer with."""
        ours = self.token()
        if not isinstance(data, dict) or not ours or not hmac.compare_digest(
                str(data.get("verification_token", "")).encode(), ours.encode()):
            self.last = "Something arrived with the wrong verification token, and was ignored."
            return 403
        ident, pairs = translate.kofi_event(data)
        self.hub.publish_all(pairs, "kofi:" + ident if ident else "")
        self.last = ("A tip arrived from Ko-fi." if pairs else
                     f"Ko-fi sent a {str(data.get('type', 'message'))[:30]}, which is not counted as a tip.")
        return 200
