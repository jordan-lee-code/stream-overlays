"""The clip a shoutout shows: one of theirs, picked at random from their best of the last few months, or of all time if
they have none that recent."""
import random
import re
import time

from twitch import TwitchError

RECENT = 90 * 24 * 3600
FROM = 15                    # it is picked from this many of their most watched
SLUG = re.compile(r"^[A-Za-z0-9_-]{5,120}$")


def find(account, login, longest=60, clock=time.time, choose=random.choice):
    """{"id", "name", "login", "title", "seconds"} of a clip of theirs, or None."""
    login = str(login).strip().lstrip("@").lower()
    if not re.fullmatch(r"\w{2,25}", login):
        raise ValueError("Give their Twitch name.")
    try:
        person = (account.helix("users?login=" + login).get("data") or [None])[0]
        if not person:
            return None
        ident = str(person.get("id", ""))
        since = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(clock() - RECENT))
        now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(clock()))
        for when in (f"&started_at={since}&ended_at={now}", ""):
            found = account.helix(f"clips?broadcaster_id={ident}&first=50{when}").get("data") or []
            fit = [c for c in found if SLUG.match(str(c.get("id", ""))) and 0 < float(c.get("duration") or 0) <= longest + 0.9]
            if fit:
                clip = choose(fit[:FROM])
                return {"id": clip["id"], "name": str(person.get("display_name") or login), "login": login,
                        "title": str(clip.get("title", ""))[:140], "seconds": round(float(clip["duration"]), 1)}
    except TwitchError as error:
        raise ValueError(f"Twitch would not give their clips. {error.detail or error}") from None
    return None
