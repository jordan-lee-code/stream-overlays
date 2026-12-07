"""Ad breaks: warns chat before a scheduled one, says when it starts and ends, and lets it be put off.

Twitch is asked for the schedule every little while, only while you are live. It needs two permissions the app did not
ask for before, so somebody already signed in has to sign out and in again."""
import threading
import time

from twitch import TwitchError

DEFAULTS = {"warn": False, "before": 60, "warnText": "An ad break is coming in about a minute. A good moment to stretch.",
            "start": False, "startText": "Ads are running for {seconds} seconds. Back in a moment!",
            "end": False, "endText": "And we are back. Thank you for waiting!"}
EVERY = 20
ALLOW = "Sign out of Twitch and sign in again, so the app can see and snooze your ads."


class Ads:
    def __init__(self, account, settings, say, live, happened=lambda when, amount=0: None, clock=time.time, later=None):
        self.account, self.settings, self.say, self.live, self.happened, self.clock = account, settings, say, live, happened, clock
        self.later = later or self.timer
        self.lock = threading.RLock()
        self.stopped = threading.Event()
        self.next_at, self.length, self.snoozes = 0, 0, 0
        self.until = 0                     # when the break now running ends
        self.warned = 0
        self.problem = ""

    @staticmethod
    def timer(seconds, work):
        made = threading.Timer(seconds, work)
        made.daemon = True
        made.start()

    def config(self):
        return dict(DEFAULTS, **self.settings.get("ads", {}))

    def save(self, sent):
        kept = self.config()
        for key in ("warn", "start", "end"):
            if key in sent:
                kept[key] = sent[key] is True
        for key in ("warnText", "startText", "endText"):
            if key in sent:
                text = " ".join(str(sent[key]).split())[:400]
                if text.startswith(("/", ".")):
                    raise ValueError("A message cannot begin with / or a full stop, which Twitch reads as a command.")
                kept[key] = text or DEFAULTS[key]
        if "before" in sent:
            if not isinstance(sent["before"], int) or isinstance(sent["before"], bool) or not 20 <= sent["before"] <= 600:
                raise ValueError("Warn between 20 and 600 seconds ahead.")
            kept["before"] = sent["before"]
        self.settings.set("ads", kept)

    def status(self):
        now = self.clock()
        return {"nextIn": max(0, round(self.next_at - now)) if self.next_at else None, "length": self.length, "snoozes": self.snoozes,
                "runningFor": max(0, round(self.until - now)), "problem": self.problem, "live": bool(self.live())}

    def me(self):
        return self.account.saved().get("user_id", "")

    def ask(self, path, method="GET"):
        try:
            found = self.account.helix(path, method).get("data") or [{}]
        except TwitchError as error:
            self.problem = ALLOW if "scope" in error.detail.lower() or error.status == 401 else f"Twitch said: {error.detail or error}"
            raise ValueError(self.problem) from None
        self.problem = ""
        return found[0]

    def look(self):
        """Asks for the schedule, and warns chat if the next break is near."""
        if not self.me() or not self.live():
            self.next_at = 0
            return
        found = self.ask("channels/ads?broadcaster_id=" + self.me())
        with self.lock:
            self.next_at = int(found.get("next_ad_at") or 0)
            self.length = int(found.get("duration") or 0)
            self.snoozes = int(found.get("snooze_count") or 0)
        self.warn()

    def warn(self):
        config = self.config()
        with self.lock:
            left = self.next_at - self.clock()
            if not config["warn"] or not self.next_at or not 0 < left <= config["before"] or self.warned == self.next_at:
                return
            self.warned = self.next_at
        self.say(config["warnText"])

    def snooze(self):
        """Puts the next scheduled ad off by five minutes, as Twitch allows."""
        if not self.me():
            raise ValueError("Sign in to Twitch first.")
        found = self.ask("channels/ads/schedule/snooze?broadcaster_id=" + self.me(), "POST")
        with self.lock:
            self.next_at = int(found.get("next_ad_at") or 0)
            self.snoozes = int(found.get("snooze_count") or 0)

    def began(self, event):
        """Twitch says a break has started, whether scheduled or run by hand."""
        try:
            seconds = max(1, min(600, int(event.get("duration_seconds") or 0)))
        except (TypeError, ValueError):
            return
        config = self.config()
        with self.lock:
            self.until = self.clock() + seconds
            self.next_at = 0
        if config["start"]:
            self.say(config["startText"].replace("{seconds}", str(seconds)))
        self.happened("ad-start", seconds)

        def over():
            if self.config()["end"]:
                self.say(self.config()["endText"])
            self.happened("ad-end", 0)
        self.later(seconds, over)

    def run(self):
        while not self.stopped.wait(EVERY):
            try:
                self.look()
            except (ValueError, TypeError, OSError):
                pass                                  # said on the page, and asked again shortly

    def start(self):
        threading.Thread(target=self.run, daemon=True).start()
