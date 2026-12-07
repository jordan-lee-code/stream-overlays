"""What a shoutout says, which depends on what the other streamer was last doing. A game gets named. Categories that are not
games, such as Just Chatting, have words of their own, which are yours to change or add to, and a channel with no category
gets a message that needs none. Messages are written like command replies, with {name}, {login}, {game}, {title} and
{viewers}, and any of the builder's other parts."""
import random
import re

import expressions

LINK = "https://twitch.tv/{login}"
GAME = "Go and show {name} some love! They were last playing {game}: " + LINK       # the link last, so it stays clickable
NOTHING = "Go and show {name} some love at " + LINK
# For somebody in your stream team, until you write your own.
TEAM = "{name} is one of our own from {team}! Go and show them some love: " + LINK
# The categories that are not games, as Twitch names them. Several names for one message are separated by semicolons.
CATEGORIES = (
    ("Just Chatting", "{name} was last Just Chatting, so go and pull up a chair: " + LINK),
    ("Pools, Hot Tubs, and Beaches; Hot Tubs", "{name} was last making a splash by the water. Go and say hello: " + LINK),
    ("ASMR", "{name} was last making some calm for us. Headphones on: " + LINK),
    ("Music", "{name} was last making music. Go and have a listen: " + LINK),
    ("Art", "{name} was last creating something lovely. Go and peek: " + LINK),
    ("Makers & Crafting", "{name} was last making something by hand. Go and see: " + LINK),
    ("Food & Drink", "{name} was last cooking up something tasty. Go and grab a plate: " + LINK),
    ("Travel & Outdoors; IRL", "{name} was last out and about. Go and join the adventure: " + LINK),
    ("Software and Game Development", "{name} was last building something clever. Go and take a look: " + LINK),
    ("Sports; Fitness & Health", "{name} was last getting moving. Go and cheer them on: " + LINK),
    ("Talk Shows & Podcasts", "{name} was last having a good old natter. Go and listen in: " + LINK),
    ("Special Events", "{name} was last hosting something special. Go and see: " + LINK),
)
BEFORE = "Go and show {name} some love at " + LINK        # the one message there was before, replaced by the ones above
MOST = 60
# What the shoutout builder offers to fill itself in.
PARTS = (("name", "Their name"), ("login", "Their name as it is in their address"), ("lastcategory", "The category they were last in, from their newest clip if Twitch shows none"),
         ("game", "The category set on their channel, or nothing"),
         ("title", "Their last stream title, or nothing"), ("viewers", "How many they raided with, or nothing"),
         ("team", "Your stream team they are in, for arrivals"), ("channel", "Your channel name"), ("uptime", "How long you have been live, or nothing"),
         ("time", "The time where you are"), ("date", "Today's date"))


def defaults():
    return {"message": GAME, "noGame": NOTHING, "categories": [{"category": c, "message": m} for c, m in CATEGORIES]}


def plain(name):
    """A category's name as it is compared: capitals, punctuation and "&" for "and" make no difference."""
    return re.sub(r"[^a-z0-9]", "", str(name).lower().replace("&", "and"))


def kept(saved):
    """The saved shoutout words, with anything never set filled in."""
    out = dict(defaults(), **{k: v for k, v in (saved or {}).items() if k in ("message", "noGame", "categories")})
    if out["message"] == BEFORE:
        out["message"] = GAME
    return out


def tidy(given):
    """The words as they will be saved, or a ValueError saying what is wrong with them."""
    words = kept(given)
    out = {}
    for key, label in (("message", "The message for games"), ("noGame", "The message for no category")):
        out[key] = str(words[key]).strip()[:expressions.LONGEST]
        trouble = expressions.problem(out[key])
        if trouble:
            raise ValueError(f"{label}: {trouble}")
    rows = []
    for row in list(words["categories"] or [])[:MOST]:
        category, message = str(row.get("category", "")).strip()[:100], str(row.get("message", "")).strip()[:expressions.LONGEST]
        if not category and not message:
            continue
        if not category or not message:
            raise ValueError("Each category needs both its name and what to say.")
        trouble = expressions.problem(message)
        if trouble:
            raise ValueError(f"{category}: {trouble}")
        rows.append({"category": category, "message": message})
    out["categories"] = rows
    return out


def fixed(message, who):
    """One message of your own, in the shape the others are in: the same whatever they were last doing."""
    message = str(message or "").strip()[:expressions.LONGEST]
    trouble = expressions.problem(message) if message else ""
    if trouble:
        raise ValueError(f"{who}: {trouble}")
    return {"message": message, "noGame": message, "categories": []}


def choose(words, game):
    """The message that suits a category."""
    wanted = plain(game)
    if not wanted:
        return words["noGame"]
    for row in words["categories"]:
        if wanted in [plain(name) for name in str(row["category"]).split(";")]:
            return row["message"]
    return words["message"]


def say(words, about, other=lambda name: "", rand=random, variables=None):
    """The shoutout for one channel. `about` holds its name, login, game, title and how many it brought."""
    return expressions.evaluate(choose(words, about.get("game", "")), lambda name: about[name] if name in about else other(name),
                                rand, variables=variables)
