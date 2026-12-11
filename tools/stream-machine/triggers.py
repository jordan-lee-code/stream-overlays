"""When something happens, do things: say a line in chat, post to Discord, play a sound, show a picture or words on stream,
or switch an OBS scene for a while.

A rule for the same happening is held back for a few seconds after it fires, so a rush does not set it off over and over,
and the stream starting or ending is only taken once in ten minutes however Twitch repeats itself."""
import json
import re
import threading
import time
import urllib.error
import urllib.request

import actions

# what -> (how it is said on the page, what {amount} counts, if anything)
WHEN = {"stream-start": ("The stream starts", ""), "stream-end": ("The stream ends", ""), "follow": ("Someone follows", ""),
        "sub": ("Someone subscribes", "months"), "gift": ("Subs are gifted", "subs"), "cheer": ("Bits are cheered", "bits"),
        "tip": ("A tip arrives", "tip"), "raid": ("A raid arrives", "viewers"), "hype-train": ("A Hype Train starts", ""),
        "first-chat": ("Someone chats for the first time", ""), "arrives": ("Someone says their first thing of the stream", ""),
        "ad-start": ("An ad break starts", "seconds"), "ad-end": ("An ad break ends", "")}
APART = {"stream-start": 600, "stream-end": 600}
USUAL_APART = 5
WEBHOOK = re.compile(r"https://(?:canary\.|ptb\.)?(?:discord|discordapp)\.com/api/webhooks/\d{5,30}/[A-Za-z0-9_-]{20,200}")
MOST_SEEN = 20000


def post(webhook, text, everyone):
    """Puts a message in a Discord channel. Nobody is pinged unless the rule says it may ping everyone."""
    body = json.dumps({"content": text[:1900], "allowed_mentions": {"parse": ["everyone"] if everyone else []}}).encode()
    request = urllib.request.Request(webhook, data=body, headers={"Content-Type": "application/json", "User-Agent": "StreamMachine"})
    with urllib.request.urlopen(request, timeout=8):  # nosec B310  # only a Discord webhook address is ever saved
        pass


def tidy(sent):
    if not isinstance(sent, list) or len(sent) > 60:
        raise ValueError("Those are not rules.")
    rules = []
    for row in sent:
        if not isinstance(row, dict) or row.get("when") not in WHEN:
            raise ValueError("Each rule needs something that sets it off.")
        label = WHEN[row["when"]][0]
        rule = actions.tidy([dict(row, reward=label)])[0]
        least = row.get("least", 0)
        if not isinstance(least, (int, float)) or isinstance(least, bool) or not 0 <= least <= 1000000:
            raise ValueError(f"{label}: give the smallest amount as a number.")
        rule.update(when=row["when"], least=least, discord=str(row.get("discord", "")).strip()[:1500], everyone=row.get("everyone") is True)
        if rule["message"].startswith(("/", ".")):
            raise ValueError(f"{label}: a chat message cannot begin with / or a full stop, which Twitch reads as a command.")
        rules.append(rule)
    return rules


class Triggers:
    def __init__(self, settings, logins, seen, does, about=lambda: {}, stream=lambda: "", clock=time.monotonic, send=post):
        """`does` runs a rule's actions, `about` tells of the channel, and `stream` names the stream now on."""
        self.settings, self.logins, self.seen, self.does, self.about = settings, logins, seen, does, about
        self.stream, self.clock, self.send = stream, clock, send
        self.lock = threading.RLock()
        self.last = {}
        self.here = (None, set())
        self.problem = ""

    def rules(self):
        return self.settings.get("triggers", [])

    def status(self):
        return {"rules": self.rules(), "discord": bool(self.logins.get("discord")), "problem": self.problem,
                "when": [{"id": key, "label": label, "counts": counts} for key, (label, counts) in WHEN.items()]}

    def save(self, sent):
        if "webhook" in sent:
            webhook = str(sent["webhook"]).strip()
            if webhook and not WEBHOOK.fullmatch(webhook):
                raise ValueError("That is not a Discord webhook address. Copy it from the channel's settings, under Integrations.")
            self.logins.set("discord", {"webhook": webhook} if webhook else None)
        if "rules" in sent:
            self.settings.set("triggers", tidy(sent["rules"]))

    def fire(self, when, user="", amount=0, background=True):
        """Something has happened. Runs every rule for it."""
        for number, rule in enumerate(self.rules()):
            if rule["when"] != when or not rule["on"] or amount < rule["least"]:
                continue
            now = self.clock()
            with self.lock:
                if now - self.last.get((number, when), -1e9) < APART.get(when, USUAL_APART):
                    continue
                self.last[(number, when)] = now
            work = lambda rule=rule: self.run(rule, user, amount)
            if background:
                threading.Thread(target=work, daemon=True).start()
            else:
                work()

    def run(self, rule, user, amount):
        found = {}
        if any(mark in rule[key] for key in ("words", "message", "discord") for mark in ("{title}", "{game}", "{link}")):
            found = self.about()
        values = {"{amount}": f"{amount:,}" if isinstance(amount, int) else f"{amount:,.2f}", "{title}": found.get("title", ""),
                  "{game}": found.get("game", ""), "{link}": found.get("link", "")}

        def filled(text):
            for mark, value in values.items():
                text = text.replace(mark, str(value))
            return text
        self.does(dict(rule, words=filled(rule["words"]), message=filled(rule["message"]).lstrip("/. ")), user)
        webhook = (self.logins.get("discord") or {}).get("webhook")
        if rule["discord"] and webhook:
            try:
                self.send(webhook, filled(rule["discord"]).replace("{user}", user), rule["everyone"])
                self.problem = ""
            except (OSError, urllib.error.URLError):
                self.problem = "Discord did not take the last message. Check the webhook address."

    def event(self, listener, event):
        """From the things that arrive for the overlays."""
        amount, name = event.get("amount", 0), str(event.get("name", ""))
        if listener == "subscriber-latest":
            if event.get("isCommunityGift"):
                return
            if event.get("gifted"):
                return self.fire("gift", str(event.get("sender") or name), amount if event.get("bulkGifted") else 1)
            return self.fire("sub", name, amount)
        when = {"follower-latest": "follow", "cheer-latest": "cheer", "tip-latest": "tip", "raid-latest": "raid"}.get(listener)
        if when:
            self.fire(when, name, amount)

    def chat(self, event):
        """A chat message: is it somebody's first ever, or their first of this stream?"""
        ident, name = str(event.get("chatter_user_id", "")), str(event.get("chatter_user_name", ""))
        if not ident or ident == str(event.get("broadcaster_user_id", "")):
            return
        with self.lock:
            known = self.seen.get("ids", [])
            new = ident not in set(known)
            if new:
                self.seen.set("ids", (known + [ident])[-MOST_SEEN:])
            stream = self.stream()
            if self.here[0] != stream:
                self.here = (stream, set())
            arriving = bool(stream) and ident not in self.here[1]
            self.here[1].add(ident)
        if new:
            self.fire("first-chat", name)
        if arriving:
            self.fire("arrives", name)
