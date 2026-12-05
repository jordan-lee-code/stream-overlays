"""Looking after chat: links, shouting, long runs of one character and words that are not welcome. Everything is off until it
is switched on. Moderators and the streamer are never touched, and VIPs and subscribers can be left alone too.

A message that breaks a rule is removed. Someone who keeps on can be given a short time out."""
import re
import threading
import time

from twitch import TwitchError

DEFAULTS = {"on": False, "links": True, "allowed": "twitch.tv, clips.twitch.tv", "caps": False, "capsPercent": 70, "capsLength": 15,
            "repeats": False, "repeatCount": 12, "words": "", "vips": True, "subs": False, "warn": True,
            "strikes": 3, "timeout": 60}
NUMBERS = {"capsPercent": (40, 100, "share of capitals"), "capsLength": (5, 500, "letters before capitals are counted"),
           "repeatCount": (5, 100, "repeats allowed"), "strikes": (0, 20, "removals before a time out"),
           "timeout": (1, 86400, "seconds of a time out")}
SWITCHES = ("on", "links", "caps", "repeats", "vips", "subs", "warn")
ENDINGS = "com|net|org|gg|tv|ly|io|co|me|xyz|info|link|app|uk|de|ru|fr|nl|ca|au|us|live|shop|site|online|top|biz"
LINK = re.compile(rf"(?:https?://|www\.)\S+|\b(?:[a-z0-9-]+\.)+(?:{ENDINGS})\b(?:/\S*)?", re.I)
PERMIT = 90                       # seconds !permit allows a link for
REMEMBERED = 600                  # seconds a removal counts towards a time out
WARNED = 30                       # seconds between two warnings to the same person
WHY = {"links": "please ask before posting links", "caps": "easy on the capitals, please",
       "repeats": "please don't repeat characters like that", "words": "that isn't welcome here"}
SIGN_IN_AGAIN = "Sign out of Twitch and sign in again, so the app is allowed to look after chat."


def host(link):
    return re.sub(r"^(https?://)?(www\.)?", "", link.lower()).split("/")[0].split("?")[0].split(":")[0]


def listed(text):
    return [w.strip().lower() for w in re.split(r"[,\n]", str(text)) if w.strip()]


def broken(config, text, typed):
    """Which rule a message breaks, or "". `typed` is the message without its emotes, whose names are often in capitals."""
    low = " ".join(text.lower().split())
    for phrase in listed(config["words"]):
        if re.search(rf"(?<!\w){re.escape(phrase)}(?!\w)", low):
            return "words"
    if config["links"]:
        allowed = [host(a) for a in listed(config["allowed"])]
        for found in LINK.finditer(typed):
            where = host(found.group(0))
            if not any(where == a or where.endswith("." + a) for a in allowed):
                return "links"
    if config["caps"]:
        letters = [c for c in typed if c.isalpha()]
        if len(letters) >= config["capsLength"] and 100 * sum(c.isupper() for c in letters) >= config["capsPercent"] * len(letters):
            return "caps"
    if config["repeats"] and re.search(rf"(\S)\1{{{config['repeatCount']},}}", typed):
        return "repeats"
    return ""


class Moderation:
    def __init__(self, account, settings, say, clock=time.time, later=None):
        self.account, self.settings, self.say, self.clock = account, settings, say, clock
        self.later = later or self.soon
        self.lock = threading.Lock()
        self.strikes, self.permits, self.warned = {}, {}, {}
        self.removed = []             # the last few, so the streamer can see what was taken down
        self.problem = ""

    @staticmethod
    def soon(work):
        threading.Thread(target=work, daemon=True).start()     # Twitch's events must not wait on Twitch's answers

    def config(self):
        return dict(DEFAULTS, **self.settings.get("moderation", {}))

    def configure(self, sent):
        kept = self.config()
        for key in SWITCHES:
            if key in sent:
                kept[key] = sent[key] is True
        for key, (low, high, label) in NUMBERS.items():
            if key in sent:
                value = sent[key]
                if not isinstance(value, int) or isinstance(value, bool) or not low <= value <= high:
                    raise ValueError(f"Give the {label} from {low} to {high}.")
                kept[key] = value
        for key in ("allowed", "words"):
            if key in sent:
                kept[key] = str(sent[key])[:4000]
        self.settings.set("moderation", kept)

    def status(self):
        return {"settings": self.config(), "removed": self.removed[::-1], "problem": self.problem}

    def chat(self, event):
        """Look at one chat message. True when it is being removed, so nothing else in the app should answer it."""
        config = self.config()
        message = event.get("message") or {}
        text = str(message.get("text", ""))
        name, ident = str(event.get("chatter_user_name", "")), str(event.get("chatter_user_id", ""))
        badges = {str(b.get("set_id")) for b in event.get("badges") or []}
        staff = "moderator" in badges or "broadcaster" in badges or ident == str(event.get("broadcaster_user_id", ""))
        words = text.split()
        if staff and len(words) > 1 and words[0].lower() == "!permit":
            who = words[1].lstrip("@").lower()
            with self.lock:
                self.permits[who] = self.clock() + PERMIT
            if config["on"]:
                self.say(f"{words[1].lstrip('@')}, you can post a link for the next {PERMIT} seconds.")
            return False
        source = event.get("source_broadcaster_user_id")
        if not config["on"] or staff or (source and source != event.get("broadcaster_user_id")):
            return False
        if (config["vips"] and "vip" in badges) or (config["subs"] and badges & {"subscriber", "founder"}):
            return False
        fragments = message.get("fragments")
        typed = " ".join(str(f.get("text", "")) for f in fragments if f.get("type") == "text") if fragments else text
        why = broken(config, text, typed)
        if why == "links" and self.permits.get(str(event.get("chatter_user_login") or name).lower(), 0) > self.clock():
            why = ""
        if not why:
            return False
        now = self.clock()
        with self.lock:
            recent = [t for t in self.strikes.get(ident, []) if now - t < REMEMBERED] + [now]
            out = bool(config["strikes"]) and len(recent) >= config["strikes"]
            self.strikes[ident] = [] if out else recent
            warn = config["warn"] and now - self.warned.get(ident, -1e12) >= WARNED
            if warn:
                self.warned[ident] = now
            self.removed = (self.removed + [{"at": now, "name": name, "text": text[:200], "why": why, "timedOut": out}])[-30:]
        self.later(lambda: self.remove(event, ident, name, why, out, warn, config))
        return True

    def remove(self, event, ident, name, why, out, warn, config):
        me = self.account.saved().get("user_id", "")
        who = f"broadcaster_id={me}&moderator_id={me}"
        try:
            self.account.helix(f"moderation/chat?{who}&message_id={event.get('message_id', '')}", "DELETE")
            if out:
                self.account.helix(f"moderation/bans?{who}", "POST",
                                   {"data": {"user_id": ident, "duration": config["timeout"], "reason": f"Stream Machine: {why}"}})
            self.problem = ""
        except TwitchError as error:
            self.problem = SIGN_IN_AGAIN if "scope" in error.detail.lower() else f"Twitch would not remove a message. {error.detail or error}"[:300]
            return                       # nothing is said about a message that is still there
        if warn:
            self.say(f"@{name}, {WHY[why]}." + (f" ({config['timeout']} second time out.)" if out else ""))
