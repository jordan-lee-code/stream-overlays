"""What a moderator with full access may see and do through their link: set up and run the overlays and support the
streamer while live, without ever being handed anything that is as good as a password, and without reaching the parts
that decide who the app is signed in as, who may get in, or what happens to the computer.

It is a list of what is allowed. Anything not on it is refused, so something added to the app later is closed to
moderators until somebody decides otherwise."""
import re

# Overlay settings that hold a key or sign-in of somebody's.
SECRETS = ("lastfmKey", "pearToken", "spotifyClientId", "spotifyRefreshToken", "decapiToken", "serverKey")
SECRET = re.compile(r"token|secret|password|jwt", re.I)
STORED = re.compile(r"token|secret|password|jwt|spotify", re.I)
# Where an overlay sends its key. Left to the streamer, or changing it would deliver the key to somewhere else.
PINNED = ("serverUrl",)

NAME = r"[A-Za-z0-9_-]+"
GET = [r"assets/.+", rf"web/[a-z]+\.(js|css)", "dock", r"icon\.png", r"queue\.json", r"trims\.json", r"card/[a-z0-9-]+\.png", rf"speech/{NAME}", rf"overlay/{NAME}/widget\.(js|css)",
       rf"try/{NAME}", rf"o/{NAME}", rf"c/{NAME}", "games/(wheel|lie)/state", rf"api/canvases/{NAME}", rf"api/fields/{NAME}", rf"api/overlays/{NAME}", "api/store/[^/]+",
       "api/(state|activity|themes|songs|control|chatbot|history|actions|ready|stream|speech|points|walkons|tally|hypetrain|sounds|moderation|stream/chat|totals|assets|shoutouts|commands|loyalty|bitalerts|follows|thanks|lobby|ads|values)"]
POST = [rf"api/canvases(/{NAME})?", "api/overlays", rf"api/overlays/{NAME}", rf"api/overlays/{NAME}/(button|follow|import|again)", "api/totals(/preview)?", "api/themes(/default)?",
        "api/control/(press|command|replay|say|shout|songbot|requests|music|chatbot|alerts|walkons|marker|clip|reward|sound|quiet|sounds)",
        "api/songs/(queue|block|unblock|settings)", "api/chatbot(/(reset|preview|stock|variable|shoutout|quote))?", "api/history/(report|trends|sheet)",
        "api/actions(/test)?", "api/ready", "api/shoutouts", "api/loyalty/(redeems|test|request|give|set|forget)", "api/bitalerts(/(test|replay|control|options))?",
        "api/sounds(/command)?", "api/stop", "api/follows", "api/thanks", "api/clip", "api/goals", "api/ads/snooze", "api/lobby(/act)?", "api/moderation", "api/stream/(chat|clear)", "api/speech(/try)?", "api/points(/give)?", "api/walkons(/(test|again))?", "api/tally(/bits)?",
        "api/stream/(info|categories|poll(/end)?|prediction(/(lock|resolve|cancel))?)"]      # never an ad
DELETE = [rf"api/themes/{NAME}", rf"api/canvases/{NAME}"]
SONG_SETTINGS = ("commands", "limits")       # not which Spotify application it uses, nor the reward


def allows(rules, parts):
    if any("/" in part for part in parts):          # an encoded slash is never part of an address a moderator uses
        return False
    path = "/".join(parts)
    return any(re.fullmatch(rule, path) for rule in rules)


def secret(name):
    return name in SECRETS or bool(SECRET.search(name))


def without_secrets(values):
    return {k: v for k, v in (values or {}).items() if not secret(k)}


def kept_back(name):
    return secret(name) or name in PINNED


def hidden_fields(fields):
    """An overlay's settings as a moderator is shown them: the private ones are there for the overlay, and not to be seen
    or changed."""
    return {k: ({"type": "hidden", "value": "", "label": "Private"} if kept_back(k) else v) for k, v in fields.items()}


def scrubbed(value):
    """What an overlay keeps, with anything that looks like a sign-in taken out, however deep."""
    if isinstance(value, dict):
        return {k: scrubbed(v) for k, v in value.items() if not STORED.search(str(k))}
    if isinstance(value, list):
        return [scrubbed(v) for v in value]
    return value


def keeping_secrets(sent, current):
    """Settings a moderator is saving, with the private ones left exactly as the streamer has them."""
    kept = {k: v for k, v in (sent or {}).items() if not kept_back(k)}
    kept.update({k: v for k, v in (current or {}).items() if kept_back(k)})
    return kept


def state(full):
    """The app's state with everything private left out."""
    out = {key: full[key] for key in ("overlays", "library", "variants", "events", "songs", "goal", "live", "report", "port",
                                      "emotes", "stage", "menu", "restored") if key in full}
    twitch = full["twitch"]
    out["twitch"] = {"signedIn": twitch["signedIn"], "name": twitch["name"], "login": twitch.get("login", ""),
                     "problem": twitch["problem"], "clientId": "", "code": None}
    out["tips"] = {name: {"set": tip["set"], "state": tip.get("state", "")} for name, tip in full["tips"].items()}
    out["kofi"] = {"port": None, "problem": ""}
    out["blerp"] = {"on": full["blerp"]["on"], "name": full["blerp"]["name"], "last": ""}
    out["tangia"] = {"url": "", "path": "", "last": ""}
    out["update"] = {"state": full["update"].get("state"), "latest": full["update"].get("latest"), "version": full["update"]["version"]}
    out["mod"] = {"on": False}
    out["window"] = {"close": "taskbar", "own": False, "taskbar": False}
    out["shortcuts"] = {"desktop": None, "menu": None}
    out["startup"] = {"on": False, "script": ""}
    out["tunnels"] = {}
    out["setup"] = {"offer": False}
    out["remote"] = True
    return out


LOGIN = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Stream Machine</title><link rel="stylesheet" href="/web/control.css"></head>
<body><p id="said" role="status">Opening.</p><script src="/web/modlogin.js"></script></body></html>
"""
