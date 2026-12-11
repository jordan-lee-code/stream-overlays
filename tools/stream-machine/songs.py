"""Song requests inside Stream Machine. The bot is the Song Request Bot's own code, run here on a thread of its own and signed in
to Twitch with the same sign-in as everything else, so there is one copy of how requests work and one place to fix it.

What differs is only what surrounds it: its files are kept in the app's data folder, Twitch needs no client secret, and the
dashboard does what the bot's own window did."""
import collections
import hmac
import importlib
import json
import logging
import logging.handlers
import queue
import re
import secrets
import sys
import threading
import time
import urllib.parse
from pathlib import Path

import selfupdate
from twitch import AUTH, TwitchError

CHAT_SCOPES = {"chat:read", "chat:edit"}
SIGN_IN_AGAIN = "Sign out of Twitch and sign in again, so that the bot is allowed to write in your chat."
CARRIED = ("spotify_client_id", "commands", "limits", "reward_id")      # what comes across from the old bot's config.json
EMPTY = {"ok": False, "now": None, "queue": []}
NOW_KEPT = 3                    # seconds one look at what is playing is shared by every overlay that asks


def load_bot():
    """The song bot's code: beside the overlays in a download, and in its own folder in a copy of the project."""
    folder = selfupdate.bot_folder()
    if not folder:
        return None
    if str(folder) not in sys.path:
        sys.path.append(str(folder))
    return importlib.import_module("song_requests")


class Twitch:
    """What the bot expects of a Twitch sign-in, given by the app's own."""

    def __init__(self, sr, account):
        self.sr, self.account = sr, account

    def details(self):
        token = self.account.saved().get("access")
        if not token:
            raise TwitchError("Sign in to Twitch first.", 401)
        try:
            found = self.account.http(f"{AUTH}/validate", headers={"Authorization": f"OAuth {token}"})
            if found.get("expires_in", 0) >= 600:
                return token, found
        except TwitchError as error:
            if error.status != 401:
                raise
        token = self.account.refresh(token)
        return token, self.account.http(f"{AUTH}/validate", headers={"Authorization": f"OAuth {token}"})

    def access(self, rejected=None):
        try:
            return self.account.refresh(rejected) if rejected else self.details()[0]
        except TwitchError as error:
            raise OSError(str(error)) from None

    def api(self, url, method="GET", query=None, body=None, **_):
        path = url[len(self.sr.HELIX) + 1:] + ("?" + urllib.parse.urlencode(query) if query else "")
        try:
            return self.account.helix(path, method, body)
        except TwitchError as error:
            if not error.status:
                raise OSError(str(error)) from None
            raise self.sr.ApiError(error.status, body={"message": error.detail}) from None


class Recent(logging.Handler):
    def __init__(self):
        super().__init__()
        self.lines = collections.deque(maxlen=200)
        self.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s", "%H:%M:%S"))

    def emit(self, record):
        self.lines.append(self.format(record)[:600])


class Songs:
    def __init__(self, folder, account):
        self.account = account
        self.sr = load_bot()
        self.folder = Path(folder) / "songs"
        self.lock = threading.RLock()
        self.bot = None
        self.state, self.detail = "off", ""
        self.spotify_note = ""
        self.spotify_changed = lambda: None                  # told when Spotify is connected or disconnected
        self.update_app = None                               # what !supdate does here, which is to update this app
        self.version = ""                                    # this app's version, which is what !sversion says here
        self.held, self.looked = None, (-1e9, None, None)    # the one Spotify connection, and the last look
        self.local, self.local_after, self.web_now = None, 0.0, None   # Spotify on this computer, when to try it again, the last web look
        self.looking = threading.Lock()
        self.tasks = queue.Queue(maxsize=50)
        self.halt, self.wake, self.closing = threading.Event(), threading.Event(), threading.Event()
        self.recent = Recent()
        if self.sr:
            self.folder.mkdir(parents=True, exist_ok=True)
            self.sr.ROOT, self.sr.BLACKLIST = self.folder, self.folder / "blacklist.json"
            log = self.sr.LOG
            for old in list(log.handlers):
                log.removeHandler(old)
                old.close()
            log.setLevel(logging.INFO)
            log.propagate = False
            written = logging.handlers.RotatingFileHandler(self.folder / "bot.log", maxBytes=500_000, backupCount=2,
                                                           encoding="utf-8", delay=True)
            written.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
            log.addHandler(written)
            log.addHandler(self.recent)

    def need(self):
        if not self.sr:
            raise ValueError("The song bot's files are missing. Unzip the whole download, and keep its folders together.")
        return self.sr

    # ---- settings ------------------------------------------------------------------------------------------------

    def config(self):
        try:
            found = self.need().read_json(self.folder / "config.json", {})
        except (OSError, ValueError):
            return {}
        return found if isinstance(found, dict) else {}

    def keep(self, config):
        self.need().save_json(self.folder / "config.json", config, private=True)

    def signed_in_to_spotify(self):
        return (self.folder / "spotify-login.json").is_file()

    def on(self):
        return bool(self.sr) and self.config().get("enabled") is True

    def save(self, sent):
        sr = self.need()
        with self.lock:
            config = self.config()
            before = {key: config.get(key) for key in ("enabled", "spotify_client_id", "reward_id")}
            if "on" in sent:
                config["enabled"] = sent["on"] is True
            if "clientId" in sent:
                ident = str(sent["clientId"]).strip()
                if ident and not re.match(r"^[A-Za-z0-9]{10,64}$", ident):
                    raise ValueError("That does not look like a Spotify Client ID.")
                if ident != config.get("spotify_client_id", ""):
                    self.forget_spotify()                  # a sign-in belongs to the application that made it
                config["spotify_client_id"] = ident
            if "rewardId" in sent:
                config["reward_id"] = str(sent["rewardId"]).strip()[:64]
            if "commands" in sent:
                if not isinstance(sent["commands"], dict):
                    raise ValueError("Those are not command settings.")
                try:
                    sr.command_settings({"commands": sent["commands"]})
                except (AttributeError, TypeError):
                    raise ValueError("Those are not command settings.") from None
                config["commands"] = sent["commands"]
            if "limits" in sent:
                if not isinstance(sent["limits"], dict):
                    raise ValueError("Those are not limits.")
                sr.limit_settings({"limits": sent["limits"]})
                config["limits"] = sent["limits"]
            self.keep(config)
        if before != {key: config.get(key) for key in before}:
            self.restart()                                 # commands and limits are picked up by a running bot

    def bring(self, files):
        """Settings, the Spotify sign-in and blocked songs from the Song Request Bot's folder. Its Twitch details are left
        behind, since this app signs in to Twitch its own way."""
        sr = self.need()
        if not isinstance(files, dict):
            raise ValueError("Choose the files from the old bot's folder.")
        read = {}
        for name in ("config.json", "spotify-login.json", "blacklist.json"):
            if name in files:
                try:
                    read[name] = json.loads(str(files[name]).lstrip("﻿"))
                except ValueError:
                    raise ValueError(f"{name} could not be read.") from None
        if not read:
            raise ValueError("Choose config.json, spotify-login.json or blacklist.json from the old bot's folder.")
        taken = []
        with self.lock:
            config = self.config()
            if "config.json" in read:
                old = read["config.json"]
                if not isinstance(old, dict):
                    raise ValueError("config.json is not the bot's settings.")
                carried = {key: old[key] for key in CARRIED if old.get(key)}
                try:
                    sr.command_settings(carried)
                    sr.limit_settings(carried)
                except (AttributeError, TypeError):
                    raise ValueError("config.json is not the bot's settings.") from None
                config.update(carried)
                taken.append("settings")
            if "spotify-login.json" in read:
                login = read["spotify-login.json"]
                if not isinstance(login, dict) or not isinstance(login.get("refresh_token"), str):
                    raise ValueError("spotify-login.json holds no sign-in.")
                sr.save_json(self.folder / "spotify-login.json", login, private=True)
                taken.append("the Spotify sign-in")
            if "blacklist.json" in read:
                rows = read["blacklist.json"]
                if not isinstance(rows, list):
                    raise ValueError("blacklist.json is not a list of blocked songs.")
                kept = sr.read_blacklist()
                known = {row.get("uri") for row in kept}
                kept += [{"uri": str(r.get("uri", "")), "label": str(r.get("label", ""))[:200]} for r in rows
                         if isinstance(r, dict) and r.get("uri") not in known]
                sr.save_json(sr.BLACKLIST, kept)
                taken.append("blocked songs")
            self.keep(config)
        self.renewed()
        self.restart()
        return taken

    # ---- Spotify -------------------------------------------------------------------------------------------------

    def spotify(self):
        """The app's one connection to Spotify, shared by the song bot and the overlays. Spotify may swap the sign-in's
        key for a new one when it is used, so only one thing may ever hold it."""
        sr = self.need()
        config = self.config()
        with self.lock:
            if self.held is None or self.held.client_id != config.get("spotify_client_id"):
                if not config.get("spotify_client_id") or not self.signed_in_to_spotify():
                    raise ValueError("Connect Spotify first, on the Song requests page.")
                self.held = sr.OAuth("spotify", config)
            return self.held

    def renewed(self):
        """The sign-in has changed, so what was held is let go and those using it are told."""
        with self.lock:
            self.held, self.looked = None, (-1e9, None, None)
        self.spotify_changed()

    def local_song(self, clock=time.monotonic):
        """The song the Spotify app on this computer says it is playing, or None when that cannot be had: not Windows, switched off in
        the bot's limits, Spotify not open, or Windows not answering, which is not asked again for half a minute."""
        sr = self.sr
        if not sr or not getattr(sr, "local_player", None) or not sr.local_player.available() or clock() < self.local_after:
            return None
        try:
            if not sr.limit_settings(self.config())["local_control"]:
                return None
        except (ValueError, AttributeError, TypeError, KeyError):
            return None
        bot = self.bot
        if bot is not None and hasattr(bot, "local_ready"):
            if not bot.local_ready():                 # the bot has stopped using it, so there is one helper, and it is not in use
                return None
            helper = bot.local                        # the bot's own, so Windows has one PowerShell helper and not two
        else:
            if self.local is None:
                self.local = sr.local_player.LocalSpotify()
            helper = self.local
        try:
            return helper.song()
        except sr.local_player.LocalError as error:
            self.local_after = clock() + 30
            sr.LOG.info("Spotify on this computer couldn't be read for the overlays, so the web service is used: %s", error)
            return None

    def reads_music(self):
        """Whether there is any way to know the song playing: a Spotify sign-in, or the Spotify app on this computer."""
        return self.signed_in_to_spotify() or self.local_song() is not None

    def now_playing(self, clock=time.monotonic):
        """What is playing, in the shape Spotify gives it. Spotify on this computer says whether it plays and how far in, which costs
        Spotify's web service nothing, and the web service is asked only when the song is new, for its cover and album. Several
        overlays asking at once cost one question."""
        with self.looking:
            at, found, trouble = self.looked
            if clock() - at < NOW_KEPT:
                if trouble:
                    raise ValueError(trouble)
                return found
            song = self.local_song(clock)
            if song:
                found = self.from_this_computer(song)
                self.looked = (clock(), found, None)
                return found
            try:
                found = self.spotify().api("https://api.spotify.com/v1/me/player/currently-playing") or {}
            except (SystemExit, Exception) as error:
                trouble = f"Spotify did not say what is playing. {error}"[:300]
                self.looked = (clock(), None, trouble)
                raise ValueError(trouble) from None
            self.looked = (clock(), found, None)
            return found

    def from_this_computer(self, song):
        """The song Windows reports, in Spotify's shape, with the cover and album of the same song as last asked of Spotify's web
        service, which is asked again only when the song is a different one."""
        item = (self.web_now or {}).get("item")
        if not item or not self.sr.local_player.same_song(song, item):
            item = None
            if self.signed_in_to_spotify():
                try:
                    web = self.spotify().api("https://api.spotify.com/v1/me/player/currently-playing") or {}
                except (SystemExit, Exception):
                    web = {}
                if self.sr.local_player.same_song(song, web.get("item")):
                    item = web["item"]
            self.web_now = {"item": item} if item else None
        if not item:
            item = {"name": song["title"], "artists": [{"name": song["artist"]}], "album": {"name": "", "images": []}}
        return {"is_playing": song["playing"], "progress_ms": song["position_ms"],
                "item": dict(item, duration_ms=song["duration_ms"] or item.get("duration_ms") or 0)}

    def connect_spotify(self, background=True):
        sr = self.need()
        config = self.config()
        if not config.get("spotify_client_id"):
            raise ValueError("Enter your Spotify Client ID first.")
        self.spotify_note = "Waiting for you to approve it on Spotify's page, which has opened in your browser."

        def work():
            try:
                sr.OAuth("spotify", config).login()
                self.spotify_note = ""
                self.renewed()
                self.restart()
            except (SystemExit, Exception) as error:
                self.spotify_note = f"Spotify was not connected. {error}"
        if background:
            threading.Thread(target=work, daemon=True).start()
        else:
            work()

    def forget_spotify(self):
        try:
            (self.folder / "spotify-login.json").unlink()
        except OSError:
            pass
        self.spotify_note = ""
        self.renewed()
        self.restart()

    # ---- running the bot -----------------------------------------------------------------------------------------

    def waiting_for(self):
        """Why the bot cannot run yet, as (state, words). Both empty when it can."""
        if not self.sr:
            return "off", "The song bot's files are missing."
        config = self.config()
        if config.get("enabled") is not True:
            return "off", ""
        if not config.get("spotify_client_id") or not self.signed_in_to_spotify():
            return "waiting", "Connect Spotify first."
        if not self.account.saved():
            return "waiting", "Sign in to Twitch first, under Connections."
        return "", ""

    def make_bot(self):
        sr = self.sr
        self.control_token()                                  # the keys' secret exists before the bot that answers them
        config = self.config()
        twitch = Twitch(sr, self.account)
        _, found = twitch.details()
        if not CHAT_SCOPES <= set(found.get("scopes") or []):
            raise ValueError(SIGN_IN_AGAIN)
        spotify = self.spotify()
        spotify.access()
        bot = sr.Bot(config, spotify, twitch, {"user_id": found["user_id"], "login": found["login"]})
        if self.version:
            bot.running_version = lambda: ("Stream Machine", self.version)
        if self.update_app:
            # Here there is no separate bot to update: it is part of this app, so the app is what is updated.
            bot.update_app = lambda: self.update_app(bot)
        return bot

    def heard(self, state, detail=""):
        self.state, self.detail = state, detail

    def signature(self):
        return (self.waiting_for(), self.account.saved().get("user_id"), self.account.saved().get("client_id"))

    def run_once(self):
        state, why = self.waiting_for()
        if state:
            self.state, self.detail = state, why
            return 3
        halt, began = threading.Event(), self.signature()
        self.halt = halt
        self.state, self.detail = "starting", ""

        def watch():
            # Signing out, or turning requests off, has to stop a bot that is quietly listening.
            while not halt.wait(2):
                if self.signature() != began:
                    halt.set()
        try:
            self.bot = self.make_bot()
            self.tasks = queue.Queue(maxsize=50)
            threading.Thread(target=watch, daemon=True).start()
            self.sr.serve_chat(self.bot, stopped=halt, tasks=self.tasks, status=self.heard, feed=False)
            return 0
        except (SystemExit, Exception) as error:
            if halt.is_set():
                return 0
            self.state, self.detail = "problem", str(error)[:300]
            self.sr.LOG.warning("The song bot stopped: %s", error)
            return 30
        finally:
            halt.set()
            self.bot = None

    def run(self):
        while not self.closing.is_set():
            self.wake.clear()
            wait = self.run_once()
            if wait:
                self.wake.wait(wait)

    def start(self):
        if self.sr:
            threading.Thread(target=self.run, daemon=True).start()

    def restart(self):
        self.halt.set()
        self.wake.set()

    def close(self):
        self.closing.set()
        self.restart()

    # ---- the queue and blocked songs -----------------------------------------------------------------------------

    def feed(self):
        bot = self.bot
        if not bot:
            return EMPTY
        bot.feed_asked = time.monotonic()            # Spotify is only asked about the queue while somebody is reading it
        return bot.feed

    def ready(self):
        """Whether a song can be skipped right now."""
        return bool(self.bot) and self.state == "connected"

    def faded(self, action, wait=6):
        """Pause or play through the bot, so that the music fades as it does for chat and the buttons, and only the bot's own
        thread is ever moving the volume. It is waited for, so that whoever asked can carry on knowing it has happened. False
        when the bot is not there to do it, and the caller presses for itself."""
        bot = self.bot
        if not bot or self.state != "connected":
            return False
        started, done, given_up, trouble = threading.Event(), threading.Event(), threading.Event(), []

        def work():
            if given_up.is_set():
                return
            started.set()
            try:
                bot.press(action, "PUT")
            except Exception as error:
                trouble.append(error)
            finally:
                done.set()
        try:
            self.tasks.put_nowait(work)
        except queue.Full:
            return False
        bot.poke()
        if not done.wait(wait):
            given_up.set()
            return started.is_set()                # one already under way is left to finish, and not pressed a second time
        if trouble:
            raise trouble[0]
        return True

    def queue_action(self, action, uri="", label=""):
        bot = self.bot
        if not bot or self.state != "connected":
            raise ValueError("The bot is not running.")
        if action in ("open", "close"):
            self.tasks.put_nowait(lambda: bot.set_requests(action == "open"))
        elif action in ("play", "pause"):
            self.tasks.put_nowait(lambda: bot.press(action, "PUT"))
        elif action == "skip":
            self.tasks.put_nowait(bot.skip_song)
        elif action == "remove" and self.sr.TRACK_URI.fullmatch(str(uri)):
            self.tasks.put_nowait(lambda: bot.remove_song(str(uri), str(label)[:200]))
        else:
            raise ValueError("That is not something the queue can do.")

    def block(self, links):
        sr = self.need()
        links = [part for part in str(links).split() if part][:20]
        if not links:
            raise ValueError("Paste a Spotify track link.")
        if not self.signed_in_to_spotify():
            raise ValueError("Connect Spotify first.")
        said = []
        with self.lock:
            try:
                sr.block_links(self.spotify(), links, say=said.append)
            except SystemExit as error:
                raise ValueError(str(error)) from None
        return said

    def unblock(self, uri):
        sr = self.need()
        with self.lock:
            rows = sr.read_blacklist()
            sr.save_json(sr.BLACKLIST, [row for row in rows if row.get("uri") != uri])

    def create_reward(self, title, cost):
        sr = self.need()
        title = str(title).strip()[:45] or "Spotify Song Request"
        if not isinstance(cost, int) or not 1 <= cost <= 10_000_000:
            raise ValueError("Give the reward a cost in channel points.")
        with self.lock:
            config = self.config()
            if config.get("reward_id"):
                raise ValueError("A reward is already set. Clear its ID first if you mean to replace it.")
            user = self.account.saved().get("user_id")
            if not user:
                raise ValueError("Sign in to Twitch first.")
            try:
                made = Twitch(sr, self.account).api(sr.HELIX + "/channel_points/custom_rewards", method="POST",
                                                    query={"broadcaster_id": user}, body={
                                                        "title": title, "cost": cost, "is_user_input_required": True,
                                                        "prompt": "Enter a Spotify track link or Artist - Title."})
                config["reward_id"] = made["data"][0]["id"]
            except (sr.ApiError, OSError, KeyError, IndexError) as error:
                raise ValueError(f"Twitch would not make the reward. {error}") from None
            self.keep(config)
        self.restart()

    # ---- what the dashboard shows --------------------------------------------------------------------------------

    def used(self):
        """Whether song requests have ever been turned on here, whether or not they are on at the moment."""
        return bool(self.sr) and "enabled" in self.config()

    def controls(self):
        bot, feed = self.bot, self.feed()
        waiting = self.waiting_for()[1] if self.on() else ""
        return {"available": bool(self.sr), "on": self.on(), "state": self.state, "detail": self.detail or waiting,
                "requests": bool(bot.state.get("enabled")) if bot else None,
                "playing": bool((feed.get("now") or {}).get("playing"))}

    def words(self):
        """The song bot's commands as they are named now, with who may use each."""
        try:
            found = self.need().command_settings(self.config())
        except (OSError, ValueError):
            return []
        return [{"type": row["name"], "anyone": row.get("access") == "everyone", "for": row.get("access", "")} for row in found.values() if row.get("enabled", True)]

    def summary(self):
        return {"available": bool(self.sr), "on": self.on(), "state": self.state, "detail": self.detail,
                "spotify": bool(self.sr) and bool(self.signed_in_to_spotify()), "waiting": self.waiting()}

    # ---- Stream Deck ---------------------------------------------------------------------------------------------

    def waiting(self):
        """Seconds Spotify has the bot waiting, which every button and the page say, and which asking costs Spotify nothing."""
        bot = self.bot
        try:
            return int(bot.deck_status()["waiting"]) if bot and self.state == "connected" else 0
        except (AttributeError, KeyError, TypeError, ValueError):
            return 0

    def control_token(self):
        """The secret in the keys' address, so that a web page cannot press them. Made once, and kept with the bot's other private
        settings."""
        sr = self.need()
        with self.lock:
            config = self.config()
            token = config.get("control_token")
            if not (isinstance(token, str) and sr.CONTROL_TOKEN.fullmatch(token)):
                token = config["control_token"] = secrets.token_urlsafe(24)
                self.keep(config)
            if self.bot:
                self.bot.config = {**self.bot.config, "control_token": token}
            return token

    def press(self, token, action):
        """A Stream Deck key pressed, or asking how it should look. Returns the HTTP status, what to say back and any extra headers,
        or None when the address is not one of ours. It is answered as the bot's own would be, so a plugin made by either cannot tell."""
        sr = self.sr
        if not sr or not hmac.compare_digest(str(token).encode(), self.control_token().encode()) or action not in sr.CONTROLS + ("status",):
            return None
        bot, running = self.bot, bool(self.bot) and self.state == "connected"
        seen = dict(bot.deck_status()) if running else {"waiting": 0, "volume": None}
        if action == "status":
            return 200, dict({"ok": True, "message": ""}, **seen), {}
        if not running:
            return 503, dict({"ok": False, "message": "The song bot is not running."}, **seen), {}
        status, text = bot.request_control(action)
        late = {"Retry-After": str(max(1, int(bot.blocked_until - time.time())))} if status == 429 and bot.blocked_until > time.time() else {}
        return status, dict({"ok": status == 200, "message": text}, **bot.deck_status()), late

    def everything(self):
        sr = self.need()
        config = self.config()
        try:
            commands = sr.command_settings(config)
            limits = sr.limit_settings(config)
        except (ValueError, AttributeError, TypeError):
            commands, limits = sr.command_settings({}), sr.limit_settings({})
        return dict(self.summary(), clientId=config.get("spotify_client_id", ""), redirect=sr.REDIRECT,
                    spotify={"connected": self.signed_in_to_spotify(), "note": self.spotify_note},
                    rewardId=config.get("reward_id", ""), commands=commands, access=list(sr.ACCESS),
                    placeholders={c: {k: sr.reply_fields(v) for k, v in replies.items()} for c, replies in sr.REPLIES.items()},
                    defaults=sr.command_settings({}),
                    limits=[{"key": k, "label": label, "value": limits[k], "min": low, "max": high}
                            for k, (label, _, low, high) in sr.LIMITS.items()],
                    blocked=sr.read_blacklist(), log=list(self.recent.lines)[-60:])
