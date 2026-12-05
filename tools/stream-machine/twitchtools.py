"""The things usually done in Twitch's own dashboard in the middle of a stream: the title and category, polls, predictions
and ads. Each is a plain request to Twitch with the signed-in channel's permission."""
import time
import urllib.parse

from twitch import TwitchError

KEPT = 12                       # seconds an answer about the stream is reused
AD_LENGTHS = (30, 60, 90, 120, 150, 180)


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
    def __init__(self, account, clock=time.time):
        self.account, self.clock = account, clock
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

    def look(self, fresh=False):
        """The title and category, and the newest poll and prediction. A part Twitch will not answer is left empty."""
        if not fresh and self.kept and self.clock() - self.at < KEPT:
            return self.kept
        me = self.me()
        channel = self.one("channels?broadcaster_id=" + me)
        found = {"title": channel.get("title", ""), "game": channel.get("game_name", ""), "gameId": channel.get("game_id", ""),
                 "poll": None, "prediction": None, "trouble": ""}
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
        return found

    def done(self, said):
        self.kept = None
        return {"said": said}

    def categories(self, query):
        query = words(query, 100)
        if not query:
            return []
        found = self.ask("search/categories?" + urllib.parse.urlencode({"query": query, "first": 8})).get("data") or []
        return [{"id": str(c.get("id", "")), "name": str(c.get("name", ""))} for c in found]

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
        return self.done("Changed.")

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

    def ad(self, length):
        if length not in AD_LENGTHS:
            raise ValueError("An ad lasts 30, 60, 90, 120, 150 or 180 seconds.")
        self.ask("channels/commercial", "POST", {"broadcaster_id": self.me(), "length": length})
        return self.done(f"A {length} second ad break has started.")
