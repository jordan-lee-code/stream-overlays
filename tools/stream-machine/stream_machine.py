"""Stream Machine: the stream overlays as browser sources served from your own computer, fed straight from Twitch, with
song requests for Spotify built in.

    python3 stream_machine.py              start, and open the dashboard
    python3 stream_machine.py --no-browser start without opening anything

Python 3.9 or newer, and nothing else to install."""
import argparse
import os
import secrets
import sys
import threading
import urllib.request
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import extensions       # noqa: E402
import goals            # noqa: E402
import library          # noqa: E402
import selfupdate       # noqa: E402
import songs            # noqa: E402
import server           # noqa: E402
import themes           # noqa: E402
import tips             # noqa: E402
from hub import Hub     # noqa: E402
from store import Data  # noqa: E402
from twitch import Account, EventSub  # noqa: E402

PORT, KOFI_PORT = 8920, 8921
RESTART = 75            # how the app tells its launcher to open it again
NAME = "Stream Machine"
QUEUE_FEED = "http://127.0.0.1:8784/queue.json"          # where the Song Queue overlay looks unless told otherwise
FOLLOWS = {"stream-goals": "bits"}     # the overlays that can count from a goal set on Twitch, and which of their goals it is


class App:
    def __init__(self, data_folder, overlays_folder, port=PORT, kofi_port=KOFI_PORT):
        self.data = Data(data_folder)
        self.library = library.Library(overlays_folder)
        self.hub = Hub(self.data)
        self.themes = themes.Themes(self.data.settings)
        self.account = Account(self.data.logins)
        self.extensions = extensions.Extensions(self.data.settings, self.data.logins, self.hub)
        self.goals = goals.Goals(self.account, self.hub, self.data.settings, self.followers)
        self.eventsub = EventSub(self.account, self.hub, extensions=self.extensions, goals=self.goals)
        self.tips = {"streamelements": tips.StreamElements(self.data.logins, self.hub),
                     "streamlabs": tips.Streamlabs(self.data.logins, self.hub),
                     "kofi": tips.Kofi(self.data.logins, self.hub)}
        self.lock = threading.RLock()
        self.goals.tell()
        self.songs = songs.Songs(data_folder, self.account)
        self.exit_code = 0
        self.updates = selfupdate.Updates(HERE, self.data.settings, self.restart)
        self.web = server.Server(self, port)
        self.port = self.web.server_address[1]
        self.public, self.public_problem = None, ""
        try:
            self.public = server.Server(self, kofi_port, server.KofiHandler)
        except OSError as error:
            self.public_problem = f"The Ko-fi address could not be opened: {error.strerror or error}"

    # ---- the overlays that have been set up ------------------------------------------------------------------------

    def instances(self):
        return self.data.settings.get("overlays", {})

    def instance(self, ident):
        found = self.instances().get(ident)
        if not found or not self.library.has(found.get("overlay")):
            raise KeyError(ident)
        return dict(found, id=ident)

    def field_data(self, instance):
        values = self.library.defaults(instance["overlay"])
        values.update(instance.get("settings") or {})
        return values

    def pointed(self, instance, values):
        """With song requests running here, a Song Queue left as it comes reads its queue from this app."""
        if instance["overlay"] == "song-queue" and self.songs.on() and values.get("feedUrl") == QUEUE_FEED:
            values["feedUrl"] = f"http://127.0.0.1:{self.port}/queue.json"
        return values

    def live_field_data(self, instance):
        """The settings a browser source is given. While the app reads Blerp for every overlay, an overlay that can also
        read it for itself is told not to, or its bits would count twice."""
        values = self.field_data(instance)
        if "blerpBits" in values and self.extensions.blerp_settings()["on"]:
            values["blerpBits"] = False
        return values

    def set_blerp(self, on, name):
        self.extensions.set_blerp(on, name)
        self.reload(lambda overlay: "blerpBits" in self.library.fields(overlay))

    def set_songs(self, sent):
        before = self.songs.on()
        self.songs.save(sent)
        if self.songs.on() != before:
            self.reload(lambda overlay: overlay == "song-queue")

    def reload(self, which):
        """Have the browser sources of some overlays load again."""
        with self.lock:
            every = self.instances()
            reload = [i for i, found in every.items() if self.library.has(found.get("overlay")) and which(found["overlay"])]
            for ident in reload:
                every[ident]["rev"] = secrets.token_hex(4)
            self._keep(every)
            for ident in reload:
                self.hub.tell({"t": "hello", "rev": every[ident]["rev"]}, instance=ident)

    # ---- shortcuts ---------------------------------------------------------------------------------------------------

    def shortcut(self, action, kind=""):
        sr = self.songs.need()                 # the song bot already knows how to make these on each kind of computer
        try:
            if action == "remove":
                return f"Removed {sr.remove_shortcuts(NAME)}."
            if action == "add" and kind in ("desktop", "menu"):
                return f"Made {sr.create_shortcut(kind, NAME, HERE, comment='Stream overlays and song requests')}"
        except (OSError, RuntimeError) as error:
            raise ValueError(f"The shortcut could not be changed. {error}") from None
        raise ValueError("That is not something shortcuts can do.")

    # ---- counting from a goal set on Twitch ------------------------------------------------------------------------------

    def followers(self):
        return [ident for ident, found in list(self.instances().items())
                if found.get("follow") and found.get("overlay") in FOLLOWS]

    def follow(self, ident, on):
        with self.lock:
            if self.instance(ident)["overlay"] not in FOLLOWS:
                raise ValueError("That overlay has no goal that can be counted from Twitch.")
            every = self.instances()
            every[ident]["follow"] = bool(on)
            self._keep(every)
        if on:
            self.goals.refresh()
            self.goals.tell()
        else:
            self.goals.release(ident)

    def url(self, ident):
        return f"http://127.0.0.1:{self.port}/o/{ident}"

    def channel(self):
        saved = self.account.saved()
        return {"username": saved.get("login", ""), "displayName": saved.get("name", ""),
                "providerId": saved.get("user_id", "")}

    def _keep(self, all_instances):
        self.data.settings.set("overlays", all_instances)

    def add(self, overlay, name=None, copy=None):
        with self.lock:
            settings, follow = {}, False
            if copy:
                original = self.instance(copy)
                overlay, settings = original["overlay"], original.get("settings") or {}
                follow = bool(original.get("follow"))
                name = name or f"{original['name']} copy"
            if not self.library.has(overlay):
                raise ValueError("There is no overlay by that name.")
            every = self.instances()
            ident = overlay
            while ident in every:
                ident = f"{overlay}-{secrets.token_hex(2)}"
            every[ident] = {"overlay": overlay, "name": str(name or self.library.describe(overlay)["title"])[:60],
                            "settings": settings, "rev": secrets.token_hex(4), "follow": follow}
            self._keep(every)
            if follow:
                self.goals.tell()
            return {"id": ident, "url": self.url(ident)}

    def change(self, ident, name=None, settings=None):
        with self.lock:
            instance = self.instance(ident)
            every = self.instances()
            if name is not None and str(name).strip():
                every[ident]["name"] = str(name).strip()[:60]
            if isinstance(settings, dict):
                every[ident]["settings"] = library.changed_only(self.library.fields(instance["overlay"]), settings)
                every[ident]["rev"] = secrets.token_hex(4)
            self._keep(every)
            if every[ident]["rev"] != instance["rev"]:
                self.hub.tell({"t": "hello", "rev": every[ident]["rev"]}, instance=ident)   # open ones load again
            return {"id": ident, "name": every[ident]["name"], "settings": every[ident]["settings"]}

    def remove(self, ident):
        with self.lock:
            every = self.instances()
            if every.pop(ident, None) is None:
                raise KeyError(ident)
            self._keep(every)
            self.hub.forget(ident)

    def press(self, ident, field):
        instance = self.instance(ident)
        if (self.library.fields(instance["overlay"]).get(field) or {}).get("type") != "button":
            raise ValueError("That overlay has no such button.")
        count = self.hub.open_counts().get(ident, 0)
        self.hub.tell({"t": "event", "listener": "widget-button", "event": {"field": field}}, instance=ident)
        return count

    def remember(self, key, value, sender=None):
        """What an overlay keeps. As in StreamElements it is shared by all of them, and the others are told of a change."""
        if not 0 < len(key) <= 200:
            raise ValueError("That is not a name for something to keep.")
        self.data.widgets.set(key, value)
        self.hub.tell({"t": "event", "listener": "kvstore:update", "from": str(sender or "")[:40],
                       "event": {"data": {"key": f"customWidget.{key}", "value": value}}})

    # ---- the whole app ---------------------------------------------------------------------------------------------

    def state(self):
        counts = self.hub.open_counts()
        overlays = []
        for ident, found in self.instances().items():
            if self.library.has(found.get("overlay")):
                overlays.append({"id": ident, "name": found["name"], "overlay": found["overlay"],
                                 "url": self.url(ident), "open": counts.get(ident, 0),
                                 "followable": found["overlay"] in FOLLOWS, "follow": bool(found.get("follow"))})
        kofi_port = self.public.server_address[1] if self.public else None
        return {"overlays": overlays, "library": self.library.all(), "twitch": self.account.status(),
                "events": self.eventsub.status(), "goal": self.goals.status(),
                "songs": self.songs.summary(), "update": self.updates.status(),
                "menu": self.songs.sr.where_names() if self.songs.sr else "applications menu",
                "tips": {name: tip.status() for name, tip in self.tips.items()},
                "kofi": {"port": kofi_port, "problem": self.public_problem},
                "blerp": dict(self.extensions.blerp_settings(), last=self.extensions.last["blerp"]),
                "tangia": {"url": f"http://127.0.0.1:{self.port}/tangia/{self.extensions.tangia_key()}",
                           "path": f"/tangia/{self.extensions.tangia_key()}", "last": self.extensions.last["tangia"]}}

    def start(self):
        self.songs.start()
        self.updates.start()
        self.eventsub.start()
        self.tips["streamelements"].start()
        self.tips["streamlabs"].start()
        if self.public:
            threading.Thread(target=self.public.serve_forever, daemon=True).start()

    def serve(self):
        self.web.serve_forever()

    def quit(self):
        threading.Timer(0.5, self.close).start()           # a moment, so that whoever asked hears the answer

    def restart(self):
        self.exit_code = RESTART
        self.quit()

    def close(self):
        self.eventsub.stopped.set()
        self.updates.stopped.set()
        self.songs.close()
        for name in ("streamelements", "streamlabs"):
            self.tips[name].stopped.set()
        self.web.shutdown()
        if self.public:
            self.public.shutdown()


def already_running(port):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/state", timeout=3) as answer:
            return answer.headers.get("Server", "").startswith("StreamMachine")
    except (OSError, ValueError):
        return False


def main(argv=None):
    parser = argparse.ArgumentParser(description="Stream overlays served from your own computer.")
    parser.add_argument("--no-browser", action="store_true", help="do not open the dashboard")
    parser.add_argument("--port", type=int, default=int(os.environ.get("STREAM_MACHINE_PORT", PORT)))
    parser.add_argument("--kofi-port", type=int, default=int(os.environ.get("STREAM_MACHINE_KOFI_PORT", KOFI_PORT)))
    parser.add_argument("--data", default=os.environ.get("STREAM_MACHINE_DATA", str(HERE / "data")))
    args = parser.parse_args(argv)
    overlays = library.find_folder()
    if not overlays:
        print("The overlays folder is missing. Unzip the whole download, and keep its folders together.")
        return 1
    address = f"http://127.0.0.1:{args.port}/"
    if already_running(args.port):
        print(f"Stream Machine is already running at {address}")
        if not args.no_browser:
            webbrowser.open(address)
        return 0
    try:
        app = App(args.data, overlays, args.port, args.kofi_port)
    except OSError as error:
        print(f"Stream Machine could not use port {args.port}: {error.strerror or error}")
        return 1
    app.start()
    print(f"Stream Machine is running. The dashboard is at {address}")
    print("Leave this window open while you stream. Press Ctrl+C, or Quit on the dashboard, to stop.")
    if not args.no_browser:
        threading.Timer(0.5, webbrowser.open, [address]).start()
    try:
        app.serve()
    except KeyboardInterrupt:
        app.close()
    return app.exit_code


if __name__ == "__main__":
    sys.exit(main())
