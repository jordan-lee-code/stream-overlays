"""Stream Machine: the stream overlays as browser sources served from your own computer, fed straight from Twitch, with
song requests for Spotify built in.

    python3 stream_machine.py              start, and open the dashboard
    python3 stream_machine.py --no-browser start without opening anything

Python 3.9 or newer, and nothing else to install."""
from urllib.parse import quote
import argparse
import importlib.util
import json
import os
import re
import secrets
import socket
import subprocess
import time
import sys
import threading
import urllib.parse
import urllib.request
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import actions          # noqa: E402
import assets           # noqa: E402
import autobackup       # noqa: E402
import beat             # noqa: E402
import backup
import commandwords  # noqa: E402
import redeems       # noqa: E402
import bitalerts     # noqa: E402
import ballot           # noqa: E402
import canvases         # noqa: E402
import chatbot          # noqa: E402
import dataset          # noqa: E402
import dock             # noqa: E402
import emotes           # noqa: E402
import extensions       # noqa: E402
import goals            # noqa: E402
import feeds            # noqa: E402
import games            # noqa: E402
import history          # noqa: E402
import hypetrain        # noqa: E402
import moderation       # noqa: E402
import soundboard       # noqa: E402
import ledger           # noqa: E402
import library          # noqa: E402
import live             # noqa: E402
import obs              # noqa: E402
import points           # noqa: E402
import selfupdate       # noqa: E402
import songs            # noqa: E402
import server           # noqa: E402
import startup          # noqa: E402
import tally            # noqa: E402
import themes           # noqa: E402
import deck             # noqa: E402
import speech           # noqa: E402
import naturalvoice     # noqa: E402
import pronouns         # noqa: E402
import appearance       # noqa: E402
import media            # noqa: E402
import ducking          # noqa: E402
import follows          # noqa: E402
import thanks           # noqa: E402
import viewerqueue      # noqa: E402
import moves            # noqa: E402
import shortcuts        # noqa: E402
import triggers         # noqa: E402
import ads              # noqa: E402
import designs          # noqa: E402
import livevalues       # noqa: E402
import clips            # noqa: E402
import custom           # noqa: E402
import turns            # noqa: E402
import cutting          # noqa: E402
import tips             # noqa: E402
import tunnel           # noqa: E402
import tags             # noqa: E402
import twitchtools      # noqa: E402
import walkons          # noqa: E402
import window           # noqa: E402
from hub import Hub     # noqa: E402
from store import Data, Document, load_json  # noqa: E402
from twitch import Account, EventSub, TwitchError  # noqa: E402

PORT, KOFI_PORT, MOD_PORT = 8920, 8921, 8922
SPARE = range(8930, 8950)          # tried, the very first time only, when something else has the usual port
# What a moderator with the remote link may press. Nothing that clears a count or changes a setting.
MOD_BUTTONS = {"alert-box": ("btnSkip", "btnReplay", "btnPause", "btnResume", "btnClear")}
RESTART = 75            # how the app tells its launcher to open it again
NAME = "Stream Machine"
QUEUE_FEED = "http://127.0.0.1:8784/queue.json"          # where the Song Queue overlay looks unless told otherwise
# An overlay offered a second time under another name, with some settings already chosen: its own name, whose it is,
# what it is called and described as, those settings, and its picture among that overlay's docs. One marked "column" is only
# the overlay turned to run down, so it is offered on that overlay's own card rather than on one of its own.
VARIANTS = {"unified-column": {"overlay": "unified-bar", "title": "Unified Column", "column": True, "settings": {"direction": "down"}, "picture": "column.png",
                               "description": "The Unified Bar stood on end: its parts stacked in a column for the side of the screen."},
            "live-column": {"overlay": "live-bar", "title": "Unified Column", "column": True, "settings": {"direction": "down"}, "picture": "column.png",
                            "description": "The Unified Bar stood on end, for the side of the screen."},
            "live-goals": {"overlay": "live-bar", "title": "Goals Column", "picture": "goals.png",
                           "settings": {"direction": "down", "slot1": "bitgoal", "slot2": "subgoal", "slot3": "", "slot4": ""},
                           "description": "This stream's bits goal and sub goal, one above the other."}}
FOLLOWS = {"stream-goals": "bits", "unified-bar": "bits"}     # the overlays that can count from a goal set on Twitch, and which of their goals it is


class App:
    def __init__(self, data_folder, overlays_folder, port=PORT, kofi_port=KOFI_PORT):
        self.restored = backup.take_up(data_folder)           # before anything is read
        self.data = Data(data_folder)
        self.library = library.Library(overlays_folder)
        self.hub = Hub(self.data)
        self.themes = themes.Themes(self.data.settings)
        self.canvases = canvases.Canvases(self.data.settings, self.placeable, self.hub)
        self.account = Account(self.data.logins)
        self.extensions = extensions.Extensions(self.data.settings, self.data.logins, self.hub)
        self.goals = goals.Goals(self.account, self.hub, self.data.settings, self.followers)
        self.dock = dock.Dock(self.data.settings)
        self.autobackup = autobackup.AutoBackup(self.data.folder, self.data.settings)
        self.stream = twitchtools.StreamTools(self.account, self.data.settings)
        self.tags = tags.Tags(self.data.settings, self.stream)
        self.stream.category_changed = self.tags.moved_to
        self.history = history.History(self.data.history)
        self.hub.watchers.append(self.history.event)
        self.chatbot = chatbot.ChatBot(self.account, self.data.settings, self.history.live)
        self.chatbot.stream = lambda: str(self.history.streams[-1]["started"]) if self.history.live() else ""
        self.points = points.Points(self.data.points, self.data.settings, self.account, self.history.live)
        self.chatbot.points = self.points
        self.tally = tally.Tally(self.data.tally, self.data.settings, self.account, self.history, self.points.watching, self.points.ignored)
        self.hub.watchers.append(self.tally.event)
        self.chatbot.tally = self.tally
        self.hypetrain = hypetrain.HypeTrain(self.data.hypetrain, self.data.settings, self.account, self.history, self.chatbot.say)
        self.hub.watchers.append(self.hypetrain.event)
        self.chatbot.hypetrain = self.hypetrain
        self.sounds = soundboard.Soundboard(self.data.settings, self.hub, lambda: self.chatbot.config()["commands"])
        self.chatbot.sounds = self.sounds
        self.moderation = moderation.Moderation(self.account, self.data.settings, self.chatbot.say)
        self.assets = assets.Assets(data_folder, self.data.settings)
        try:
            self.assets.prepare()
        except OSError:
            pass                                        # the ready check says so, and the app still opens
        self.ledger = ledger.Ledger(self.data.ledger, needed=self.needed_facts)
        self.ballot = ballot.Ballot(self.polls)
        for fact in self.ledger.since(time.time() - 1800):                # a poll that was open when the app closed
            if fact["listener"] in ("message", "widget-button", "lie-state"):
                self.ballot.hear(fact["listener"], fact["event"], fact.get("to"), at=fact["at"])
        self.ledger.vote = self.ballot.hear
        self.hub.ledger = self.ledger
        self.dataset = dataset.Dataset(self.data.dataset, self.history, self.goals.current)
        self.dataset.adopted, self.dataset.began, self.dataset.corrected = self.take_in, self.start_over, self.put_right
        self.dataset.retargeted = self.new_goals
        self.hub.dressers.append(lambda listener, event: self.dataset.tick())      # a change of stream comes before what arrives in it
        self.live = live.Live(self)
        self.dataset.tell = self.live.push
        self.hub.watchers.append(self.dataset.event)
        self.hub.watchers.append(self.live.event)
        self.hypetrain.tell = self.tell_trains
        self.speech = speech.Speech(self.data.settings, natural=naturalvoice.Natural(Path(self.data.folder) / "voices"),
                                    pronouns=pronouns.Pronouns())
        self.hub.dressers.append(self.censor)            # before anything records, shows or reads what was typed
        self.follows = follows.Follows(self.data.settings, lambda text: self.chatbot.say(text) if self.chatbot.on() else None)
        self.hub.dressers.append(self.follows.dress)
        self.thanks = thanks.Thanks(self.data.settings, lambda text: self.chatbot.say(text) if self.chatbot.on() else None)
        self.hub.watchers.append(self.thanks.event)
        self.hub.dressers.append(self.read_alert)
        self.bits = bitalerts.Alerts(self.data.settings, self.assets)
        self.hub.dressers.insert(self.hub.dressers.index(self.read_alert), self.bits.dress)     # it decides before anything is read
        self.bits.speak = self.read_cheer
        self.chatbot.voices = self.speech
        self.lobby = viewerqueue.Lobby(self.data.settings, self.tell_lobby)
        self.chatbot.lobby = self.lobby
        self.chatbot.shouted = lambda login, arriving: threading.Thread(target=self.clip_shout, args=(login, arriving), daemon=True).start()
        self.hotkeys = shortcuts.Shortcuts(self.data.settings, self.data.logins, self.do_shortcut)
        self.triggers = triggers.Triggers(self.data.settings, self.data.logins, Document(Path(self.data.folder) / "chatters.json"),
                                          lambda rule, user: self.actions.do(rule, user), self.about_channel,
                                          lambda: str(self.history.streams[-1]["started"]) if self.history.live() else "")
        self.hub.watchers.append(self.triggers.event)
        self.values = livevalues.Values(Document(Path(self.data.folder) / "live.json"), self.data.settings, self.dataset,
                                        lambda: self.lobby.state(), lambda: self.data.settings.get("chatbot_variables", {}),
                                        lambda: str(self.history.streams[-1]["started"]) if self.history.live() else "")
        self.hub.watchers.append(self.values.event)
        self.hub.watchers.append(self.raid_extra)
        self.values_told, self.values_stop = {}, threading.Event()
        self.custom = custom.Custom(Document(Path(self.data.folder) / "custom.json"))
        self.ads = ads.Ads(self.account, self.data.settings, lambda text: self.chatbot.say(text) if self.chatbot.on() else None,
                           self.history.live, lambda when, amount=0: self.triggers.fire(when, amount=amount))
        self.hub.quiet = self.alert_box_is_quiet
        self.chatbot.bit_control = lambda verb: bool(self.bit_sources()) and self.bit_control(verb) is not None
        self.obs = obs.Obs(self.data.settings, self.data.logins)
        self.actions = actions.Actions(self.data.settings, self.hub, self.obs, self.chatbot.say)
        self.actions.blocks = self.speech.blocks
        self.redeems = redeems.Redeems(self.data.settings, self.points, self.hub, self.chatbot.say, self.speech, lambda: self.songs, self.obs,
                                       self.chatbot.variables, lambda: self.chatbot.stream())
        self.chatbot.redeems = self.redeems
        self.chatbot.clash = lambda words: commandwords.check(self, words, "chatbot")
        self.beat = beat.Beat(self.data.settings, self.obs, self.hub, self.instances)
        self.walkons = walkons.WalkOns(self.data.settings, self.hub, self.account, self.history, self.chatbot.announce,
                                       lambda ident: self.canvases.has(ident) or ident in self.instances())
        self.ducking = ducking.Ducking(self.data.settings, lambda: self.songs.spotify(), faded=lambda action: self.songs.faded(action))
        self.turns = turns.Turns(self.ducking)
        self.moves = moves.Moves(self.data.settings, Document(Path(self.data.folder) / "moves.json"), self.obs, self.turns)
        self.turns.watch = self.moves.turn
        self.moves.show_edge = self.tell_edge
        self.chatbot.moves = self.moves
        self.actions.moves = self.moves
        self.cutter = cutting.Cutter(Path(self.data.folder) / "tools")
        self.imports = media.Imports(self.data.settings, self.assets, self.walkons, self.chatbot,
                                     lambda amount: self.save_bit_alerts(self.bits.rules() + [{"amount": amount}]),
                                     lambda: [r["amount"] for r in self.bits.rules()], lambda words, area: commandwords.check(self, words, area))
        self.emotes = emotes.Emotes(self.data.settings, self.account)
        self.eventsub = EventSub(self.account, self.hub, extensions=self.extensions, goals=self.goals, watch=self.heard,
                                 decorate=self.emotes.add_to)
        self.remote, self.remote_problem = None, ""
        self.tunnels = {"mod": tunnel.Tunnel(self.data.folder, self.tunnel_found), "kofi": tunnel.Tunnel(self.data.folder)}
        self.counted, self.counted_at = None, -1e9
        self.remote_port = self.data.settings.get("ports", {}).get("mod", MOD_PORT)
        self.tips = {"streamelements": tips.StreamElements(self.data.logins, self.hub),
                     "streamlabs": tips.Streamlabs(self.data.logins, self.hub),
                     "kofi": tips.Kofi(self.data.logins, self.hub)}
        self.lock = threading.RLock()
        self.goals.tell()
        self.hypetrain.changed(again=True)
        self.songs = songs.Songs(data_folder, self.account)
        self.feeds = feeds.Feeds(self.account, self.hub, self.instances, self.songs, self.data.widgets.get, self.dataset, self.live.shows)
        self.hub.watchers.append(self.feeds.event)
        self.songs.spotify_changed = lambda: self.reload(lambda overlay: overlay == "now-playing")
        self.games = games.Games(data_folder, self.data.settings, self.data.logins, self.account,
                                 lambda: self.eventsub.state == "connected", self.chatbot.say,
                                 lambda wanted: self.reload(lambda overlay: overlay == wanted), self.wheel_timings)
        self.games.lie.moved = lambda state: self.hub.note("lie-state", state)
        self.games.clash = lambda words: commandwords.check(self, words, "wheel")
        self.exit_code = 0
        self.dashboard_seen = 0.0
        self.window = window.Window(self.data.folder / "window", self.on_close, self.quit, self.to_taskbar,
                                    lambda: self.dashboard_seen)
        self.updates = selfupdate.Updates(HERE, self.data.settings, self.restart)
        self.songs.update_app = self.update_from_chat
        self.songs.version = self.updates.status()["version"]
        self.web = server.Server(self, port)
        self.port = self.web.server_address[1]
        self.public, self.public_problem = None, ""
        try:
            self.public = server.Server(self, kofi_port, server.KofiHandler)
        except OSError as error:
            self.public_problem = f"The Ko-fi address could not be opened: {error.strerror or error}"

    # ---- the overlays that have been set up ------------------------------------------------------------------------

    def rev_of(self, instance):
        """What a browser source compares to know it should load again: its settings' revision, and the code it runs."""
        return f"{instance.get('rev', '')}-{self.library.stamp(instance['overlay'])}"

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
        """Overlays are pointed at what this app runs for them: the Giveaway Wheel and Two Truths always at the games inside
        it, and a Song Queue left as it comes at the queue, once song requests have been used here."""
        if instance["overlay"] == "giveaway-wheel":
            values["serverUrl"] = self.games.address("wheel", self.port)
        if instance["overlay"] == "spot-the-lie":
            # With the key the overlay passes commands on itself, so it is only given one while the game is switched on.
            values.update(serverUrl=self.games.address("lie", self.port),
                          serverKey=self.games.secret() if self.games.config("lie")["on"] else "")
        if instance["overlay"] == "song-queue" and self.songs.used() and values.get("feedUrl") == QUEUE_FEED:
            values["feedUrl"] = f"http://127.0.0.1:{self.port}/queue.json"
        return values

    def set_beat(self, ident, sent):
        """How a music overlay moves with the music. It is the app's own addition, kept beside the overlay's settings."""
        with self.lock:
            instance = self.instance(ident)
            if instance["overlay"] not in beat.SUPPORTED:
                raise ValueError("Only the music overlays move with the music.")
            every = self.instances()
            every[ident]["beat"] = beat.tidy(sent, every[ident].get("beat"))
            every[ident]["rev"] = secrets.token_hex(4)
            self._keep(every)
            self.hub.tell({"t": "hello", "rev": self.rev_of(every[ident])}, instance=ident)
            return every[ident]["beat"]

    def wheel_timings(self):
        """The spin and winner reveal lengths of the first Giveaway Wheel set up here, in milliseconds, or nothing."""
        for ident, found in self.instances().items():
            if found.get("overlay") == "giveaway-wheel":
                values = self.field_data(self.instance(ident))
                try:
                    return tuple(min(60000, max(800, int(float(values[k])))) for k in ("spinDuration", "winnerDisplayDuration"))
                except (KeyError, TypeError, ValueError):
                    return None
        return None

    def through_spotify(self, overlay, values):
        """Whether a Now Playing set to read Spotify reads it through the app, which holds the one sign-in."""
        return overlay == "now-playing" and values.get("source") == "spotify" and self.songs.reads_music()

    def shown_fields(self, overlay):
        """An overlay's settings as the dashboard offers them. Where the app runs the game itself there is no server to name."""
        fields = self.library.fields(overlay)
        if overlay == "now-playing" and self.songs.signed_in_to_spotify():
            for key in ("spotifyClientId", "spotifyRefreshToken"):
                if key in fields:
                    fields[key] = dict(fields[key], type="hidden")
        if overlay in ("giveaway-wheel", "spot-the-lie"):
            for key in ("serverUrl", "serverKey"):
                if key in fields:
                    fields[key] = dict(fields[key], type="hidden")
        return fields

    def forced(self, overlay, values):
        """What a live version's settings must be, whatever was kept: it is the app that says when a count starts again."""
        if overlay == "bit-alerts":                           # for the preview, which has no app to pick for it
            values["rules"] = bitalerts.current(self.data.settings.get("bitalerts", []), self.assets)
            values["held"] = self.bits.held()
        if overlay == "my-overlay":
            values["live"] = self.values.snapshot()
        if overlay == "viewer-queue":
            values["lobby"] = self.lobby.state()
        if overlay == "move-edge":
            values["edge"] = self.edge_now()
        made = self.library.replayed(overlay)
        if made:
            values.update(made.get("force") or {})
        if made and made.get("goals"):                        # its sub and bit goals are the ones on the This stream page
            for what, goal in self.dataset.goals().items():
                values.update({"target" + what.title(): goal["target"], "raise" + what.title(): goal["step"], "growth" + what.title(): 1})
        return values

    def live_field_data(self, instance):
        """The settings a browser source is given. While the app reads Blerp for every overlay, an overlay that can also
        read it for itself is told not to, or its bits would count twice."""
        values = self.field_data(instance)
        if "blerpBits" in values and self.extensions.blerp_settings()["on"]:
            values["blerpBits"] = False
        return self.forced(instance["overlay"], values)

    def set_blerp(self, on, name):
        self.extensions.set_blerp(on, name)
        self.reload(lambda overlay: "blerpBits" in self.library.fields(overlay))

    def set_songs(self, sent):
        if isinstance(sent.get("commands"), dict) and self.songs.sr:
            try:
                wanted = self.songs.sr.command_settings(dict(self.songs.config(), commands=sent["commands"]))
            except ValueError:
                wanted = {}                                      # saving says what is wrong with them
            commandwords.check(self, {row["name"] for row in wanted.values()} - {row["type"] for row in self.songs.words()}, "songs")
        before = self.songs.used()
        self.songs.save(sent)
        if self.songs.used() != before:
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
                self.hub.tell({"t": "hello", "rev": self.rev_of(every[ident])}, instance=ident)

    # ---- what Twitch tells the rest of the app -----------------------------------------------------------------------

    def heard(self, kind, event):
        if kind == "connected":
            self.history.check(self.account)
            self.dataset.tick()
            self.hypetrain.check()
            self.feeds.soon()
        elif kind.startswith("channel.hype_train."):
            self.hypetrain.twitch(kind, event)
            if kind.endswith(".begin"):
                self.triggers.fire("hype-train")
        elif kind == "channel.update":                        # changed in Twitch's own pages, or by anything else
            threading.Thread(target=self.tags.moved_to, args=(event.get("category_id", ""),), daemon=True).start()
        elif kind == "channel.ad_break.begin":
            self.ads.began(event)
        elif kind.startswith("stream."):
            self.history.twitch(kind, event)
            self.triggers.fire("stream-start" if kind == "stream.online" else "stream-end")
            self.dataset.tick()
        elif kind == "channel.chat.message":
            if event.get("message_id") not in self.chatbot.sent:
                self.triggers.chat(event)
            if event.get("message_id") not in self.chatbot.sent and self.moderation.chat(event):
                return                          # a message being removed sets nothing off
            if event.get("message_id") not in self.chatbot.sent:
                self.history.chat(event)
            if self.points.config()["on"] and event.get("message_id") not in self.chatbot.sent:
                self.points.chat(event)
            self.games.chat(event)
            self.chatbot.chat(event)
            if event.get("message_id") not in self.chatbot.sent:
                self.walkons.chat(event)
        elif kind == "channel.chat.notification":
            self.points.subscribed(event)
        elif kind == "channel.raid":
            self.chatbot.raid(event)
        elif kind == "channel.channel_points_custom_reward_redemption.add":
            self.actions.redeemed(event)

    # ---- after a stream ----------------------------------------------------------------------------------------------

    def news(self):
        """What the dock and the dashboard say about a stream that has just ended, until its report has been opened."""
        found = self.history.news()
        if not found:
            return None
        found["seen"] = self.data.settings.get("report_seen") == found["id"]
        return found

    def unseen_report(self):
        found = self.news()
        return found["id"] if found and not found["seen"] else None

    def report(self, ident=None, compare=None):
        found = self.history.report(ident, compare or "n5")
        if found["ended"]:
            self.data.settings.set("report_seen", found["id"])
        return found

    def watch_viewers(self):
        def look():
            while not self.eventsub.stopped.wait(60):
                try:
                    self.history.sample(self.account)
                except (ValueError, OSError, KeyError):
                    pass                       # a minute without a number is a gap in a chart, nothing worse
        threading.Thread(target=look, daemon=True).start()

    # ---- running the stream from the control page and the OBS dock ---------------------------------------------------

    def control(self):
        counts, found = self.hub.open_counts(), []
        for ident, one in self.instances().items():
            if self.library.has(one.get("overlay")):
                buttons, typing = self.dock.overlay(ident, self.library.base(one["overlay"]), self.library.fields(one["overlay"]))
                found.append({"id": ident, "name": one["name"], "overlay": one["overlay"], "open": counts.get(ident, 0),
                              "buttons": buttons, "showCommand": typing,
                              "command": self.field_data(self.instance(ident)).get("command", "")})
        bot = self.songs.bot
        boxes = [f for f in found if f["overlay"] == "alert-box"]
        held = bool((self.data.widgets.get("alert_box_v1") or {}).get("paused"))
        return {"bots": {"song": self.songs.controls(),
                         "chat": {"on": self.chatbot.on(), "problem": self.chatbot.problem}},
                "alerts": {"boxes": len(boxes), "held": held},
                "hypetrain": dict(self.hypetrain.status(), words=self.hypetrain.words()),
                "sounds": {"on": self.sounds.config()["on"], "names": [s["name"] for s in self.sounds.board() if s["on"]],
                           "open": counts.get("stage", 0)},
                "walkons": {"on": self.walkons.config()["on"], "set": any(p["on"] for p in self.walkons.config()["people"])},
                "rewards": [rule["reward"] for rule in self.actions.rules() if rule["on"]],
                "ads": self.ads.status(), "numbers": self.numbers(), "mod": self.remote_settings(), "report": self.news(),
                "deck": [{k: v for k, v in key.items() if k in ("id", "slug", "title", "label", "group")} for key in self.deck_keys()],
                "overlays": found, "sections": self.dock.sections(), "requests": self.redeems.requests()[:20], "bits": self.dock_bits(), "songs": dict(self.songs.summary(), queue=self.songs.feed(),
                                                 taking=bool(bot and bot.state.get("enabled"))),
                "activity": self.hub.recent(25), "live": self.history.live(),
                "twitch": {"signedIn": self.account.status()["signedIn"], "state": self.eventsub.state},
                "chatbot": {"problem": self.chatbot.problem}}

    def numbers(self):
        """Viewers and how long the stream has been going, asked of Twitch no more than twice a minute, and only while
        the dock is set to show them."""
        if not self.dock.shows("section:numbers", False) or not self.account.saved():
            return None
        now = time.monotonic()
        if now - self.counted_at >= 30:
            self.counted_at = now
            try:
                found = self.account.helix("streams?user_id=" + self.account.saved()["user_id"]).get("data") or []
                self.counted = ({"viewers": int(found[0].get("viewer_count", 0)), "since": str(found[0].get("started_at", ""))}
                                if found else None)
            except (TwitchError, ValueError, KeyError):
                self.counted = None
        return self.counted

    def twitch_does(self, path, body=None):
        try:
            return self.account.helix(path, "POST", body)
        except TwitchError as error:
            if "scope" in error.detail.lower():
                raise ValueError("Sign out of Twitch and sign in again, so the app is allowed to do that.") from None
            if error.status == 404:
                raise ValueError("Twitch only does that while you are live.") from None
            raise

    def quick(self, what, sent):
        """The dock's buttons that are not about one overlay."""
        user = self.account.saved().get("user_id", "")
        if what == "deck":
            self.do_shortcut(str(sent.get("id", "")))
            return {"sent": 1}
        if what == "songbot":
            self.set_songs({"on": sent.get("on") is True})
        elif what == "requests":
            self.songs.queue_action("open" if sent.get("on") is True else "close")
        elif what == "music":
            self.songs.queue_action("play" if sent.get("on") is True else "pause")
        elif what == "chatbot":
            self.chatbot.turn(sent.get("on") is True)
        elif what == "alerts":
            field = "btnPause" if sent.get("hold") is True else "btnResume"
            boxes = [i for i, f in self.instances().items() if f.get("overlay") == "alert-box"]
            return {"sent": sum(self.press(ident, field) for ident in boxes)}
        elif what == "sound":
            self.sounds.press(str(sent.get("name", "")))
        elif what == "quiet":
            self.sounds.stop()
        elif what == "sounds":
            self.sounds.configure({"on": sent.get("on") is True})
        elif what == "walkons":
            self.walkons.turn(sent.get("on") is True)
        elif what in ("marker", "clip"):
            if not user:
                raise ValueError("Sign in to Twitch first.")
            if what == "marker":
                self.twitch_does("streams/markers", {"user_id": user, "description": "Marked from Stream Machine"})
                return {"said": "Marked this moment in the stream."}
            made = (self.twitch_does("clips?broadcaster_id=" + user).get("data") or [{}])[0]
            link = str(made.get("edit_url", ""))
            return {"said": "Twitch is making the clip.", "link": link if link.startswith("https://") else ""}
        elif what == "reward":
            rules = [rule for rule in self.actions.rules() if rule["on"]]
            index = sent.get("index")
            if not isinstance(index, int) or not 0 <= index < len(rules):
                raise ValueError("That reward action has gone.")
            self.actions.do(rules[index], self.channel()["displayName"] or "Streamer")
        else:
            raise KeyError(what)
        return {}

    def command(self, ident, text):
        """A chat command given to one overlay only, as the broadcaster, without a word appearing in anybody's chat."""
        instance = self.instance(ident)
        text = " ".join(str(text).split())[:300]
        if not text:
            raise ValueError("Type a command first.")
        who = self.channel()
        count = self.hub.open_counts().get(ident, 0)
        if self.library.replayed(instance["overlay"]):
            self.hub.direct(ident, "message", {"data": {
                "text": text, "nick": who["username"] or "streamer", "displayName": who["displayName"] or "Streamer",
                "userId": who["providerId"], "msgId": "control-" + secrets.token_hex(4), "badges": [{"type": "broadcaster"}],
                "emotes": [], "tags": {"mod": "1"}}})
            return count
        if self.library.native(instance["overlay"]):             # a live one's commands are carried out by the app
            if text.split()[0].lower() == dataset.COMMAND:
                self.dataset.chat({"text": text, "badges": [{"type": "broadcaster"}]})
            else:
                self.live.run(ident, text)
            return count
        self.hub.tell({"t": "event", "listener": "message", "event": {"data": {
            "text": text, "nick": who["username"] or "streamer", "displayName": who["displayName"] or "Streamer",
            "userId": who["providerId"], "msgId": "control-" + secrets.token_hex(4), "badges": [{"type": "broadcaster"}],
            "emotes": [], "tags": {"mod": "1"}}}}, instance=instance["id"])
        return count

    def replay(self, wanted):
        """Show one past alert again, on the alert boxes only, so nothing is counted a second time."""
        entry = next((e for e in self.hub.recent(600) if e["id"] == wanted), None)
        if not entry:
            raise ValueError("That is no longer kept.")
        boxes = [i for i, f in self.instances().items() if f.get("overlay") == "alert-box" and self.hub.open_counts().get(i)]
        if not boxes:
            raise ValueError("No Alert Box is open to show it on.")
        for ident in boxes:
            self.hub.tell({"t": "event", "listener": entry["listener"], "event": dict(entry["event"], replayed=True)},
                          instance=ident)

    # ---- a moderator, from somewhere else ----------------------------------------------------------------------------

    def remote_settings(self):
        return self.data.settings.get("mod", {}).get("on") is True

    def remote_key(self, new=False, full=False):
        """The secret on the end of a moderators' link. Full access has one of its own."""
        name = "full" if full else "key"
        saved = self.data.logins.get("mod", {})
        if new or not saved.get(name):
            saved[name] = secrets.token_urlsafe(24)
            self.data.logins.set("mod", saved)
        return saved[name]

    def new_links(self):
        for full in (False, True):
            self.remote_key(new=True, full=full)

    def full_access(self):
        found = self.data.settings.get("mod", {})
        return found.get("on") is True and found.get("full") is True

    def set_full_access(self, on):
        if on:
            self.remote_key(new=True, full=True)          # each time it is switched on, so an old link stays dead
        self.data.settings.set("mod", dict(self.data.settings.get("mod", {}), full=bool(on)))

    def set_remote_address(self, address):
        """The tunnel's address, kept so that a whole link can be copied in one go."""
        address = str(address or "").strip().rstrip("/")
        if address and not re.match(r"^https?://[A-Za-z0-9.-]+(:\d{1,5})?$", address):
            raise ValueError("That is the tunnel's address on its own, such as https://example.trycloudflare.com")
        self.data.settings.set("mod", dict(self.data.settings.get("mod", {}), address=address))

    def remote_open(self):
        if self.remote or not self.remote_settings():
            return
        try:
            self.remote = server.Server(self, self.remote_port, server.ModHandler)
            self.remote_problem = ""
            threading.Thread(target=self.remote.serve_forever, daemon=True).start()
        except OSError as error:
            self.remote_problem = f"The moderators' page could not be opened: {error.strerror or error}"

    def remote_close(self):
        if self.remote:
            found, self.remote = self.remote, None
            found.shutdown()
            found.server_close()

    def tunnel_found(self, address):
        """The moderators' tunnel has its address, so whole links can be copied straight away."""
        self.set_remote_address(address)

    def run_tunnel(self, which, on):
        found = self.tunnels[which]
        if not on:
            found.stop()
            if which == "mod":
                self.set_remote_address("")               # a quick tunnel's address is never used again
            return
        if which == "mod":
            if not self.remote:
                raise ValueError("Switch the moderators' page on first.")
            found.start(self.remote.server_address[1])
        else:
            if not self.public:
                raise ValueError(self.public_problem or "The Ko-fi address is not open.")
            found.start(self.public.server_address[1])

    # ---- starting by itself ------------------------------------------------------------------------------------------

    def startup_status(self):
        return {"on": startup.on(), "script": str((self.data.folder / "start-with-obs.lua").resolve())}

    def set_startup(self, on):
        try:
            startup.turn(bool(on), HERE)
        except (OSError, subprocess.SubprocessError) as error:
            raise ValueError(f"That could not be changed. {error}") from None

    def write_obs_script(self):
        path = self.data.folder / "start-with-obs.lua"
        try:
            path.write_text(startup.obs_script(HERE), encoding="utf-8")
        except OSError as error:
            raise ValueError(f"The script could not be written. {error.strerror or error}") from None
        return str(path.resolve())

    def set_remote(self, on):
        self.data.settings.set("mod", dict(self.data.settings.get("mod", {}), on=bool(on)))
        if on:
            self.remote_open()
        else:
            if self.tunnels["mod"].running():
                self.run_tunnel("mod", False)
            self.remote_close()

    def remote_status(self):
        port = self.remote.server_address[1] if self.remote else self.remote_port
        address = self.data.settings.get("mod", {}).get("address", "")
        path = f"/#{self.remote_key()}" if self.remote_settings() else ""
        full = f"/full#{self.remote_key(full=True)}" if self.full_access() else ""
        return {"on": self.remote_settings(), "port": port, "problem": self.remote_problem, "address": address,
                "path": path, "link": address + path if address and path else "",
                "full": self.full_access(), "fullPath": full, "fullLink": address + full if address and full else ""}

    def remote_view(self):
        seen = self.control()
        seen.update(bots=None, alerts=None, rewards=[], numbers=None, mod=True, report=None)
        # Moderators see what they may use, whatever the streamer has chosen to keep in their own dock.
        seen["overlays"] = [dict(o, command="", showCommand=False,
                                 buttons=[dict(b, show=True) for b in o["buttons"] if b["field"] in MOD_BUTTONS[o["overlay"]]])
                            for o in seen["overlays"] if o["overlay"] in MOD_BUTTONS]
        seen["sections"] = [dict(s, show=s["key"] in ("songs", "queue", "overlays", "recent")) for s in seen["sections"]]
        seen["chatbot"] = {"problem": ""}
        return seen

    def remote_do(self, sent):
        action = sent.get("action")
        if action == "press":
            instance = self.instance(str(sent.get("id", "")))
            if sent.get("field") not in MOD_BUTTONS.get(instance["overlay"], ()):
                raise ValueError("That is not something a moderator can do from here.")
            return {"sent": self.press(instance["id"], sent["field"])}
        if action == "replay":
            self.replay(sent.get("event"))
        elif action == "song":
            self.songs.queue_action(sent.get("what"), sent.get("uri", ""), sent.get("label", ""))
        else:
            raise ValueError("That is not something a moderator can do from here.")
        return {}

    # ---- OBS ---------------------------------------------------------------------------------------------------------

    def stage_url(self):
        return f"http://127.0.0.1:{self.port}/stage"

    def setup_scene(self, scene, main, other, edge, background):
        """Gets a scene ready for moves in one go: its list, and the edge and background overlays as sources in it."""
        size = self.moves.sources(scene)
        self.moves.setup(scene, main, other)
        for ident in (background, edge):
            if ident:
                self.add_to_obs(ident, scene, size["width"], size["height"])
        if background:
            self.moves.lower(scene, f"SM {self.instance(background)['name']}")

    def add_to_obs(self, ident, scene, width, height):
        if self.canvases.has(str(ident)):
            name, url = f"SM {self.canvases.get(ident)['name']}", self.canvas_url(ident)
        elif ident == "stage":
            name, url = "Stream Machine stage", self.stage_url()
        else:
            name, url = f"SM {self.instance(ident)['name']}", self.url(ident)
        return self.obs.add_source(str(scene), name, url, width, height)

    # ---- is everything ready to go live ------------------------------------------------------------------------------

    def ready(self, ask_obs=False):
        found = []

        def say(name, mood, detail=""):
            found.append({"name": name, "state": mood, "detail": detail})
        twitch = self.account.status()
        if not twitch["signedIn"]:
            say("Twitch", "bad", twitch["problem"] or "Not signed in. See Connections.")
        elif self.eventsub.state != "connected":
            say("Twitch", "warn", "Signed in, and still connecting. " + self.eventsub.detail)
        else:
            missing = [e["name"] for e in self.eventsub.status()["events"] if not e["ok"]]
            if not self.uses_ads():
                missing = [name for name in missing if name != "Ad breaks"]
            say("Twitch", "warn" if missing or twitch["problem"] else "good",
                twitch["problem"] or (f"Not coming through: {', '.join(missing)}. Signing out and in again on Connections may allow it."
                                      if missing else f"Connected as {twitch['name']}."))
        songs_now = self.songs.summary()
        if songs_now["on"]:
            if songs_now["state"] == "connected" and songs_now["waiting"]:
                say("Song requests", "warn", f"Spotify has the bot waiting {self.songs.sr.format_wait(songs_now['waiting'])}, so song requests and the "
                    "Stream Deck buttons do nothing until then.")
            else:
                say("Song requests", "good" if songs_now["state"] == "connected" else "bad",
                    "Listening to chat." if songs_now["state"] == "connected" else songs_now["detail"] or songs_now["state"])
        for key, label in (("streamelements", "StreamElements tips"), ("streamlabs", "Streamlabs tips")):
            tip = self.tips[key].status()
            if tip["set"]:
                say(label, "good" if tip["state"] == "connected" else "bad", tip.get("detail") or tip["state"])
        counts = self.hub.open_counts()
        # An overlay that is not open is simply not in use today, which is nobody's problem. One running twice over is, since
        # it can play or count the same thing twice.
        for ident, one in self.instances().items():
            many = counts.get(ident, 0)
            say(one["name"], "good" if many == 1 else "warn" if many else "off",
                "Open." if many == 1 else f"Running {many} times over. If it is on a canvas and also a source of its own, or on two canvases, it only needs one."
                if many else "Not in use just now.")
        if not self.assets.there():
            say("Files folder", "warn", f"{self.assets.root()} is not there, so sounds and pictures kept in it will not play. See Files.")
        if self.bits.rules():
            empty = [str(r["amount"]) for r in self.bits.rules() if not bitalerts.inside(self.assets, r["amount"])]
            if not self.bit_sources():
                say("Bit alerts", "warn", "Amounts are set up, but there is no Bit Alerts overlay to play them. Add it on the Bit alerts page.")
            elif empty:
                say("Bit alerts", "warn", f"Nothing in the folder for {', '.join(empty)} bits, so a cheer of that many shows nothing.")
            elif not any(counts.get(ident) for ident in self.bit_sources()):
                say("Bit alerts", "warn", "The Bit Alerts overlay is not open, so a cheer will not play anything. Is its source in OBS?")
            elif self.bits.held():
                say("Bit alerts", "warn", "Alerts are held. Press Release on the Bit alerts page or in the dock.")
            else:
                say("Bit alerts", "good", "Every amount has something to play.")
        walking = self.walkons.config()["on"]
        if self.actions.rules() or walking or self.sounds.board():
            say("Stage", "good" if counts.get("stage") else "warn",
                "Open." if counts.get("stage") else "The stage is not open, so command and reward sounds, pictures and walk-ons will not play.")
        if walking:
            self.walkons.can_check()
        if walking and self.walkons.problem:
            say("Walk-ons", "warn", self.walkons.problem)
        for name, problem in (("Chat bot", self.chatbot.problem), ("Reward actions", self.actions.problem),
                              ("Chat protection", self.moderation.problem), ("Emotes", self.emotes.note), ("Moderators' page", self.remote_problem)):
            if problem:
                say(name, "warn", problem)
        if ask_obs:
            try:
                say("OBS", "good", f"Connected. Showing {self.obs.look()['current']}.")
            except ValueError as error:
                # Only worth a look if OBS has been connected before: plenty of people never link it.
                say("OBS", "warn" if self.data.logins.get("obs") or self.data.settings.get("obs") else "off", str(error))
        update = self.updates.status()
        if update.get("state") in ("ready", "available"):
            say("Updates", "warn", f"Version {update['latest']} is waiting. Better now than in the middle of a stream.")
        return found

    # ---- the dashboard's own window ----------------------------------------------------------------------------------

    def uses_ads(self):
        """Whether anything here waits on Twitch saying an ad break has begun."""
        config = self.ads.config()
        return any(config.get(key) for key in ("warn", "start", "end")) or any(
            rule["on"] and rule["when"] in ("ad-start", "ad-end") for rule in self.triggers.rules())

    def close_choice(self):
        return "quit" if self.data.settings.get("window", {}).get("close") == "quit" else "taskbar"

    def on_close(self):
        """What closing the window does just now. While you are live it never quits."""
        return "taskbar" if self.history.live() else self.close_choice()

    @staticmethod
    def has_taskbar():
        """Whether this Python can make the little window that holds the app's place in the taskbar."""
        return importlib.util.find_spec("_tkinter") is not None

    def to_taskbar(self):
        if not self.has_taskbar():
            return None                       # it carries on all the same, and opening it again brings the window back
        try:
            return subprocess.Popen([sys.executable, str(HERE / "taskbar.py"), "--port", str(self.port)],
                                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError:
            return None

    def open_window(self):
        return self.window.open(f"http://127.0.0.1:{self.port}/")

    # ---- shortcuts ---------------------------------------------------------------------------------------------------

    def shortcuts(self):
        """Whether each shortcut is there."""
        sr = self.songs.sr
        if os.name == "nt":
            return windows_shortcuts()
        paths = sr.shortcut_paths(NAME) if sr else []
        if len(paths) != 2:
            return {"desktop": None, "menu": None}
        menu, desktop = paths if sys.platform != "darwin" else paths[::-1]
        return {"desktop": desktop.exists(), "menu": menu.exists()}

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

    # ---- sounds ------------------------------------------------------------------------------------------------------

    def sound_page(self):
        return {"settings": self.sounds.config(), "sounds": self.sounds.board(), "url": self.stage_url(),
                "open": self.hub.open_counts().get("stage", 0), "access": list(chatbot.ACCESS)}

    def colours(self):
        """The app's own colours, and the ready made pairs."""
        chosen = self.data.settings.get("appearance", {})
        _, primary, accent = appearance.THEMES[0]
        return {"primary": chosen.get("primary", primary), "accent": chosen.get("accent", accent),
                "themes": [{"name": n, "primary": p, "accent": a} for n, p, a in appearance.THEMES]}

    def tell_values(self):
        """Gives each designed overlay that is open what has changed in what it can show."""
        counts = self.hub.open_counts()
        wanted = [ident for ident, found in self.instances().items() if found.get("overlay") == "my-overlay" and counts.get(ident)]
        if not wanted:
            self.values_told = {}
            return
        now = self.values.snapshot()
        for ident in wanted:
            if self.values_told.get(ident) != (now, counts[ident]):
                self.values_told[ident] = (now, counts[ident])
                self.hub.tell({"t": "event", "listener": "values", "event": now}, instance=ident)

    def watch_values(self):
        while not self.values_stop.wait(1):
            try:
                self.tell_values()
            except (OSError, ValueError, KeyError):
                pass                                  # tried again in a second

    def clip_shout(self, login, arriving=False, asked=False):
        """Shows a clip of theirs on any Clip Shoutout source that is open. `asked` says what went wrong, for the button."""
        counts = self.hub.open_counts()
        found = [(i, f) for i, f in self.instances().items() if f.get("overlay") == "clip-shoutout" and counts.get(i)]
        if not found:
            if asked:
                raise ValueError("No Clip Shoutout source is open. Add the overlay and put it in OBS.")
            return
        try:
            longest = min(int(self.field_data(dict(f, id=i)).get("maxSeconds") or 60) for i, f in found)
            clip = clips.find(self.account, login, longest)
        except (ValueError, TypeError, OSError):
            if asked:
                raise
            return
        if not clip:
            if asked:
                raise ValueError("They have no clip short enough to show.")
            return
        for ident, _ in found:
            self.hub.tell({"t": "event", "listener": "clip", "event": dict(clip, arriving=arriving)}, instance=ident)

    def placeable(self):
        """What a canvas can hold: the overlays added, and those made of your own code."""
        every = dict(self.instances())
        every.update((ident, {"overlay": "code", "name": one["name"]}) for ident, one in self.custom.all().items())
        return every

    def custom_page(self, ident, preview):
        shim = (Path(__file__).resolve().parent / "web" / "sandbox-shim.js").read_text(encoding="utf-8")
        return self.custom.page(ident, preview, shim, custom.session_data(self.values.snapshot()), self.channel())

    def code_overlay(self, ident):
        one = self.custom.get(ident)
        return dict({k: one[k] for k in ("name", "html", "css", "js", "fields", "settings", "rev", "width", "height")}, **self.custom.turning(ident),
                    id=ident, url=f"http://127.0.0.1:{self.port}/custom/{ident}")

    def raid_extra(self, listener, event, background=True):
        """Finds a raider's picture and what they were playing for any Raid Welcome that is open, without keeping the raid
        itself waiting."""
        if listener != "raid-latest":
            return
        counts = self.hub.open_counts()
        wanted = [i for i, f in self.instances().items() if f.get("overlay") == "raid-welcome" and counts.get(i)]
        if not wanted:
            return

        def find(name=str(event.get("name", ""))):
            try:
                login = name.lower()
                if not re.fullmatch(r"\w{2,25}", login) or not self.account.saved():
                    return
                person = (self.account.helix("users?login=" + login).get("data") or [{}])[0]
                channel = (self.account.helix("channels?broadcaster_id=" + str(person.get("id", ""))).get("data") or [{}])[0]
            except (TwitchError, ValueError, OSError):
                return
            found = {"name": name, "avatar": str(person.get("profile_image_url", "")), "game": self.clean(str(channel.get("game_name", "")))}
            for ident in wanted:
                self.hub.tell({"t": "event", "listener": "raid-extra", "event": found}, instance=ident)
        if background:
            threading.Thread(target=find, daemon=True).start()
        else:
            find()

    def about_channel(self):
        """The channel's title, category and address, for a post saying you are live."""
        saved = self.account.saved()
        if not saved:
            return {}
        try:
            found = (self.account.helix("channels?broadcaster_id=" + saved.get("user_id", "")).get("data") or [{}])[0]
        except (ValueError, OSError, TwitchError):
            return {}
        return {"title": str(found.get("title", "")), "game": str(found.get("game_name", "")), "link": "https://twitch.tv/" + str(saved.get("login", ""))}

    def shortcut_actions(self):
        """What a key or a Stream Deck button can do."""
        actions = [("stop", "Stop everything"), ("skip-bits", "Skip the bit alert that is playing"), ("hold-bits", "Hold or release bit alerts"),
                   ("hold-alerts", "Hold or release the Alert Box"), ("clip", "Make a clip"), ("marker", "Mark this moment"),
                   ("next-player", "Next player in the viewer queue"), ("skip-song", "Skip the song"), ("snooze-ad", "Snooze the next ad")]
        if self.songs.on():
            actions += [("song-" + kind, title) for kind, title, _ in importlib.import_module("deck_icons").BUTTONS]
        if self.moves.names():
            actions += [("move-back", "Put the scene back")] + [("move:" + name, "Scene move: " + name) for name in self.moves.names()]
        if any(one.get("camera") for one in self.moves.config()["stage"].values()):
            actions += [("move:cam-" + spot, "Camera to the " + spot.replace("-", " ")) for spot in moves.SPOTS]
        if self.moves.config()["feed"]:
            actions += [("move:swipe-" + way, "Swipe to the " + ("next" if step > 0 else "previous") + " scene, " + way) for way, step in moves.SWIPES.items()]
        return actions + [("sound:" + s["name"], f"Play the sound {s['name']}") for s in self.sounds.board() if s["on"]]

    def do_shortcut(self, action):
        if action not in dict(self.shortcut_actions()):
            raise KeyError(action)
        if action == "stop":
            self.stop_everything()
        elif action == "skip-bits":
            self.bit_control("skip")
        elif action == "hold-bits":
            self.bit_control("release" if self.bits.held() else "hold")
        elif action == "hold-alerts":
            self.quick("alerts", {"hold": not bool((self.data.widgets.get("alert_box_v1") or {}).get("paused"))})
        elif action in ("clip", "marker"):
            self.quick(action, {})
        elif action == "next-player":
            self.lobby_act("next")
        elif action == "skip-song":
            self.songs.queue_action("skip")
        elif action == "snooze-ad":
            self.ads.snooze()
        elif action.startswith("song-"):
            self.songs.press(self.songs.control_token(), action[5:])
        elif action == "move-back":
            self.moves.back()
        elif action.startswith("move:"):
            self.moves.start(action.split(":", 1)[1])
        else:
            self.sounds.press(action.split(":", 1)[1])

    def deck_every(self):
        """Every key there could be, in the order chosen, with the names chosen, and whether each is hidden."""
        chosen = self.data.settings.get("buttons", {})
        order, hide, names = chosen.get("order", []), set(chosen.get("hide", [])), chosen.get("label", {})
        keys = [dict(k, auto=k["label"], hidden=k["id"] in hide) for k in deck.buttons(self.shortcut_actions())]
        for k in keys:
            k["label"] = str(names.get(k["id"]) or k["auto"])[:14]
        keys.sort(key=lambda k: order.index(k["id"]) if k["id"] in order else len(order))
        return keys

    def deck_keys(self):
        """The keys that are on show: on the dock, in the plugin and in the pictures."""
        return [k for k in self.deck_every() if not k["hidden"]]

    def deck_look(self):
        """What the Stream Deck pictures are drawn from: the chosen overlay theme's colours, and the shape and options."""
        chosen = self.data.settings.get("deck", {})
        return deck.look(chosen, self.themes.all().get(chosen.get("theme", "")), self.colours())

    def deck_icons(self):
        icons = importlib.import_module("deck_icons")
        deck.register(icons)
        return icons

    def deck_plugin(self, base):
        self.songs.need()
        script = deck.plugin_script(importlib.import_module("deck_plugin").PLUGIN_JS)
        return deck.build(deck.plugin_keys(self.deck_keys()), self.deck_look(), self.deck_icons(), base, self.songs.control_token(), self.hotkeys.key(), script)

    def deck_pictures(self):
        self.songs.need()
        return deck.pictures(self.deck_keys(), self.deck_look(), self.deck_icons())

    def deck_picture(self, name):
        """One key's picture, for the page to show as it will look on the deck."""
        limited = name.endswith("-limited")
        for key in deck.plugin_keys(self.deck_keys()) + self.deck_every():
            if key["slug"] == (name[:-8] if limited else name) and (key["song"] or not limited):
                return deck.picture(self.deck_icons(), key["glyph"], self.deck_look(), 96, limited, group=key["group"])
        raise KeyError(name)

    def deck_live(self):
        """What the plugin's numbered slots are now, and a signature of how the keys look, for it to repaint them when either changes."""
        assigned = deck.filled(self.deck_keys())
        return {"slots": assigned, "look": deck.signature(self.deck_look(), assigned)}

    def deck_page(self, base):
        chosen = self.data.settings.get("deck", {})
        found = dict(self.deck_look())
        hotkey = self.hotkeys.key()
        return {"keys": [dict(k, address=f"{base}/key/{hotkey}/{urllib.parse.quote(k['id'], safe='')}") for k in self.deck_every()],
                "groups": [{"id": g, "name": n} for g, n in deck.GROUPS],
                "settings": {"theme": chosen.get("theme", "") if chosen.get("theme", "") in self.themes.all() else "", "shape": found["shape"],
                             "groups": found["groups"], "labels": found["labels"]},
                "themes": sorted(self.themes.all()), "shapes": list(deck.SHAPES_ALLOWED), "waiting": self.songs.waiting(),
                "running": self.songs.summary()["state"] == "connected", "song": self.songs.on()}

    def deck_save(self, sent):
        now = self.data.settings.get("deck", {})
        theme, shape = str(sent.get("theme", now.get("theme", "")) or ""), str(sent.get("shape", now.get("shape", "rounded")) or "rounded")
        if theme and theme not in self.themes.all():
            raise ValueError("That theme is not one of yours.")
        if shape not in deck.SHAPES_ALLOWED:
            raise ValueError("That is not a key shape.")
        self.data.settings.set("deck", {"theme": theme, "shape": shape, "groups": sent.get("groups", now.get("groups", False)) is True,
                                        "labels": sent.get("labels", now.get("labels", True)) is not False})
        if "buttons" in sent:
            given = sent["buttons"]
            ids = lambda value: isinstance(value, list) and len(value) <= 300 and all(isinstance(one, str) and 0 < len(one) <= 200 for one in value)
            if not isinstance(given, dict) or not ids(given.get("order", [])) or not ids(given.get("hide", [])) or not (
                    isinstance(given.get("label", {}), dict) and len(given.get("label", {})) <= 300 and
                    all(isinstance(k, str) and isinstance(v, str) for k, v in given.get("label", {}).items())):
                raise ValueError("Those are not choices about the buttons.")
            self.data.settings.set("buttons", {"order": given.get("order", []), "hide": given.get("hide", []),
                                               "label": {k[:200]: v.strip()[:14] for k, v in given.get("label", {}).items() if v.strip()}})

    def shortcut_page(self):
        key = self.hotkeys.key()
        return dict(self.hotkeys.status(), actions=[{"id": i, "label": label, "url": f"http://127.0.0.1:{self.port}/key/{key}/{quote(i, safe='')}"}
                                                      for i, label in self.shortcut_actions()])

    def tell_edge(self, lines):
        """Where the seam of a scene move is now, for the overlays that draw along it."""
        for ident, found in self.instances().items():
            if found.get("overlay") == "move-edge":
                self.hub.tell({"t": "event", "listener": "move-edge", "event": self.edge_now(lines)}, instance=ident)

    def edge_now(self, lines=()):
        """The seam as it is moving, which scene that is, and what every moved scene has been left with."""
        return {"lines": list(lines), "scene": self.moves.showing, "standing": self.moves.standing()}

    def tell_lobby(self):
        """The queue has changed, so the sources showing it are told."""
        state = self.lobby.state()
        for ident, found in self.instances().items():
            if found.get("overlay") == "viewer-queue":
                self.hub.tell({"t": "event", "listener": "lobby", "event": state}, instance=ident)

    def lobby_page(self):
        config = self.lobby.config()
        return dict(self.lobby.state(), take=config["take"], subsFirst=config["subsFirst"])

    def lobby_act(self, verb, name=""):
        if verb in ("open", "close"):
            self.lobby.save({"open": verb == "open"})
        elif verb == "next":
            chosen = self.lobby.next()
            if chosen and self.chatbot.on():
                self.chatbot.say("Up now: " + ", ".join("@" + n for n in chosen) + ".")
        elif verb == "remove":
            self.lobby.remove(name)
        elif verb == "clear":
            self.lobby.clear()
        else:
            raise ValueError("Open, close, next, remove or clear.")

    def bit_sources(self):
        return [ident for ident, one in self.instances().items() if one.get("overlay") == "bit-alerts"]

    def stop_everything(self):
        """Stops whatever is playing on stream and throws away what is waiting behind it."""
        self.turns.clear()
        self.sounds.stop()
        self.moves.back()
        for ident in list(self.instances()) + list(self.custom.all()):
            self.hub.tell({"t": "event", "listener": "stream-stop", "event": {}}, instance=ident)

    def clean(self, text, instead=""):
        """What a viewer typed, as it may be shown: not at all if it holds a blocked word."""
        return instead if text and self.speech.blocks(text) else text

    def censor(self, listener, event):
        """Keeps blocked words off the screen. A chat line holding one is not shown; an alert loses its message, and a name
        that is one is called Someone."""
        data = event.get("data") if listener == "message" else None
        if isinstance(data, dict):
            return not (self.speech.blocks(data.get("text", "")) or self.speech.blocks(data.get("displayName", "")))
        for key in ("message", "text", "userInput"):
            if event.get(key):
                event[key] = self.clean(event[key])
        for key in ("name", "sender"):
            if event.get(key):
                event[key] = self.clean(event[key], "Someone")
        asked = (event.get("redemption") or (event.get("raw") or {}).get("redemption")) if listener == "redemption-latest" else None
        if isinstance(asked, dict) and asked.get("user_input"):
            asked["user_input"] = self.clean(asked["user_input"])
        return True

    def alert_box_reads(self, listener, event):
        """Whether an Alert Box that is open will show this and read it out."""
        kind, amount = speech.KINDS.get(listener), event.get("amount", 0)
        counts = self.hub.open_counts()
        for ident, found in self.instances().items():
            if found.get("overlay") != "alert-box" or not counts.get(ident):
                continue
            f = self.field_data(dict(found, id=ident))
            if f.get("mute") is True or f.get("readAloud") is False:
                continue
            shown = {"bits": f.get("showBits") is not False and amount >= (f.get("minBits") or 0),
                     "tips": f.get("showTip") is not False and amount >= (f.get("minTip") or 0),
                     "subs": f.get("showResub") is not False if (event.get("amount") or 1) > 1 else f.get("showSub") is not False,
                     "points": f.get("showRedemption") is True}.get(kind)
            if shown:
                return True
        return False

    def read_alert(self, listener, event):
        """Gives an alert its voice, unless a bit alert has it: one cheer is never read out twice, or read over its video."""
        if listener == "cheer-latest" and ("alert" in event or event.get("bitHeld")):
            counts = self.hub.open_counts()
            if any(counts.get(ident) for ident in self.bit_sources()):
                return
        self.speech.decorate(listener, event)
        # What the text to speech page says to read is read even with no Alert Box to do it, on the stage, in its turn.
        if event.get("speech") and not self.alert_box_reads(listener, event):
            self.hub.tell({"t": "play", "kind": "alerts", "sound": event["speech"], "volume": 80, "picture": "", "effect": "", "words": "", "seconds": 1},
                          instance="stage")

    def read_cheer(self, name, message):
        """Where a cheer's message can be heard, when messages are to be read aloud after the video."""
        if not self.bits.options()["aloud"] or not self.speech.can():
            return ""
        words = self.speech.line(name, message)
        return self.speech.offer(words, speaker=name) if words else ""

    def raid_welcomed(self, event):
        """Whether a Raid Welcome that is open will show this raid."""
        counts = self.hub.open_counts()
        return any(f.get("overlay") == "raid-welcome" and counts.get(i) and event.get("amount", 0) >= (self.field_data(dict(f, id=i)).get("least") or 0)
                   for i, f in self.instances().items())

    def alert_box_is_quiet(self, instance, listener, event):
        """Whether the Alert Box is spared a cheer that Bit Alerts is showing, or holding. Never while no Bit Alerts source
        is open, since then nobody would see anything."""
        if listener == "raid-latest":
            return (self.instances().get(instance) or {}).get("overlay") == "alert-box" and self.raid_welcomed(event)
        if listener != "cheer-latest" or not ("alert" in event or event.get("bitHeld")) or not self.bits.options()["quiet"]:
            return False
        found = self.instances().get(instance) or {}
        if found.get("overlay") != "alert-box":
            return False
        counts = self.hub.open_counts()
        return any(counts.get(ident) for ident in self.bit_sources())

    def bit_control(self, verb):
        """Skip the alert that is playing, hold the ones to come, or let them go."""
        if verb not in ("skip", "hold", "release"):
            raise ValueError("Skip, hold or release.")
        waiting = self.bits.hold(verb == "hold") if verb != "skip" else []
        counts = self.hub.open_counts()
        for ident in self.bit_sources():
            if counts.get(ident):
                self.hub.tell({"t": "event", "listener": "bit-control", "event": {"verb": verb}}, instance=ident)
        for one in waiting:
            self.show_bit_alert(one, now=False)
        return len(waiting)

    def dock_bits(self):
        """The bit alerts for the dock's buttons, when there is an overlay to play them on."""
        if not any(one.get("overlay") == "bit-alerts" for one in self.instances().values()):
            return None
        amounts = [r["amount"] for r in self.bits.rules() if bitalerts.inside(self.assets, r["amount"])]
        return {"held": self.bits.held(), "waiting": len(self.bits.waiting()), "amounts": amounts, "recent": [{key: r[key] for key in ("id", "name", "amount")} for r in self.bits.recent()[:6]]}

    def bit_folder(self, amount):
        """What is in one amount's folder, whether or not the amount has been saved yet."""
        found = bitalerts.inside(self.assets, amount)
        return {"files": [name for name, _ in found], "urls": [url for _, url in found], "trims": [self.bits.trim_of(url) for _, url in found]}

    def bit_alerts(self):
        """What the Bit alerts page shows."""
        found = [ident for ident, one in self.instances().items() if one.get("overlay") == "bit-alerts"]
        counts = self.hub.open_counts()
        saved = self.data.settings.get("bitalerts", [])
        looks = {i: self.field_data(self.instance(i)) for i in found}
        inside = {r["amount"]: bitalerts.inside(self.assets, r["amount"]) for r in saved}
        return {"recent": self.bits.recent(), "options": self.bits.options(), "held": self.bits.held(), "waiting": len(self.bits.waiting()),
                "voice": self.speech.can(),
                "alerts": [dict(r, files=[name for name, _ in inside[r["amount"]]], urls=[url for _, url in inside[r["amount"]]],
                                trims=[self.bits.trim_of(url) for _, url in inside[r["amount"]]]) for r in saved], "overlays": [{"id": i, "url": self.url(i), "open": counts.get(i, 0), "textPlace": looks[i].get("textPlace", "bottom"),
                              "scale": looks[i].get("scale", 100), "shade": looks[i].get("shade", "line"), "entrance": looks[i].get("entrance", "pop"),
                              "settings": self.instances()[i].get("settings") or {}} for i in found]}

    def save_bit_alerts(self, sent):
        rows = bitalerts.tidy(sent)
        for row in rows:
            self.assets.folder(f"bitalerts:{row['amount']}", "")          # made ready for its videos
        self.data.settings.set("bitalerts", rows)
        self.reload(lambda overlay: overlay == "bit-alerts")

    def fire_bit_alert(self, amount, name="", message=""):
        """Plays the alert for an amount now, as if somebody had cheered it. It is counted nowhere."""
        if not isinstance(amount, int) or isinstance(amount, bool) or not 1 <= amount <= 1000000:
            raise ValueError("Give the number of bits to play.")
        chosen = self.bits.choose(amount)
        if not chosen:
            raise ValueError(f"There is nothing to play for {amount} bits. Put a video in its folder, and save the amount.")
        return self.show_bit_alert({"name": str(name).strip()[:50] or "Test", "amount": amount, "message": str(message)[:400], "alert": chosen})

    def replay_bit_alert(self, ident):
        """Plays a recent cheer again, with the very same video."""
        found = next((row for row in self.bits.recent() if row["id"] == ident), None)
        if not found:
            raise ValueError("That one is no longer in the list.")
        return self.show_bit_alert({key: found[key] for key in ("name", "amount", "message", "alert")})

    def show_bit_alert(self, event, now=True):
        """`now` is one asked for by hand, which plays even while alerts are held."""
        alert = dict(event["alert"], speech=self.read_cheer(event["name"], event["message"]))
        event = dict(event, alert=alert, now=now)
        sent = 0
        for found in self.bit_alerts()["overlays"]:
            if found["open"]:
                self.hub.tell({"t": "event", "listener": "cheer-latest", "event": dict(event, type="cheer")}, instance=found["id"])
                sent += 1
        return sent

    def loyalty(self, search=""):
        """Everything the Loyalty points page shows."""
        return {"points": self.points.status(), "people": self.points.balances(search), "redeems": self.redeems.rows(),
                "requests": self.redeems.requests(), "effects": list(walkons.EFFECTS), "problem": self.redeems.problem,
                "stage": self.hub.open_counts().get("stage", 0), "botOn": self.chatbot.on()}

    def gift(self, who, amount):
        """Points from you: to one person by name, or to everybody in chat just now."""
        if not isinstance(amount, int) or isinstance(amount, bool) or not 0 < amount <= 1000000000:
            raise ValueError("Give a whole number of points, more than nothing.")
        who = str(who).strip().lstrip("@").lower()
        if who in ("", "everyone", "*"):
            if not self.account.saved():
                raise ValueError("Sign in to Twitch first, so the app can see who is in chat.")
            try:
                return {"given": self.points.gift_everyone(amount)}
            except TwitchError as error:
                raise ValueError(f"Twitch would not say who is in chat. {error}") from None
        ident = self.points.find(who)
        name = who
        if not ident:
            found = self.chatbot.twitch_user(who) if re.fullmatch(r"[a-z0-9_]{1,25}", who) else {}
            if not found:
                raise ValueError(f"There is nobody on Twitch called {who[:25]}." if found == {} else "Twitch could not be asked who that is.")
            ident, name = found["id"], found["name"]
        self.points.give(ident, "" if self.points.find(who) else name, amount)
        self.points.save()
        return {"given": 1}

    def add_sound(self, sent):
        """A new command that plays a sound, made in one step from the Sounds page, or one taken away."""
        with self.lock:
            config = self.chatbot.config()
            name = str(sent.get("name", "")).strip().lower()
            if name and not name.startswith("!"):
                name = "!" + name
            commands = list(config["commands"])
            there = next((c for c in commands if c["name"] == name), None)
            if sent.get("remove") is True:
                if not there or not there.get("sound"):
                    raise ValueError("That sound has gone.")
                if there["reply"]:
                    there = {k: v for k, v in there.items() if k not in ("sound", "volume")}
                    commands = [there if c["name"] == name else c for c in commands]
                else:
                    commands = [c for c in commands if c["name"] != name]
            else:
                sound = soundboard.source(sent.get("sound"))
                if not sound:
                    raise ValueError("Choose a sound file first.")
                made = dict(there or {"name": name, "reply": "", "access": "everyone", "cooldown": 30, "how": "say", "group": "Sounds", "on": True},
                            sound=sound, volume=sent.get("volume", 70))
                for key in ("access", "cooldown"):
                    if key in sent:
                        made[key] = sent[key]
                commands = [made if c["name"] == name else c for c in commands] if there else commands + [made]
            self.chatbot.save(dict(config, commands=commands))

    def tell_trains(self, shown):
        self.dataset.put("hype-train", shown)
        for ident, found in self.instances().items():
            if found.get("overlay") in ("hype-train", "unified-bar"):
                self.hub.stand(ident, {"t": "event", "listener": "hype-train", "event": shown})

    # ---- counting from a goal set on Twitch ------------------------------------------------------------------------------

    def followers(self):
        shared = self.dataset.config()["follow"] if hasattr(self, "dataset") else False
        return [ident for ident, found in list(self.instances().items())
                if (found.get("follow") and found.get("overlay") in FOLLOWS) or (shared and self.shares_goals(found.get("overlay")))]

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

    def canvas_url(self, ident):
        return f"http://127.0.0.1:{self.port}/c/{ident}"

    def channel(self):
        saved = self.account.saved()
        return {"username": saved.get("login", ""), "displayName": saved.get("name", ""),
                "providerId": saved.get("user_id", "")}

    def _keep(self, all_instances):
        self.data.settings.set("overlays", all_instances)

    def add(self, overlay, name=None, copy=None):
        with self.lock:
            settings, follow = {}, False
            if overlay in VARIANTS and not copy:
                variant = VARIANTS[overlay]
                overlay, settings, name = variant["overlay"], dict(variant["settings"]), name or variant["title"]
            if copy:
                original = self.instance(copy)
                overlay, settings = original["overlay"], original.get("settings") or {}
                follow = bool(original.get("follow"))
                name = name or f"{original['name']} copy"
            if not self.library.has(overlay):
                raise ValueError("There is no overlay by that name.")
            # A second of the same overlay would answer the same command, so it is given a word of its own.
            taken = {}
            for key, field in self.library.fields(overlay).items():
                if key in commandwords.FIELDS:
                    words = commandwords.of_value(settings.get(key, field.get("value")))
                    for word in words:
                        taken.setdefault(word, commandwords.free(self, word))
                    if any(taken[word] != word for word in words):
                        settings = dict(settings, **{key: ", ".join(taken[word] for word in words)})
            every = self.instances()
            ident = overlay
            while ident in every:
                ident = f"{overlay}-{secrets.token_hex(2)}"
            every[ident] = {"overlay": overlay, "name": str(name or self.library.describe(overlay)["title"])[:60],
                            "settings": settings, "rev": secrets.token_hex(4), "follow": follow}
            if self.library.replayed(overlay):
                every[ident]["since"] = self.dataset.stream["since"]      # one added halfway through has the whole stream
            self._keep(every)
            if follow or (self.shares_goals(overlay) and self.dataset.config()["follow"]):
                self.goals.tell()
            self.games.retime()
            self.hypetrain.changed(again=True)
            self.feeds.tell()
            self.feeds.soon()
            self.live.push()
            return {"id": ident, "url": self.url(ident)}

    def change(self, ident, name=None, settings=None):
        with self.lock:
            instance = self.instance(ident)
            every = self.instances()
            if name is not None and str(name).strip():
                every[ident]["name"] = str(name).strip()[:60]
            if isinstance(settings, dict):
                if instance["overlay"] == "my-overlay" and "design" in settings:
                    settings = dict(settings, design=designs.tidy(settings["design"]))
                before = commandwords.of_overlay(self, ident, instance)
                after = commandwords.of_overlay(self, ident, dict(instance, settings=settings))
                commandwords.check(self, after - before, "overlay:" + ident)
                fields = self.library.fields(instance["overlay"])
                for key, value in settings.items():
                    if library.linked(fields.get(key), value):
                        raise ValueError(f"{fields[key].get('label', key)}: choose a file from your computer, not a web address.")
                every[ident]["settings"] = library.changed_only(self.library.fields(instance["overlay"]), settings)
                every[ident]["rev"] = secrets.token_hex(4)
            self._keep(every)
            self.games.retime()
            if every[ident]["rev"] != instance["rev"]:
                self.hub.tell({"t": "hello", "rev": self.rev_of(every[ident])}, instance=ident)   # open ones load again
            return {"id": ident, "name": every[ident]["name"], "settings": every[ident]["settings"]}

    def live_form(self, overlay):
        """The live version of an overlay, or None."""
        return next((name for name, made in self.library.natives().items() if made["base"] == overlay and name != overlay), None)

    # ---- the central record, and the live versions played from it --------------------------------------------------------

    def replays(self):
        """The live versions that are played the record, by instance."""
        return {ident: found for ident, found in list(self.instances().items()) if self.library.replayed(found.get("overlay"))}

    def keeps(self, ident):
        found = self.instance(ident)
        return self.field_data(found).get("keepFor")

    def facts_for(self, ident):
        """This live version's part of the record: this stream's, or everything since it was last started again."""
        found = self.instance(ident)
        since = found.get("since", 0)
        if self.keeps(ident) != "reset":
            since = max(since, self.dataset.stream["since"])
        return self.ledger.since(since, to=ident)

    def start_over(self):
        """The counts have started afresh, so the live versions that count by the stream load again."""
        self.ledger.new_stream()
        # On its own thread: this can be called while the hub is busy passing an event on.
        threading.Thread(target=lambda: self.reload_some([ident for ident in self.replays() if self.keeps(ident) != "reset"]), daemon=True).start()

    def reload_some(self, wanted):
        with self.lock:
            every = self.instances()
            wanted = [ident for ident in wanted if ident in every]
            if not wanted:
                return
            for ident in wanted:
                every[ident]["rev"] = secrets.token_hex(4)
            self._keep(every)
            for ident in wanted:
                self.hub.tell({"t": "hello", "rev": self.rev_of(every[ident])}, instance=ident)

    def start_again(self, ident):
        """One live version starts its count from nothing."""
        with self.lock:
            if not self.library.replayed(self.instance(ident)["overlay"]):
                raise ValueError("Only a live version has a count of its own to start again.")
            every = self.instances()
            every[ident]["since"] = time.time()
            self._keep(every)
            self.reload_some([ident])
        return {}

    def take_in(self, since):
        """A stream has begun with things already in hand. The stream's report and !subs and !bits count them too."""
        held = [(f["listener"], f["event"]) for f in self.ledger.since(since)]
        for listener, event in held:
            self.history.event(listener, event)
        self.tally.adopt(held)

    def put_right(self, counts):
        """A count put right on the This stream page is passed to the live versions that can be told it, as their own command."""
        for ident, found in self.replays().items():
            known = self.library.replayed(found["overlay"]).get("corrections") or {}
            for what, amount in counts.items():
                if what in known:
                    self.command(ident, f"{self.field_data(self.instance(ident)).get('command')} {known[what]} {amount}")

    def shares_goals(self, overlay):
        made = self.library.replayed(overlay)
        return bool(made and made.get("goals"))

    def new_goals(self):
        """The goals on the This stream page have changed, so what takes its goals from there is told and loads again."""
        wanted = [ident for ident, found in self.replays().items() if self.shares_goals(found["overlay"])]
        following = self.dataset.config()["follow"]
        for ident in wanted:
            if not following:
                self.goals.release(ident)
        if following:
            self.goals.tell()
        threading.Thread(target=self.reload_some, args=(wanted,), daemon=True).start()

    def name_of(self, ident):
        found = self.instances().get(ident)
        return found["name"] if found else ident

    def open_folder(self, purpose=""):
        """Shows the files folder, or the one inside it for what is being done, in the computer's own file manager."""
        if not self.assets.prepare():
            raise ValueError("That folder is not there.")
        # Only a folder the app names itself: nothing sent here is ever part of the path.
        what, _, which = purpose.partition(":")
        known = what in ("sounds", "rewards", "bitalerts", "walkons") or (what == "overlay" and which in self.instances())
        folder = str(self.assets.folder(purpose, "", self.name_of) if known else self.assets.root())
        try:
            if os.name == "nt":
                os.startfile(folder)                                          # nosec B606
            else:
                subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", folder],      # nosec B603
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError as error:
            raise ValueError(f"It could not be opened. It is at {folder}") from error

    def totals(self):
        return {"data": self.dataset.snapshot(), "goals": self.dataset.config(), "twitchGoal": self.goals.current(),
                "overlays": [{"id": i, "name": f["name"]} for i, f in self.live.instances().items()]}

    def remove(self, ident):
        with self.lock:
            every = self.instances()
            if every.pop(ident, None) is None:
                raise KeyError(ident)
            self._keep(every)
            self.hub.forget(ident)
            self.live.sent.pop(ident, None)
            self.canvases.drop(ident)
            self.games.retime()

    def press(self, ident, field):
        instance = self.instance(ident)
        if (self.library.fields(instance["overlay"]).get(field) or {}).get("type") != "button":
            raise ValueError("That overlay has no such button.")
        count = self.hub.open_counts().get(ident, 0)
        if self.library.replayed(instance["overlay"]):
            self.hub.direct(ident, "widget-button", {"field": field})
        else:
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

    def offered(self):
        """Every overlay, marking those that a version counted by the app has taken the place of. They are no longer offered,
        though one already added carries on as it was."""
        return [dict(found, replaced=bool(self.live_form(found["name"]))) for found in self.library.all()]

    def polls(self):
        """The Chat Polls fed by the app, with what is needed to tell a vote when one is cast."""
        found = {}
        for ident, one in self.replays().items():
            if one["overlay"] not in ("live-chat-poll", "live-spot-the-lie"):
                continue
            values = self.field_data(dict(one, id=ident))
            try:
                duration = max(5, min(600, int(float(values.get("duration") or 45))))
            except (TypeError, ValueError):
                duration = 45
            found[ident] = {"command": str(values.get("command") or "!poll").strip().lower(), "duration": duration,
                            "anywhere": values.get("matchMode") == "contains", "mods": values.get("whoCanManage") != "broadcaster",
                            "lie": one["overlay"] == "live-spot-the-lie"}
        return found

    def needed_facts(self):
        """What of the record a count that runs across streams is built from, so that tidying never takes it away."""
        wanted = []
        for ident, found in self.replays().items():
            values = self.field_data(self.instance(ident))
            if values.get("keepFor") != "reset":
                continue
            words = {str(v).strip().lower() for v in values.values() if str(v).strip().startswith("!") and " " not in str(v).strip()}
            counts = '-latest"' in self.library.read(self.library.base(found["overlay"]), "widget.js")
            wanted.append((ident, found.get("since", 0), words, counts, found["overlay"] == "live-spot-the-lie"))

        def needed(fact):
            first = ""
            if fact["listener"] == "message":
                first = (str((fact["event"].get("data") or {}).get("text") or "").split() or [""])[0].lower()
            vote = fact["listener"] == "message" and bool(first) and not first.startswith("!")
            return any(fact["at"] >= since and (fact.get("to") == ident or first in words or (counts and fact["listener"] in ledger.COUNTED)
                                                or (lies and (vote or fact["listener"] == "lie-state")))
                       for ident, since, words, counts, lies in wanted)
        return needed

    def variants(self):
        """The other forms an overlay is offered in. Adding one by its name makes that overlay, already set up."""
        return [dict(self.library.describe(v["overlay"]), name=name, title=v["title"], description=v["description"], of=v["overlay"],
                     column=v.get("column", False))
                for name, v in VARIANTS.items() if self.library.has(v["overlay"])]

    def card_picture(self, name):
        """The picture shown for an overlay, or one of its other forms, in the list of what can be added."""
        file = "card.png"
        if name in VARIANTS:
            name, file = VARIANTS[name]["overlay"], VARIANTS[name]["picture"]
        if not self.library.has(name):
            return None
        made = self.library.native(name)
        folder = self.library.folder / (made["base"] if made else name) / "docs"
        if made and (library.NATIVE / name / "docs" / file).is_file():
            folder = library.NATIVE / name / "docs"
        picture = folder / file
        return picture if picture.is_file() else None

    def state(self):
        counts = self.hub.open_counts()
        overlays = []
        for ident, found in self.instances().items():
            if self.library.has(found.get("overlay")):
                overlays.append({"id": ident, "name": found["name"], "overlay": found["overlay"],
                                 "base": self.library.base(found["overlay"]), "replay": bool(self.library.replayed(found["overlay"])),
                                 
                                 "url": self.url(ident), "open": counts.get(ident, 0),
                                 "followable": found["overlay"] in FOLLOWS, "follow": bool(found.get("follow")),
                                 "down": (found.get("settings") or {}).get("direction") == "down",
                                 "parts": sum(1 for cards in live.slot_lists(self.field_data(dict(found, id=ident))) if cards)
                                 if found["overlay"] in ("unified-bar", "live-bar") else 0})
        kofi_port = self.public.server_address[1] if self.public else None
        fresh = not overlays and not self.account.saved() and not self.data.settings.get("setup_done", False)
        boards = [{"id": ident, "name": c["name"], "width": c["width"], "height": c["height"], "open": counts.get(ident, 0),
                   "items": [i["overlay"] for i in c["items"]]} for ident, c in self.canvases.all().items()]
        return {"setup": {"offer": fresh}, "games": {name: self.games.config(name)["on"] for name in ("wheel", "lie")},
                "canvases": boards, "code": [{"id": i, "name": o["name"], "width": o["width"], "height": o["height"]} for i, o in self.custom.all().items()], "overlays": overlays, "library": self.offered(), "variants": self.variants(), "twitch": self.account.status(),
                "events": self.eventsub.status(), "goal": self.goals.status(),
                "songs": self.songs.summary(), "assets": self.assets.status(), "update": self.updates.status(), "live": self.history.live(),
                "report": self.unseen_report(), "shortcuts": self.shortcuts(), "startup": self.startup_status(),
                "tunnels": {name: one.status() for name, one in self.tunnels.items()},
                "window": {"close": self.close_choice(), "own": self.window.process is not None, "taskbar": self.has_taskbar()},
                "port": self.port, "mod": self.remote_status(), "emotes": self.emotes.status(), "restored": self.restored,
                "stage": {"url": self.stage_url(), "open": counts.get("stage", 0)},
                "menu": self.songs.sr.where_names() if self.songs.sr else "applications menu",
                "tips": {name: tip.status() for name, tip in self.tips.items()},
                "kofi": {"port": kofi_port, "problem": self.public_problem},
                "blerp": dict(self.extensions.blerp_settings(), last=self.extensions.last["blerp"]),
                "tangia": {"url": f"http://127.0.0.1:{self.port}/tangia/{self.extensions.tangia_key()}",
                           "path": f"/tangia/{self.extensions.tangia_key()}", "last": self.extensions.last["tangia"]}}

    def start(self):
        self.hotkeys.begin()
        self.ads.start()
        threading.Thread(target=self.watch_values, daemon=True).start()
        if self.speech.config()["on"] or (self.bit_sources() and self.bits.options()["aloud"]):
            threading.Thread(target=self.speech.warm, daemon=True).start()      # so the first message is not kept waiting
        self.songs.start()
        self.updates.start()
        self.chatbot.start()
        self.autobackup.start()
        self.points.start()
        self.tally.start()
        self.hypetrain.start()
        self.dataset.tick()
        self.feeds.start()
        self.games.begin()
        self.beat.start()
        self.watch_viewers()
        self.emotes.start()
        self.remote_open()
        self.eventsub.start()
        self.tips["streamelements"].start()
        self.tips["streamlabs"].start()
        if self.public:
            threading.Thread(target=self.public.serve_forever, daemon=True).start()

    def serve(self):
        self.web.serve_forever()

    def quit(self):
        threading.Timer(0.5, self.close).start()           # a moment, so that whoever asked hears the answer

    def update_from_chat(self, bot):
        """!supdate, as the song bot asks it here. Restarting takes every overlay down for a moment, so while the stream is
        live the new version is only downloaded, and goes in the next time the app is opened."""
        found = self.updates.look(download_now=True)
        version = found.get("latest") or found.get("version") or self.updates.status()["version"]
        if found.get("state") == "current":
            return "latest", version
        if found.get("state") != "ready":
            bot_log = self.songs.sr.LOG
            bot_log.warning("Not updating from chat: %s", found.get("message") or found.get("state"))
            return "failed", version
        if self.history.live() or not self.updates.status()["canRestart"]:
            return "later", version
        bot.after_reply = self.restart
        return "now", version

    def restart(self):
        self.exit_code = RESTART
        self.quit()

    def close(self):
        self.moves.take_over()                               # a layout stays as it was left
        self.window.close()
        self.hotkeys.close()
        self.ads.stopped.set()
        self.values_stop.set()
        self.ducking.close()
        if self.speech.natural:
            self.speech.natural.rest()
        self.eventsub.stopped.set()
        self.updates.stopped.set()
        self.songs.close()
        self.chatbot.stopped.set()
        self.autobackup.stopped.set()
        self.points.stopped.set()
        self.tally.stopped.set()
        self.hypetrain.stopped.set()
        self.feeds.stopped.set()
        self.games.close()
        self.beat.stopped.set()
        self.points.save()
        for one in self.tunnels.values():
            one.stop()
        self.emotes.stopped.set()
        self.remote_close()
        for name in ("streamelements", "streamlabs"):
            self.tips[name].stopped.set()
        self.web.shutdown()
        if self.public:
            self.public.shutdown()


def tell(words):
    """Say something to the person, who may have no console window to read it in."""
    if sys.stdout is not None:
        print(words)
    elif os.name == "nt":
        import ctypes
        ctypes.windll.user32.MessageBoxW(None, words, NAME, 0x30)


def show_running(port):
    """Ask the copy already running to bring up its window."""
    try:
        request = urllib.request.Request(f"http://127.0.0.1:{port}/api/window", b"{}", {"Content-Type": "application/json"})
        with urllib.request.urlopen(request, timeout=10) as answer:  # nosec B310  # this computer only
            return json.load(answer).get("opened") is True
    except (OSError, ValueError):
        return False


def already_running(port):
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/state", timeout=3) as answer:  # nosec B310  # this computer only
            return answer.headers.get("Server", "").startswith("StreamMachine")
    except (OSError, ValueError):
        return False


def windows_shortcuts(env=None):
    """Where Windows keeps them. The desktop is often moved into OneDrive, so both places are looked in."""
    env = os.environ if env is None else env
    desktops = [Path(env[key]) / "Desktop" for key in ("USERPROFILE", "OneDrive") if env.get(key)]
    menu = Path(env.get("APPDATA", "")) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / f"{NAME}.lnk"
    return {"desktop": any((d / f"{NAME}.lnk").exists() for d in desktops), "menu": bool(env.get("APPDATA")) and menu.exists()}


def free(port):
    """Whether this computer's port can be taken."""
    with socket.socket() as probe:
        if os.name != "nt":
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)   # one just let go of still counts as free
        try:
            probe.bind(("127.0.0.1", port))
            return True
        except OSError:
            return False


def first_port(kept, asked, usual=PORT, spare=SPARE, is_free=free, is_ours=already_running):
    """The port to use. OBS keeps the overlays' addresses, so once a port has been used it is used for good: only the
    very first start may look for another, and after that only the person can change it."""
    if asked or kept:
        return asked or kept
    return next((port for port in [usual, *spare] if is_free(port) or is_ours(port)), usual)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Stream overlays served from your own computer.")
    parser.add_argument("--no-browser", action="store_true", help="do not open the dashboard")
    parser.add_argument("--browser", action="store_true", help="open the dashboard as a tab in your usual browser")
    parser.add_argument("--background", action="store_true", help="start quietly, in the taskbar, with no window")
    parser.add_argument("--port", type=int, default=int(os.environ.get("STREAM_MACHINE_PORT", 0)),
                        help="the port for the dashboard and overlays. It is remembered")
    parser.add_argument("--kofi-port", type=int, default=int(os.environ.get("STREAM_MACHINE_KOFI_PORT", 0)))
    parser.add_argument("--data", default=os.environ.get("STREAM_MACHINE_DATA", str(HERE / "data")))
    args = parser.parse_args(argv)
    if sys.stderr is None:                      # opened without a console, so what goes wrong is written down instead
        Path(args.data).mkdir(parents=True, exist_ok=True)
        sys.stderr = open(Path(args.data) / "app.log", "a", encoding="utf-8", buffering=1)
    overlays = library.find_folder()
    if not overlays:
        tell("The overlays folder is missing. Unzip the whole download, and keep its folders together.")
        return 1
    kept = load_json(Path(args.data) / "settings.json", {}).get("ports", {})
    port = first_port(kept.get("web"), args.port)
    kofi = args.kofi_port or kept.get("kofi") or KOFI_PORT
    address = f"http://127.0.0.1:{port}/"
    if already_running(port):
        print(f"Stream Machine is already running at {address}")
        if not (args.no_browser or args.background) and (args.browser or not show_running(port)):
            webbrowser.open(address)
        return 0
    try:
        app = App(args.data, overlays, port, kofi)
    except OSError as error:
        tell(f"Stream Machine could not use port {port}: {error.strerror or error}\n"
             "Your overlays' addresses in OBS use that port, so it has not moved to another. Close the program that is "
             "using it and open Stream Machine again, or start with --port and a new number and update OBS to match.")
        time.sleep(1)
        return 1
    app.data.settings.set("ports", dict(app.data.settings.get("ports", {}), web=port, kofi=kofi, mod=app.remote_port))
    app.start()
    print(f"Stream Machine is running. The dashboard is at {address}")
    print("Close the app's window, or press Quit on it, to stop. While you are live it carries on until you press Quit.")
    if args.background:
        app.window.parked = app.to_taskbar()
    elif not args.no_browser:
        threading.Timer(0.5, webbrowser.open if args.browser else (lambda _: app.open_window()), [address]).start()
    try:
        app.serve()
    except KeyboardInterrupt:
        app.close()
    return app.exit_code


if __name__ == "__main__":
    sys.exit(main())
