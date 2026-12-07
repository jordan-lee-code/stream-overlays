"""Every chat command word the app and its overlays answer to, and who has each, so that no two things are given the same one.

Only a word being newly given is refused. Two that already share one keep working as they did, and are pointed out on the
Your commands page."""
import re

import tally

BUILT_IN = {"!so": "shoutouts", "!totals": "This stream", "!points": "loyalty points", "!top": "loyalty points", "!givepoints": "loyalty points",
            "!addpoints": "loyalty points", "!hypetrain": "the Hype Train", "!tts": "text to speech", **{word: "the subs and bits counts" for word in tally.COMMANDS}}
FIELDS = ("command", "tmCommand", "enterCommand")
WORD = re.compile(r"![a-z0-9_]+")


def of_value(value):
    return [w for w in str(value or "").lower().replace(",", " ").split() if WORD.fullmatch(w)]


def of_overlay(app, ident, found):
    values = app.field_data(dict(found, id=ident))
    return {word for key in FIELDS for word in of_value(values.get(key))}


def holders(app):
    """word -> {area: what to call it}."""
    held = {}

    def add(word, area, label):
        held.setdefault(word, {})[area] = label
    for word, label in BUILT_IN.items():
        add(word, "built-in", label)
    for row in app.chatbot.config()["commands"]:
        add(row["name"], "chatbot", "a chat bot command")
    for row in app.redeems.rows():
        if row["on"]:                      # one switched off answers to nothing, and is checked when it is switched on
            add(row["command"], "redeems", "a loyalty points redeem")
    for ident, found in app.instances().items():
        if not app.library.has(found.get("overlay")):
            continue
        for word in of_overlay(app, ident, found):
            add(word, "overlay:" + ident, f"the overlay {found.get('name') or found['overlay']}")
    if app.moves.config()["on"]:
        add(app.moves.config()["word"], "moves", "scene moves")
    if app.lobby.config()["on"]:
        add(app.lobby.config()["word"], "lobby", "the viewer queue")
    if app.games.config("wheel")["on"]:
        rules = app.games.rules()
        for word in of_value(rules["command"]) + of_value(rules["joinWords"]):
            add(word, "wheel", "the Giveaway Wheel")
    for row in app.songs.words() if app.songs.used() else []:
        add(row["type"], "songs", "song requests")
    return held


def check(app, words, area):
    """Refuses a word that something other than `area` already answers to."""
    held = holders(app)
    for word in words:
        others = [label for found, label in held.get(word, {}).items() if found != area]
        if others:
            raise ValueError(f"{word} is already used by {others[0]}. Choose another word.")


def free(app, word):
    """The word, or it with the first number that makes it nobody's."""
    held = holders(app)
    if word not in held:
        return word
    return next(f"{word}{n}" for n in range(2, 1000) if f"{word}{n}" not in held)


def shared(app):
    """The words more than one thing answers to, with who. A giveaway overlay and the game it shows count as one."""
    found = {}
    for word, who in holders(app).items():
        labels = sorted(set(who.values()))
        if len(who) > 1 and not all(area == "wheel" or area.startswith("overlay:") and "Wheel" in who[area] for area in who):
            found[word] = labels
    return found
