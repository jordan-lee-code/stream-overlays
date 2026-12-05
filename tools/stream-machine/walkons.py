"""Walk-ons: when a Tier 2 or Tier 3 subscriber says their first thing in a stream, they get an entrance: a snippet of a
track, a video or picture, an effect or a layer of their own on stream, and if wanted a line in chat and a shoutout.

Each tier is switched on by itself, and has a walk-on of its own and a list of people with personal ones, so the same
person can arrive differently on Tier 2 and on Tier 3. Nobody walks on twice in a stream, even if the app is closed and
opened again.

A chat badge only suggests who might be subscribed. Twitch is asked what somebody's subscription is at that moment before
anything plays, so that a walk-on ends when the subscription does."""
import re
import threading
import time

from actions import MEDIA
from chatbot import fill
from twitch import TwitchError

TIERS = ("2", "3")
PLACES = ("full", "centre", "bottom", "top", "bottom-left", "bottom-right", "top-left", "top-right")
EFFECTS = ("none", "confetti", "sparkles", "hearts", "spotlight")
LOGIN = re.compile(r"^[a-z0-9_]{1,25}$")
MOST_PEOPLE = 300
USUAL = {"sound": "", "start": 0, "seconds": 8, "volume": 70, "fade": True, "picture": "", "place": "centre", "size": 60,
         "effect": "none", "layer": "", "words": "", "message": "", "shoutout": False}
ALLOW = "Sign out of Twitch and sign in again, so the app can check subscriptions. No walk-on plays until it can."
FRESH = 300                     # seconds an answer about somebody's subscription is used for


def entrance(row, layer_exists, who):
    """One walk-on as it will be kept, or a ValueError saying what is wrong with it."""
    if not isinstance(row, dict):
        raise ValueError("That is not a walk-on.")
    kept = dict(USUAL)
    for key in ("sound", "picture"):
        value = str(row.get(key, "")).strip()[:500]
        if value and not MEDIA.match(value):
            raise ValueError(f"{who}: the {key} is a file you added, or an https address.")
        kept[key] = value
    for key, low, high, label in (("seconds", 1, 60, "how long it lasts"), ("volume", 0, 100, "the volume"), ("size", 10, 100, "the size")):
        value = row.get(key, USUAL[key])
        if not isinstance(value, int) or isinstance(value, bool) or not low <= value <= high:
            raise ValueError(f"{who}: give {label} from {low} to {high}.")
        kept[key] = value
    start = row.get("start", 0)
    if not isinstance(start, (int, float)) or isinstance(start, bool) or not 0 <= start <= 3600:
        raise ValueError(f"{who}: give where the track starts in seconds, from 0 to 3600.")
    kept["start"] = round(float(start), 1)
    for key, allowed in (("place", PLACES), ("effect", EFFECTS)):
        value = row.get(key, USUAL[key])
        if value not in allowed:
            raise ValueError(f"{who}: choose one of {', '.join(allowed)}.")
        kept[key] = value
    layer = str(row.get("layer", ""))
    if layer and not layer_exists(layer):
        raise ValueError(f"{who}: that layer is not there any more.")
    kept.update(layer=layer, words=str(row.get("words", "")).strip()[:200], message=str(row.get("message", "")).strip()[:450],
                fade=row.get("fade") is not False, shoutout=row.get("shoutout") is True, on=row.get("on") is True)
    return kept


def shows(walk):
    """Whether there is anything to see or hear on stream."""
    return bool(walk["sound"] or walk["picture"] or walk["words"] or walk["layer"] or walk["effect"] != "none")


class WalkOns:
    def __init__(self, settings, hub, account, history, say, shout, layer_exists, clock=time.time):
        self.settings, self.hub, self.account, self.history = settings, hub, account, history
        self.say, self.shout, self.layer_exists, self.clock = say, shout, layer_exists, clock
        self.lock = threading.RLock()
        self.found = {}                          # user id -> (when asked, their tier or "" for none)
        self.asking = set()
        self.looked = -1e9                       # when it was last checked that subscriptions can be asked about
        self.problem = ""

    # ---- what is set -------------------------------------------------------------------------------------------------

    def config(self):
        found = self.settings.get("walkons", {})
        tiers = {}
        for t in TIERS:
            kept = found.get("tiers", {}).get(t, {})
            tiers[t] = {**USUAL, "on": False, **kept, "people": [{**USUAL, "on": True, **p} for p in kept.get("people", [])]}
        return {"on": found.get("on") is True, "liveOnly": found.get("liveOnly") is not False, "tiers": tiers}

    def people(self, rows, tier):
        """The personal walk-ons under one tier, checked."""
        if not isinstance(rows, list) or len(rows) > MOST_PEOPLE:
            raise ValueError(f"Up to {MOST_PEOPLE} people on a tier can have a walk-on of their own.")
        kept, seen = [], set()
        for row in rows:
            login = str(row.get("login", "") if isinstance(row, dict) else "").strip().lstrip("@").lower()
            if not LOGIN.match(login):
                raise ValueError(f"Tier {tier}: give each person their Twitch name.")
            if login in seen:
                raise ValueError(f"Tier {tier}: {login} is there twice.")
            seen.add(login)
            kept.append(dict(entrance(row, self.layer_exists, f"{login} on Tier {tier}"), login=login))
        return kept

    def save(self, sent):
        if not isinstance(sent, dict):
            raise ValueError("Those are not walk-ons.")
        tiers = sent.get("tiers") if isinstance(sent.get("tiers"), dict) else {}
        kept = {}
        for t in TIERS:
            row = tiers.get(t) or {}
            kept[t] = dict(entrance(row, self.layer_exists, f"Tier {t}"), people=self.people(row.get("people") or [], t))
        self.settings.set("walkons", {"on": sent.get("on") is True, "liveOnly": sent.get("liveOnly") is not False, "tiers": kept})

    def turn(self, on):
        found = self.settings.get("walkons", {})
        found["on"] = bool(on)
        self.settings.set("walkons", found)

    # ---- who has walked on -------------------------------------------------------------------------------------------

    def stream(self):
        """Something that names this stream, or nothing while off air."""
        if self.history.live():
            return str(self.history.streams[-1]["started"])
        return "" if self.config()["liveOnly"] else "off-air " + time.strftime("%Y-%m-%d", time.localtime(self.clock()))

    def walked(self, stream):
        found = self.settings.get("walked", {})
        return found.get("ids", []) if found.get("stream") == stream else []

    def again(self):
        """Let everybody walk on again."""
        self.settings.set("walked", None)

    def mark(self, stream, ident):
        """Note that somebody has walked on. False when they already had."""
        with self.lock:
            ids = self.walked(stream)
            if ident in ids:
                return False
            self.settings.set("walked", {"stream": stream, "ids": (ids + [ident])[-2000:]})
            return True

    # ---- chat ----------------------------------------------------------------------------------------------------------

    @staticmethod
    def badge_tier(badges):
        """What a chat badge suggests: Twitch numbers Tier 2 badges from 2000 and Tier 3 from 3000. "founder" means the
        badge hides it, and None that no badge speaks of a subscription."""
        for badge in badges:
            if badge.get("set_id") == "subscriber":
                number = str(badge.get("id", ""))
                if number.isdigit():
                    return "3" if int(number) >= 3000 else "2" if int(number) >= 2000 else "1"
        return "founder" if any(b.get("set_id") == "founder" for b in badges) else None

    def chat(self, event, background=True):
        config = self.config()
        if not config["on"] or not any(config["tiers"][t]["on"] for t in TIERS):
            return False
        source = event.get("source_broadcaster_user_id")
        ident = str(event.get("chatter_user_id") or "")
        if (source and source != event.get("broadcaster_user_id")) or not ident or ident == event.get("broadcaster_user_id"):
            return False
        login = str(event.get("chatter_user_login") or "").lower()
        # Worth asking about: anybody with a badge that speaks of a subscription, and anybody named on a tier that is on, who
        # may be showing a different badge.
        named = any(config["tiers"][t]["on"] and self.own(config, t, login) for t in TIERS)
        if self.badge_tier(event.get("badges") or []) is None and not named:
            return False
        stream = self.stream()
        if not stream or ident in self.walked(stream):
            return False
        with self.lock:
            if ident in self.asking:
                return False
            self.asking.add(ident)

        def check():
            try:
                tier = self.subscription(ident)
                if tier in TIERS:
                    self.enter(stream, ident, login, str(event.get("chatter_user_name") or ""), tier)
            finally:
                with self.lock:
                    self.asking.discard(ident)
        if background:                           # Twitch's events must not wait while Twitch is asked
            threading.Thread(target=check, daemon=True).start()
        else:
            check()
        return True

    def subscription(self, ident):
        """The tier somebody is subscribed at now, "" when they are not, or None when Twitch could not be asked. Without an
        answer nothing plays, and they are asked about again with their next message."""
        with self.lock:
            kept = self.found.get(ident)
            if kept and self.clock() - kept[0] < FRESH:
                return kept[1]
        me = self.account.saved().get("user_id", "")
        if not me:
            return None
        try:
            rows = self.account.helix(f"subscriptions?broadcaster_id={me}&user_id={ident}").get("data") or []
            tier = str(rows[0].get("tier", ""))[:1] if rows else ""
        except TwitchError as error:
            if error.status != 404:                          # 404 is another way Twitch says they are not subscribed
                self.trouble(error)
                return None
            tier = ""
        self.problem = ""
        with self.lock:
            if len(self.found) > 5000:
                self.found.clear()
            self.found[ident] = (self.clock(), tier)
        return tier

    def trouble(self, error):
        self.problem = ALLOW if "scope" in error.detail.lower() else f"Subscriptions could not be checked. {error}"[:300]

    def can_check(self):
        """So that the page says at once, and not in the middle of a stream, when subscriptions cannot be asked about."""
        me = self.account.saved().get("user_id", "")
        if not me or self.clock() - self.looked < 60:
            return
        self.looked = self.clock()
        try:
            self.account.helix(f"subscriptions?broadcaster_id={me}&first=1")
            self.problem = ""
        except TwitchError as error:
            self.trouble(error)

    @staticmethod
    def own(config, tier, login):
        return next((p for p in config["tiers"][tier]["people"] if p["login"] == login), None)

    def pick(self, login, tier):
        """The walk-on somebody of this tier gets: their own under that tier if they have one switched on, else the tier's."""
        config = self.config()
        if tier not in TIERS or not config["tiers"][tier]["on"]:
            return None
        own = self.own(config, tier, login)
        walk = own if own and own["on"] else config["tiers"][tier]
        return walk if shows(walk) or walk["message"] or walk["shoutout"] else None

    def enter(self, stream, ident, login, name, tier):
        walk = self.pick(login, tier)
        if walk and self.mark(stream, ident):
            self.play(walk, login, name or login, tier)

    def play(self, walk, login, name, tier, chat=True):
        values = {"user": name, "tier": tier}
        if shows(walk):
            self.hub.tell({"t": "play", "walk": True, "words": fill(walk["words"], **values),
                           **{k: walk[k] for k in ("sound", "start", "seconds", "volume", "fade", "picture", "place", "size", "effect", "layer")}},
                          instance="stage")
        if not chat:
            return
        if walk["message"]:
            self.say(fill(walk["message"], **values))
        if walk["shoutout"] and LOGIN.match(login):
            threading.Thread(target=self.shout, args=(login,), daemon=True).start()

    def test(self, tier, login=""):
        """Show a tier's walk-on, or somebody's own under it, saying nothing in chat and counting nobody as walked on."""
        if tier not in TIERS:
            raise ValueError("Choose Tier 2 or Tier 3.")
        config = self.config()
        walk = self.own(config, tier, login) if login else config["tiers"][tier]
        if not walk:
            raise ValueError("Save it first.")
        if not shows(walk):
            raise ValueError("There is nothing to see or hear in it yet.")
        self.play(walk, login or "alice", login or "Alice", tier, chat=False)

    def status(self):
        self.can_check()
        config = self.config()
        stream = self.stream()
        return dict(config, walked=len(self.walked(stream)) if stream else 0, live=self.history.live(),
                    stage=self.hub.open_counts().get("stage", 0), problem=self.problem,
                    places=list(PLACES), effects=list(EFFECTS))
