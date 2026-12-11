import argparse
import base64
import hashlib
import collections
import hmac
import json
import os
import logging
import logging.handlers
import platform
import queue
import re
import secrets
import shutil
import socket
import ssl
import string
import subprocess
import sys
import threading
import time
import unicodedata
import webbrowser
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener, urlopen

import local_player
import updater

ROOT = Path(__file__).resolve().parent
BLACKLIST = ROOT / "blacklist.json"
REDIRECT = "http://127.0.0.1:8783/callback"
TWITCH_REDIRECT = "http://localhost:8783/callback"
SPOTIFY = "https://api.spotify.com/v1"
HELIX = "https://api.twitch.tv/helix"
LOG = logging.getLogger("song-requests")
FEED_EVERY = 20          # seconds between rebuilds of the queue the app shows, each of which asks Spotify for the queue
QUEUE_TTL = 10           # seconds a read of Spotify's queue or player is reused by chat commands and the queue view
BUDGET_WINDOW = 30       # seconds the busy check for the queue view looks back over
FEED_IDLE = 60           # seconds without the app asking after which the bot stops asking Spotify for it
LONGEST_WAIT = 86400     # the longest Spotify can make the bot wait, however long it asks for
CONTROLS = ("previous", "next", "play", "pause", "playpause", "volume-up", "volume-down", "volume")   # what a Stream Deck button can ask for
VOLUME_SHOWN = 1800      # seconds the last volume the bot knew is still shown on the Stream Deck keys
CONTROL_TOKEN = re.compile(r"[A-Za-z0-9_-]{24,64}")   # the secret in a button's address, so a web page cannot press it
VOLUME_SETTLE = 1.0      # seconds after the last tap on a volume button before the bot sends the volume it has reached, so many taps cost one request
FADE_MIN = 20            # the smallest volume change, in points, that is faded in steps instead of made at once
FADE_GAP = 0.3           # seconds between the steps of a fade
PLAYBACK_GAP = 0.18      # seconds between the steps of a fade round a pause, play or skip, which somebody is waiting on
FADE_LAND = 0.7          # seconds after the last step down before pressing, because a volume sent to Spotify takes a moment to be heard
UPDATE_EXIT = 75         # the bot stopped so that an update can be put in place; the app reads this and opens again
OWED_RETRY = 30          # seconds before trying again to give back a volume that could not be restored after a fade
VOLUME_MEMORY = 15       # seconds the bot trusts the volume it set itself, so pressing volume up again does not ask Spotify first
PERMISSIONS = {
    "!sr": "follower", "!pick": "everyone", "!song": "everyone", "!next": "follower",
    "!snext": "mod", "!sremove": "supporter", "!sdrop": "mod", "!pos": "follower",
    "!queue": "follower", "!svol": "everyone", "!splay": "mod",
    "!spause": "mod", "!togglesr": "mod", "!playlist": "everyone",
    "!sblock": "mod", "!sunblock": "mod", "!supdate": "mod", "!sversion": "mod", "!scommands": "everyone",
}
REPLIES = {
    "!sr": {"added": "/me {song} requested by @{user} has been added to the queue.",
            "disabled": "Song requests are currently disabled.",
            "blocked": "@{user} I'm sorry, that song has been blocked by the streamer and cannot be played. Please choose another.",
            "limit": "@{user} you already have {count} requests waiting. Please wait for one to play first.",
            "too_new": "@{user} please follow for {minutes} minutes before requesting songs.",
            "choose": "@{user} did you mean {options}? Type {pick} and a number from 1 to {count} within a minute.",
            "eta": "It should play in {eta}.",
            "choose_youtube": "@{user} that YouTube link is {title}. Did you mean {options}? "
                              "Type {pick} and a number from 1 to {count} within a minute.",
            "confirm": "@{user} did you mean {options}? Type {pick} 1 within a minute to add it.",
            "choose_link": "@{user} that {service} link is {title}. Did you mean {options}? "
                           "Type {pick} and a number from 1 to {count} within a minute.",
            "confirm_link": "@{user} that {service} link is {title}. Did you mean {options}? "
                            "Type {pick} 1 within a minute to add it.",
            "unsupported": "@{user} I can't read {what}. I can read Spotify, YouTube, YouTube Music, Apple Music, "
                           "Deezer and SoundCloud links, or you can type Artist - Title. You don't need to log in "
                           "to Spotify to get a link: search the song on open.spotify.com and copy the "
                           "song's share link from your browser.",
            "confirm_youtube": "@{user} that YouTube link is {title}. Did you mean {options}? "
                               "Type {pick} 1 within a minute to add it."},
    "!pick": {"empty": "@{user} you don't have a song search waiting. Request a song first.",
              "invalid": "@{user} pick a number from 1 to {count}."},
    "!song": {"playing": "/me we're currently listening to {song}{requester}",
              "empty": "Spotify hasn't reported a current song."},
    "!next": {"next": "@{user} {song}", "empty": "@{user} the queue is empty."},
    "!snext": {"skipped": "/me @{user} skipped the current song."},
    "!sremove": {"removed": "/me @{user} your previous request ({song}) will be skipped.",
                 "empty": "@{user} you don't have a pending request to remove."},
    "!sdrop": {"removed": "/me @{user} removed {song}, so it will be skipped.",
               "no_request": "@{user} {target} has no pending request to remove.",
               "no_position": "@{user} there's no song at number {number} in the queue.",
               "no_match": "@{user} nothing waiting matches {target}.",
               "several": "@{user} that matches {matches}. Use the number or more of the name."},
    "!pos": {"positions": "/me @{user} {positions}",
             "empty": "/me @{user} you have no requests visible in Spotify's upcoming queue."},
    "!queue": {"queue": "/me {queue}", "empty": "/me The queue is empty."},
    "!svol": {"current": "/me Spotify volume at {volume}%",
              "set": "/me Spotify volume set to {volume}%",
              "denied": "@{user} only moderators and the broadcaster can change the volume.",
              "unavailable": "Spotify hasn't reported a volume for the current device."},
    "!splay": {"resumed": "/me Playback resumed."},
    "!spause": {"paused": "/me Playback stopped."},
    "!togglesr": {"changed": "/me Song requests are now {state}."},
    "!playlist": {"playing": "/me @{user} {name} {url}", "link_only": "/me @{user} {url}",
                  "empty": "@{user} Spotify isn't playing from a playlist."},
    "!sblock": {"blocked": "/me {song} can no longer be requested.",
                "already": "@{user} {song} is already blocked.",
                "empty": "@{user} use it with a track link or Artist - Title, or while a song is playing."},
    "!sunblock": {"removed": "/me {song} can be requested again.",
                  "missing": "@{user} I couldn't find that song in the blocked list."},
    "!supdate": {"now": "/me Updating to {version}. The bot will be back in about ten seconds.",
                 "latest": "/me The bot is up to date, on {version}.",
                 "later": "/me {version} is downloaded and goes in the next time the app is opened.",
                 "failed": "/me The bot couldn't update just now. The log says why."},
    "!sversion": {"version": "/me {app} {version}."},
    "!scommands": {"list": "@{user} you can use {commands}. Type help after any of them to see what it does."},
}
HELP = {
    "!sr": "{name} followed by a music link or Artist - Title adds a song to the queue.",
    "!pick": "{name} followed by a number chooses one of the songs the bot offered you.",
    "!song": "{name} shows the song playing now.",
    "!next": "{name} shows the next song.",
    "!snext": "{name} skips the song playing now.",
    "!sremove": "{name} removes your most recent request that is still waiting.",
    "!sdrop": "{name} followed by @name, a queue number, a song link or part of its name removes that song.",
    "!pos": "{name} shows where your requests are in the queue.",
    "!queue": "{name} shows the next few songs.",
    "!svol": "{name} shows the volume, and a moderator can follow it with 0 to 100 to set it.",
    "!splay": "{name} resumes the music.",
    "!spause": "{name} pauses the music.",
    "!togglesr": "{name} turns song requests on or off.",
    "!playlist": "{name} shows the playlist that is playing.",
    "!sblock": "{name} blocks the song playing now, or the link or Artist - Title after it.",
    "!sunblock": "{name} followed by a link or part of the name lets a blocked song be requested again.",
    "!supdate": "{name} downloads the newest version of the bot and restarts with it.",
    "!sversion": "{name} says which version of the bot is running.",
    "!scommands": "{name} lists the commands you can use.",
}
for _command, _text in HELP.items():
    REPLIES[_command]["help"] = "@{user} " + _text
LIMITS = {
    "max_pending_requests": ("Most requests waiting per viewer (0 = no limit)", 3, 0, 50),
    "max_pending_vip": ("Most requests waiting per VIP (0 = no limit)", 5, 0, 50),
    "min_follow_minutes": ("Minutes someone must have followed to request (0 = off)", 0, 0, 525600),
    "max_spotify_wait_minutes": ("Wait after a Spotify rate limit that gives no time (minutes)", 5, 1, 60),
    "search_choices": ("Options offered for a typed search (0 = queue the best match)", 3, 0, 5),
    "auto_queue": ("Queue without asking when the match is certain (1 = yes, 0 = always ask)", 1, 0, 1),
    "volume_fade_steps": ("Steps in a volume fade for a change of 20 or more (1 = no fade)", 4, 1, 10),
    "volume_fade_curve": ("Shape of a volume fade (1 = smooth curve, 0 = straight line)", 1, 0, 1),
    "fade_playback": ("Fade the music around pause, play and skips (1 = yes, 0 = no)", 1, 0, 1),
    "fade_playback_steps": ("Steps in the fade around pause, play and skips (more is smoother)", 7, 2, 12),
    "volume_step": ("Volume change for each Stream Deck volume button press (percent)", 10, 1, 50),
    "local_control": ("Use Spotify on this computer for play, pause, skip and the song playing (1 = yes, 0 = no, Windows only)", 1, 0, 1),
    "background_budget": ("Spotify requests in 30 seconds above which the queue view waits (0 = never)", 12, 0, 300),
}
ACCESS = ("everyone", "follower", "supporter", "mod", "broadcaster")


def reply_fields(template):
    return [field for _, field, _, _ in string.Formatter().parse(template) if field is not None]


def command_settings(config):
    settings = {}
    names = set()
    for command, access in PERMISSIONS.items():
        saved = config.get("commands", {}).get(command, {})
        name = saved.get("name", command).strip().lower()
        if not re.fullmatch(r"![a-z0-9_]{1,30}", name):
            raise ValueError(f"{command}: enter ! followed by letters, numbers or underscores.")
        if name in names:
            raise ValueError(f"{name} is used twice. Give each command a unique name.")
        names.add(name)
        level = saved.get("access", access)
        if level not in ACCESS:
            raise ValueError(f"{name}: choose a valid permission.")
        replies = {}
        for key, default in REPLIES[command].items():
            template = saved.get("replies", {}).get(key, default)
            valid = set(reply_fields(default))
            try:
                for _, field, spec, conversion in string.Formatter().parse(template):
                    if field is not None and (field not in valid or spec or conversion):
                        raise ValueError("Invalid placeholder")
            except ValueError:
                allowed = ", ".join("{" + field + "}" for field in sorted(valid)) or "none"
                raise ValueError(f"{name}, {key}: allowed placeholders are {allowed}.") from None
            replies[key] = template
        settings[command] = {"name": name, "access": level,
                             "enabled": saved.get("enabled", True), "replies": replies}
    return settings


def limit_settings(config):
    saved = config.get("limits", {})
    settings = {}
    for key, (label, default, low, high) in LIMITS.items():
        value = saved.get(key, default)
        if isinstance(value, bool) or not isinstance(value, int) or not low <= value <= high:
            raise ValueError(f"{label}: enter a whole number from {low} to {high}.")
        settings[key] = value
    return settings


class ApiError(Exception):
    def __init__(self, status, headers=None, body=None):
        self.status = status
        self.headers = headers or {}
        self.body = body or {}
        detail = self.body.get("error") if isinstance(self.body, dict) else None
        if isinstance(detail, dict):
            detail = detail.get("message")
        detail = detail or (self.body.get("message") if isinstance(self.body, dict) else None)
        super().__init__(f"HTTP {status}" + (f" ({str(detail)[:200]})" if detail else ""))


def retry_after(headers):
    """The seconds Spotify asked the bot to wait, or None when it did not say."""
    try:
        return max(1, int(float(headers.get("Retry-After"))))
    except (AttributeError, TypeError, ValueError, OverflowError):
        return None


class ChatError(Exception):
    pass


class SpotifyDown(ChatError):
    """Spotify answered with a server error or didn't answer at all. Usually over within seconds."""


def read_json(path, default):
    return json.loads(path.read_text(encoding="utf-8-sig")) if path.exists() else default


def save_json(path, data, private=False):
    """Write a file in one step, so a crash never leaves half of it. A private file holds a secret, so it
    is created readable by its owner alone, which matters on Linux and macOS where the default lets
    other accounts on the computer read it."""
    temporary = path.with_suffix(".tmp")
    text = json.dumps(data, indent=2)
    if private:
        descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(text)
    else:
        temporary.write_text(text, encoding="utf-8")
    temporary.replace(path)


PRIVATE_FILES = ("config.json", "spotify-login.json", "twitch-login.json")


def protect_files():
    """Tighten files from an older version that were saved readable by other accounts."""
    for name in PRIVATE_FILES:
        path = ROOT / name
        try:
            if path.is_file() and path.stat().st_mode & 0o077 and os.name == "posix":
                path.chmod(0o600)
                LOG.info("Made %s readable only by you.", name)
        except OSError:
            pass


def auto_start_ready(config, root=None):
    """True when the bot should start by itself as the app opens: the person has not turned it off (it is on unless they do), and
    setup is complete, with the channel, both app details and both sign-ins in place. A new install that has not been set up
    yet is left alone, so opening it never tries to connect with nothing to connect with."""
    setting = config.get("auto_start_bot", True)
    if not isinstance(setting, bool):
        setting = True
    root = Path(root or ROOT)
    needed = ("channel", "spotify_client_id", "twitch_client_id", "twitch_client_secret")
    return (setting and all(isinstance(config.get(key), str) and config[key].strip() for key in needed)
            and (root / "spotify-login.json").is_file() and (root / "twitch-login.json").is_file())


def request(url, method="GET", headers=None, form=None, body=None, query=None):
    headers = dict(headers or {})
    if query:
        url += "?" + urlencode(query)
    data = None
    if form is not None:
        data = urlencode(form).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    try:
        with urlopen(Request(url, data=data, headers=headers, method=method), timeout=8) as result:  # nosec B310  # only fixed https addresses are passed in
            raw = result.read()
            if not raw.strip():
                return {}
            try:
                return json.loads(raw)
            except ValueError:
                # Some Spotify calls, such as adding to the queue, answer with a body that isn't JSON.
                LOG.info("Ignored a non-JSON reply from %s: %r", urlsplit(url).path, raw[:80])
                return {}
    except HTTPError as error:
        try:
            payload = json.loads(error.read())
        except ValueError:
            payload = {}
        raise ApiError(error.code, error.headers, payload) from None


def auth_code(url, params, redirect=REDIRECT):
    state = secrets.token_urlsafe(32)
    result = {}

    class Callback(BaseHTTPRequestHandler):
        def do_GET(self):
            parsed = urlsplit(self.path)
            values = parse_qs(parsed.query)
            if parsed.path != "/callback" or values.get("state") != [state]:
                self.send_error(400)
                return
            result["code"] = values.get("code", [None])[0]
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"Return to the Song Request Bot window to finish setup.")

        def log_message(self, *args):
            pass

    with HTTPServer(("127.0.0.1", 8783), Callback) as server:
        server.timeout = 1
        webbrowser.open(url + "?" + urlencode({
            **params, "response_type": "code", "state": state, "redirect_uri": redirect,
        }))
        deadline = time.monotonic() + 180
        while "code" not in result and time.monotonic() < deadline:
            server.handle_request()
    if not result.get("code"):
        raise SystemExit("Authorization cancelled or timed out.")
    return result["code"]


class OAuth:
    def __init__(self, service, config):
        self.spotify = service == "spotify"
        self.path = ROOT / (service + "-login.json")
        self.token = read_json(self.path, {})
        self.client_id = config[service + "_client_id"]
        self.secret = config.get(service + "_client_secret", "")
        host = "https://accounts.spotify.com/api" if self.spotify else "https://id.twitch.tv/oauth2"
        self.token_url = host + "/token"
        self.lock = threading.Lock()

    def exchange(self, **data):
        params = {"client_id": self.client_id, **data}
        if not self.spotify:
            params["client_secret"] = self.secret
        token = request(self.token_url, "POST", form=params)
        self.token = {**self.token, **token, "expires_at": time.time() + token["expires_in"]}
        save_json(self.path, self.token, private=True)
        return token["access_token"]

    def login(self):
        if self.spotify:
            verifier = secrets.token_urlsafe(64)
            digest = hashlib.sha256(verifier.encode()).digest()
            challenge = base64.urlsafe_b64encode(digest).decode().rstrip("=")
            code = auth_code("https://accounts.spotify.com/authorize", {
                "client_id": self.client_id,
                "scope": "user-read-playback-state user-modify-playback-state user-read-private",
                "code_challenge_method": "S256", "code_challenge": challenge,
            })
            self.exchange(grant_type="authorization_code", code=code, redirect_uri=REDIRECT,
                          code_verifier=verifier)
        else:
            code = auth_code("https://id.twitch.tv/oauth2/authorize", {
                "client_id": self.client_id,
                "scope": "chat:read chat:edit moderator:read:followers channel:manage:redemptions",
            }, redirect=TWITCH_REDIRECT)
            self.exchange(grant_type="authorization_code", code=code, redirect_uri=TWITCH_REDIRECT)

    def access(self, rejected=None):
        with self.lock:
            if "refresh_token" not in self.token:
                raise SystemExit(f"Run setup to sign in to {self.path.stem.split('-')[0]}.")
            token = self.token.get("access_token")
            if self.token.get("expires_at", 0) < time.time() + 60 or token == rejected:
                return self.exchange(grant_type="refresh_token",
                                     refresh_token=self.token["refresh_token"])
            return token

    def api(self, url, **kwargs):
        token = self.access()
        headers = {"Authorization": "Bearer " + token}
        if not self.spotify:
            headers["Client-Id"] = self.client_id
        try:
            return request(url, headers=headers, **kwargs)
        except ApiError as error:
            if error.status != 401:
                raise
        headers["Authorization"] = "Bearer " + self.access(rejected=token)
        return request(url, headers=headers, **kwargs)


def track_label(track):
    artists = track.get("artists") or []
    artist = artists[0].get("name", "Unknown artist") if artists else ""
    return " - ".join(part for part in (artist, track.get("name", "Unknown track")) if part)


def track_id(value):
    match = re.fullmatch(r"spotify:track:([A-Za-z0-9]{22})", value)
    if match:
        return match.group(1)
    if value.startswith(("https://", "http://")):
        url = urlsplit(value)
        match = re.fullmatch(r"/(?:intl-[a-zA-Z-]+/)?track/([A-Za-z0-9]{22})/?", url.path)
        if url.hostname == "open.spotify.com" and match:
            return match.group(1)
        raise ChatError("Send a link to a single Spotify track, or Artist - Title.")
    return None


# Spotify lists karaoke and tribute versions next to the real song. They only win when the viewer asks for them.
JUNK = ("karaoke", "instrumental", "tribute", "made famous", "originally performed", "backing track",
        "lullaby", "in the style of")


PICK_SECONDS = 60


def short(label, size=46):
    return label if len(label) <= size else label[:size - 1].rstrip() + "…"


def rank_tracks(argument, items):
    words = re.findall(r"\w+", argument.casefold())
    asked = any(term in argument.casefold() for term in JUNK)

    def score(item):
        names = " ".join(artist.get("name", "") for artist in item.get("artists") or [])
        text = f"{names} {item.get('name', '')}".casefold()
        junk = not asked and any(term in f"{text} {(item.get('album') or {}).get('name', '')}".casefold()
                                 for term in JUNK)
        have = set(re.findall(r"\w+", text))
        matched = sum(word in have for word in words) / max(1, len(words))
        return (not junk, round(matched, 2), item.get("popularity") or 0)

    return sorted(items, key=score, reverse=True)  # ties keep Spotify's own order


def clean_text(text):
    """Twitch adds an invisible character when someone repeats a message. Drop it, and any like it."""
    return "".join(char for char in text
                   if char == " " or (unicodedata.category(char) not in {"Cf", "Cc", "Co", "Cn"}
                                      and char != "\u034f")).strip()


def format_wait(seconds):
    if seconds < 45:
        return "under a minute"
    minutes = max(1, int(seconds / 60 + 0.5))
    if minutes < 60:
        return f"about {minutes} minute{'s' if minutes != 1 else ''}"
    hours, minutes = divmod(minutes, 60)
    text = f"about {hours} hour{'s' if hours != 1 else ''}"
    return text + (f" {minutes} minute{'s' if minutes != 1 else ''}" if minutes else "")


YOUTUBE_HOSTS = {"youtube.com", "music.youtube.com", "youtu.be", "youtube-nocookie.com"}
NOISE = re.compile(r"\s*[\(\[][^\)\]]*\b(official|lyrics?|audio|video|visuali[sz]er|mv|m/v|hd|hq|4k|explicit)\b[^\)\]]*[\)\]]", re.I)


def youtube_id(value):
    """The video id when this is a YouTube or YouTube Music link, None for any other text."""
    if not value.startswith(("https://", "http://")):
        return None
    url = urlsplit(value)
    host = (url.hostname or "").lower().removeprefix("www.").removeprefix("m.")
    if host not in YOUTUBE_HOSTS:
        return None
    parts = [part for part in url.path.split("/") if part]
    if host == "youtu.be":
        candidate = parts[0] if parts else ""
    elif parts[:1] == ["watch"]:
        candidate = parse_qs(url.query).get("v", [""])[0]
    elif parts[:1] in (["shorts"], ["embed"], ["live"], ["v"]) and len(parts) > 1:
        candidate = parts[1]
    else:
        candidate = ""
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", candidate):
        return candidate
    raise ChatError("Send a link to a single YouTube video, not a playlist or channel.")


SHORT_HOSTS = {"dzr.page.link", "deezer.page.link", "link.deezer.com", "on.soundcloud.com"}
SHORT_TARGETS = SHORT_HOSTS | {"deezer.com", "www.deezer.com", "soundcloud.com", "www.soundcloud.com", "m.soundcloud.com"}
TIDAL_HOSTS = {"tidal.com", "listen.tidal.com", "link.tidal.com", "play.tidal.com"}
SOUNDCLOUD_NOT_TRACKS = {"sets", "albums", "tracks", "likes", "reposts", "popular-tracks", "following", "followers",
                         "comments", "discover", "stream", "you", "search", "upload", "charts"}
ONE_SONG = "Send a link to a single song, not an album, playlist or artist page."


def external_link(value):
    """(service, id) for a music link from another service, ("short", url) for a share link that needs
    following, ("unsupported", what) for a link we can't read, or None when it isn't a link or is Spotify's."""
    if not value.startswith(("http://", "https://")):
        return None
    url = urlsplit(value)
    host = (url.hostname or "").lower().removeprefix("www.").removeprefix("m.")
    parts = [part for part in url.path.split("/") if part]
    if host in YOUTUBE_HOSTS:
        return ("YouTube", youtube_id(value))
    if host in {"music.apple.com", "itunes.apple.com"}:
        country = parts[0].lower() if parts and re.fullmatch(r"[A-Za-z]{2}", parts[0]) else "us"
        track = parse_qs(url.query).get("i", [""])[0]
        if not track and "song" in parts and parts[-1].isdigit():
            track = parts[-1]
        if not re.fullmatch(r"[0-9]{3,15}", track):
            raise ChatError(ONE_SONG)
        return ("Apple Music", (country, track))
    if host == "deezer.com":
        match = re.search(r"/track/([0-9]{1,15})(?:/|$)", url.path)
        if not match:
            raise ChatError(ONE_SONG)
        return ("Deezer", match.group(1))
    if host in SHORT_HOSTS:
        return ("short", value)
    if host == "soundcloud.com":
        if len(parts) < 2 or parts[1].lower() in SOUNDCLOUD_NOT_TRACKS or parts[0].lower() in SOUNDCLOUD_NOT_TRACKS \
                or not all(re.fullmatch(r"[A-Za-z0-9_.\-]+", part) for part in parts[:2]):
            raise ChatError(ONE_SONG)
        return ("SoundCloud", f"https://soundcloud.com/{parts[0]}/{parts[1]}")
    if host in {"open.spotify.com", "play.spotify.com", "spotify.link"}:
        return None
    if host in TIDAL_HOSTS:
        return ("unsupported", "Tidal links")
    if host.startswith("music.amazon.") or host in {"amzn.to", "amzn.eu", "a.co"}:
        return ("unsupported", "Amazon Music links")
    return ("unsupported", "that link")


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def resolve_short(url):
    """Follow a share link a hop at a time, and only ever to the same few music sites."""
    opener = build_opener(_NoRedirect)
    for _ in range(4):
        host = (urlsplit(url).hostname or "").lower()
        if host not in SHORT_TARGETS:
            raise ChatError("I couldn't follow that share link. Try the song name instead.")
        if host not in SHORT_HOSTS:
            return url  # already a song page on the real site, no need to load it
        try:
            with opener.open(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=8):
                return url
        except HTTPError as error:
            location = error.headers.get("Location")
            if error.code not in {301, 302, 303, 307, 308} or not location:
                raise ChatError("I couldn't follow that share link. Try the song name instead.") from None
            url = urljoin(url, location)
    return url


def link_query(service, info):
    """(what to search Spotify for, how to describe the link to the viewer)."""
    if service == "YouTube":
        return youtube_query(info), clean_title(info.get("title", "")) or info.get("title", "")
    artist, title = info.get("artist", "").strip(), info.get("title", "").strip()
    if service == "SoundCloud":
        title = re.sub(rf"\s+by\s+{re.escape(artist)}$", "", title, flags=re.I) if artist else title
        title = clean_title(title)
    return (f"{artist} - {title}" if artist else title), (f"{artist} - {title}" if artist else title)


VERSION_WORDS = re.compile(r"\b(live|remix|acoustic|cover|edit|version|instrumental|karaoke|demo|sped up|slowed|"
                           r"reverb|session|unplugged|mix|tribute|8d)\b")


def plain(text):
    text = re.sub("['\u2019\u02bc`\u00b4]", "", text)  # You're and You\u2019re are the same word
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().casefold().replace("&", " and ")
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", text)).strip()


def base_title(text):
    """A title without its brackets, 'feat.' tail or ' - Remastered' style suffix, so versions of one song compare equal."""
    text = re.sub(r"[\(\[][^\)\]]*[\)\]]", " ", text)
    text = re.sub(r"\s+(feat|ft|featuring|with)\b.*$", "", text.strip(), flags=re.I)
    return plain(text.split(" - ")[0])


def is_certain(query, options):
    """True when the top result is plainly the song that was asked for, so there is no need to ask."""
    if not options:
        return False
    top = options[0]
    asked = plain(query)
    title = plain(top.get("name", ""))
    if VERSION_WORDS.search(title) and not VERSION_WORDS.search(asked):
        return False
    names = [plain(artist.get("name", "")) for artist in top.get("artists") or []]
    artist, dash, wanted = query.partition(" - ")
    if dash:
        artist = plain(artist)
        return bool(artist and base_title(wanted) and base_title(wanted) == base_title(top.get("name", ""))
                    and any(name and (name == artist or name in artist or artist in name) for name in names))
    words = set(asked.split())

    def covers(track):
        have = set(plain(" ".join(a.get("name", "") for a in track.get("artists") or []) + " " + track.get("name", "")).split())
        return bool(words) and words <= have

    return covers(top) and not any(covers(other) and plain(other.get("artists", [{}])[0].get("name", ""))
                                   != plain(top.get("artists", [{}])[0].get("name", "")) for other in options[1:])


def clean_title(title):
    title = NOISE.sub("", title)
    title = re.split(r"\s+\|\s+", title)[0]
    title = re.sub(r"\s+(official\s+)?(music\s+)?(video|audio|lyrics?)$", "", title, flags=re.I)
    return re.sub(r"\s+", " ", title).strip(" -\u2013\u2014")


def youtube_query(info):
    """Turn a video's title and channel into something Spotify can search for."""
    title = clean_title(info.get("title", ""))
    author = re.sub(r"(\s*-\s*Topic|VEVO|\s*Official)$", "", info.get("author_name", ""), flags=re.I).strip()
    return title if " - " in title or not author else f"{author} - {title}"


def song_key(label):
    return re.sub(r"\s+", " ", label).strip().casefold()


def read_blacklist():
    try:
        rows = read_json(BLACKLIST, [])
    except ValueError:
        return []
    return [row for row in rows if isinstance(row, dict)] if isinstance(rows, list) else []


class Bot:
    def __init__(self, config, spotify, twitch, identity):
        self.config, self.spotify, self.twitch = config, spotify, twitch
        self.identity = identity
        self.commands = command_settings(config)
        self.chat_commands = {row["name"]: key for key, row in self.commands.items() if row["enabled"]}
        self.state_path = ROOT / "request-state.json"
        self.state = read_json(self.state_path, {"enabled": True, "requests": []})
        self.cache = {}
        self.cooldown = {}
        self.last_playback = None
        self.skip_check = 0.0
        self.limits = limit_settings(config)
        self.feed, self.feed_asked, self.feed_built = {"ok": False, "now": None, "queue": []}, None, float("-inf")
        self.feed_reader, self.feed_problem, self.feed_reading = "", None, False
        self.rate_strikes, self.waiting_out = 0, False   # rate limits in a row, and whether a wait is being served
        self.controls, self.poke, self.volume_known = queue.Queue(), (lambda: None), None   # button presses, a way to wake the chat thread
        self.last_volume = None                             # the volume Spotify last reported or was last set to, and when
        self.player_state, self.feed_paused = None, False   # the player as last read and when, and whether the queue view is waiting
        self.fading, self.volume_at = collections.deque(), None   # steps of a fade still to send as (when, volume), and the volume last sent
        self.version = updater.read_version(ROOT)             # where the bot keeps its files, which is where its code is, on its own
        self.after_reply, self.restart_wanted, self.stop = None, False, (lambda: None)   # for an update asked from chat
        self.sleep, self.owed_after = time.sleep, 0.0        # a pause between fade steps, and when to try an owed volume again
        self.volume_pending = None                          # (volume reached, volume it began from, taps, when to send) while buttons are being tapped
        self.local_said, self.local_gone = None, False
        self.local, self.local_refused, self.local_used = None, 0, collections.Counter()   # Spotify on this computer, if any, and how it has gone
        self.sent, self.sent_since = collections.Counter(), time.monotonic()
        self.recent = collections.deque(maxlen=3000)   # (when, what) for every request in the last five minutes
        self.config_path = ROOT / "config.json"
        self.config_stamp = self.stamp()
        self.market_ok = True
        self.pending = {}
        self.blocked_until = min(float(self.state.get("blocked_until", 0)), time.time() + LONGEST_WAIT)

    def stamp(self):
        try:
            return self.config_path.stat().st_mtime_ns
        except OSError:
            return None

    def running_version(self):
        """What is running and its version, as !sversion says it. Read when the app opened, not now: an update that has only
        been downloaded is not the one answering."""
        return "Song Requests", self.version

    def update_app(self):
        """A moderator has asked for the newest version from chat. Returns which reply to give, and the version it is about. When
        the app can open itself again, it is left to do so once the reply has been sent."""
        if updater.is_checkout(ROOT):
            LOG.warning("Not updating from chat: this is a copy of the project, which does not update itself.")
            return "failed", updater.read_version(ROOT)
        found = updater.check(ROOT, download_now=True)
        if found["state"] == "current":
            return "latest", found["version"]
        if found["state"] != "ready":
            LOG.warning("Not updating from chat: %s", found.get("message") or found["state"])
            return "failed", found["version"]
        if os.environ.get("SONG_REQUESTS_LAUNCHER") != "1":
            return "later", found["latest"]                 # only the app can open itself again
        self.after_reply = self.leave_to_update
        return "now", found["latest"]

    def leave_to_update(self):
        LOG.info("Stopping so that the update can be put in place, as asked from chat.")
        self.restart_wanted = True
        self.stop()

    def reload_settings(self):
        """Pick up changes the app saved to config.json, without restarting. Sign-in details are not
        reloaded, because they belong to the connections that are already open."""
        stamp = self.stamp()
        if stamp is None or stamp == self.config_stamp:
            return
        self.config_stamp = stamp
        try:
            config = read_json(self.config_path, {})
            limits, commands = limit_settings(config), command_settings(config)
        except (ValueError, OSError) as error:
            LOG.warning("Settings changed but weren't applied, so the bot kept the old ones: %s", error)
            return
        self.config = {**self.config, **{key: config[key] for key in ("reward_id", "limits", "commands", "control_token") if key in config}}
        self.limits, self.commands = limits, commands
        self.chat_commands = {row["name"]: key for key, row in commands.items() if row["enabled"]}
        LOG.info("Settings reloaded from config.json: %s", ", ".join(f"{key}={value}" for key, value in limits.items()))

    def persist(self):
        save_json(self.state_path, self.state)

    def reply(self, command, key, **values):
        return self.commands[command]["replies"][key].format(**values)

    def cached(self, key, seconds, fetch):
        now = time.monotonic()
        existing = self.cache.get(key)
        if existing and now - existing[0] < seconds:
            return existing[1]
        value = fetch()
        if len(self.cache) >= 2048:
            self.cache.pop(next(iter(self.cache)))
        self.cache[key] = (now, value)
        return value

    def sp(self, path, method="GET", **kwargs):
        # Reads are safe to repeat. Writes are not, since a repeated queue add could queue a song twice.
        for attempt in range(3):
            try:
                return self.sp_once(path, method, **kwargs)
            except SpotifyDown:
                if method != "GET" or attempt == 2:
                    raise
                LOG.info("Trying that Spotify read again (attempt %s of 3).", attempt + 2)
                time.sleep(0.8 * (attempt + 1))

    def count_request(self, method, path):
        """Once a minute, say how many times Spotify was asked and for what, so a rate limit can be traced to what caused it."""
        now = time.monotonic()
        if now - self.sent_since >= 60:
            if self.sent:
                LOG.info("Spotify was asked %s times in the last minute: %s.", sum(self.sent.values()),
                         ", ".join(f"{label} x{count}" for label, count in self.sent.most_common()))
            if self.local_used:
                LOG.info("Spotify on this computer answered %s times in the last minute, at no cost to Spotify's web service: %s.",
                         sum(self.local_used.values()), ", ".join(f"{label} x{count}" for label, count in self.local_used.most_common()))
            self.sent, self.sent_since, self.local_used = collections.Counter(), now, collections.Counter()
        label = method + " " + re.sub(r"/[A-Za-z0-9]{22}", "/<id>", path)
        self.sent[label] += 1
        self.recent.append((now, label))
        while self.recent[0][0] < now - 300:
            self.recent.popleft()

    def before_the_limit(self):
        """What the bot had asked Spotify in the minutes up to a rate limit. Spotify does not say what its limit is, so each limit
        that is logged this way shows roughly where it sits, and what was using it."""
        now = time.monotonic()
        last_30 = sum(1 for when, _ in self.recent if when >= now - 30)
        kinds = collections.Counter(label for _, label in self.recent)
        return (f"Including the refused one, the bot asked Spotify {last_30} times in the 30 seconds before, and {len(self.recent)} "
                f"times in the 5 minutes before ({', '.join(f'{label} x{count}' for label, count in kinds.most_common(5)) or 'nothing'}). "
                "Other apps on the same Spotify developer account share the limit and are not counted here.")

    def rate_limited(self, error, method, path):
        """Work out how long Spotify wants the bot to wait, and wait that long. Spotify's own answer is honoured in full, because
        asking again early is what keeps a limit going. When it gives no time, the wait doubles each time, up to an hour."""
        body = error.body if isinstance(error.body, dict) else {}
        detail = body.get("error") if isinstance(body.get("error"), dict) else body
        reason = detail.get("reason")
        told = retry_after(error.headers)
        self.rate_strikes += 1
        first = min(900 if reason == "QUOTA_EXCEEDED" else 60, self.limits["max_spotify_wait_minutes"] * 60)
        delay = min(told, LONGEST_WAIT) if told else min(first * 2 ** (self.rate_strikes - 1), 3600)
        self.blocked_until, self.waiting_out = time.time() + delay, True
        self.state["blocked_until"] = self.blocked_until
        self.persist()
        sent = {key: value for key, value in dict(error.headers).items()
                if any(word in key.lower() for word in ("retry", "limit", "quota"))}
        until = datetime.fromtimestamp(self.blocked_until).strftime("%H:%M")
        LOG.warning("Spotify rate limit on %s %s: reason %s, Spotify asked for %s, so the bot waits %s until %s "
                    "(%s in a row). Headers: %s", method, path, reason,
                    f"{told}s" if told else "no particular time", format_wait(delay), until, self.rate_strikes, sent or "none")
        LOG.warning("%s", self.before_the_limit())
        return delay

    def sp_once(self, path, method="GET", **kwargs):
        if time.time() < self.blocked_until:
            raise ChatError(f"Spotify is rate-limiting requests. Try again in {format_wait(self.blocked_until - time.time())}.")
        if self.waiting_out:
            self.waiting_out = False
            LOG.info("The rate-limit wait is over, so the bot is asking Spotify again.")
        self.count_request(method, path)
        began = time.monotonic()
        try:
            result = self.spotify.api(SPOTIFY + path, method=method, **kwargs)
        except OSError as error:
            LOG.warning("Spotify %s %s didn't answer: %s", method, path, error)
            raise SpotifyDown("Spotify didn't answer. Please try again in a moment.") from None
        except ApiError as error:
            LOG.warning("Spotify %s %s %s -> HTTP %s %s", method, path, kwargs.get("query") or "",
                        error.status, json.dumps(error.body)[:200])
            if error.status >= 500:
                raise SpotifyDown("Spotify is having trouble right now. Please try again in a moment.") from None
            if error.status == 429:
                self.sent["429 rate limited"] += 1
                delay = self.rate_limited(error, method, path)
                raise ChatError(f"Spotify is rate-limiting requests. Try again in {format_wait(delay)}.") from None
            if error.status in {403, 404}:
                raise ChatError("Spotify couldn't complete that. Check that Spotify Premium "
                                "is connected and your playback device is active.") from None
            raise
        if self.rate_strikes:
            LOG.info("Spotify is answering again after %s rate limit(s) in a row.", self.rate_strikes)
            self.rate_strikes = 0
        LOG.info("Spotify %s %s %s -> ok in %s ms %s", method, path, kwargs.get("query") or "",
                 round((time.monotonic() - began) * 1000), json.dumps(result)[:150] if result else "(empty)")
        if path.startswith("/me/player") and method != "GET":
            self.cache.pop("playback", None)
            self.cache.pop("queue", None)
            if path.endswith(("/play", "/pause")):
                self.note_player(is_playing=path.endswith("/play"))
            elif path.endswith("/volume"):
                self.last_volume = self.volume_at = (int((kwargs.get("query") or {}).get("volume_percent", 0)), time.monotonic())
                held = (self.player_state or (0, {}))[1]
                self.note_player(device={**(held.get("device") or {}), "volume_percent": (kwargs.get("query") or {}).get("volume_percent")})
            elif not path.endswith("/queue"):
                self.player_state = None             # next and previous change the song, so what is held is no longer true
        return result

    def is_staff(self, tags):
        badges = {entry.split("/")[0] for entry in tags.get("badges", "").split(",")}
        return ("broadcaster" in badges or tags.get("user-id") == self.identity["user_id"]
                or tags.get("mod") == "1" or "moderator" in badges)

    def allowance(self, tags, reward):
        """How many requests this person may have waiting, 0 for no limit. Reward redemptions are already paid
        for, and the channel's own mods and broadcaster shouldn't be held back, so they have none."""
        if reward or self.is_staff(tags):
            return 0
        badges = {entry.split("/")[0] for entry in tags.get("badges", "").split(",")}
        return self.limits["max_pending_vip" if "vip" in badges else "max_pending_requests"]

    def permissions(self, tags, level, command=None):
        badges = {entry.split("/")[0] for entry in tags.get("badges", "").split(",")}
        broadcaster = "broadcaster" in badges or tags.get("user-id") == self.identity["user_id"]
        if level == "broadcaster":
            return broadcaster
        mod = broadcaster or tags.get("mod") == "1" or "moderator" in badges
        if level == "everyone" or mod:
            return True
        if level == "mod":
            return False
        if tags.get("subscriber") == "1" or {"subscriber", "founder", "vip"} & badges:
            return True
        if level == "supporter":
            return False
        user_id = tags["user-id"]
        followed = self.cached(("follower", user_id), 60, lambda: next(iter(self.twitch.api(
            HELIX + "/channels/followers", query={
                "broadcaster_id": self.identity["user_id"], "user_id": user_id,
            }).get("data") or []), None))
        if not followed:
            return False
        minimum = self.limits["min_follow_minutes"]
        if command == "!sr" and minimum:
            try:
                since = datetime.strptime(followed["followed_at"], "%Y-%m-%dT%H:%M:%SZ").replace(
                    tzinfo=timezone.utc)
            except (KeyError, ValueError):
                return True
            if (datetime.now(timezone.utc) - since).total_seconds() < minimum * 60:
                return "new"
        return True

    def local_ready(self):
        """Whether Spotify on this computer is to be used: the setting is on, this is Windows, and it has not been given up on."""
        if not self.limits["local_control"] or self.local_gone:
            return False
        if self.local is None and local_player.available():
            self.local = local_player.LocalSpotify()
        return self.local is not None

    def local_gave_up(self, why):
        self.local_refused += 1
        LOG.info("Spotify on this computer didn't take that (%s), so Spotify's web service is used.", why)
        if self.local_refused >= 3:
            LOG.warning("Spotify on this computer has not taken %s presses in a row, so the bot stops using it until it is restarted.",
                        self.local_refused)
            self.local, self.local_gone = None, True

    def local_song(self):
        """The song Spotify on this computer says it is playing, or None when that cannot be had. Asking costs Spotify's web service nothing."""
        if not self.local_ready():
            return None
        try:
            song = self.local.song()
        except local_player.LocalError as error:
            self.local_problem(error)
            return None
        self.local_used["song"] += 1
        self.local_said = None
        return song

    def local_problem(self, error):
        problem = str(error)
        if problem != getattr(self, "local_said", None):
            LOG.warning("Spotify on this computer couldn't be read, so the web service is used: %s", error)
            self.local_said = problem

    def press(self, action, method):
        """Play, pause, skip or go back, with the music faded down before it stops or changes and up again after, so nothing starts
        or cuts off at full volume. A press is never held up or refused because of the fade: when the volume cannot be read or moved,
        or the bot is busy, it is simply pressed. Returns what press_now does."""
        planned = self.fade_plan(action)
        if not planned:
            return self.press_now(action, method)
        action, level = planned
        if action == "play":
            if not self.set_level(0):
                return self.press_now(action, method)
        elif not self.glide(level, 0):
            return self.press_now(action, method)
        else:
            # Without this the press, above all one made on this computer, gets there before the volume does and cuts it off.
            self.sleep(FADE_LAND)
        paused = False
        try:
            did = self.press_now(action, method)
            paused = did == "pause"
            return did
        finally:
            # The volume goes back whatever happened. Paused music is put back in one go, once the pause has had time to land,
            # so that pressing play in Spotify itself is not silent. Anything now playing is faded up.
            if paused:
                self.sleep(FADE_LAND)
                restored = self.set_level(level)
            else:
                restored = self.glide(0, level)
            if restored:
                self.volume_known = self.last_volume = (level, time.monotonic())
            else:
                self.owe(level)

    def too_busy_to_fade(self):
        """The busy limit, counting everything but volume changes. A fade is mostly volume changes, so counting them would let one
        skip stop the next press from fading, which is just what somebody trying it out does."""
        limit = self.limits["background_budget"]
        since = time.monotonic() - BUDGET_WINDOW
        return bool(limit) and sum(1 for when, what in self.recent if when >= since and "/volume" not in what) >= limit

    def fade_plan(self, action):
        """Whether this press can be faded, as (what to press, the volume to come back to), or None. A toggle is settled here into
        play or pause, because which way to fade has to be known before pressing."""
        if not self.limits["fade_playback"]:
            return None
        if time.time() < self.blocked_until or self.too_busy_to_fade():
            LOG.info("No fade this time: %s.", "Spotify has the bot waiting" if time.time() < self.blocked_until
                     else "the bot has asked Spotify a lot in the last half minute")
            return None
        try:
            self.send_volume(force=True)                    # taps still waiting to be sent are the volume that was asked for
            player = self.player(max_age=10)
            device = player.get("device") or {}
            if action == "toggle":
                action = "pause" if player.get("is_playing") else "play"
            # Nothing to fade when pause or a skip finds nothing playing, or play finds it playing already.
            if bool(player.get("is_playing")) == (action == "play"):
                return None
            if device.get("supports_volume") is False:
                LOG.info("No fade this time: Spotify says this device's volume cannot be changed.")
                return None
            if self.fading:
                level = self.fading[-1][1]                  # where a fade already on its way was going
            elif self.state.get("volume_owed") is not None:
                level = self.state["volume_owed"]
            elif self.volume_at and time.monotonic() - self.volume_at[1] < VOLUME_MEMORY:
                level = self.volume_at[0]
            else:
                level = device.get("volume_percent")
        except (ChatError, ApiError, OSError) as error:
            LOG.info("No fade this time, because the player couldn't be read: %s", error)
            return None
        if not level:
            return None
        self.fading.clear()
        return action, level

    def set_level(self, level):
        try:
            self.sp("/me/player/volume", "PUT", query={"volume_percent": level})
        except (ChatError, ApiError, OSError) as error:
            LOG.warning("Spotify didn't take a fade step to %s%%: %s", level, error)
            return False
        return True

    def glide(self, began, wanted):
        """A short fade, made while the press waits for it. False when Spotify stopped taking the steps. One that never got going
        leaves nothing to put right; one that stopped part way down is owed its volume back."""
        for number, level in enumerate(self.fade_levels(began, wanted, self.limits["fade_playback_steps"])):
            if number:
                self.sleep(PLAYBACK_GAP)
            if not self.set_level(level):
                if number and wanted < began:
                    self.owe(began)
                return False
        return True

    def owe(self, level):
        """Remember a volume a fade could not give back, so that the music is not left quiet. It is tried again until it takes."""
        LOG.warning("The volume couldn't be put back to %s%% after a fade, so the bot will try again.", level)
        self.state["volume_owed"] = level
        self.owed_after = time.monotonic() + OWED_RETRY
        self.last_volume = self.volume_known = None
        self.persist()

    def give_back(self):
        level = self.state.get("volume_owed")
        if level is None or time.monotonic() < self.owed_after or time.time() < self.blocked_until:
            return
        if self.set_level(level):
            del self.state["volume_owed"]
            self.volume_known = self.last_volume = (level, time.monotonic())
            self.persist()
        else:
            self.owed_after = time.monotonic() + OWED_RETRY

    def press_now(self, action, method):
        """Play, pause, skip or go back, through Spotify on this computer when it is on this computer and open, because that costs
        Spotify's web service nothing and works through a rate limit, and through the web service otherwise. Returns "play" or "pause"
        for a toggle. A skip is never sent a second way when it is not known whether the first reached Spotify, because that would
        skip two songs."""
        if self.local_ready():
            try:
                did = self.local.command({"play": "play", "pause": "pause", "toggle": "toggle", "next": "next", "previous": "previous"}[action])
            except local_player.LocalError as error:
                if error.uncertain and action in {"next", "previous"}:
                    LOG.warning("Spotify on this computer didn't confirm %s: %s", action, error)
                    raise ChatError("Spotify didn't confirm that, so the bot didn't send it again. Check the player.") from None
                self.local_problem(error)
                did = None
            else:
                if did:
                    self.local_refused = 0
                    self.local_used[action] += 1
                    LOG.info("Spotify on this computer: %s -> ok", did)
                    self.cache.pop("playback", None)
                    self.cache.pop("queue", None)
                    if did in {"play", "pause"}:
                        self.note_player(is_playing=did == "play")
                    else:
                        self.player_state = None
                    return did
                self.local_gave_up(action)
        if action == "toggle":
            action = "pause" if self.player(max_age=10).get("is_playing") else "play"
        self.sp("/me/player/" + action, method)
        return action

    def playback(self, fresh=False):
        if fresh:
            self.cache.pop("playback", None)

        def fetch():
            value = self.sp("/me/player")
            self.player_state = (time.monotonic(), value)
            if isinstance(value, dict) and (value.get("device") or {}).get("volume_percent") is not None:
                self.last_volume = (value["device"]["volume_percent"], time.monotonic())
            return value
        return self.cached("playback", QUEUE_TTL, fetch)

    def moved_on(self, held):
        """The player as it was read, with the progress moved on by the clock when a song is playing."""
        taken, playback = held
        if not playback.get("is_playing"):
            return playback
        return {**playback, "progress_ms": round((playback.get("progress_ms") or 0) + (time.monotonic() - taken) * 1000)}

    def player(self, max_age=30, expect=None):
        """The player, without asking Spotify again when it was read recently. How far into the song it is comes from the clock, which
        is close enough for a wait estimate or a queue view, and a new read is made when the song has changed, should have ended, or the
        last read is too old. expect is the song the queue says is playing."""
        held = self.player_state
        if held:
            playback = self.local_view(held, expect)
            if playback is False:                    # Windows says the song has changed or ended, however recently Spotify was asked
                return self.playback(fresh=True)
            if playback:
                return playback
        if held and time.monotonic() - held[0] < max_age:
            playback = self.moved_on(held)
            item = playback.get("item") or {}
            ended = item.get("duration_ms") and playback.get("progress_ms", 0) >= item["duration_ms"]
            if (expect is None or item.get("uri") == expect) and not ended:
                return playback
        return self.playback(fresh=True)

    def local_view(self, held, expect):
        """The player as it was last read from Spotify, made current by Spotify on this computer, which says whether it is playing and
        how far into the song it is. It is only used while Windows says it is still the same song, so no age limit applies, and
        Spotify's web service is asked again only when the song has changed. None when that cannot be said, and False when it has
        changed or ended, so that it must be read."""
        song = self.local_song()
        item = held[1].get("item") or {}
        if not song:
            return None
        if not local_player.same_song(song, item) or (expect is not None and item.get("uri") != expect):
            return False
        if item.get("duration_ms") and song["position_ms"] >= item["duration_ms"]:
            return False
        playback = {**held[1], "is_playing": song["playing"], "progress_ms": song["position_ms"]}
        self.player_state = (time.monotonic(), playback)
        return playback

    def note_player(self, **changes):
        """Something this bot just did, such as pausing, changes the player, so what is held is updated without asking Spotify."""
        if self.player_state:
            self.player_state = (time.monotonic(), {**self.moved_on(self.player_state), **changes})

    def playback_queue(self, fresh=False):
        if fresh:
            self.cache.pop("queue", None)
        data = self.cached("queue", QUEUE_TTL, lambda: self.sp("/me/player/queue"))
        current = data.get("currently_playing") or {}
        upcoming = [track for track in data.get("queue", []) if track and track.get("uri")]
        return current, upcoming

    def reconcile(self, current, upcoming):
        records = self.state["requests"]
        current_uri = current.get("uri")
        queued = {track["uri"] for track in upcoming}
        now = time.time()
        valid = []
        changed = False
        for record in records:
            if record["uri"] == current_uri and not record.get("started"):
                record["started"] = True
                changed = True
            if record["uri"] in queued and not record.get("seen"):
                record["seen"] = True
                changed = True
            if record["uri"] == current_uri or (
                not record.get("started") and (
                    record["uri"] in queued or now - record["created"] < 25
                    or (not record.get("seen") and now - record["created"] < 14400))):
                valid.append(record)
        if valid != records:
            self.state["requests"] = valid
            changed = True
        if changed:
            self.persist()

    def with_market(self, fetch):
        market = {"market": "from_token"} if self.market_ok else {}
        try:
            return fetch(market)
        except SpotifyDown:
            raise
        except (ApiError, ChatError):
            # Logins made before the user-read-private scope was added can't send a market.
            if not market or time.time() < self.blocked_until:
                raise
        result = fetch({})
        self.market_ok = False
        return result

    def search_tracks(self, argument):
        def fetch(market):
            def search(text):
                found = self.sp("/search", query={"q": text, "type": "track", "limit": 5, **market})
                return [item for item in found.get("tracks", {}).get("items", []) if item]

            items = []
            artist, dash, title = argument.partition(" - ")
            if dash and artist.strip() and title.strip():
                items = search(f'artist:"{artist.strip()}" track:"{title.strip()}"'.replace("\\", ""))
            return rank_tracks(argument, items or search(argument))

        return self.cached(("search", argument.casefold()), 1800, lambda: self.with_market(fetch))

    def find_track(self, argument):
        ident = track_id(argument)
        if ident:
            return self.cached(("track", ident), 1800, lambda: self.with_market(
                lambda market: self.sp("/tracks/" + ident, query=market or None)))
        found = self.search_tracks(argument)
        return found[0] if found else None

    def is_blocked(self, track):
        key = song_key(track_label(track))
        return any(row.get("uri") == track.get("uri") or song_key(row.get("label", "")) == key
                   for row in read_blacklist())

    def add(self, user, user_id, argument, limit=0):
        if not self.state["enabled"]:
            return self.reply("!sr", "disabled", user=user)
        if not argument or len(argument) > 200:
            raise ChatError(f"Use {self.commands['!sr']['name']} followed by a music link or Artist - Title.")
        pick_on = self.commands["!pick"]["enabled"]
        link = external_link(argument)
        if link and link[0] == "short":
            link = external_link(resolve_short(argument))
            if link and link[0] == "short":
                link = ("unsupported", "that link")
        if link and link[0] == "unsupported":
            return self.reply("!sr", "unsupported", user=user, what=link[1])
        if link:
            service, ident = link
            info = self.cached(("link", service, ident), 3600, lambda: self.link_info(service, ident))
            query, heard = link_query(service, info)
            LOG.info("%s link is %r, searching Spotify for %r", service, heard, query)
            return self.offer(user, user_id, query, limit, (self.limits["search_choices"] or 3) if pick_on else 0,
                              heard=heard, service=service)
        choices = self.limits["search_choices"] if pick_on else 0
        if track_id(argument) or not choices:
            return self.enqueue(user, user_id, self.find_track(argument), limit)
        return self.offer(user, user_id, argument, limit, choices)

    def link_info(self, service, ident):
        if service == "YouTube":
            return self.youtube_info(ident)
        try:
            if service == "Apple Music":
                found = request("https://itunes.apple.com/lookup", query={"id": ident[1], "country": ident[0]})
                row = next((item for item in found.get("results", []) if item.get("trackName")), {})
                info = {"artist": row.get("artistName", ""), "title": row.get("trackName", "")}
            elif service == "Deezer":
                row = request("https://api.deezer.com/track/" + ident)
                info = {"artist": (row.get("artist") or {}).get("name", ""), "title": row.get("title", "")}
            else:
                row = request("https://soundcloud.com/oembed", query={"url": ident, "format": "json"})
                info = {"artist": row.get("author_name", ""), "title": row.get("title", "")}
        except (ApiError, OSError):
            info = {}
        if not info.get("title"):
            raise ChatError(f"I couldn't read that {service} link. It may be private. Try the song name instead.")
        return info

    def youtube_info(self, video):
        try:
            info = request("https://www.youtube.com/oembed", query={
                "url": "https://www.youtube.com/watch?v=" + video, "format": "json"})
        except (ApiError, OSError):
            info = {}
        if not info.get("title"):
            raise ChatError("I couldn't read that YouTube link. It may be private. Try the song name instead.")
        return info

    def candidates(self, query):
        options, seen = [], set()
        for track in self.search_tracks(query):
            label = song_key(track_label(track))
            if (track.get("uri") and track.get("is_playable") is not False and label not in seen
                    and not self.is_blocked(track)):
                seen.add(label)
                options.append(track)
        return options

    def offer(self, user, user_id, query, limit, choices, heard=None, service=None):
        options = self.candidates(query)
        if not options:
            raise ChatError("I couldn't find a playable Spotify track for that request.")
        if not choices:
            return self.enqueue(user, user_id, options[0], limit)
        if self.limits["auto_queue"] and is_certain(query, options):
            LOG.info("%r is plainly %s, so queuing it without asking.", query, track_label(options[0]))
            return self.enqueue(user, user_id, options[0], limit)
        options = options[:choices]
        now = time.monotonic()
        self.pending = {key: row for key, row in self.pending.items() if now - row["at"] < PICK_SECONDS}
        self.pending[user_id] = {"tracks": options, "limit": limit, "at": now}
        shown = " | ".join(f"{number}) {short(track_label(track))}" for number, track in enumerate(options, 1))
        values = {"user": user, "options": shown, "pick": self.commands["!pick"]["name"], "count": len(options)}
        kind = "confirm" if len(options) == 1 else "choose"
        if service == "YouTube":
            return self.reply("!sr", kind + "_youtube", title=short(heard, 50), **values)
        if service:
            return self.reply("!sr", kind + "_link", title=short(heard, 50), service=service, **values)
        return self.reply("!sr", kind, **values)

    def pick(self, user, user_id, argument):
        row = self.pending.get(user_id)
        if not row or time.monotonic() - row["at"] >= PICK_SECONDS:
            self.pending.pop(user_id, None)
            return self.reply("!pick", "empty", user=user)
        count = len(row["tracks"])
        if not re.fullmatch(r"[0-9]{1,2}", argument.strip()) or not 1 <= int(argument) <= count:
            return self.reply("!pick", "invalid", user=user, count=count)
        del self.pending[user_id]
        return self.enqueue(user, user_id, row["tracks"][int(argument) - 1], row["limit"])

    def enqueue(self, user, user_id, track, limit=0):
        if not self.state["enabled"]:
            return self.reply("!sr", "disabled", user=user)
        if not track or not track.get("uri") or track.get("is_playable") is False:
            raise ChatError("I couldn't find a playable Spotify track for that request.")
        if self.is_blocked(track):
            return self.reply("!sr", "blocked", user=user)
        current, upcoming = self.playback_queue()     # a read from the last few seconds will do, because every add clears it
        self.reconcile(current, upcoming)
        if len(self.state["requests"]) >= 50:
            raise ChatError("The request queue is full. Try again after a few tracks play.")
        waiting = sum(1 for row in self.state["requests"]
                      if row["user_id"] == user_id and not row.get("started") and not row.get("skip"))
        if limit and waiting >= limit:
            return self.reply("!sr", "limit", user=user, count=waiting)
        uri = track["uri"]
        if uri == current.get("uri") or any(item["uri"] == uri for item in upcoming) or any(
            record["uri"] == uri for record in self.state["requests"]
        ):
            raise ChatError("That track is already playing or in the queue.")
        self.sp("/me/player/queue", "POST", query={"uri": uri})
        name = track_label(track)
        self.state["requests"].append({
            "uri": uri, "label": name, "user": user, "user_id": user_id,
            "created": time.time(),
        })
        self.persist()
        reply = self.reply("!sr", "added", song=name, user=user)
        wait = self.estimate_wait(uri, current, upcoming)
        note = self.reply("!sr", "eta", eta=format_wait(wait)) if wait is not None else ""
        return f"{reply} {note}" if note.strip() else reply

    def estimate_wait(self, uri, current, upcoming):
        """Seconds until this track plays, or None when it can't be worked out. Never raises, because the song is already queued
        and the viewer should still hear that. It uses the queue as it was just before the add, so it costs Spotify nothing: Spotify
        puts an added song after the ones people queued before it and ahead of the playlist's own, so what is ahead of it is everything
        in that list up to the last song someone requested."""
        try:
            playback = self.player(max_age=60, expect=current.get("uri"))
            item = playback.get("item") or current
            if not item:
                LOG.info("No wait given: Spotify isn't reporting a current song.")
                return None
            if not playback.get("is_playing"):
                LOG.info("No wait given: playback is paused.")
                return None
            skipped = {row["uri"] for row in self.state["requests"] if row.get("skip")}
            requested = {row["uri"] for row in self.state["requests"] if not row.get("started") and row["uri"] != uri}
            last = max((number for number, track in enumerate(upcoming) if track["uri"] in requested), default=-1)
            ahead_tracks = [track for track in upcoming[:last + 1] if track["uri"] not in skipped and track["uri"] != uri]
            remaining = max(0, item.get("duration_ms", 0) - (playback.get("progress_ms") or 0))
            ahead = sum(track.get("duration_ms", 0) for track in ahead_tracks)
            LOG.info("Wait estimate: %ss left on this song, %s songs ahead, %ss in all.",
                     remaining // 1000, len(ahead_tracks), (remaining + ahead) // 1000)
            return (remaining + ahead) / 1000
        except (ChatError, ApiError, OSError, ValueError, KeyError, TypeError, AttributeError) as error:
            LOG.warning("Couldn't work out the wait: %s", error)
            return None

    def build_feed(self):
        """What an overlay shows: the song playing and the ones queued, with who asked for each and how long
        until it plays. Only the chat thread calls this, so Spotify is never used by two threads at once."""
        current, upcoming = self.playback_queue()
        playback = self.player(max_age=60, expect=current.get("uri"))
        self.reconcile(current, upcoming)
        records = self.state["requests"]
        skipped = {row["uri"] for row in records if row.get("skip")}
        owners = {}
        for row in records:
            if not row.get("started") and not row.get("skip"):
                owners.setdefault(row["uri"], row["user"])
        asked_now = next((row["user"] for row in records if row["uri"] == current.get("uri") and row.get("started")), None)

        def describe(item):
            artists = item.get("artists") or []
            return {"title": item.get("name", ""), "artist": ", ".join(a.get("name", "") for a in artists), "uri": item.get("uri", "")}

        item = playback.get("item") or current
        playing = bool(item) and bool(playback.get("is_playing"))
        now = {**describe(item), "requested_by": asked_now, "playing": playing,
               "progress_ms": playback.get("progress_ms") or 0, "duration_ms": item.get("duration_ms", 0)} if item else None
        wait = max(0, (item or {}).get("duration_ms", 0) - (playback.get("progress_ms") or 0)) / 1000
        rows = []
        for track in upcoming:
            if track["uri"] in skipped:
                continue
            rows.append({**describe(track), "requested_by": owners.get(track["uri"]),
                         "wait_seconds": round(wait) if playing else None})
            wait += track.get("duration_ms", 0) / 1000
        return {"ok": True, "updated": round(time.time()), "now": now, "queue": rows[:25]}

    def requests_lately(self):
        now = time.monotonic()
        return sum(1 for when, _ in self.recent if when >= now - BUDGET_WINDOW)

    def busy(self):
        """True when the bot has made so many Spotify requests lately that the queue view should wait. Chat and the buttons never do."""
        limit = self.limits["background_budget"]
        return bool(limit) and self.requests_lately() >= limit

    def refresh_feed(self):
        """Keep the queue the app shows fresh, but only while the app is asking, so a closed app costs Spotify nothing."""
        if self.feed_asked is None:
            return
        moment = time.monotonic()
        reading = moment - self.feed_asked <= FEED_IDLE
        if reading != self.feed_reading:
            self.feed_reading = reading
            if reading:
                LOG.info("The queue feed is being read by %s, so Spotify is asked for the queue about every %s seconds.",
                         self.feed_reader or "something", FEED_EVERY)
            else:
                LOG.info("Nothing has read the queue feed for %s seconds, so Spotify is no longer asked for it.", FEED_IDLE)
        if not reading or moment - self.feed_built < FEED_EVERY:
            return
        busy = self.busy()
        if busy != self.feed_paused:
            self.feed_paused = busy
            if busy:
                LOG.info("The queue view is waiting, because the bot has made %s Spotify requests in %s seconds and chat comes first.",
                         self.requests_lately(), BUDGET_WINDOW)
            else:
                LOG.info("The queue view is refreshing again.")
        if busy:
            return
        self.feed_built = moment
        try:
            self.feed = self.build_feed()
        except (ChatError, ApiError, OSError, ValueError, KeyError, TypeError) as error:
            problem = re.sub(r"[0-9]+", "#", str(error))  # "in about 4 minutes" and "in about 3 minutes" are one problem
            if problem != self.feed_problem:
                LOG.warning("The queue couldn't be refreshed: %s", error)
            self.feed_problem = problem
            self.feed = {**self.feed, "ok": False, "problem": str(error)}
            return
        if self.feed_problem:
            LOG.info("The queue can be refreshed again.")
            self.feed_problem = None

    def block(self, command, user, argument):
        rows = read_blacklist()
        if command == "!sunblock":
            ident = track_id(argument) if argument else None
            wanted = song_key(argument)
            match = next((row for row in rows if argument and (
                (ident and row.get("uri", "").endswith(ident))
                or wanted in song_key(row.get("label", "")))), None)
            if not match:
                return self.reply(command, "missing", user=user)
            rows.remove(match)
            save_json(BLACKLIST, rows)
            return self.reply(command, "removed", user=user, song=match.get("label", "That song"))
        current, _ = self.playback_queue(fresh=True)
        track = self.find_track(argument) if argument else current
        if not track or not track.get("uri"):
            return self.reply(command, "empty", user=user)
        label = track_label(track)
        if self.is_blocked(track):
            return self.reply(command, "already", user=user, song=label)
        rows.append({"uri": track["uri"], "label": label})
        save_json(BLACKLIST, rows)
        for record in self.state["requests"]:
            if record["uri"] == track["uri"] and not record.get("started"):
                record["skip"] = True
        self.persist()
        if current.get("uri") == track["uri"]:
            self.press("next", "POST")
        return self.reply(command, "blocked", user=user, song=label)

    def reward(self, method, **kwargs):
        query = {"broadcaster_id": self.identity["user_id"], **kwargs.pop("query", {})}
        return self.twitch.api(HELIX + "/channel_points/custom_rewards", method=method,
                               query=query, **kwargs)

    def set_requests(self, enabled):
        """Open or close requests, and pause or resume the channel point reward with them. Returns False when the reward
        couldn't be updated."""
        self.state["enabled"] = bool(enabled)
        self.persist()
        if self.config.get("reward_id"):
            try:
                self.reward("PATCH", query={"id": self.config["reward_id"]}, body={"is_paused": not enabled})
            except (ApiError, OSError) as error:
                LOG.warning("Reward update failed: %s", error)
                return False
        return True

    def handle(self, tags, user, message):
        user_id = tags.get("user-id")
        if not user_id:
            return
        message = clean_text(message)
        command, _, argument = message.strip().partition(" ")
        command, argument = self.chat_commands.get(command.casefold()), argument.strip()
        reward = bool(self.config.get("reward_id") and
                      tags.get("custom-reward-id") == self.config["reward_id"])
        if reward:
            command, argument = "!sr", message.strip()
        if command not in PERMISSIONS or not self.commands[command]["enabled"]:
            return
        helping = not reward and argument.casefold() == "help"
        limiter = (user_id, command, helping)  # asking for help must not hold up the request that follows it
        now = time.monotonic()
        if not reward:
            if now - self.cooldown.get(limiter, float("-inf")) < (8 if command == "!sr" else 2):
                return
            if len(self.cooldown) >= 4096:
                self.cooldown.pop(next(iter(self.cooldown)))
            self.cooldown[limiter] = now
        if not reward:
            allowed = self.permissions(tags, self.commands[command]["access"], command)
            if allowed == "new":
                return self.reply("!sr", "too_new", user=user, minutes=self.limits["min_follow_minutes"])
            if not allowed:
                return f"@{user} you don't have permission to use {self.commands[command]['name']}."
        if helping:
            return self.reply(command, "help", user=user, name=self.commands[command]["name"])
        if command == "!scommands":
            names = [row["name"] for row in self.commands.values()
                     if row["enabled"] and self.permissions(tags, row["access"])]
            return self.reply(command, "list", user=user, commands=", ".join(names))
        if command == "!sr":
            return self.add(user, user_id, argument, limit=self.allowance(tags, reward))
        if command == "!pick":
            return self.pick(user, user_id, argument)
        if command in {"!sblock", "!sunblock"}:
            return self.block(command, user, argument)
        if command == "!togglesr":
            enabled = not self.state["enabled"]
            updated = self.set_requests(enabled)
            reply = self.reply(command, "changed", state="enabled" if enabled else "disabled")
            return reply if updated else reply + " The Twitch reward couldn't be updated."
        if command in {"!snext", "!splay", "!spause"}:
            path, method, key = {
                "!snext": ("next", "POST", "skipped"),
                "!splay": ("play", "PUT", "resumed"),
                "!spause": ("pause", "PUT", "paused"),
            }[command]
            self.press(path, method)
            return self.reply(command, key, user=user)
        if command == "!sversion":
            app, version = self.running_version()
            return self.reply(command, "version", app=app, version=version)
        if command == "!supdate":
            key, version = self.update_app()
            return self.reply(command, key, version=version)
        if command == "!svol":
            if argument:
                if not self.permissions(tags, "mod", command):
                    return self.reply(command, "denied", user=user)
                if not re.fullmatch(r"[0-9]{1,3}", argument) or int(argument) > 100:
                    raise ChatError(f"Use {self.commands[command]['name']} with a volume from 0 to 100.")
                volume = int(argument)
                self.volume_pending = None          # a volume typed in chat is the newest word on it
                began = None
                if self.limits["volume_fade_steps"] > 1:
                    began = self.fading[-1][1] if self.fading else (self.volume_at[0] if self.volume_at and time.monotonic() - self.volume_at[1] < VOLUME_MEMORY else None)
                    if began is None:
                        began = (self.player(max_age=30).get("device") or {}).get("volume_percent")
                self.change_volume(volume, began)
                self.volume_known = self.last_volume = (volume, time.monotonic())
                return self.reply(command, "set", volume=volume)
            volume = (self.playback().get("device") or {}).get("volume_percent")
            return self.reply(command, "current" if volume is not None else "unavailable", volume=volume)
        if command == "!playlist":
            context = self.playback().get("context") or {}
            uri = context.get("uri", "")
            match = re.fullmatch(r"spotify:playlist:([A-Za-z0-9]{22})", uri)
            if not match:
                return self.reply(command, "empty", user=user)
            ident = match.group(1)
            link = "https://open.spotify.com/playlist/" + ident
            try:
                playlist = self.cached(("playlist", ident), 3600, lambda: self.sp(
                    "/playlists/" + ident, query={"fields": "name"}))
            except ChatError:
                return self.reply(command, "link_only", user=user, url=link)
            return self.reply(command, "playing", user=user, name=playlist.get("name", "Playlist"), url=link)

        current, upcoming = self.playback_queue(fresh=command in {"!sremove", "!sdrop"})
        self.reconcile(current, upcoming)
        records = self.state["requests"]
        if command == "!song":
            if not current:
                return self.reply(command, "empty")
            record = next((row for row in records if row["uri"] == current.get("uri")), None)
            requester = f" (requested by @{record['user']})" if record else ""
            return self.reply(command, "playing", song=track_label(current), requester=requester)
        if command == "!sremove":
            record = next((row for row in reversed(records) if row["user_id"] == user_id
                           and not row.get("started") and not row.get("skip")), None)
            if not record:
                return self.reply(command, "empty", user=user)
            record["skip"] = True
            self.persist()
            self.skip_check = 0
            return self.reply(command, "removed", user=user, song=record["label"])
        skipped = {row["uri"] for row in records if row.get("skip")}
        visible = [item for item in upcoming if item["uri"] not in skipped]
        if command == "!sdrop":
            return self.drop(user, argument, visible)
        mine = {row["uri"] for row in records if row["user_id"] == user_id and not row.get("skip")}
        if command == "!next":
            if visible:
                return self.reply(command, "next", user=user, song=track_label(visible[0]))
            return self.reply(command, "empty", user=user)
        if command == "!pos":
            positions = [f"#{i} {track_label(track)}" for i, track in enumerate(visible, 1)
                         if track["uri"] in mine]
            return self.reply(command, "positions" if positions else "empty", user=user,
                              positions=" | ".join(positions))
        summary = " | ".join(f"{i}. {track_label(track)}" for i, track in enumerate(visible[:5], 1))
        return self.reply(command, "queue" if summary else "empty", queue=summary)

    def drop(self, user, argument, visible):
        """Remove someone else's song, found by its number in the list !queue shows, by who asked for it, by its link or by
        part of its name. A name that fits several songs removes none of them, because guessing could take out the wrong one."""
        if not argument:
            name = self.commands["!sdrop"]["name"]
            raise ChatError(f"Use {name} followed by @name, a queue number, a song link or part of the song's name.")
        if re.fullmatch(r"[0-9]{1,3}", argument):
            number = int(argument)
            if not 1 <= number <= len(visible):
                return self.reply("!sdrop", "no_position", user=user, number=number)
            return self.dropped(user, visible[number - 1]["uri"], track_label(visible[number - 1]))
        waiting = [row for row in self.state["requests"] if not row.get("started") and not row.get("skip")]
        mention = argument.startswith("@")
        target = argument.split()[0].lstrip("@") if mention else argument
        record = next((row for row in reversed(waiting) if row["user"].casefold() == target.casefold()), None)
        if record:
            return self.dropped(user, record["uri"], record["label"])
        if mention:
            return self.reply("!sdrop", "no_request", user=user, target=target)
        songs = {item["uri"]: track_label(item) for item in visible}
        for row in waiting:  # Spotify only lists the next few songs, so a request further back is added from our own record
            songs.setdefault(row["uri"], row["label"])
        matches, target = self.match_songs(argument, songs)
        if not matches:
            return self.reply("!sdrop", "no_match", user=user, target=short(target))
        if len(matches) > 1:
            numbers = {item["uri"]: number for number, item in enumerate(visible, 1)}
            shown = " | ".join((f"{numbers[uri]}. " if uri in numbers else "") + short(songs[uri]) for uri in matches[:3])
            return self.reply("!sdrop", "several", user=user, matches=shown)
        return self.dropped(user, matches[0], songs[matches[0]])

    def match_songs(self, argument, songs):
        """(the queued songs that fit a link or part of a name, what to call the thing that was looked for)."""
        link = external_link(argument)
        if link and link[0] == "short":
            link = external_link(resolve_short(argument))
        if link:
            service, ident = link
            if service in {"unsupported", "short"}:
                raise ChatError("I can't read that link. Try the song's name or its number in the queue.")
            info = self.cached(("link", service, ident), 3600, lambda: self.link_info(service, ident))
            heard = link_query(service, info)[1]
            said = f" {plain(heard)} "

            def named(label):
                artist, _, title = label.partition(" - ")
                return all(part and f" {part} " in said for part in (plain(artist), base_title(title)))

            return [uri for uri, label in songs.items() if named(label)], heard
        ident = track_id(argument)
        if ident:
            return [uri for uri in songs if uri == "spotify:track:" + ident], "that link"
        key = song_key(argument)
        # Accents and apostrophes are forgiven, but plain() drops other alphabets entirely, so it is only used without them.
        loose = "" if any(char.isalpha() and ord(char) > 0x2FF for char in argument) else plain(argument)
        matches = [uri for uri, label in songs.items()
                   if key in song_key(label) or (loose and f" {loose} " in f" {plain(label)} ")]
        exact = [uri for uri in matches if key in (song_key(songs[uri]), song_key(songs[uri].partition(" - ")[2]))]
        return exact or matches, argument

    def dropped(self, user, uri, label):
        self.remove_song(uri, label)
        return self.reply("!sdrop", "removed", user=user, song=label)

    def remove_song(self, uri, label=""):
        """Take a song out of the queue. Spotify has no way to remove one, so it is marked, and skipped the moment it starts, which
        is how a viewer's own !sremove and a blocked song already work. A song nobody requested gets a mark of its own."""
        found = False
        for row in self.state["requests"]:
            if row["uri"] == uri and not row.get("started"):
                row["skip"] = found = True
        if not found:
            self.state["requests"].append({"uri": uri, "label": label or uri, "user": "", "user_id": "", "created": time.time(), "skip": True})
        self.persist()
        self.skip_check = 0
        self.feed_built = float("-inf")
        self.cache.pop("queue", None)
        LOG.info("Removed from the queue: %s", label or uri)

    def skip_song(self):
        self.press("next", "POST")
        self.feed_built = float("-inf")
        LOG.info("Skipped the current song from the app.")

    def run_commands(self):
        """Do what the app has asked for. The app and the bot are separate programs, so the app leaves each request as a small
        file in the commands folder and the bot, which is the only one that talks to Spotify, picks them up here. Each is checked,
        done once and deleted, and one that is old, large or not understood is deleted without being done."""
        folder = ROOT / "commands"
        if not folder.is_dir():
            return
        for path in sorted(folder.glob("*.json"))[:20]:
            try:
                fresh = time.time() - path.stat().st_mtime < COMMAND_MAX_AGE and path.stat().st_size <= 4096
                command = json.loads(path.read_text(encoding="utf-8")) if fresh else None
            except (OSError, ValueError):
                command = None
            try:
                path.unlink()
            except OSError:
                continue
            if not isinstance(command, dict):
                continue
            action, uri = command.get("action"), command.get("uri")
            if action == "skip":
                self.skip_song()
            elif action == "remove" and isinstance(uri, str) and TRACK_URI.fullmatch(uri):
                label = command.get("label")
                self.remove_song(uri, label[:200] if isinstance(label, str) else "")

    def control_token(self):
        token = self.config.get("control_token")
        return token if isinstance(token, str) and CONTROL_TOKEN.fullmatch(token) else None

    def request_control(self, action, timeout=8):
        """Called from the feed's thread for a Stream Deck button. Spotify is only ever used by the chat thread, so the press is
        handed over and this waits for the answer. Returns the HTTP status to send back and a sentence about what happened."""
        if self.controls.qsize() >= 10:
            return 429, "Too many button presses are waiting."
        job = {"event": threading.Event(), "status": 200, "message": ""}
        self.controls.put((action, job))
        self.poke()
        if not job["event"].wait(timeout):
            return 504, "The bot was busy and did not get to that press."
        return job["status"], job["message"]

    def run_controls(self):
        while True:
            try:
                action, job = self.controls.get_nowait()
            except queue.Empty:
                return
            try:
                job["message"] = self.control(action)
            except ChatError as error:
                job["status"], job["message"] = (429 if time.time() < self.blocked_until else 502), str(error)
            except (ApiError, OSError, ValueError) as error:
                LOG.warning("Stream Deck button %s failed: %s", action, error, exc_info=True)
                job["status"], job["message"] = 502, "Spotify didn't take that."
            LOG.info("Stream Deck button %s -> %s %s", action, job["status"], job["message"])
            job["event"].set()

    def deck_status(self):
        """What a Stream Deck key shows: how long Spotify has the bot waiting, and the volume last known. It is worked out from what the
        bot already holds, so asking for it costs Spotify nothing and it is safe to ask every few seconds."""
        shown = self.last_volume and time.monotonic() - self.last_volume[1] < VOLUME_SHOWN
        return {"waiting": max(0, int(self.blocked_until - time.time())), "volume": self.last_volume[0] if shown else None}

    def control(self, action):
        """Do what a Stream Deck button asked, through the same Spotify wait as everything else."""
        if action == "volume" and self.volume_pending:
            return f"Volume {self.volume_pending[0]}%."
        if action == "volume":                      # only to learn the volume, so a key can show it before anything is pressed
            volume = (self.player(max_age=60).get("device") or {}).get("volume_percent")
            if volume is None:
                raise ChatError("Spotify hasn't reported a volume for the current device.")
            self.last_volume = (volume, time.monotonic())
            return f"Volume {volume}%."
        if action in {"next", "previous"}:
            self.press(action, "POST")
            self.feed_built = float("-inf")
            return "Skipped to the next song." if action == "next" else "Went back."
        if action in {"playpause", "play", "pause"}:
            action = self.press({"playpause": "toggle"}.get(action, action), "PUT")
            return "Playing." if action == "play" else "Paused."
        step = self.limits["volume_step"] * (1 if action == "volume-up" else -1)
        pending = self.volume_pending
        if pending:
            volume = pending[0]                     # tapping on from where the last tap got to
        elif self.fading and self.volume_at:
            volume = self.fading[-1][1]             # a fade is on its way, so tapping on from where it was going
            pending = (volume, self.volume_at[0], 0, 0)    # and the new run begins from where the fade had reached
            self.fading.clear()
        elif self.volume_known and time.monotonic() - self.volume_known[1] < VOLUME_MEMORY:
            volume = self.volume_known[0]
        else:
            volume = (self.player(max_age=10).get("device") or {}).get("volume_percent")
            if volume is None:
                raise ChatError("Spotify hasn't reported a volume for the current device.")
        wanted = max(0, min(100, volume + step))
        now = time.monotonic()
        self.volume_pending = (wanted, pending[1] if pending else volume, (pending[2] if pending else 0) + 1, now + VOLUME_SETTLE)
        self.last_volume = (wanted, now)            # the keys show it at once, though Spotify is only told when the tapping stops
        timer = threading.Timer(VOLUME_SETTLE + 0.05, self.poke)
        timer.daemon = True
        timer.start()
        return f"Volume {wanted}%."

    def send_volume(self, force=False):
        """Once the taps on a volume button have stopped for a moment, tell Spotify the volume they reached, in one request however many
        taps there were. Called by the chat thread, which is the only one that uses Spotify."""
        pending = self.volume_pending
        if not pending or (not force and time.monotonic() < pending[3]):
            return
        self.volume_pending = None
        wanted, began, taps, _ = pending
        if wanted == began:
            LOG.info("Volume buttons tapped %s times and came back to %s%%, so Spotify wasn't asked.", taps, wanted)
            return
        try:
            requests = self.change_volume(wanted, began)
        except (ChatError, ApiError, OSError) as error:
            LOG.warning("Volume taps reached %s%% but Spotify didn't take it: %s", wanted, error)
            self.last_volume = self.volume_known = None     # the keys stop showing a volume that was never set
            return
        self.volume_known = self.last_volume = (wanted, time.monotonic())    # the keys show where it is going, not each step of the way
        LOG.info("Volume taps settled: %s tap(s) took it from %s%% to %s%% in %s Spotify request(s).", taps, began, wanted, requests)

    def fade_levels(self, began, wanted, steps=None):
        """The volumes a fade goes through after the one it began at, ending on the one wanted."""
        steps = steps or self.limits["volume_fade_steps"]
        levels = []
        for number in range(1, steps + 1):
            along = number / steps
            if self.limits["volume_fade_curve"]:
                along = along * along * (3 - 2 * along)         # eases in and lands gently, so the steps are small at both ends
            level = round(began + (wanted - began) * along)
            if not levels or levels[-1] != level:
                levels.append(level)
        return levels

    def change_volume(self, wanted, began):
        """Set Spotify's volume, at once for a small change and in steps, a moment apart, for a big one so it is not jarring. The first
        step is sent now, which is where a rate limit or a refusal shows, and the rest follow from the chat thread. Returns how many
        requests it will take."""
        steps = self.limits["volume_fade_steps"]
        self.fading.clear()
        self.state.pop("volume_owed", None)                  # a newer volume is the one that counts
        if began is None or steps < 2 or abs(wanted - began) < FADE_MIN:
            self.sp("/me/player/volume", "PUT", query={"volume_percent": wanted})
            return 1
        levels = self.fade_levels(began, wanted)
        self.sp("/me/player/volume", "PUT", query={"volume_percent": levels[0]})
        now = time.monotonic()
        for number, level in enumerate(levels[1:], 1):
            self.fading.append((now + FADE_GAP * number, level))
            timer = threading.Timer(FADE_GAP * number + 0.05, self.poke)
            timer.daemon = True
            timer.start()
        return len(levels)

    def run_fade(self, force=False):
        """Send the steps of a fade that are due. Called by the chat thread."""
        self.give_back()
        while self.fading and (force or time.monotonic() >= self.fading[0][0]):
            _, level = self.fading.popleft()
            try:
                self.sp("/me/player/volume", "PUT", query={"volume_percent": level})
                self.last_volume = (self.fading[-1][1] if self.fading else level, time.monotonic())
            except (ChatError, ApiError, OSError) as error:
                LOG.warning("A volume fade stopped at %s%% because Spotify didn't take the next step: %s", (self.volume_at or (level,))[0], error)
                self.fading.clear()
                self.last_volume = self.volume_known = None
                return

    def check_removals(self):
        if time.monotonic() < self.skip_check or time.time() < self.blocked_until:
            return
        pending = [row for row in self.state["requests"] if row.get("skip")]
        if not pending:
            return
        self.skip_check = time.monotonic() + 25
        playback = self.player(max_age=0)           # Spotify is asked unless this computer says it is still the same song
        item = playback.get("item") or {}
        if not playback.get("is_playing") or not item:
            return
        match = next((row for row in pending if row["uri"] == item.get("uri")), None)
        if match:
            self.press("next", "POST")
            self.state["requests"].remove(match)
            self.persist()
            self.skip_check = time.monotonic() + 2
        else:
            remaining = max(0, (item.get("duration_ms", 0) - (playback.get("progress_ms") or 0)) / 1000)
            self.skip_check = time.monotonic() + min(60, max(5, remaining + 1))
            _, upcoming = self.playback_queue()
            self.reconcile(item, upcoming)


FEED_PORT = 8784
COMMAND_MAX_AGE = 600                   # seconds a request from the app stays good for, so an old one is never done later
TRACK_URI = re.compile(r"spotify:track:[A-Za-z0-9]{22}")


def send_command(root, command):
    """Leave a request for the bot, as one small file written whole and then put in place, so the bot never reads half of it."""
    folder = Path(root) / "commands"
    folder.mkdir(exist_ok=True)
    name = f"{time.time_ns()}-{secrets.token_hex(4)}.json"
    temporary = folder / (name + ".tmp")
    temporary.write_text(json.dumps(command), encoding="utf-8")
    os.replace(temporary, folder / name)


def fetch_queue(port, timeout=3):
    """The queue as the bot shares it, from this computer's own address. Raises OSError or ValueError when it cannot be had."""
    with urlopen(f"http://127.0.0.1:{int(port)}/queue.json", timeout=timeout) as answer:  # nosec B310  # this computer only
        data = json.loads(answer.read(2_000_000).decode("utf-8"))
    if not isinstance(data, dict):
        raise ValueError("The bot's queue was not readable.")
    return data


def start_feed(bot, port):
    """Serve /queue.json on this computer only, for the app's Queue tab. Returns the server, or None
    when it is turned off or the port is taken, because chat requests matter more than the tab."""
    class Feed(BaseHTTPRequestHandler):
        refused = refused_press = float("-inf")  # monotonic time can be small just after a computer starts, so never start from 0

        def headers_out(self, status, length=0):
            self.send_response(status)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(length))

        def answer(self, status, text, extra=()):
            body = json.dumps({"ok": status == 200, "message": text, **bot.deck_status()}).encode("utf-8")
            self.headers_out(status, len(body))
            for name, value in extra:
                self.send_header(name, value)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(body)

        def control(self, parts):
            """A Stream Deck button: /control/<the secret in the button's address>/<what to do>."""
            token = bot.control_token()
            if not token or len(parts) != 4 or not hmac.compare_digest(parts[2].encode(), token.encode()) or parts[3] not in CONTROLS + ("status",):
                if time.monotonic() - Feed.refused_press > 60:
                    Feed.refused_press = time.monotonic()
                    LOG.warning("A button press was refused because its address was wrong or its action unknown (%s). "
                                "Copy the addresses again from the Stream Deck tab.", "no secret set yet" if not token else parts[-1][:20])
                self.headers_out(404)
                self.end_headers()
                return
            if parts[3] == "status":                # worked out from what the bot holds, so no Spotify request and no log line
                self.answer(200, "")
                return
            status, text = bot.request_control(parts[3])
            self.answer(status, text, [("Retry-After", str(max(1, int(bot.blocked_until - time.time()))))] if status == 429 and bot.blocked_until > time.time() else [])

        def do_GET(self):
            path = self.path.split("?")[0]
            parts = path.split("/")
            if path != "/queue.json" and not (len(parts) > 1 and parts[1] == "control"):
                self.headers_out(404)
                self.end_headers()
                return
            if self.headers.get("Origin") or self.headers.get("Host", "").split(":")[0] not in {"127.0.0.1", "localhost"}:
                # The app asks directly. A web page, such as an OBS browser source, sends an Origin and is not served.
                if time.monotonic() - Feed.refused > 60:
                    Feed.refused = time.monotonic()
                    LOG.warning("The queue feed refused a browser (%s, from %s). It is for the app only now.",
                                self.headers.get("User-Agent", "unknown")[:80], self.headers.get("Origin") or self.headers.get("Host"))
                self.headers_out(403)
                self.end_headers()
                return
            if parts[1] == "control":
                self.control(parts)
                return
            now = time.monotonic()
            if bot.feed_asked is None or now - bot.feed_asked > FEED_IDLE:
                bot.feed = {"ok": False, "now": None, "queue": []}  # whatever is held is old, so the app waits for a fresh one
                bot.feed_reader = self.headers.get("User-Agent", "")[:60]
            bot.feed_asked = now
            body = json.dumps(bot.feed).encode("utf-8")
            self.headers_out(200, len(body))
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_args):
            pass

    if not port:
        return None
    try:
        server = ThreadingHTTPServer(("127.0.0.1", port), Feed)
    except OSError as error:
        LOG.warning("The overlay's queue feed couldn't start on port %s (%s). Chat requests are unaffected.", port, error)
        return None
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    LOG.info("Queue feed for the app: http://127.0.0.1:%s/queue.json (this computer only, and not for browsers)", server.server_address[1])
    return server


def feed_port(config):
    port = config.get("feed_port", FEED_PORT)
    if isinstance(port, bool) or not isinstance(port, int) or not 0 <= port <= 65535:
        LOG.warning("feed_port in config.json should be a whole number from 0 to 65535, so %s is used.", FEED_PORT)
        return FEED_PORT
    return port


def serve_chat(bot, stopped=None, tasks=None, status=None, feed=True):
    """Listen to chat and answer it, until `stopped` is set. Another program that hosts the bot, as Stream Machine does,
    can stop it that way, hand it jobs to do between commands through `tasks` (so that Spotify is only ever used by one
    thread), hear how the connection is doing through `status`, and serve the queue itself instead of `feed`."""
    stopped = stopped or threading.Event()
    status = status or (lambda state, detail="": None)
    line_open = []
    LOG.info("Song Requests %s on Python %s, %s, in %s", updater.read_version(ROOT), platform.python_version(),
             platform.platform(), ROOT)
    LOG.info("Settings: %s", ", ".join(f"{key}={value}" for key, value in bot.limits.items()))
    LOG.info("Commands on: %s. Off: %s. Channel Points reward: %s. Requests %s. Waiting in the bot's list: %s.",
             ", ".join(row["name"] for row in bot.commands.values() if row["enabled"]) or "none",
             ", ".join(row["name"] for row in bot.commands.values() if not row["enabled"]) or "none",
             "set" if bot.config.get("reward_id") else "not used", "on" if bot.state["enabled"] else "off",
             sum(1 for row in bot.state["requests"] if not row.get("started")))
    if bot.blocked_until > time.time():
        LOG.warning("Spotify had asked the bot to wait, and it still has %s to go.", format_wait(bot.blocked_until - time.time()))
    if local_player.available() and bot.limits["local_control"]:
        LOG.info("Spotify on this computer will be used for play, pause, skip and the song playing, and Spotify's web service for the rest.")
        if bot.local_ready():
            threading.Thread(target=bot.local.get_ready, daemon=True, name="local-spotify-start").start()
    else:
        LOG.info("Spotify's web service is used for everything%s.",
                 "" if local_player.available() else ", because Spotify on this computer can only be used on Windows")
    if feed:
        start_feed(bot, feed_port(bot.config))
    identity = bot.identity
    channel = "#" + identity["login"]
    events = queue.Queue(maxsize=100)

    def hang_up():
        stopped.wait()
        for connection in line_open[-1:]:
            try:
                connection.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
    def wake():
        try:
            events.put_nowait(None)         # nothing to say, only to end the one second wait so a button press is done at once
        except queue.Full:
            pass
    bot.poke = wake
    bot.stop = stopped.set

    def handle_events():
        while not stopped.is_set():
            try:
                event = events.get(timeout=1)
            except queue.Empty:
                event = None
            while tasks is not None and not tasks.empty():
                try:
                    tasks.get_nowait()()
                except (Exception, SystemExit) as error:
                    LOG.warning("Couldn't do what the app asked: %s", error)
            try:
                bot.reload_settings()
            except Exception as error:
                LOG.warning("Couldn't reload settings: %s", error)
            try:
                bot.run_controls()
                bot.send_volume()
                bot.run_fade()
            except Exception as error:
                LOG.warning("Couldn't do what a Stream Deck button asked: %s", error)
            try:
                bot.run_commands()
            except Exception as error:
                LOG.warning("Couldn't do what the app asked: %s", error)
            try:
                bot.refresh_feed()
            except Exception as error:
                LOG.warning("Couldn't refresh the overlay's queue: %s", error)
            if event:
                tags, user, message, respond = event
                try:
                    reply = bot.handle(tags, user, message)
                except ChatError as error:
                    reply = f"@{user} {error}"
                except (ApiError, OSError, ValueError) as error:
                    LOG.warning("Command failed (%s said %r): %s", user, message[:80], error, exc_info=True)
                    reply = f"@{user} the bot couldn't complete that. Please try again shortly."
                except (Exception, SystemExit) as error:
                    # Anything unexpected must not end this thread, or chat would go quiet.
                    LOG.exception("Unexpected error in a command (%s said %r): %s", user, message[:80], error)
                    reply = f"@{user} the bot couldn't complete that. Please try again shortly."
                LOG.info("%s said %r -> %s", user, message[:80], (reply or "(no reply)")[:300])
                if reply:
                    try:
                        clean = " ".join(reply.splitlines()).replace("\x01", "").replace("\0", "")
                        if clean.startswith("/me "):
                            body = clean[4:].encode()[:420].decode("utf-8", "ignore")
                            clean = "\x01ACTION " + body + "\x01"
                        else:
                            clean = clean.encode()[:430].decode("utf-8", "ignore")
                        respond(f"PRIVMSG {channel} :{clean}")
                    except OSError:
                        LOG.info("Chat disconnected before the reply could be sent.")
                # Something that has to wait until chat has been answered, such as restarting.
                after, bot.after_reply = bot.after_reply, None
                if after:
                    after()
            try:
                bot.check_removals()
            except (Exception, SystemExit) as error:
                LOG.warning("Removal check paused: %s", error)

    worker = threading.Thread(target=handle_events, daemon=True)
    worker.start()
    threading.Thread(target=hang_up, daemon=True).start()
    retry = 2
    while not stopped.is_set():
        try:
            token = bot.twitch.access()
            checked = request("https://id.twitch.tv/oauth2/validate",
                              headers={"Authorization": "OAuth " + token})
            if checked.get("user_id") != identity["user_id"]:
                raise SystemExit("Twitch authorization changed. Run setup again.")
            reconnect_at = time.monotonic() + min(3000, max(60, checked["expires_in"] - 60))
            raw = socket.create_connection(("irc.chat.twitch.tv", 6697), timeout=15)
            secure = ssl.create_default_context()
            secure.minimum_version = ssl.TLSVersion.TLSv1_2
            with secure.wrap_socket(raw, server_hostname="irc.chat.twitch.tv") as sock:
                line_open[:] = [sock]
                if stopped.is_set():
                    break
                sock.settimeout(420)
                lock = threading.Lock()

                def send(line, connection=sock, write_lock=lock):
                    with write_lock:
                        connection.sendall((line + "\r\n").encode())

                send("PASS oauth:" + token)
                send("NICK " + identity["login"])
                send("CAP REQ :twitch.tv/tags twitch.tv/commands")
                send("JOIN " + channel)
                with sock.makefile("rb") as lines:
                    for raw_line in lines:
                        if time.monotonic() >= reconnect_at:
                            break
                        line = raw_line.decode("utf-8", "replace").rstrip("\r\n")
                        if line.startswith("PING "):
                            send("PONG " + line[5:])
                        if " 001 " in line:
                            LOG.info("Connected to Twitch chat as %s.", identity["login"])
                            status("connected")
                            retry = 2
                        if line.endswith(" :Login authentication failed"):
                            raise SystemExit("Twitch login failed. Run setup and authorize again.")
                        if line.endswith(" RECONNECT"):
                            break
                        match = re.match(r"@(\S+) :([A-Za-z0-9_]+)![^ ]+ PRIVMSG (#[A-Za-z0-9_]+) :(.*)", line)
                        if not match or match[3].casefold() != channel:
                            continue
                        tags = dict(part.split("=", 1) for part in match[1].split(";") if "=" in part)
                        command = match[4].strip().partition(" ")[0].casefold()
                        reward = bot.config.get("reward_id")
                        if command not in bot.chat_commands and not (reward and tags.get("custom-reward-id") == reward):
                            continue
                        try:
                            events.put_nowait((tags, match[2], match[4], send))
                        except queue.Full:
                            LOG.warning("Chat command backlog full.")
        except (OSError, ApiError, ValueError) as error:
            if not stopped.is_set():
                LOG.warning("Twitch chat disconnected: %s", error)
                status("retrying", str(error))
        stopped.wait(retry)
        retry = min(60, 2 * retry)
    worker.join(timeout=10)


def saved_wait():
    """Seconds left of a wait the bot is serving because Spotify rate-limited it, 0 when there is none. The bot keeps it in its
    state file, and this only reads it, because the bot is a separate program that may be writing that file."""
    try:
        return max(0.0, float(read_json(ROOT / "request-state.json", {}).get("blocked_until", 0)) - time.time())
    except (ValueError, TypeError, OSError, AttributeError):
        return 0.0


def block_links(spotify, links, say=print):
    """Add pasted Spotify track links to the blocked list. Needs only the Spotify sign-in, so the app can
    run it while the bot is running, and the bot reads the list afresh for every request. It stops asking Spotify
    while the bot is waiting out a rate limit, and when Spotify rate-limits it, because those requests count too."""
    rows = read_blacklist()
    for link in links:
        try:
            ident = track_id(link.strip())
        except ChatError:
            say(f"Not a Spotify track link: {link.strip()[:80]}")
            continue
        left = saved_wait()
        if left:
            say(f"Spotify has asked the bot to wait {format_wait(left)}, so the rest weren't looked up. Try again after that.")
            LOG.warning("Blocking links stopped: Spotify has asked for a wait and %s is left.", format_wait(left))
            break
        try:
            track = spotify.api(f"{SPOTIFY}/tracks/{ident}")
        except ApiError as error:
            if error.status == 429:
                told = retry_after(error.headers) or 60
                say(f"Spotify is rate-limiting requests, so the rest weren't looked up. Try again in {format_wait(told)}.")
                LOG.warning("Blocking links stopped: Spotify rate-limited the lookup and asked for %s.",
                            f"{told}s" if retry_after(error.headers) else "no particular time")
                break
            say(f"Spotify couldn't look that one up ({error}).")
            continue
        except OSError as error:
            say(f"Spotify couldn't look that one up ({error}).")
            continue
        label = track_label(track)
        if any(row.get("uri") == track["uri"] for row in rows):
            say(f"Already blocked: {label}")
            continue
        rows.append({"uri": track["uri"], "label": label})
        say(f"Blocked: {label}")
    save_json(BLACKLIST, rows)


# ---------------------------------------------------------------------------------------------------------------------
# Shortcuts: a desktop icon and a place in the Start menu (Windows), the applications menu (Linux) or the Applications
# folder (Mac). Each is a small file that starts the launcher, so an update never breaks one, and each carries a marker so
# removing them only ever removes what this made.

MARKER = "SongRequestsShortcut"


def file_name(name):
    """The app's name made safe to use as a file name."""
    return re.sub(r"[^\w .-]+", "", name).strip() or "Song Requests"


def launch_command(root, python=None, windows=None):
    """The Python and the launcher a shortcut starts. On Windows pythonw is used, so no black console window opens."""
    python = Path(python or sys.executable)
    if (os.name == "nt" if windows is None else windows) and python.with_name("pythonw.exe").exists():
        python = python.with_name("pythonw.exe")
    return str(python), str(Path(root) / "launcher.py")


def quote_exec(value):
    r"""A value as one argument of a .desktop file's Exec line: in double quotes, with backslash, quote, backtick and dollar
    escaped, and % doubled. A .desktop file reads its text for escapes first, so each backslash is doubled as well."""
    escaped = re.sub(r'(["`$\\])', r"\\\1", value).replace("%", "%%")
    return '"' + escaped.replace("\\", "\\\\") + '"'


def desktop_entry(name, python, launcher, root, icon, comment="Song requests for Twitch and Spotify"):
    return "\n".join(["[Desktop Entry]", "Type=Application", f"Name={name}", f"Comment={comment}",
                      f"Exec={quote_exec(python)} {quote_exec(launcher)}", f"Path={root}", f"Icon={icon}", "Terminal=false",
                      "Categories=AudioVideo;Audio;", f"X-{MARKER}=1", ""])


def quote_sh(value):
    return "'" + value.replace("'", "'\\''") + "'"


def mac_script(python, launcher, root):
    return f"#!/bin/sh\ncd {quote_sh(str(root))} || exit 1\nexec {quote_sh(python)} {quote_sh(launcher)}\n"


def mac_plist(name):
    from xml.sax.saxutils import escape
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" '
            '"http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n'
            f"  <key>CFBundleName</key><string>{escape(name)}</string>\n  <key>CFBundleDisplayName</key><string>{escape(name)}</string>\n"
            "  <key>CFBundleExecutable</key><string>run</string>\n"
            f"  <key>CFBundleIdentifier</key><string>app.{re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-') or 'song-requests'}</string>\n"
            "  <key>CFBundlePackageType</key><string>APPL</string>\n  <key>CFBundleIconFile</key><string>icon</string>\n"
            f"  <key>{MARKER}</key><true/>\n</dict>\n</plist>\n")


def windows_script(kind):
    """PowerShell that makes the shortcut. Everything it needs is passed in the environment, so no name or path is ever
    pasted into the script, whatever characters it holds."""
    folder = "DesktopDirectory" if kind == "desktop" else "Programs"
    return ("$d = [Environment]::GetFolderPath('" + folder + "'); "
            "$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d ($env:SR_NAME + '.lnk'))); "
            "$s.TargetPath = $env:SR_TARGET; $s.Arguments = '\"' + $env:SR_ARGS + '\"'; $s.WorkingDirectory = $env:SR_ROOT; "
            "if (Test-Path $env:SR_ICON) { $s.IconLocation = $env:SR_ICON }; $s.Description = $env:SR_NAME; $s.Save(); "
            "Write-Output (Join-Path $d ($env:SR_NAME + '.lnk'))")


def run_quietly(command, **kwargs):
    return subprocess.run(command, capture_output=True, text=True, timeout=30, check=False,
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0), **kwargs)


def linux_folders(home):
    """The applications menu's folder and the Desktop folder, for this home. The Desktop is read from the person's
    user-dirs.dirs, where Linux keeps it, since it is not always called Desktop, or in English."""
    home = Path(home)
    data = Path(os.environ.get("XDG_DATA_HOME") or home / ".local" / "share")
    desktop = home / "Desktop"
    try:
        for line in (home / ".config" / "user-dirs.dirs").read_text(encoding="utf-8").splitlines():
            found = re.match(r'\s*XDG_DESKTOP_DIR\s*=\s*"([^"]+)"', line)
            if found:
                chosen = Path(found.group(1).replace("$HOME", str(home)))
                desktop = chosen if chosen != home else desktop
    except OSError:
        pass
    return data / "applications", desktop


def where_names():
    """What the second shortcut is called on this computer, for the button's words."""
    if os.name == "nt":
        return "Start menu"
    return "Applications folder" if sys.platform == "darwin" else "applications menu"


def create_shortcut(kind, name, root, home=None, comment="Song requests for Twitch and Spotify"):
    """Make the shortcut: kind is "desktop" or "menu". Returns the path made. Raises OSError, or RuntimeError with a plain reason."""
    root, home, name = Path(root), Path(home or Path.home()), file_name(name)
    python, launcher = launch_command(root)
    png, ico = root / "icon.png", root / "icon.ico"
    if os.name == "nt":
        env = {**os.environ, "SR_NAME": name, "SR_TARGET": python, "SR_ARGS": launcher, "SR_ROOT": str(root), "SR_ICON": str(ico)}
        done = run_quietly(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", windows_script(kind)], env=env)
        if done.returncode != 0:
            raise RuntimeError((done.stderr or "Windows could not make the shortcut.").strip()[:200])
        return done.stdout.strip()
    if sys.platform == "darwin":
        applications = home / "Applications" if kind == "menu" else home / "Desktop"
        bundle = home / "Applications" / f"{name}.app"
        if kind == "menu" or not bundle.exists():
            make_mac_app(bundle, name, python, launcher, root, png)
        if kind == "menu":
            return str(bundle)
        link = applications / f"{name}.app"
        if link.is_symlink() or link.exists():
            if not link.is_symlink():
                raise RuntimeError(f"{link} is already there and is not a shortcut, so it was left alone.")
            link.unlink()
        applications.mkdir(parents=True, exist_ok=True)
        link.symlink_to(bundle)
        return str(link)
    menu, desktop = linux_folders(home)
    folder = menu if kind == "menu" else desktop
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / (re.sub(r"\s+", "-", name.lower()) + ".desktop")
    path.write_text(desktop_entry(name, python, launcher, str(root), str(png), comment), encoding="utf-8")
    path.chmod(0o755)
    if kind == "desktop":
        try:
            run_quietly(["gio", "set", str(path), "metadata::trusted", "true"])    # so GNOME runs it when it is double-clicked
        except (OSError, subprocess.SubprocessError):
            pass
    return str(path)


def make_mac_app(bundle, name, python, launcher, root, png):
    macos, resources = bundle / "Contents" / "MacOS", bundle / "Contents" / "Resources"
    macos.mkdir(parents=True, exist_ok=True)
    resources.mkdir(parents=True, exist_ok=True)
    (bundle / "Contents" / "Info.plist").write_text(mac_plist(name), encoding="utf-8")
    run = macos / "run"
    run.write_text(mac_script(python, launcher, root), encoding="utf-8")
    run.chmod(0o755)
    if png.is_file() and shutil.which("sips") and shutil.which("iconutil"):
        try:                                   # the picture, in the sizes a Mac wants. Without it the app simply has a plain icon.
            icons = resources / "icon.iconset"
            icons.mkdir(exist_ok=True)
            for size in (16, 32, 64, 128, 256):
                run_quietly(["sips", "-z", str(size), str(size), str(png), "--out", str(icons / f"icon_{size}x{size}.png")])
            run_quietly(["iconutil", "-c", "icns", str(icons), "-o", str(resources / "icon.icns")])
            shutil.rmtree(icons, ignore_errors=True)
        except (OSError, subprocess.SubprocessError):
            pass


def shortcut_paths(name, home=None):
    """Where this computer's shortcuts for the app would be, for removing them."""
    home, name = Path(home or Path.home()), file_name(name)
    if os.name == "nt":
        return []                              # found by asking Windows, in remove_shortcuts
    if sys.platform == "darwin":
        return [home / "Desktop" / f"{name}.app", home / "Applications" / f"{name}.app"]
    menu, desktop = linux_folders(home)
    slug = re.sub(r"\s+", "-", name.lower()) + ".desktop"
    return [menu / slug, desktop / slug]


def remove_shortcuts(name, home=None):
    """Remove the shortcuts this made, and only those: each is checked for its marker first. Returns how many were removed."""
    removed, name = 0, file_name(name)
    if os.name == "nt":
        script = ("$n = 0; foreach ($f in 'DesktopDirectory', 'Programs') { $p = Join-Path ([Environment]::GetFolderPath($f)) "
                  "($env:SR_NAME + '.lnk'); if (Test-Path $p) { Remove-Item $p; $n++ } }; Write-Output $n")
        done = run_quietly(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script], env={**os.environ, "SR_NAME": name})
        return int(done.stdout.strip() or 0) if done.stdout.strip().isdigit() else 0
    for path in shortcut_paths(name, home):
        try:
            if sys.platform == "darwin":
                if path.is_symlink():
                    path.unlink()
                    removed += 1
                elif (path / "Contents" / "Info.plist").is_file() and MARKER in (path / "Contents" / "Info.plist").read_text(encoding="utf-8"):
                    shutil.rmtree(path)
                    removed += 1
            elif path.is_file() and MARKER in path.read_text(encoding="utf-8", errors="replace"):
                path.unlink()
                removed += 1
        except OSError:
            continue
    return removed


def main():
    parser = argparse.ArgumentParser(description="Local Twitch song requests for Spotify")
    parser.add_argument("action", choices=("run", "setup", "create-reward", "connect-spotify",
                                           "connect-twitch", "check", "block-links"), nargs="?", default="run")
    parser.add_argument("links", nargs="*")
    parser.add_argument("--reward-title", default="Spotify Song Request")
    parser.add_argument("--reward-cost", type=int, default=500)
    args = parser.parse_args()
    config_path = ROOT / "config.json"
    protect_files()
    config = read_json(config_path, {})
    if args.action == "connect-spotify":
        if not config.get("spotify_client_id"):
            parser.error("Enter your Spotify Client ID first.")
        OAuth("spotify", config).login()
        print("Spotify authorization saved.")
        return
    if args.action == "connect-twitch":
        if not config.get("twitch_client_id") or not config.get("twitch_client_secret"):
            parser.error("Enter your Twitch Client ID and Client Secret first.")
        twitch = OAuth("twitch", config)
        twitch.login()
        identity = request("https://id.twitch.tv/oauth2/validate",
                           headers={"Authorization": "OAuth " + twitch.access()})
        expected = config.get("channel", "").lower()
        if expected and expected != identity.get("login"):
            raise SystemExit(f"Twitch authorized @{identity.get('login', '?')}. "
                             f"Sign in as @{expected} and connect again.")
        print(f"Twitch authorized as @{identity['login']}.")
        return
    if args.action == "block-links":
        block_links(OAuth("spotify", config), args.links)
        return
    if not all(config.get(key) for key in ("spotify_client_id", "twitch_client_id", "twitch_client_secret")):
        parser.error("Copy config.example.json to config.json and complete the three app fields.")
    spotify, twitch = OAuth("spotify", config), OAuth("twitch", config)
    if args.action == "setup":
        print("Authorize Spotify in your browser.")
        spotify.login()
        print("Authorize Twitch as the channel owner in your browser.")
        twitch.login()
    token = twitch.access()
    identity = request("https://id.twitch.tv/oauth2/validate",
                       headers={"Authorization": "OAuth " + token})
    if identity.get("client_id") != twitch.client_id or not identity.get("user_id"):
        raise SystemExit("Twitch login does not match config. Run setup again.")
    expected = config.get("channel", "").lower()
    if expected and expected != identity["login"]:
        raise SystemExit("Twitch login does not match the configured channel. Run setup again.")
    bot = Bot(config, spotify, twitch, identity)
    if args.action == "setup":
        print(f"Connected to Twitch as {identity['login']}. Spotify sign-in saved.")
    elif args.action == "check":
        print(f"Twitch token valid for @{identity['login']}.")
        playback = bot.playback(fresh=True)
        if playback.get("device"):
            print(f"Spotify playback access OK. Device: {playback['device'].get('name', 'Unknown')}.")
        else:
            print("Spotify playback access OK. Start a song in Spotify to activate your device.")
    elif args.action == "create-reward":
        if config.get("reward_id"):
            raise SystemExit("A reward is already configured. Remove its ID only if intentionally replacing it.")
        data = bot.reward("POST", body={
            "title": args.reward_title, "cost": args.reward_cost,
            "prompt": "Enter a Spotify track link or Artist - Title.",
            "is_user_input_required": True, "is_paused": not bot.state["enabled"],
        })
        config["reward_id"] = data["data"][0]["id"]
        save_json(config_path, config, private=True)
        print("Channel Points reward created and configured.")
    else:
        spotify.access()
        serve_chat(bot)
        if bot.restart_wanted:
            raise SystemExit(UPDATE_EXIT)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", handlers=[
        logging.StreamHandler(),
        logging.handlers.RotatingFileHandler(ROOT / "bot.log", maxBytes=500_000, backupCount=2,
                                             encoding="utf-8"),
    ])
    try:
        main()
    except KeyboardInterrupt:
        print("\nSong Request Bot stopped.")
    except (ApiError, URLError) as error:
        raise SystemExit(f"Connection failed: {error}") from None
    except (ChatError, ValueError) as error:
        raise SystemExit(str(error)) from None
