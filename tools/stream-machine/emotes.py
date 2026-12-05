"""Emotes from 7TV, BetterTTV and FrankerFaceZ, so chat on stream shows what chat sees. Each is off until switched on, since
asking those services tells them which channel is asking."""
import re
import threading

import twitch

SERVICES = ("7tv", "bttv", "ffz")
EMOTE_ID = re.compile(r"^[A-Za-z0-9]{1,40}$")


def entry(service, name, small, middle, large):
    return str(name), {"type": service, "name": str(name), "urls": {"1": small, "2": middle, "4": large}}


def seven(data):
    """A 7TV emote set, or a channel's answer that holds one."""
    found = []
    for item in ((data or {}).get("emote_set") or data or {}).get("emotes") or []:
        ident = str(item.get("id", ""))
        if EMOTE_ID.match(ident) and item.get("name"):
            base = f"https://cdn.7tv.app/emote/{ident}"
            found.append(entry("7tv", item["name"], base + "/1x.webp", base + "/2x.webp", base + "/4x.webp"))
    return found


def better(data):
    """BetterTTV's global list, or a channel's two lists."""
    items = data if isinstance(data, list) else ((data or {}).get("channelEmotes") or []) + ((data or {}).get("sharedEmotes") or [])
    found = []
    for item in items:
        ident = str(item.get("id", ""))
        if EMOTE_ID.match(ident) and item.get("code"):
            base = f"https://cdn.betterttv.net/emote/{ident}"
            found.append(entry("bttv", item["code"], base + "/1x", base + "/2x", base + "/3x"))
    return found


def franker(data, wanted=None):
    """FrankerFaceZ's sets: every one a room's answer holds, or for the global answer only those meant for everybody."""
    data = data or {}
    found = []
    for ident, group in (data.get("sets") or {}).items():
        if wanted is not None and int(ident) not in wanted:
            continue
        for item in group.get("emoticons") or []:
            urls = {k: v if str(v).startswith("https:") else "https:" + str(v) for k, v in (item.get("urls") or {}).items()}
            if item.get("name") and urls.get("1", "").startswith("https://"):
                found.append(entry("ffz", item["name"], urls["1"], urls.get("2", urls["1"]), urls.get("4", urls["1"])))
    return found


ADDRESSES = {
    "7tv": (("https://7tv.io/v3/emote-sets/global", seven), ("https://7tv.io/v3/users/twitch/{}", seven)),
    "bttv": (("https://api.betterttv.net/3/cached/emotes/global", better),
             ("https://api.betterttv.net/3/cached/users/twitch/{}", better)),
    "ffz": (("https://api.frankerfacez.com/v1/set/global", lambda d: franker(d, set((d or {}).get("default_sets") or []))),
            ("https://api.frankerfacez.com/v1/room/id/{}", franker)),
}


def fetch(url):
    return twitch.request(url, headers={"User-Agent": "StreamMachine", "Accept": "application/json"})


class Emotes:
    def __init__(self, settings, account, get=fetch):
        self.settings, self.account, self.get = settings, account, get
        self.found, self.note = {}, ""
        self.wake, self.stopped = threading.Event(), threading.Event()

    def chosen(self):
        saved = self.settings.get("emotes", {})
        return {service: saved.get(service) is True for service in SERVICES}

    def choose(self, sent):
        self.settings.set("emotes", {service: sent.get(service) is True for service in SERVICES})
        self.wake.set()

    def status(self):
        return dict(self.chosen(), count=len(self.found), note=self.note)

    def refresh(self):
        user = self.account.saved().get("user_id", "")
        found, failed = {}, []
        for service, on in self.chosen().items():
            if not on:
                continue
            for address, read in ADDRESSES[service]:
                if "{}" in address and not user:
                    continue
                try:
                    found.update(read(self.get(address.format(user))))      # the channel's own come after, and win
                except twitch.TwitchError as error:
                    if error.status != 404:                                 # a channel with none there
                        failed.append(service)
                except (ValueError, TypeError, KeyError, AttributeError):
                    failed.append(service)
        self.found = found
        self.note = f"Could not reach {', '.join(sorted(set(failed)))}." if failed else ""

    def add_to(self, data):
        """Name the extra emotes in a chat message, the way an overlay finds ones that have no position."""
        if not self.found:
            return
        have = {e.get("name") for e in data.get("emotes") or []}
        for word in dict.fromkeys(str(data.get("text", "")).split()):
            if word in self.found and word not in have:
                data.setdefault("emotes", []).append(dict(self.found[word]))

    def run(self):
        seen = None
        while not self.stopped.is_set():
            self.wake.clear()
            self.refresh()
            seen = (self.account.saved().get("user_id"), self.chosen())
            for _ in range(360):                       # again in an hour, or sooner if something changes
                if self.wake.wait(10) or (self.account.saved().get("user_id"), self.chosen()) != seen:
                    break
                if self.stopped.is_set():
                    return

    def start(self):
        threading.Thread(target=self.run, daemon=True).start()
