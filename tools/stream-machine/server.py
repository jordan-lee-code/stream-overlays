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

import backup
import library
import window
import ws
from twitch import TwitchError

WEB = Path(__file__).resolve().parent / "web"
SOUNDS = {".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4", ".webm": "audio/webm"}
PICTURES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp"}
MEDIA = dict(SOUNDS, **PICTURES)       # no SVG, which can carry a script
# How far back an overlay is given what it missed, where the usual twelve hours would be wrong: nobody wants every alert
# from the last stream to play one after another when OBS opens.
CATCH_UP = {"alert-box": 120}
BODY = 2 * 1024 * 1024
UPLOAD = 15 * 1024 * 1024


class Problem(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def embed(value):
    """JSON that is safe inside a script element."""
    return json.dumps(value, ensure_ascii=False).replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def overlay_page(app, ident, preview, instance=None):
    instance = instance or app.instance(ident)
    name = instance["overlay"]
    config = {"id": ident, "overlay": name, "preview": preview, "rev": instance["rev"],
              "fieldData": app.pointed(instance, app.field_data(instance) if preview else app.live_field_data(instance)),
              "channel": app.channel()}
    return ("<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n"
            f"<title>{html.escape(instance['name'])}</title>\n"
            "<style>html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; }</style>\n"
            f"<link rel=\"stylesheet\" href=\"/overlay/{name}/widget.css\">\n</head>\n<body>\n"
            f"{app.library.read(name, 'widget.html')}\n"
            f"<script>window.__streamMachine = {embed(config)};</script>\n"
            + ("<script src=\"/web/pretend.js\"></script>\n" if preview else "") +
            "<script src=\"/web/shim.js\"></script>\n"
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

    def answer(self, status, body=b"", kind="text/plain; charset=utf-8", cache="no-store"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache)
        self.send_header("X-Content-Type-Options", "nosniff")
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
        self.handle_one(self.get)

    def do_HEAD(self):
        self.handle_one(self.get)

    def do_POST(self):
        self.handle_one(self.post)

    def do_DELETE(self):
        self.handle_one(self.delete)

    # ---- reading -------------------------------------------------------------------------------------------------

    def get(self, parts, query):
        app = self.app
        if not parts:
            return self.file(WEB / "dashboard.html")
        head, rest = parts[0], parts[1:]
        if head == "web" and rest == ["design.js"]:
            # The dev pages' script hands itself to whatever is called `module`, so one is lent to it here.
            code = "(function () {\nvar module = { exports: {} };\n" + app.library.design_code() + "\nwindow.StreamDesign = module.exports;\n}());\n"
            return self.answer(200, code.encode(), "text/javascript; charset=utf-8")
        if head == "web" and len(rest) == 1 and re.match(r"^[a-z]+\.(js|css)$", rest[0]):
            return self.file(WEB / rest[0])
        if head == "o" and len(rest) == 1:
            return self.page(overlay_page(app, rest[0], query.get("preview") == ["1"]))
        if head == "try" and len(rest) == 1:
            # Any overlay as it comes, for trying a theme on, whether or not it has been added.
            if not app.library.has(rest[0]):
                raise KeyError(rest[0])
            plain = {"overlay": rest[0], "name": app.library.describe(rest[0])["title"], "rev": ""}
            return self.page(overlay_page(app, "try", True, plain))
        if head == "overlay" and len(rest) == 2 and rest[1] in library.FILES:
            return self.answer(200, app.library.read(rest[0], rest[1]).encode(), library.FILES[rest[1]] + "; charset=utf-8")
        if head == "media" and len(rest) == 1 and re.match(r"^[A-Za-z0-9_-]+\.[a-z0-9]+$", rest[0]):
            kind = MEDIA.get(Path(rest[0]).suffix)
            if kind and (app.data.media / rest[0]).is_file():
                return self.answer(200, (app.data.media / rest[0]).read_bytes(), kind)
            raise KeyError(rest[0])
        if head == "tangia" and len(rest) == 1:
            status, said = app.extensions.tangia(rest[0], urlsplit(self.path).query)
            return self.page(tangia_page(said, query)) if status == 200 else self.answer(status)
        if head in ("dock", "stage") and not rest:
            return self.file(WEB / ("control.html" if head == "dock" else "stage.html"))
        if head == "icon.png" and not rest:
            return self.answer(200, (WEB.parent / "icon.png").read_bytes(), "image/png")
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
            if rest == ["themes"]:
                return self.json({"themes": app.themes.all()})
            simple = {"control": app.control, "chatbot": app.chatbot.status, "history": app.history.summary,
                      "actions": lambda: {"rules": app.actions.rules(), "problem": app.actions.problem},
                      "obs": lambda: {"address": app.obs.address(), "password": bool(app.data.logins.get("obs", {}))},
                      "ready": app.ready}
            if len(rest) == 1 and rest[0] in simple:
                return self.json({"found": simple[rest[0]]()})
            if rest == ["songs"]:
                return self.json(app.songs.everything())
            if rest == ["activity"]:
                return self.json({"events": app.hub.recent()})
            if len(rest) == 2 and rest[0] == "overlays":
                instance = app.instance(rest[1])
                return self.json({"instance": instance, "fields": app.library.fields(instance["overlay"]),
                                  "fieldData": app.field_data(instance), "url": app.url(rest[1])})
            if len(rest) == 2 and rest[0] == "store":
                return self.json({"value": app.data.widgets.get(rest[1])})
        raise KeyError(self.path)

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
        if rest == ["overlays"]:
            return self.json(app.add(sent.get("overlay"), sent.get("name"), sent.get("copy")))
        if len(rest) == 2 and rest[0] == "overlays":
            return self.json(app.change(rest[1], sent.get("name"), sent.get("settings")))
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
        if rest == ["themes"]:
            return self.json({"name": app.themes.add(sent.get("name"), sent.get("text", ""))})
        if rest[:1] == ["control"] and len(rest) == 2:
            if rest[1] == "press":
                return self.json({"sent": app.press(sent.get("id"), sent.get("field"))})
            if rest[1] in ("songbot", "requests", "music", "chatbot", "alerts", "marker", "clip", "reward"):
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
        if rest == ["chatbot"]:
            app.chatbot.save(sent)
            return self.json({})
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
            app.set_remote(sent.get("on") is True)
            return self.json(app.remote_status())
        if rest == ["mod", "newkey"]:
            app.remote_key(new=True)
            return self.json(app.remote_status())
        if rest == ["backup"]:
            return self.answer(200, backup.make(app.data.folder), "application/zip")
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
        if len(parts) == 3 and parts[:2] == ["api", "themes"]:
            self.app.themes.remove(parts[2])
            return self.json({})
        if len(parts) == 3 and parts[:2] == ["api", "overlays"]:
            self.app.remove(parts[2])
            return self.json({})
        raise KeyError(self.path)

    def restore(self):
        if self.headers.get("Content-Type") != "application/octet-stream":
            raise Problem(415, "A backup file is expected.")
        held = backup.stage(self.app.data.folder, self.body(backup.LARGEST))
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
            raise Problem(415, "Sounds can be mp3, wav, ogg, m4a or webm files, and pictures png, jpg, gif or webp.")
        data = self.body(UPLOAD)
        stem = re.sub(r"[^A-Za-z0-9_-]+", "-", given.stem).strip("-")[:40] or "file"
        name = f"{stem}-{secrets.token_hex(3)}{suffix}"
        self.app.data.media.mkdir(parents=True, exist_ok=True)
        (self.app.data.media / name).write_bytes(data)
        self.json({"url": f"/media/{name}"})

    # ---- the overlays' own connection ----------------------------------------------------------------------------

    def socket(self, query):
        ident = query.get("overlay", [""])[0]
        # The stage is the app's own page for what rewards set off. It is not an overlay with settings.
        instance = {"overlay": "stage", "rev": ""} if ident == "stage" else self.app.instance(ident)
        key = self.headers.get("Sec-WebSocket-Key")
        if self.headers.get("Upgrade", "").lower() != "websocket" or not key:
            raise Problem(400, "This address is for the overlays.")
        self.wfile.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                          f"Sec-WebSocket-Accept: {ws.accept_key(key)}\r\n\r\n").encode())
        self.close_connection = True
        self.connection.settimeout(None)
        socket = ws.WebSocket(self.rfile, self.wfile, self.connection, masked=False)
        hub = self.app.hub
        client = hub.join(socket, ident, 0 if ident == "stage" else CATCH_UP.get(instance["overlay"]))
        client.send({"t": "hello", "rev": instance["rev"]})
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


class ModHandler(BaseHTTPRequestHandler):
    """The moderators' page, which may be opened to the internet through a tunnel. It shows what is happening and does a
    short list of harmless things, and only for somebody holding the link's secret. It knows nothing of the dashboard."""
    server_version = "StreamMachine"
    sys_version = ""
    timeout = 20
    PAGES = {"/": ("control.html", "text/html"), "/web/control.js": ("control.js", "text/javascript"),
             "/web/control.css": ("control.css", "text/css")}
    wrong = []                       # when a wrong key was last tried

    def log_message(self, *args):
        pass

    def answer(self, status, body=b"", kind="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(body)

    def json(self, value, status=200):
        self.answer(status, json.dumps(value, ensure_ascii=False).encode())

    def allowed(self):
        now = time.monotonic()
        self.wrong[:] = [at for at in self.wrong if now - at < 60]
        if len(self.wrong) >= 20:
            self.json({"error": "Too many wrong tries. Wait a minute."}, 429)
            return False
        if not hmac.compare_digest(self.headers.get("X-Mod-Key", "").encode(), self.server.app.remote_key().encode()):
            self.wrong.append(now)
            self.json({"error": "That link is not right any more. Ask the streamer for the new one."}, 403)
            return False
        return True

    def do_GET(self):
        path = urlsplit(self.path).path
        if path in self.PAGES:
            name, kind = self.PAGES[path]
            return self.answer(200, (WEB / name).read_bytes(), kind)
        if path != "/api/mod/state":
            return self.json({"error": "There is nothing here."}, 404)
        if self.allowed():
            self.json({"found": self.server.app.remote_view()})

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", ""))
            if urlsplit(self.path).path != "/api/mod/do" or not 0 < length <= 4096:
                return self.json({"error": "There is nothing here."}, 404)
            raw = self.rfile.read(length)
            if not self.allowed():
                return
            sent = json.loads(raw)
            self.json(self.server.app.remote_do(sent if isinstance(sent, dict) else {}))
        except KeyError:
            self.json({"error": "There is nothing by that name."}, 404)
        except (ValueError, TwitchError) as error:
            self.json({"error": str(error)}, 400)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = os.name != "nt"          # on Windows this would let a second copy share the port

    def __init__(self, app, port, handler=Handler):
        self.app = app
        super().__init__(("127.0.0.1", port), handler)

    def handle_error(self, request, client_address):
        pass                                        # a browser source closing mid-answer is not news
