"""The things usually done in Twitch's own dashboard in the middle of a stream: the title and category, polls, predictions
and ads. Each is a plain request to Twitch with the signed-in channel's permission."""
import time
import urllib.parse

import pluspoints
from twitch import TwitchError

KEPT = 12                       # seconds an answer about the stream is reused
AD_LENGTHS = (30, 60, 90, 120, 150, 180)
REMEMBERED = 25                 # categories kept for the drop down


# Chat's modes: the setting Twitch has for each, and what goes with switching it on.
MODES = {"slow": ("slow_mode", {"slow_mode_wait_time": 30}), "followers": ("follower_mode", {"follower_mode_duration": 10}),
         "subscribers": ("subscriber_mode", {}), "emotes": ("emote_mode", {}), "unique": ("unique_chat_mode", {})}
MODE_WORDS = {"slow": "Slow mode (30 seconds)", "followers": "Followers only (10 minutes)", "subscribers": "Subscribers only",
              "emotes": "Emotes only", "unique": "Unique messages only"}


def words(value, longest):
    return " ".join(str(value or "").split())[:longest]


def choices(given, longest, least, most, what):
    found = [words(c, longest) for c in given if words(c, longest)] if isinstance(given, list) else []
    if not least <= len(found) <= most:
        raise ValueError(f"{what} needs from {least} to {most} choices.")
    return [{"title": c} for c in found]


def seconds(value, low, high):
    if not isinstance(value, int) or not low <= value <= high:
        raise ValueError(f"Give it from {low} to {high} seconds.")
    return value


class StreamTools:
    def __init__(self, account, settings, clock=time.time):
        self.account, self.settings, self.clock = account, settings, clock
        self.names = {}                           # id -> name, for categories that have been searched for
        self.category_changed = lambda ident: None           # told when the category is changed from here
        self.kept, self.at = None, 0

    def me(self):
        user = self.account.saved().get("user_id", "")
        if not user:
            raise ValueError("Sign in to Twitch first.")
        return user

    def ask(self, path, method="GET", body=None):
        try:
            return self.account.helix(path, method, body)
        except TwitchError as error:
            if "scope" in error.detail.lower():
                raise ValueError("Sign out of Twitch and sign in again, so the app is allowed to do that.") from None
            raise ValueError(f"Twitch would not do that. {error.detail or error}") from None

    def one(self, path):
        return (self.ask(path).get("data") or [{}])[0]

    def used(self):
        return self.settings.get("categories", {})

    def remember(self, ident, name, chosen):
        """Keep a category for the drop down. Only choosing it here counts as a use; one the channel is merely on is kept
        so that it can be gone back to. When there are too many, the one untouched for longest goes."""
        kept = self.used()
        if not ident or not name or (not chosen and ident in kept):
            return
        row = kept.get(ident, {"uses": 0})
        kept[ident] = {"name": name, "uses": row["uses"] + (1 if chosen else 0), "at": self.clock()}
        for old in sorted(kept, key=lambda i: kept[i]["at"])[:max(0, len(kept) - REMEMBERED)]:
            del kept[old]
        self.settings.set("categories", kept)

    def recent(self):
        """The categories used here, the most used first, and among equals the latest."""
        kept = self.used()
        order = sorted(kept, key=lambda i: (-kept[i]["uses"], -kept[i]["at"]))
        return [{"id": i, "name": kept[i]["name"]} for i in order]

    def name_of(self, ident):
        found = self.names.get(ident) or self.used().get(ident, {}).get("name")
        if found:
            return found
        try:
            return str(self.one("games?id=" + ident).get("name", ""))
        except ValueError:
            return ""

    def look(self, fresh=False):
        """The title and category, and the newest poll and prediction. A part Twitch will not answer is left empty."""
        if not fresh and self.kept and self.clock() - self.at < KEPT:
            return dict(self.kept, recent=self.recent())
        me = self.me()
        channel = self.one("channels?broadcaster_id=" + me)
        found = {"title": channel.get("title", ""), "game": channel.get("game_name", ""), "gameId": channel.get("game_id", ""),
                 "poll": None, "prediction": None, "trouble": "",
                 "plus": pluspoints.find(channel.get("title", ""))}
        for key, path in (("poll", "polls"), ("prediction", "predictions")):
            try:
                row = self.one(f"{path}?broadcaster_id={me}&first=1")
            except ValueError as error:
                found["trouble"] = str(error)
                continue
            if row.get("status") in ("ACTIVE", "LOCKED"):
                parts = row.get("choices" if key == "poll" else "outcomes") or []
                found[key] = {"id": row.get("id", ""), "title": row.get("title", ""), "status": row["status"],
                              "choices": [{"id": p.get("id", ""), "title": p.get("title", ""),
                                           "votes": p.get("votes", p.get("users", 0))} for p in parts]}
        self.kept, self.at = found, self.clock()
        self.remember(found["gameId"], found["game"], False)
        return dict(found, recent=self.recent())

    def done(self, said):
        self.kept = None
        return {"said": said}

    def categories(self, query):
        query = words(query, 100)
        if not query:
            return []
        found = self.ask("search/categories?" + urllib.parse.urlencode({"query": query, "first": 8})).get("data") or []
        rows = [{"id": str(c.get("id", "")), "name": str(c.get("name", ""))} for c in found]
        if len(self.names) > 500:
            self.names.clear()
        self.names.update((r["id"], r["name"]) for r in rows)
        return rows

    def change(self, title=None, game=None):
        body = {}
        if title is not None:
            if not words(title, 140):
                raise ValueError("A title cannot be empty.")
            body["title"] = words(title, 140)
        if game is not None:
            if not str(game).isdigit():
                raise ValueError("Choose a category from the list.")
            body["game_id"] = str(game)
        if not body:
            raise ValueError("There is nothing to change.")
        self.ask("channels?broadcaster_id=" + self.me(), "PATCH", body)
        if game is not None:
            self.remember(str(game), self.name_of(str(game)), True)
            self.category_changed(str(game))
        return self.done("Changed.")

    def plus(self, current=None, goal=None, add=None):
        """Set the PlusPoints in the title, or add to them, from what the title says right now."""
        title = self.look(True)["title"]
        return self.change(pluspoints.change(title, current, goal, add))

    def poll(self, title, options, length):
        body = {"broadcaster_id": self.me(), "title": words(title, 60), "duration": seconds(length, 15, 1800),
                "choices": choices(options, 25, 2, 5, "A poll")}
        if not body["title"]:
            raise ValueError("Ask a question.")
        self.ask("polls", "POST", body)
        return self.done("The poll is running.")

    def end_poll(self):
        found = self.look(fresh=True)["poll"]
        if not found:
            raise ValueError("No poll is running.")
        self.ask("polls", "PATCH", {"broadcaster_id": self.me(), "id": found["id"], "status": "TERMINATED"})
        return self.done("The poll is ended.")

    def prediction(self, title, options, length):
        body = {"broadcaster_id": self.me(), "title": words(title, 45), "prediction_window": seconds(length, 30, 1800),
                "outcomes": choices(options, 25, 2, 10, "A prediction")}
        if not body["title"]:
            raise ValueError("Say what is being predicted.")
        self.ask("predictions", "POST", body)
        return self.done("The prediction is open.")

    def settle(self, how, outcome=""):
        found = self.look(fresh=True)["prediction"]
        if not found:
            raise ValueError("No prediction is open.")
        body = {"broadcaster_id": self.me(), "id": found["id"]}
        if how == "lock":
            body["status"] = "LOCKED"
        elif how == "cancel":
            body["status"] = "CANCELED"
        elif how == "resolve":
            if outcome not in [c["id"] for c in found["choices"]]:
                raise ValueError("Choose which outcome happened.")
            body.update(status="RESOLVED", winning_outcome_id=outcome)
        else:
            raise KeyError(how)
        self.ask("predictions", "PATCH", body)
        return self.done({"lock": "No more guesses are being taken.", "cancel": "Called off, and the points returned.",
                          "resolve": "Paid out."}[how])

    # ---- how chat is set -------------------------------------------------------------------------------------------

    def chat_modes(self):
        me = self.me()
        who = f"broadcaster_id={me}&moderator_id={me}"
        found = self.one("chat/settings?" + who)
        shield = self.one("moderation/shield_mode?" + who)
        modes = {name: found.get(key) is True for name, (key, _) in MODES.items()}
        modes["shield"] = shield.get("is_active") is True
        return modes

    def chat_mode(self, name, on):
        me = self.me()
        who = f"broadcaster_id={me}&moderator_id={me}"
        if name == "shield":
            self.ask("moderation/shield_mode?" + who, "PUT", {"is_active": on is True})
            return self.done("Shield mode is on." if on is True else "Shield mode is off.")
        if name not in MODES:
            raise ValueError("Chat has no mode by that name.")
        key, extra = MODES[name]
        body = {key: on is True}
        if on is True:
            body.update(extra)
        self.ask("chat/settings?" + who, "PATCH", body)
        label = MODE_WORDS[name]
        return self.done(f"{label} is on." if on is True else f"{label} is off.")

    def clear_chat(self):
        me = self.me()
        self.ask(f"moderation/chat?broadcaster_id={me}&moderator_id={me}", "DELETE")
        return self.done("Chat is cleared.")

    def ad(self, length):
        if length not in AD_LENGTHS:
            raise ValueError("An ad lasts 30, 60, 90, 120, 150 or 180 seconds.")
        self.ask("channels/commercial", "POST", {"broadcaster_id": self.me(), "length": length})
        return self.done(f"A {length} second ad break has started.")
