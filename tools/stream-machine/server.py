"""The app's own web server, which only this computer can reach. It serves the dashboard, one page for each overlay to be
used as a browser source, and the WebSocket those pages listen on.

Any website open in a browser can try to talk to an address on the same computer, so a request has to name this server
as its host, and anything that changes something has to come from one of this server's own pages. Nothing here ever
hands out a sign-in."""
import hmac
import html
import json
import mimetypes
import os
import re
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import assets
import backup
import bitalerts
import commands
import commandwords
import redeems
import beat
import dataset
import speech
import custom
import appearance
import library
import modaccess
import window
import ws
from twitch import TwitchError

WEB = Path(__file__).resolve().parent / "web"
SOUNDS = {".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4", ".webm": "video/webm"}
PICTURES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".mp4": "video/mp4"}
MEDIA = dict(SOUNDS, **PICTURES)       # no SVG, which can carry a script
# How far back an overlay is given what it missed, where the usual twelve hours would be wrong: nobody wants every alert
# from the last stream to play one after another when OBS opens.
CATCH_UP = {"alert-box": 120, "bit-alerts": 120, "raid-welcome": 120}
BODY = 2 * 1024 * 1024
CARD_NAME = frozenset("abcdefghijklmnopqrstuvwxyz0123456789-")
PIECE = 4 * 1024 * 1024        # as much of a video as is read from the disk for one request
UPLOAD = 60 * 1024 * 1024          # room for a short video alert


class Problem(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def embed(value):
    """JSON that is safe inside a script element."""
    return json.dumps(value, ensure_ascii=False).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def overlay_page(app, ident, preview, instance=None, guest=False):
    instance = instance or app.instance(ident)
    name = instance["overlay"]
    nonce = secrets.token_urlsafe(16)
    config = {"id": ident, "overlay": name, "preview": preview, "rev": app.rev_of(instance) if instance["rev"] else "",
              "fieldData": app.pointed(instance, app.field_data(instance) if preview else app.live_field_data(instance)),
              "channel": app.channel()}
    if not preview and ident in app.moves.config()["keepClear"]:
        config["keepClear"] = True                   # the page tells the app where it is showing, for the camera to keep clear of
    made = app.library.native(name)
    replay = bool(made and made.get("replay"))
    live = bool(made) and not replay and not made.get("own")
    if replay:
        config["fieldData"] = app.forced(name, config["fieldData"])
        if preview:
            config["overlay"] = made["base"]              # its preview is the ordinary one's, pretend players and all
    music = name in beat.SUPPORTED
    if music:
        config["beat"] = instance.get("beat") or {}
    through = not preview and app.through_spotify(name, config["fieldData"])
    if through:
        # The overlay is never given the sign-in. These only need to be something, and its requests are answered here.
        config["fieldData"] = dict(config["fieldData"], spotifyClientId="app", spotifyRefreshToken="app")
    if guest:
        config["fieldData"] = modaccess.without_secrets(config["fieldData"])
    # An overlay shows what strangers type and shares an address with the dashboard, so only the app's own scripts may run
    # on it: anything slipped into the page, such as a handler on an element, is refused by the browser.
    return ("<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n"
            f"<meta http-equiv=\"Content-Security-Policy\" content=\"script-src 'self' 'nonce-{nonce}'; object-src 'none'; base-uri 'none'\">\n"
            f"<title>{html.escape(instance['name'])}</title>\n"
            "<style>html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; }</style>\n"
            f"<link rel=\"stylesheet\" href=\"/overlay/{name}/widget.css\">\n</head>\n<body>\n"
            f"{app.library.read(name, 'widget.html')}\n"
            f"<script nonce=\"{nonce}\">window.__streamMachine = {embed(config)};</script>\n"
            + ("<script src=\"/web/pretend.js\"></script>\n" if preview and not live else "") +
            ("<script src=\"/web/look.js\"></script>\n<script src=\"/web/native.js\"></script>\n" if live else
             "<script src=\"/web/replay.js\"></script>\n" if replay and not preview else "<script src=\"/web/shim.js\"></script>\n")
            + "<script src=\"/web/clip.js\"></script>\n"
            + ("<script src=\"/web/level.js\"></script>\n" if made and made.get("own") else "")
            + ("<script src=\"/web/beat.js\"></script>\n" if music else "")
            + ("<script src=\"/web/spotify.js\"></script>\n" if through else "") +
            f"<script src=\"/overlay/{name}/widget.js\"></script>\n</body>\n</html>\n")


def tangia_page(said, query):
    """What Tangia's alert shows: nothing, because it sits on stream, unless the address asks to see."""
    shown = (f"<pre style=\"font:12px monospace;color:#fff;background:#000c;padding:6px;white-space:pre-wrap\">{html.escape(said)}</pre>"
             if query.get("debug") == ["1"] else "")
    return f"<!doctype html><meta charset=\"utf-8\"><title>Tangia</title><body style=\"margin:0;background:transparent\">{shown}"


class Handler(BaseHTTPRequestHandler):
    server_version = "StreamMachine"
    sys_version = ""
    timeout = 30

    @property
    def app(self):
        return self.server.app

    def log_message(self, *args):
        pass

    # ---- answering -----------------------------------------------------------------------------------------------

    def answer(self, status, body=b"", kind="text/plain; charset=utf-8", cache="no-store", extra=None):
        self.send_response(status)
        for name, value in (extra or {}).items():
            self.send_header(name, value)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
        if not self.path.startswith("/tangia/"):           # Tangia's own alert page may need to frame that one
            self.send_header("X-Frame-Options", "SAMEORIGIN")
        if kind.startswith("text/html") and b"http-equiv=\"Content-Security-Policy\"" not in body and not self.path.startswith("/tangia/") and "Content-Security-Policy" not in (extra or {}):
            self.send_header("Content-Security-Policy", "script-src 'self'; object-src 'none'; base-uri 'none'")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def json(self, value, status=200):
        self.answer(status, json.dumps(value, ensure_ascii=False).encode(), "application/json")

    def page(self, text):
        self.answer(200, text.encode(), "text/html; charset=utf-8")

    def ours(self):
        port = self.server.server_address[1]
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        if self.headers.get("Host", "") not in hosts:
            raise Problem(403, "Open the app at its own address.")
        origin = self.headers.get("Origin")
        if origin is not None and origin not in {f"http://{h}" for h in hosts}:
            raise Problem(403, "Another website may not talk to the app.")

    def body(self, limit=BODY):
        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            raise Problem(411, "A length is needed.") from None
        if not 0 <= length <= limit:
            raise Problem(413, "That is too large.")
        return self.rfile.read(length)

    def sent(self):
        if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json":
            raise Problem(415, "JSON is expected.")
        try:
            return json.loads(self.body() or b"null")
        except ValueError:
            raise Problem(400, "That is not JSON.") from None

    def handle_one(self, work):
        try:
            self.ours()
            url = urlsplit(self.path)
            work([unquote(p) for p in url.path.split("/") if p], parse_qs(url.query))
        except Problem as problem:
            self.json({"error": str(problem)}, problem.status)
        except KeyError:
            self.json({"error": "There is nothing by that name."}, 404)
        except (ValueError, TwitchError) as error:
            self.json({"error": str(error)}, 400)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except OSError as error:
            self.json({"error": f"The computer would not allow that: {error.strerror or error}"}, 500)

    def do_GET(self):
        url = urlsplit(self.path)
        parts = url.path.split("/")
        if len(parts) == 4 and parts[1] == "custom" and parts[3] == "ws":
            return self.custom_socket(parts[2], parse_qs(url.query).get("t", [""])[0])
        self.handle_one(self.get)

    def custom_socket(self, ident, token):
        """The one connection a custom code overlay has. Its page is sandboxed, so it has no origin to check: the secret
        made for it is what lets it in, and all it can do is hear what happens and keep things of its own."""
        port = self.server.server_address[1]
        key = self.headers.get("Sec-WebSocket-Key")
        app = self.app
        if (self.headers.get("Host", "") not in {f"127.0.0.1:{port}", f"localhost:{port}"} or self.headers.get("Origin") not in (None, "null")
                or not app.custom.right(ident, token) or self.headers.get("Upgrade", "").lower() != "websocket" or not key):
            return self.json({"error": "This address is for your own overlay."}, 403)
        self.wfile.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                          f"Sec-WebSocket-Accept: {ws.accept_key(key)}\r\n\r\n").encode())
        self.close_connection = True
        self.connection.settimeout(None)
        socket = ws.WebSocket(self.rfile, self.wfile, self.connection, masked=False)
        client = app.hub.join(socket, ident, 0)
        client.send({"t": "hello", "rev": app.custom.get(ident)["rev"]})
        mine, tag = set(), f"{ident}:{secrets.token_hex(4)}:"         # the turns this connection holds or waits for
        try:
            while True:
                try:
                    said = json.loads(socket.recv())
                    if said.get("t") == "ready":
                        app.hub.ready(client)
                    elif said.get("t") == "get":
                        client.send({"t": "got", "n": said.get("n"), "value": app.custom.kept(ident, said.get("key"))})
                    elif said.get("t") == "set":
                        app.custom.keep(ident, said.get("key"), said.get("value"))
                    elif said.get("t") == "turn" and len(mine) < 20:
                        who, kind = tag + str(said.get("id"))[:12], "alerts" if said.get("kind") == "alerts" else "silent"
                        mine.add(who)
                        client.send({"t": "go" if app.turns.ask(who, kind, ident + " " + str(said.get("key", ""))[:300]) else "wait", "id": said.get("id")})
                    elif said.get("t") == "done":
                        app.turns.done(tag + str(said.get("id"))[:12])
                        mine.discard(tag + str(said.get("id"))[:12])
                except (ValueError, AttributeError, KeyError):
                    continue
        except ws.Closed:
            pass
        finally:
            for who in mine:
                app.turns.done(who)
            app.hub.leave(client)
            socket.close()

    def do_HEAD(self):
        self.handle_one(self.get)

    def do_POST(self):
        self.handle_one(self.post)

    def do_DELETE(self):
        self.handle_one(self.delete)

    # ---- reading -------------------------------------------------------------------------------------------------

    def get(self, parts, query, guest=False):
        app = self.app
        if not parts:
            return self.file(WEB / "dashboard.html")
        head, rest = parts[0], parts[1:]
        if head == "web" and rest == ["design.js"]:
            # The dev pages' script hands itself to whatever is called `module`, so one is lent to it here.
            code = "(function () {\nvar module = { exports: {} };\n" + app.library.design_code() + "\nwindow.StreamDesign = module.exports;\n}());\n"
            return self.answer(200, code.encode(), "text/javascript; charset=utf-8")
        if head == "web" and rest == ["presets.js"]:
            return self.answer(200, app.library.presets_code().encode(), "text/javascript; charset=utf-8")
        if head == "key" and len(rest) == 2:
            # A Stream Deck button, or anything else that holds the secret this computer made.
            if not secrets.compare_digest(rest[0].encode(), app.hotkeys.key().encode()):
                raise KeyError(self.path)
            app.do_shortcut(rest[1])
            return self.json({"done": True})
        if head == "control" and len(rest) == 2:
            # A Stream Deck key made by the plugin. It holds the secret the app made, and only this computer is answered.
            self.ours()
            found = app.songs.press(rest[0], rest[1])
            if found is None:
                raise KeyError(self.path)
            status, said, late = found
            return self.answer(status, json.dumps(said).encode(), "application/json", extra=dict(late, **{"Cache-Control": "no-store"}))
        if head == "deck" and len(rest) == 2 and rest[0] == "live":
            if not secrets.compare_digest(rest[1].encode(), app.hotkeys.key().encode()):
                raise KeyError(self.path)
            return self.answer(200, json.dumps(app.deck_live()).encode(), "application/json", extra={"Cache-Control": "no-store"})
        if head == "deck" and len(rest) == 2 and rest[0] == "icon" and rest[1].endswith(".png"):
            return self.answer(200, app.deck_picture(rest[1][:-4]), "image/png", extra={"Cache-Control": "no-store"})
        if head == "deck" and rest in (["plugin"], ["pictures"]):
            base = f"http://127.0.0.1:{self.server.server_address[1]}"
            plugin = rest == ["plugin"]
            data = app.deck_plugin(base) if plugin else app.deck_pictures()
            name = "StreamMachine.streamDeckPlugin" if plugin else "StreamMachine-deck-buttons.zip"
            return self.answer(200, data, "application/octet-stream", extra={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})
        if head == "custom" and len(rest) == 1:
            page = app.custom_page(rest[0], query.get("preview") == ["1"]).encode()
            return self.answer(200, page, "text/html; charset=utf-8", extra={"Content-Security-Policy": custom.SANDBOX, "Referrer-Policy": "no-referrer"})
        if head == "trims.json" and not rest:
            return self.json(app.imports.trims())
        if head == "web" and rest == ["appearance.css"]:
            return self.answer(200, appearance.css(app.data.settings.get("appearance", {})).encode(), "text/css; charset=utf-8")
        if head == "web" and rest == ["look.js"]:
            return self.answer(200, app.library.look_code().encode(), "text/javascript; charset=utf-8")
        if head == "web" and len(rest) == 1:
            # Only a file found in that folder is ever opened; what was asked for just picks one of them.
            return self.file({p.name: p for p in WEB.iterdir() if p.suffix in (".js", ".css")}[rest[0]])
        if head == "o" and len(rest) == 1:
            return self.page(overlay_page(app, rest[0], query.get("preview") == ["1"]))
        if head == "try" and len(rest) == 1:
            # Any overlay as it comes, for trying a theme on, whether or not it has been added.
            if not app.library.has(rest[0]):
                raise KeyError(rest[0])
            plain = {"overlay": rest[0], "name": app.library.describe(rest[0])["title"], "rev": ""}
            return self.page(overlay_page(app, "try", True, plain, guest=guest))
        if head == "overlay" and len(rest) == 2 and rest[1] in library.FILES:
            return self.answer(200, app.library.read(rest[0], rest[1]).encode(), library.FILES[rest[1]] + "; charset=utf-8")
        if head == "speech" and len(rest) == 1:
            return self.answer(200, app.speech.sound(rest[0]), "audio/wav")
        if head == "card" and len(rest) == 1 and rest[0].endswith(".png") and set(rest[0][:-4]) <= CARD_NAME:
            picture = app.card_picture(rest[0][:-4])
            if not picture:
                raise KeyError(rest[0])
            return self.answer(200, picture.read_bytes(), "image/png")
        if head == "assets" and rest:
            path = app.assets.find(rest)
            if not path:
                raise KeyError(rest[-1])
            return self.media(path, MEDIA[path.suffix.lower()])
        if head == "tangia" and len(rest) == 1:
            status, said = app.extensions.tangia(rest[0], urlsplit(self.path).query)
            return self.page(tangia_page(said, query)) if status == 200 else self.answer(status)
        if head == "games" and rest == ["wheel", "state"]:
            return self.json(app.games.wheel.state())
        if head == "games" and rest == ["lie", "state"]:
            return self.json(app.games.lie.public())
        if head == "games" and rest == ["lie"]:
            said = app.games.lie_asks(query.get("q", [""])[0], query.get("key", [""])[0], query.get("id", [""])[0])
            return self.answer(200, said.encode())
        if head == "c" and len(rest) == 1:
            app.canvases.get(rest[0])
            return self.file(WEB / "canvas.html")
        if head in ("dock", "stage") and not rest:
            return self.file(WEB / ("control.html" if head == "dock" else "stage.html"))
        if head == "icon.png" and not rest:
            return self.answer(200, (WEB.parent / "icon.png").read_bytes(), "image/png")
        if head == "spotify" and rest == ["now"]:
            return self.json(app.songs.now_playing())
        if head == "queue.json" and not rest:
            return self.json(app.songs.feed())
        if head == "ws" and not rest:
            return self.socket(query)
        if head == "api":
            if rest == ["alive"]:
                return self.json({})
            if rest == ["state"]:
                if self.headers.get("Sec-Fetch-Site") == "same-origin":       # the dashboard itself, and not a probe
                    app.dashboard_seen = time.time()
                return self.json(app.state())
            if len(rest) == 2 and rest[0] == "fields":
                return self.json({"fields": app.library.fields(rest[1])})
            if rest == ["totals"]:
                return self.json(app.totals())
            if rest == ["assets"]:
                return self.json({"files": app.assets.listing(query.get("kind", ["any"])[0], query.get("for", [""])[0])})
            if rest == ["assets", "folder"]:
                return self.json(app.assets.status())
            if rest == ["folders"]:
                return self.json(assets.folders(query.get("path", [""])[0]))
            if rest == ["appearance"]:
                return self.json(app.colours())
            if rest == ["themes"]:
                return self.json({"themes": app.themes.all(), "default": app.themes.default()})
            simple = {"control": app.control, "shoutouts": app.chatbot.shoutout_status, "commands": lambda: commands.active(app), "chatbot": app.chatbot.status, "history": app.history.summary,
                      "actions": lambda: {"rules": app.actions.rules(), "problem": app.actions.problem},
                      "obs": lambda: {"address": app.obs.address(), "password": bool(app.data.logins.get("obs", {}))},
                      "ready": app.ready}
            if len(rest) == 1 and rest[0] in simple:
                return self.json({"found": simple[rest[0]]()})
            if len(rest) == 2 and rest[0] == "canvases":
                return self.json({"canvas": app.canvases.get(rest[1]), "url": app.canvas_url(rest[1])})
            if rest == ["games"]:
                return self.json(app.games.status())
            if rest == ["games", "order"]:
                return self.json({"rows": app.games.order()})
            if rest == ["thanks"]:
                return self.json({"kinds": app.thanks.config(), "botOn": app.chatbot.on()})
            if rest == ["code"]:
                return self.json({"overlays": [{"id": i, "name": o["name"]} for i, o in app.custom.all().items()]})
            if len(rest) == 2 and rest[0] == "code":
                return self.json(app.code_overlay(rest[1]))
            if rest == ["values"]:
                return self.json(dict(app.values.snapshot(), goals=app.values.goals()))
            if rest == ["triggers"]:
                return self.json(app.triggers.status())
            if rest == ["ads"]:
                return self.json({"now": app.ads.status(), "config": dict(app.ads.config(), botOn=app.chatbot.on())})
            if rest == ["shortcuts"]:
                return self.json(app.shortcut_page())
            if rest == ["deck"]:
                return self.json(app.deck_page(f"http://127.0.0.1:{self.server.server_address[1]}"))
            if rest == ["tags"]:
                return self.json(app.tags.page())
            if rest == ["moves"]:
                return self.json(app.moves.status())
            if rest == ["moves", "preview"]:
                return self.json({"image": app.moves.preview(str((query.get("scene") or [""])[0])[:200])})
            if rest == ["moves", "sources"]:
                return self.json(app.moves.sources(str((query.get("scene") or [""])[0])))
            if rest == ["lobby"]:
                return self.json(app.lobby_page())
            if rest == ["chatbot", "export"]:
                return self.json(app.chatbot.share())
            if rest == ["follows"]:
                return self.json(dict(app.follows.config(), botOn=app.chatbot.on()))
            if rest == ["ducking"]:
                return self.json(app.ducking.status())
            if rest == ["media", "cutter"]:
                return self.json(app.cutter.status())
            if rest == ["media", "new"]:
                return self.json({"files": app.imports.new()})
            if rest == ["bitalerts"]:
                amount = query.get("amount", [""])[0]
                if amount.isascii() and amount.isdigit() and 0 < int(amount) <= 1000000:
                    return self.json(app.bit_folder(int(amount)))
                return self.json(app.bit_alerts())
            if rest == ["loyalty"]:
                return self.json(app.loyalty(query.get("search", [""])[0]))
            if rest == ["speech"]:
                return self.json(app.speech.status())
            if rest == ["beat"]:
                return self.json(app.beat.status())
            if rest == ["walkons"]:
                return self.json(app.walkons.status())
            if rest == ["points"]:
                return self.json(app.points.status())
            if rest == ["tally"]:
                return self.json(app.tally.status())
            if rest == ["hypetrain"]:
                return self.json(dict(app.hypetrain.status(), words=app.hypetrain.words()))
            if rest == ["sounds"]:
                return self.json(app.sound_page())
            if rest == ["moderation"]:
                return self.json(app.moderation.status())
            if rest == ["stream", "chat"]:
                return self.json({"modes": app.stream.chat_modes()})
            if rest == ["stream"]:
                return self.json({"found": app.stream.look()})
            if rest == ["backups"]:
                return self.json(app.autobackup.status())
            if rest == ["songs"]:
                return self.json(app.songs.everything())
            if rest == ["activity"]:
                return self.json({"events": app.hub.recent()})
            if len(rest) == 2 and rest[0] == "overlays":
                instance = app.instance(rest[1])
                return self.json({"instance": instance, "fields": app.shown_fields(instance["overlay"]),
                                  "fieldData": app.field_data(instance), "url": app.url(rest[1])})
            if len(rest) == 2 and rest[0] == "store":
                return self.json({"value": app.data.widgets.get(rest[1])})
        raise KeyError(self.path)

    def media(self, path, kind):
        """A sound, picture or video. A player asks for it a part at a time, and only that part is read from the disk."""
        size = path.stat().st_size
        wanted = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", ""))
        if not wanted or not (wanted[1] or wanted[2]):
            return self.answer(200, path.read_bytes(), kind, extra={"Accept-Ranges": "bytes"})
        if wanted[1]:
            first = int(wanted[1])
            last = min(int(wanted[2]) if wanted[2] else first + PIECE - 1, size - 1)     # asked for the rest: give a piece
        else:                                              # the last so many bytes
            first, last = max(0, size - int(wanted[2])), size - 1
        if first > last:
            return self.answer(416, extra={"Content-Range": f"bytes */{size}"})
        with open(path, "rb") as found:
            found.seek(first)
            data = found.read(last - first + 1)
        self.answer(206, data, kind, extra={"Accept-Ranges": "bytes", "Content-Range": f"bytes {first}-{last}/{size}"})

    def file(self, path):
        kind = mimetypes.types_map.get(path.suffix, "application/octet-stream")
        kind = {".js": "text/javascript", ".css": "text/css", ".html": "text/html"}.get(path.suffix, kind)
        try:
            self.answer(200, path.read_bytes(), kind + "; charset=utf-8")
        except FileNotFoundError:
            raise KeyError(path.name) from None

    # ---- changing ------------------------------------------------------------------------------------------------

    def post(self, parts, query):
        app = self.app
        if parts[:1] != ["api"]:
            raise KeyError(self.path)
        rest = parts[1:]
        if rest == ["media"]:
            return self.upload(query)
        if rest == ["restore"]:
            return self.restore()
        sent = self.sent()
        sent = sent if isinstance(sent, dict) else {}
        if rest == ["assets", "folder"]:
            copied = app.assets.choose(sent.get("path", ""), sent.get("bring") is not False)
            for person in app.walkons.config()["people"]:
                app.assets.person(person["login"])
            return self.json(dict(app.assets.status(), copied=copied))
        if rest == ["assets", "open"]:
            app.open_folder(str(sent.get("for", "")))
            return self.json({})
        if rest == ["totals", "preview"]:
            return self.json({"data": dataset.pretend(sent.get("events"), app.dataset.config())})
        if rest == ["totals"]:
            if sent.get("reset") is True:
                app.dataset.reset()
            if isinstance(sent.get("goals"), dict):
                app.dataset.configure(sent["goals"])
            if isinstance(sent.get("correct"), dict):
                app.dataset.correct(sent["correct"])
            return self.json(app.totals())
        if len(rest) == 3 and rest[0] == "overlays" and rest[2] == "again":
            return self.json(app.start_again(rest[1]))
        if rest == ["canvases"]:
            return self.json({"id": app.canvases.add(sent.get("name", ""), sent.get("width", 1920), sent.get("height", 1080))})
        if len(rest) == 2 and rest[0] == "canvases":
            return self.json({"canvas": app.canvases.change(rest[1], sent)})
        if rest == ["overlays"]:
            return self.json(app.add(sent.get("overlay"), sent.get("name"), sent.get("copy")))
        if len(rest) == 2 and rest[0] == "overlays":
            return self.json(app.change(rest[1], sent.get("name"), sent.get("settings")))
        if rest == ["walkons"]:
            app.walkons.save(sent)
            for person in app.walkons.config()["people"]:
                app.assets.person(person["login"])
            return self.json(app.walkons.status())
        if rest == ["walkons", "test"]:
            app.walkons.test(str(sent.get("login", "")))
            return self.json(app.walkons.status())
        if rest == ["walkons", "again"]:
            app.walkons.again()
            return self.json(app.walkons.status())
        if rest == ["beat"]:
            app.beat.save(sent)
            return self.json(app.beat.status())
        if len(rest) == 3 and rest[0] == "overlays" and rest[2] == "beat":
            return self.json({"beat": app.set_beat(rest[1], sent)})
        if len(rest) == 3 and rest[0] == "overlays" and rest[2] == "follow":
            app.follow(rest[1], sent.get("on") is True)
            return self.json({})
        if len(rest) == 3 and rest[0] == "overlays" and rest[2] == "button":
            return self.json({"sent": app.press(rest[1], sent.get("field"))})
        if len(rest) == 3 and rest[0] == "overlays" and rest[2] == "import":
            instance = app.instance(rest[1])
            found, skipped = library.read_import(sent.get("text", ""), app.library.fields(instance["overlay"]))
            return self.json({"settings": found, "skipped": skipped})
        if len(rest) == 2 and rest[0] == "store":
            app.remember(rest[1], sent.get("value"), sent.get("from"))
            return self.json({})
        if rest == ["appearance"]:
            app.data.settings.set("appearance", appearance.clean(sent))
            return self.json(app.colours())
        if rest == ["themes"]:
            return self.json({"name": app.themes.add(sent.get("name"), sent.get("text", ""))})
        if rest == ["themes", "default"]:
            app.themes.set_default(sent.get("name", ""))
            return self.json({})
        if rest[:1] == ["control"] and len(rest) == 2:
            if rest[1] == "press":
                return self.json({"sent": app.press(sent.get("id"), sent.get("field"))})
            if rest[1] in ("songbot", "requests", "music", "chatbot", "alerts", "walkons", "marker", "clip", "reward", "sound", "quiet", "sounds", "deck"):
                return self.json(app.quick(rest[1], sent))
            if rest[1] == "dock":
                if sent.get("reset") is True:
                    app.dock.reset()
                else:
                    app.dock.choose(sent.get("key"), sent.get("on") is True)
                return self.json({})
            if rest[1] == "command":
                return self.json({"sent": app.command(sent.get("id"), sent.get("text", ""))})
            if rest[1] == "replay":
                app.replay(sent.get("event"))
            elif rest[1] == "say":
                app.chatbot.say(" ".join(str(sent.get("text", "")).split())[:450])
            elif rest[1] == "shout":
                app.chatbot.shout(str(sent.get("login", "")).strip().lstrip("@"))
            else:
                raise KeyError(rest[1])
            return self.json({})
        if rest == ["sounds"]:
            app.sounds.configure(sent)
            return self.json(app.sound_page())
        if rest == ["sounds", "command"]:
            app.add_sound(sent)
            return self.json(app.sound_page())
        if rest == ["moderation"]:
            app.moderation.configure(sent)
            return self.json(app.moderation.status())
        if rest == ["stream", "chat"]:
            return self.json({"said": app.stream.chat_mode(str(sent.get("mode", "")), sent.get("on") is True)["said"], "modes": app.stream.chat_modes()})
        if rest == ["stream", "clear"]:
            return self.json(app.stream.clear_chat())
        if rest == ["bitalerts"]:
            app.save_bit_alerts(sent.get("alerts"))
            return self.json(app.bit_alerts())
        if rest == ["bitalerts", "test"]:
            return self.json({"sent": app.fire_bit_alert(sent.get("amount"), sent.get("name", ""), sent.get("message", ""))})
        if rest == ["turn"]:
            if sent.get("done") is True:
                app.turns.done(sent.get("id", ""))
                return self.json({})
            return self.json({"go": app.turns.ask(sent.get("id", ""), sent.get("kind", ""), sent.get("key", ""))})
        if rest == ["claim"]:
            # Another program, such as Streamer.bot, says part of the screen is taken, and the camera keeps clear of it.
            app.moves.claim(sent.get("name"), sent.get("rect"), sent.get("seconds", 30))
            return self.json({})
        if rest == ["avoid"]:
            rect = sent.get("rect")
            if rect is not None and not (isinstance(rect, list) and len(rect) == 4 and all(isinstance(n, (int, float)) and not isinstance(n, bool) and 0 <= n <= 1 for n in rect)):
                raise ValueError("That is not where a card is.")
            if str(sent.get("overlay", "")) in app.instances():
                app.moves.dodge(app.url(str(sent["overlay"])), rect)
            return self.json({})
        if rest == ["stop"]:
            app.stop_everything()
            return self.json({})
        if rest == ["code"]:
            return self.json({"id": app.custom.add(sent.get("name") or "My overlay")})
        if len(rest) == 2 and rest[0] == "code":
            rev = app.custom.change(rest[1], sent)
            app.hub.tell({"t": "hello", "rev": rev}, instance=rest[1])           # open sources load the new code
            return self.json(app.code_overlay(rest[1]))
        if rest == ["clip"]:
            app.clip_shout(str(sent.get("login", "")), asked=True)
            return self.json({})
        if rest == ["goals"]:
            app.values.save_goals(sent.get("goals"))
            return self.json({"goals": app.values.goals()})
        if rest == ["moves"]:
            if "word" in sent and sent.get("on"):
                commandwords.check(app, [str(sent["word"]).strip().lower()], "moves")
            app.moves.save(sent)
            return self.json(app.moves.status())
        if rest == ["tags"]:
            app.tags.save(sent)
            return self.json(app.tags.page())
        if rest == ["tags", "apply"]:
            app.tags.apply(str(sent.get("id", "")))
            return self.json(app.tags.page())
        if rest == ["moves", "try"]:
            app.moves.check(str(sent.get("move", "")))
            app.moves.start(str(sent.get("move", "")))
            return self.json(app.moves.status())
        if rest == ["moves", "camera"]:
            app.moves.camera(str(sent.get("spot", "")))
            return self.json(app.moves.status())
        if rest == ["moves", "fill"]:
            app.moves.fill_screen()
            return self.json(app.moves.status())
        if rest == ["moves", "setup"]:
            app.setup_scene(str(sent.get("scene", "")), str(sent.get("main", "")), str(sent.get("other", "")), sent.get("edge"), sent.get("background"))
            return self.json(app.moves.status())
        if rest == ["moves", "swipe"]:
            app.moves.swipe(str(sent.get("direction", "")))
            return self.json(app.moves.status())
        if rest == ["moves", "back"]:
            app.moves.back(every=sent.get("every") is True)
            return self.json(app.moves.status())
        if rest == ["triggers"]:
            app.triggers.save(sent)
            return self.json(app.triggers.status())
        if rest == ["ads"]:
            app.ads.save(sent)
            return self.json({"now": app.ads.status(), "config": dict(app.ads.config(), botOn=app.chatbot.on())})
        if rest == ["ads", "snooze"]:
            app.ads.snooze()
            return self.json(app.ads.status())
        if rest == ["deck"]:
            app.deck_save(sent)
            return self.json(app.deck_page(f"http://127.0.0.1:{self.server.server_address[1]}"))
        if rest == ["shortcuts"]:
            keys = sent.get("keys") if isinstance(sent.get("keys"), dict) else {}
            app.hotkeys.save({k: v for k, v in keys.items() if k in dict(app.shortcut_actions())})
            return self.json(app.shortcut_page())
        if rest == ["lobby"]:
            app.lobby.save(sent, lambda words: commandwords.check(app, words, "lobby"))
            return self.json(app.lobby_page())
        if rest == ["lobby", "act"]:
            app.lobby_act(str(sent.get("verb", "")), str(sent.get("name", "")))
            return self.json(app.lobby_page())
        if rest == ["thanks"]:
            app.thanks.save(sent)
            return self.json({"kinds": app.thanks.config(), "botOn": app.chatbot.on()})
        if rest == ["follows"]:
            app.follows.save(sent)
            return self.json(dict(app.follows.config(), botOn=app.chatbot.on()))
        if rest == ["ducking"]:
            app.ducking.save(sent)
            return self.json(app.ducking.status())
        if rest == ["media", "trim"]:
            return self.json(app.imports.trim(str(sent.get("url", "")), sent.get("start"), sent.get("end")))
        if rest == ["media", "cutter"]:
            app.cutter.install()
            return self.json(app.cutter.status())
        if rest == ["media", "cut"]:
            app.imports.cut(str(sent.get("url", "")), sent.get("start"), sent.get("end"), app.cutter)
            return self.json({})
        if rest == ["media", "rename"]:
            if not str(sent.get("to", "")).strip():
                raise ValueError("Give it a name.")
            url, name = app.imports.rename(str(sent.get("url", "")), str(sent.get("to", "")))
            app.imports.mark(url)
            return self.json({"url": url, "name": name})
        if rest == ["media", "delete"]:
            app.imports.delete(str(sent.get("url", "")))
            return self.json({})
        if rest == ["media", "finish"]:
            return self.json(app.imports.finish(str(sent.get("url", "")), str(sent.get("to", "")), str(sent.get("command", ""))))
        if rest == ["bitalerts", "control"]:
            return self.json({"released": app.bit_control(str(sent.get("verb", ""))), "held": app.bits.held()})
        if rest == ["bitalerts", "options"]:
            app.bits.set_options(sent)
            return self.json(app.bits.options())
        if rest == ["bitalerts", "replay"]:
            return self.json({"sent": app.replay_bit_alert(str(sent.get("id", "")))})
        if rest == ["loyalty", "redeems"]:
            rows = redeems.tidy(sent.get("redeems"))
            commandwords.check(app, {r["command"] for r in rows if r["on"]} - {r["command"] for r in app.redeems.rows() if r["on"]}, "redeems")
            app.redeems.save(rows)
            return self.json(app.loyalty())
        if rest == ["loyalty", "test"]:
            app.redeems.test(str(sent.get("command", "")))
            return self.json({})
        if rest == ["loyalty", "request"]:
            app.redeems.settle(str(sent.get("id", "")), sent.get("refund") is True)
            return self.json(app.loyalty())
        if rest == ["loyalty", "give"]:
            return self.json(app.gift(sent.get("who", ""), sent.get("amount")))
        if rest == ["loyalty", "set"]:
            app.points.put(str(sent.get("id", "")), sent.get("amount"))
            return self.json({})
        if rest == ["loyalty", "forget"]:
            app.points.forget(str(sent.get("id", "")))
            return self.json({})
        if rest == ["shoutouts"]:
            app.chatbot.save_shoutouts(sent.get("shoutout"))
            return self.json(app.chatbot.shoutout_status())
        if rest == ["chatbot"]:
            app.chatbot.save(sent)
            return self.json({})
        if rest == ["chatbot", "preview"]:
            return self.json(app.chatbot.preview(str(sent.get("reply", "")), sent.get("user", ""), sent.get("arg", "")))
        if rest == ["chatbot", "shoutout"]:
            return self.json(app.chatbot.try_shoutout(sent.get("shoutout") or {}, sent.get("login", ""), sent.get("game", ""),
                                                      str(sent.get("team", "")), sent.get("message", "")))
        if rest == ["chatbot", "variable"]:
            app.chatbot.set_variable(sent.get("name", ""), sent.get("value", ""))
            return self.json({})
        if rest == ["chatbot", "import"]:
            return self.json(app.chatbot.take(sent, lambda words: commandwords.check(app, words, "")))
        if rest == ["chatbot", "stock"]:
            return self.json({"added": app.chatbot.stock()})
        if rest == ["chatbot", "reset"]:
            app.chatbot.reset_count(str(sent.get("name", "")))
            return self.json({})
        if rest == ["history", "report"]:
            return self.json({"found": app.report(sent.get("id"), sent.get("compare"))})
        if rest == ["history", "trends"]:
            return self.json({"found": app.history.trends(sent.get("window") or "n5")})
        if rest == ["history", "sheet"]:
            index = sent.get("index")
            if not isinstance(index, int):
                raise KeyError(index)
            return self.json({"csv": app.history.sheet(index)})
        if rest == ["actions"]:
            app.actions.save(sent.get("rules"))
            return self.json({})
        if rest == ["actions", "test"]:
            rules = app.actions.rules()
            if not isinstance(sent.get("index"), int) or not 0 <= sent["index"] < len(rules):
                raise ValueError("Save the action first.")
            app.actions.do(rules[sent["index"]], "Alice", "a test", background=False)
            return self.json({"problem": app.actions.problem, "open": app.hub.open_counts().get("stage", 0)})
        if rest == ["obs"]:
            app.obs.save(sent.get("address"), sent.get("password"))
            return self.json({})
        if rest == ["obs", "look"]:
            return self.json(app.obs.look())
        if rest == ["obs", "add"]:
            return self.json({"said": app.add_to_obs(sent.get("id"), sent.get("scene", ""), sent.get("width"), sent.get("height"))})
        if rest == ["ready"]:
            return self.json({"found": app.ready(ask_obs=True)})
        if rest == ["emotes"]:
            app.emotes.choose(sent)
            return self.json({})
        if rest == ["mod"]:
            if "full" in sent:
                app.set_full_access(sent.get("full") is True)
            if "address" in sent:
                app.set_remote_address(sent.get("address", ""))
            if "on" in sent:
                app.set_remote(sent.get("on") is True)
            return self.json(app.remote_status())
        if rest == ["mod", "newkey"]:
            app.new_links()
            return self.json(app.remote_status())
        if rest == ["games", "order", "import"]:
            return self.json({"imported": app.games.import_order(sent.get("csv", ""))})
        if rest == ["games", "order"]:
            app.games.save_order(sent.get("rows"))
            return self.json({"rows": app.games.order()})
        if rest == ["games", "lie", "command"]:
            if sent.get("what") not in ("step", "prev", "next", "reset", "refresh"):
                raise KeyError("command")
            return self.json({"said": app.games.lie_command(sent["what"]) or "The service did not answer."})
        if rest[:1] == ["games"] and len(rest) == 3 and rest[2] == "on":
            app.games.turn(rest[1], sent.get("on") is True)
            return self.json(app.games.status())
        if rest == ["games", "wheel"]:
            app.games.save_rules(sent)
            return self.json(app.games.status())
        if rest == ["speech"]:
            app.speech.save(sent)
            return self.json(app.speech.status())
        if rest == ["speech", "voices"]:
            if sent.get("remove") is True:
                app.speech.natural.remove()
            else:
                app.speech.natural.install(str(sent.get("size", "")))
            return self.json(app.speech.status())
        if rest == ["speech", "test"]:
            kind = sent.get("kind") if sent.get("kind") in speech.KINDS_OF_VOICE else app.speech.config()["voice"]
            words = speech.readable(sent.get("words", ""), app.speech.config()["blocked"]) or "That would not be read."
            found = app.speech.timed(words, kind)
            if sent.get("stream") is True:
                found["sent"] = app.hub.open_counts().get("stage", 0)
                app.hub.tell({"t": "play", "sound": found["url"], "volume": 80, "picture": "", "effect": "", "words": "", "seconds": 1}, instance="stage")
            return self.json(found)
        if rest == ["speech", "try"]:
            return self.json({"url": app.speech.offer(speech.readable(sent.get("words", ""), app.speech.config()["blocked"]) or "That would not be read.")})
        if rest == ["hypetrain"]:
            app.hypetrain.configure(sent)
            return self.json(dict(app.hypetrain.status(), words=app.hypetrain.words()))
        if rest == ["tally"]:
            app.tally.turn(sent.get("on") is True)
            return self.json(app.tally.status())
        if rest == ["tally", "bits"]:
            changed = app.tally.from_twitch()
            return self.json(dict(app.tally.status(), changed=changed))
        if rest == ["tally", "forget"]:
            app.tally.forget()
            return self.json(app.tally.status())
        if rest == ["points"]:
            app.points.save_settings(sent)
            return self.json(app.points.status())
        if rest == ["points", "give"]:
            found = app.points.find(sent.get("name", ""))
            amount = sent.get("amount")
            if not found or not isinstance(amount, int) or abs(amount) > 10 ** 9:
                raise ValueError("Name somebody on the list, and a whole number.")
            app.points.give(found, "", amount)
            app.points.save()
            return self.json(app.points.status())
        if rest[:1] == ["stream"] and len(rest) >= 2:
            return self.json(self.stream_does(rest[1:], sent))
        if rest[:1] == ["backups"] and len(rest) == 2:
            if rest[1] == "now":
                app.autobackup.make()
            elif rest[1] == "auto":
                app.autobackup.turn(sent.get("on") is True)
            elif rest[1] == "get":
                return self.answer(200, app.autobackup.path(sent.get("name")).read_bytes(), "application/zip")
            elif rest[1] == "restore":
                held = backup.stage(app.data.folder, app.autobackup.path(sent.get("name")).read_bytes())
                return self.after_restore(held)
            else:
                raise KeyError(rest[1])
            return self.json(app.autobackup.status())
        if rest == ["chatbot", "quote"]:
            book = app.chatbot.quotes()
            if "remove" in sent:
                return self.json({"removed": book.remove(sent.get("remove"))})
            said, number = app.chatbot.add_quote(str(sent.get("add", "")), str(sent.get("by", "")))
            if not number:
                raise ValueError(said)
            return self.json({"number": number})
        if rest == ["backup"]:
            left = []
            made = backup.make(app.data.folder, left=left)
            return self.answer(200, made, "application/zip", extra={"X-Left-Out": str(len(left))})
        if len(rest) == 2 and rest[0] == "songs":
            return self.json(self.song_request(rest[1], sent))
        if len(rest) == 2 and rest[0] == "update":
            if rest[1] == "check":
                app.updates.look()
            elif rest[1] == "now":
                app.updates.update_now()
            elif rest[1] == "back":
                app.updates.go_back()
            elif rest[1] == "auto":
                app.updates.set_auto(sent.get("on") is True)
            else:
                raise KeyError(rest[1])
            return self.json(app.updates.status())
        if rest == ["shortcut"]:
            return self.json({"said": app.shortcut(sent.get("action"), sent.get("kind"))})
        if rest == ["setup"]:
            app.data.settings.set("setup_done", sent.get("done") is True)
            return self.json({})
        if rest == ["startup"]:
            app.set_startup(sent.get("on") is True)
            return self.json(app.startup_status())
        if rest == ["startup", "obs"]:
            return self.json({"path": app.write_obs_script()})
        if rest[:1] == ["tunnel"] and len(rest) == 2 and rest[1] in app.tunnels:
            app.run_tunnel(rest[1], sent.get("on") is True)
            return self.json(app.tunnels[rest[1]].status())
        if rest == ["window"]:
            if "close" in sent:
                app.data.settings.set("window", {"close": "quit" if sent["close"] == "quit" else "taskbar"})
                return self.json({})
            if sent.get("gone") is True:                 # the window saying it is being closed
                threading.Thread(target=app.window.closed, daemon=True).start()
                return self.json({})
            return self.json({"opened": app.open_window()})
        if rest == ["open"]:
            window.outside(sent.get("url", ""))
            return self.json({})
        if rest == ["blerp"]:
            app.set_blerp(sent.get("on", True), sent.get("name", ""))
            return self.json({})
        if rest == ["twitch", "signin"]:
            client, secret = sent.get("clientId", ""), sent.get("clientSecret", "")
            if sent.get("botConfig"):                       # the Song Request Bot's config.json, which holds both
                try:
                    found = json.loads(str(sent["botConfig"]).lstrip("\ufeff"))
                    client, secret = found["twitch_client_id"], found["twitch_client_secret"]
                except (ValueError, KeyError, TypeError):
                    raise Problem(400, "That file holds no Twitch application. Choose the Song Request Bot's config.json.") from None
            app.account.start(client, secret=secret)
            return self.json(app.account.status())
        if rest == ["twitch", "signout"]:
            app.account.sign_out()
            return self.json(app.account.status())
        if len(rest) == 2 and rest[0] == "tips" and rest[1] in app.tips:
            app.tips[rest[1]].set_token(sent.get("token", ""))
            return self.json(app.tips[rest[1]].status())
        if rest == ["quit"]:
            self.json({})
            return app.quit()
        raise KeyError(self.path)

    def stream_does(self, what, sent):
        tools = self.app.stream
        if what == ["categories"]:
            return {"found": tools.categories(sent.get("query", ""))}
        if what == ["info"]:
            return tools.change(sent.get("title"), sent.get("gameId"))
        if what == ["plus"]:
            return tools.plus(sent.get("current"), sent.get("goal"), sent.get("add"))
        if what == ["poll"]:
            return tools.poll(sent.get("title"), sent.get("choices"), sent.get("seconds"))
        if what == ["poll", "end"]:
            return tools.end_poll()
        if what == ["prediction"]:
            return tools.prediction(sent.get("title"), sent.get("choices"), sent.get("seconds"))
        if what[:1] == ["prediction"] and len(what) == 2:
            return tools.settle(what[1], str(sent.get("outcome", "")))
        if what == ["ad"]:
            return tools.ad(sent.get("length"))
        raise KeyError("/".join(what))

    def song_request(self, what, sent):
        app = self.app
        if what == "settings":
            app.set_songs(sent)
        elif what == "connect":
            app.songs.connect_spotify()
        elif what == "disconnect":
            app.songs.forget_spotify()
        elif what == "bring":
            taken = app.songs.bring(sent.get("files"))
            app.reload(lambda overlay: overlay == "song-queue")
            return {"taken": taken}
        elif what == "block":
            return {"said": app.songs.block(sent.get("links", ""))}
        elif what == "unblock":
            app.songs.unblock(str(sent.get("uri", "")))
        elif what == "queue":
            app.songs.queue_action(sent.get("action"), sent.get("uri", ""), sent.get("label", ""))
        elif what == "reward":
            app.songs.create_reward(sent.get("title", ""), sent.get("cost"))
        else:
            raise KeyError(what)
        return {}

    def delete(self, parts, query):
        if len(parts) == 3 and parts[:2] == ["api", "code"]:
            self.app.custom.remove(parts[2])
            self.app.canvases.drop(parts[2])
            return self.json({})
        if len(parts) == 3 and parts[:2] == ["api", "themes"]:
            self.app.themes.remove(parts[2])
            return self.json({})
        if len(parts) == 3 and parts[:2] == ["api", "canvases"]:
            self.app.canvases.remove(parts[2])
            return self.json({})
        if len(parts) == 3 and parts[:2] == ["api", "overlays"]:
            self.app.remove(parts[2])
            return self.json({})
        raise KeyError(self.path)

    def restore(self):
        if self.headers.get("Content-Type") != "application/octet-stream":
            raise Problem(415, "A backup file is expected.")
        self.after_restore(backup.stage(self.app.data.folder, self.body(backup.LARGEST)))

    def after_restore(self, held):
        """A backup is waiting: start again to take it up."""
        restarting = os.environ.get("STREAM_MACHINE_LAUNCHER") == "1"
        self.json({"files": held, "restarting": restarting})
        if restarting:
            self.app.restart()
        else:
            self.app.quit()

    def upload(self, query):
        if self.headers.get("Content-Type") != "application/octet-stream":
            raise Problem(415, "A file is expected.")
        given = Path(query.get("name", [""])[0])
        suffix = given.suffix.lower()
        if suffix not in MEDIA:
            raise Problem(415, "Sounds can be mp3, wav, ogg, m4a or webm files, pictures png, jpg, gif or webp, and videos mp4 or webm.")
        purpose = query.get("for", [""])[0]
        url = self.app.assets.add(given.name, self.body(UPLOAD), purpose, self.app.name_of)
        self.app.imports.mark(url)                             # it was named as it was added
        self.json({"url": url})

    # ---- the overlays' own connection ----------------------------------------------------------------------------

    def socket(self, query):
        ident = query.get("overlay", [""])[0]
        # The stage is the app's own page for what rewards set off. It is not an overlay with settings.
        board = self.app.canvases.get(ident) if self.app.canvases.has(ident) else None
        instance = {"overlay": "stage", "rev": ""} if ident == "stage" or board else self.app.instance(ident)
        key = self.headers.get("Sec-WebSocket-Key")
        if self.headers.get("Upgrade", "").lower() != "websocket" or not key:
            raise Problem(400, "This address is for the overlays.")
        self.wfile.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                          f"Sec-WebSocket-Accept: {ws.accept_key(key)}\r\n\r\n").encode())
        self.close_connection = True
        self.connection.settimeout(None)
        socket = ws.WebSocket(self.rfile, self.wfile, self.connection, masked=False)
        hub = self.app.hub
        client = hub.join(socket, ident, 0 if ident == "stage" or board else CATCH_UP.get(instance["overlay"]))
        if self.app.library.replayed(instance["overlay"]):
            client.replay = lambda: self.app.facts_for(ident)
        else:
            made = self.app.library.native(instance["overlay"])
            client.events = not made or bool(made.get("own"))
        client.send({"t": "layout", "canvas": board} if board else {"t": "hello", "rev": self.app.rev_of(instance)})
        try:
            while True:
                try:
                    said = json.loads(socket.recv())
                    if said.get("t") == "ready":
                        hub.ready(client)
                    elif said.get("t") == "done":
                        hub.done(client, said.get("seq"))
                except (ValueError, AttributeError):
                    continue
        except ws.Closed:
            pass
        finally:
            hub.leave(client)
            socket.close()


class KofiHandler(BaseHTTPRequestHandler):
    """The one listener that may be opened to the internet, through a tunnel, for Ko-fi to send tips to, and for Tangia if
    OBS will not let its alert reach this computer directly. Each needs its own secret, and nothing else is answered."""
    server_version = "StreamMachine"
    sys_version = ""
    timeout = 15

    def log_message(self, *args):
        pass

    def finish_with(self, status):
        self.send_response(status)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        url = urlsplit(self.path)
        parts = url.path.split("/")
        if len(parts) != 3 or parts[1] != "tangia":
            return self.finish_with(404)
        self.finish_with(self.server.app.extensions.tangia(parts[2], url.query)[0])

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", ""))
            if urlsplit(self.path).path != "/kofi" or not 0 < length <= 65536:
                return self.finish_with(404)
            form = parse_qs(self.rfile.read(length).decode("utf-8", "replace"))
            data = json.loads(form["data"][0])
        except (ValueError, KeyError, IndexError):
            return self.finish_with(400)
        self.finish_with(self.server.app.tips["kofi"].receive(data))


class ModHandler(Handler):
    """The moderators' address, which may be opened to the internet through a tunnel. Nobody gets anything without a secret.

    The ordinary link shows what is happening and does a short list of harmless things. The full access link, which the
    streamer has to switch on separately, signs a browser in to the dashboard with the private parts left out: see
    modaccess.py for exactly what it may do."""
    server_version = "StreamMachine"
    sys_version = ""
    timeout = 20
    PAGES = {"/": ("control.html", "text/html"), "/web/control.js": ("control.js", "text/javascript"),
             "/web/control.css": ("control.css", "text/css"), "/web/modlogin.js": ("modlogin.js", "text/javascript")}
    wrong = []                       # when a wrong key was last tried

    def answer(self, status, body=b"", kind="text/plain; charset=utf-8", cache="no-store", cookie="", extra=None):
        self.send_response(status)
        for name, value in (extra or {}).items():
            self.send_header(name, value)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")          # the dashboard frames its own previews, nobody else
        self.send_header("Referrer-Policy", "no-referrer")
        if kind.startswith("text/html") and b"http-equiv=\"Content-Security-Policy\"" not in body:
            self.send_header("Content-Security-Policy", "script-src 'self'; object-src 'none'; base-uri 'none'")
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def ours(self):
        """The address is a tunnel's, which the app cannot know. What it can insist on is that a page asking for a change
        is one this address served."""
        origin = self.headers.get("Origin")
        if origin is not None and urlsplit(origin).netloc != self.headers.get("Host", ""):
            raise Problem(403, "Another website may not talk to the app.")

    def right(self, given, key):
        """Whether a secret that was offered is the right one, slowing down anybody who guesses."""
        now = time.monotonic()
        self.wrong[:] = [at for at in self.wrong if now - at < 60]
        if len(self.wrong) >= 20:
            self.json({"error": "Too many wrong tries. Wait a minute."}, 429)
            return False
        if not key or not hmac.compare_digest(str(given).encode(), key.encode()):
            self.wrong.append(now)
            self.json({"error": "That link is not right any more. Ask the streamer for the new one."}, 403)
            return False
        return True

    def allowed(self):
        return self.right(self.headers.get("X-Mod-Key", ""), self.server.app.remote_key())

    def signed_in(self):
        """Whether this browser came in by the full access link, and full access is still switched on."""
        app = self.server.app
        found = re.search(r"(?:^|;\s*)sm_full=([A-Za-z0-9_-]+)", self.headers.get("Cookie", ""))
        return bool(found and app.full_access() and hmac.compare_digest(found.group(1).encode(), app.remote_key(full=True).encode()))

    def nothing(self):
        self.json({"error": "There is nothing here."}, 404)

    def do_HEAD(self):
        self.nothing()

    def do_GET(self):
        path = urlsplit(self.path).path
        if path in self.PAGES and not (self.signed_in() and path != "/"):
            name, kind = self.PAGES[path]
            return self.answer(200, (WEB / name).read_bytes(), kind + "; charset=utf-8")
        if path == "/full" and self.server.app.full_access():
            return self.page(modaccess.LOGIN)
        if path == "/api/mod/state":
            return self.json({"found": self.server.app.remote_view()}) if self.allowed() else None
        if not self.signed_in():
            return self.nothing()
        self.handle_one(self.full_get)

    def do_POST(self):
        path = urlsplit(self.path).path
        if path in ("/api/mod/do", "/api/mod/login"):
            return self.limited(path)
        if not self.signed_in():
            return self.nothing()
        self.handle_one(self.full_post)

    def do_DELETE(self):
        if not self.signed_in():
            return self.nothing()
        self.handle_one(self.full_delete)

    def limited(self, path):
        try:
            self.ours()
            length = int(self.headers.get("Content-Length", ""))
            if not 0 < length <= 4096:
                return self.nothing()
            sent = json.loads(self.rfile.read(length))
            sent = sent if isinstance(sent, dict) else {}
            app = self.server.app
            if path == "/api/mod/login":
                if not app.full_access():
                    return self.nothing()
                if not self.right(sent.get("key", ""), app.remote_key(full=True)):
                    return
                secure = "; Secure" if self.headers.get("X-Forwarded-Proto") == "https" else ""
                return self.answer(200, b"{}", "application/json", cookie=(
                    f"sm_full={app.remote_key(full=True)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200{secure}"))
            if not self.allowed():
                return
            self.json(app.remote_do(sent))
        except Problem as problem:
            self.json({"error": str(problem)}, problem.status)
        except KeyError:
            self.json({"error": "There is nothing by that name."}, 404)
        except (ValueError, TwitchError) as error:
            self.json({"error": str(error)}, 400)

    # ---- full access ---------------------------------------------------------------------------------------------

    def full_get(self, parts, query):
        app = self.app
        if parts == ["app"]:
            return self.file(WEB / "dashboard.html")
        if not modaccess.allows(modaccess.GET, parts):
            raise Problem(404, "That is not something a moderator can see.")
        if parts == ["api", "state"]:
            return self.json(modaccess.state(app.state()))
        if parts == ["api", "songs"]:
            return self.json(dict(app.songs.everything(), clientId="", rewardId=""))
        if parts == ["api", "control"]:
            return self.json({"found": dict(app.control(), remote=True)})
        if parts[:2] == ["api", "overlays"]:
            instance = app.instance(parts[2])
            instance["settings"] = modaccess.without_secrets(instance.get("settings"))
            return self.json({"instance": instance, "url": app.url(parts[2]),
                              "fields": modaccess.hidden_fields(app.shown_fields(instance["overlay"])),
                              "fieldData": modaccess.without_secrets(app.field_data(app.instance(parts[2])))})
        if parts[:2] == ["api", "store"]:
            return self.json({"value": modaccess.scrubbed(app.data.widgets.get(parts[2]))})
        if parts[0] == "c" and query.get("preview") != ["1"]:
            raise Problem(404, "Only the preview of a canvas can be seen from here.")
        if parts[0] == "try":
            return self.get(parts, query, guest=True)
        if parts[0] == "o":
            if query.get("preview") != ["1"]:
                raise Problem(404, "Only the preview of an overlay can be seen from here.")
            return self.page(overlay_page(app, parts[1], True, guest=True))
        return self.get(parts, query)

    def full_post(self, parts, query):
        app = self.app
        if not modaccess.allows(modaccess.POST, parts):
            raise Problem(403, "That is for the streamer to do, on their own computer.")
        sent = self.sent()
        sent = dict(sent) if isinstance(sent, dict) else {}
        if parts[:2] == ["api", "overlays"] and len(parts) == 3 and isinstance(sent.get("settings"), dict):
            sent["settings"] = modaccess.keeping_secrets(sent["settings"], app.instance(parts[2]).get("settings"))
        if parts == ["api", "songs", "settings"]:
            sent = {k: v for k, v in sent.items() if k in modaccess.SONG_SETTINGS}
        if parts[:2] == ["api", "overlays"] and parts[-1] == "import" and len(parts) == 4:
            instance = app.instance(parts[2])
            found, skipped = library.read_import(sent.get("text", ""), app.library.fields(instance["overlay"]))
            return self.json({"settings": modaccess.without_secrets(found), "skipped": skipped})
        self.sent = lambda: sent
        return self.post(parts, query)

    def full_delete(self, parts, query):
        if not modaccess.allows(modaccess.DELETE, parts):
            raise Problem(403, "That is for the streamer to do, on their own computer.")
        return self.delete(parts, query)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = os.name != "nt"          # on Windows this would let a second copy share the port

    def __init__(self, app, port, handler=Handler):
        self.app = app
        super().__init__(("127.0.0.1", port), handler)

    def handle_error(self, request, client_address):
        pass                                        # a browser source closing mid-answer is not news
