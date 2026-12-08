"""What chat can type, for the Commands page: every overlay you have made, the games, the chat bot and the rest of the app.
An overlay is listed from the moment it is made, with a note when something has to happen before it will hear.

ACTIONS is what follows each overlay's command word, as COMMANDS.md lists it; a test keeps the two the same."""
import commandwords
import tally

ACTIONS = {
    "alert-box": ("skip", "replay", "pause", "resume", "clear", "test [kind]"),
    "be-right-back": ("show", "start [time]", "start at 20:30", "start meeting [time]", "start custom <words>", "add [meeting] <time>", "subtract <time>", "stop"),
    "camera": ("show", "hide", "cover <words>", "cover brb [time]", "cover away [time]"),
    "chat-feed": ("show", "clear", "hide <name>", "show <name>"),
    "chat-poll": ("start [60s] A, B, C", "end", "add <seconds>", "restart", "cancel", "undo", "show results", "hide"),
    "counter": ("show", "add [n]", "subtract [n]", "set <n>", "undo", "reset", "lock", "unlock"),
    "end-credits": ("start", "test", "stop", "reset"),
    "giveaway-wheel": ("spin [n]", "open", "close", "lock", "unlock", "add <names>", "remove <name>", "ban <name>", "unban <name>", "clear", "wipe", "reroll", "show winner", "show entries", "show who", "show follows", "set who <who>", "set follows <date or off>"),
    "hype-meter": ("show", "add <n>", "set level <n>", "reset", "pause", "resume"),
    "leaderboard": ("show [bits, gifts or tips]", "add <board> <name> <n>", "remove <name>", "reset [board]", "resume"),
    "now-playing": ("show", "hide", "refresh"),
    "rage-bar": ("show", "hide", "add [n]", "subtract [n]", "set <n>", "set level <n>", "fill", "nope", "lock [minutes]", "unlock", "reset", "test subs [n]", "test bits [n]"),
    "recent-activity": ("show", "clear", "reset"),
    "reminder": ("show", "add <time> [words]", "snooze [time]", "remove <number or words>", "clear", "clear all"),
    "rotating-panel": ("show [page]", "hide", "next", "back", "pause", "resume"),
    "spin-wheel": ("spin [n]", "open", "close", "add <names>", "remove <name>", "clear", "reroll", "skip", "delete", "ask <question>", "show winner", "set mode <mode>", "add forfeit <words>", "remove forfeit <words>", "clear forfeits", "reset lives"),
    "spot-the-lie": ("next", "skip", "back", "reset", "reload", "start [60s] [A, B, C]", "reveal <letter>", "end", "add <seconds>", "restart", "cancel", "undo", "show results", "show scores", "clear scores", "hide"),
    "squat-tracker": ("show", "add <n>", "subtract <n>", "set <n>", "reset", "lock", "unlock"),
    "start-countdown": ("show", "start [time]", "start at 20:30", "add <time>", "subtract <time>", "end", "stop"),
    "stream-goals": ("show", "set <what> <n>", "add <what> <n>", "subtract <what> <n>", "reset", "pause", "resume", "show snapshot", "hide snapshot"),
    "sub-goals": ("show incentives", "add incentive <subs> <words>", "remove incentive <number or words>", "clear incentives", "add subs <n>", "subtract subs <n>", "set subs <n>", "add bits <n>", "add tips <amount>", "reset subs", "start subs", "stop subs"),
    "subathon": ("show", "add <time>", "subtract <time>", "set <time>", "pause", "resume", "lock", "unlock", "release", "reset", "reset cap", "set day <n>", "set powerup <times> [time] [events]", "set powerup off", "sleep", "wake", "add incentive", "remove incentive", "clear incentives", "show incentives", "add subs <n>", "subtract subs <n>", "set subs <n>", "add bits <n>", "add tips <amount>", "reset subs", "start subs", "stop subs"),
    "transitions": ("show [kind] [seconds]", "close [kind]", "open"),
    "task-list": ("show", "add <words>", "done <number or words>", "undo <number or words>", "edit <number> <words>", "remove <number or words>", "clear", "clear all"),
    "tier3-spotlight": ("next", "add <name>", "remove <name>", "clear"),
    "unified-bar": ("show [card]", "hide", "next", "add <card> <part>", "remove <card> [part]", "clear <part>", "set <what> <n>", "reset"),
}
# What anybody may type. Everything else is for you, and by default your moderators.
ANYONE = {"be-right-back": ("show",), "chat-feed": ("show",), "counter": ("show",), "hype-meter": ("show",), "leaderboard": ("show [bits, gifts or tips]",),
          "rage-bar": ("show",), "recent-activity": ("show",), "reminder": ("show",), "rotating-panel": ("show [page]",), "spin-wheel": ("ask <question>",),
          "squat-tracker": ("show",), "start-countdown": ("show",), "stream-goals": ("show",), "sub-goals": ("show incentives",),
          "subathon": ("show incentives",), "task-list": ("show",)}
# Two Truths' steps are run by the app, so they need the game switched on and nothing else.
STEPS = ("next", "skip", "back", "reset", "reload")
CLOSED = "Its browser source is not open, so it will not hear these until it is."
GAME_OFF = "The game is switched off on the Games page."


def lines(word, actions, anyone=()):
    return [{"type": f"{word} {action}", "anyone": action in anyone} for action in actions]


def who(values):
    return "You" if values.get("whoCanManage") == "broadcaster" else "You and your moderators"


def overlay(app, ident, found, counts):
    """The commands of one overlay, or None when it has none."""
    name = found["overlay"]
    base = app.library.base(name)
    if base not in ACTIONS or base == "giveaway-wheel":
        return None
    values = app.field_data(dict(found, id=ident))
    word = str(values.get("tmCommand" if base == "subathon" else "command") or "").strip().lower()
    if not word.startswith("!"):
        return None
    actions, commands, notes = ACTIONS[base], [], []
    # The app hears for the ones it counts, whether or not their sources are open.
    heard = bool(app.library.native(name)) or counts.get(ident, 0) > 0
    if base == "unified-bar" and app.library.native(name):
        actions = [a for a in actions if not a.startswith("set ")]       # the app's numbers, put right with !totals
    if base == "spot-the-lie":
        steps, actions = [a for a in actions if a in STEPS], [a for a in actions if a not in STEPS]
        commands += lines("!lie" if app.library.native(name) else word, steps)
        if not app.games.config("lie")["on"]:
            notes.append(f"{', '.join(c['type'] for c in commands)} need the game switched on, on the Games page.")
    commands += lines(word, actions, ANYONE.get(base, ()))
    if not heard:
        notes.append(CLOSED)
    return {"title": found.get("name") or name, "who": who(values), "commands": commands, "overlay": ident, "note": " ".join(notes)}


def chat_bot(app):
    """The app's own commands and yours, which the chat bot answers."""
    config, groups = app.chatbot.config(), []
    own = {}
    for row in config["commands"]:
        if row["on"]:
            own.setdefault(row.get("group") or "Your own", []).append(
                {"type": row["name"], "anyone": row["access"] == "everyone", "does": row["reply"], "for": row["access"]})
    for name in sorted(own, key=lambda n: (n != "Your own", n)):
        groups.append({"title": f"Chat bot: {name}", "who": "", "commands": own[name]})
    built = [{"type": '!quote add "words" - @name', "anyone": False, "does": "Keeps a quote and who said it"},
             {"type": "!quote remove <number>", "anyone": False}]
    if config["shoutout"]["command"]:
        built.append({"type": "!so <name>", "anyone": False, "does": "Gives a shoutout"})
    if app.tally.on():
        built += [{"type": word, "anyone": True} for word in tally.COMMANDS if word != "!bit"]
    if app.points.on():
        built += [{"type": "!points", "anyone": True}, {"type": "!top", "anyone": True}, {"type": "!givepoints <name> <n>", "anyone": True},
                  {"type": "!addpoints <name> <n>", "anyone": False}]
    built.append({"type": "!hypetrain", "anyone": True, "does": "How the Hype Train stands"})
    return [{"title": "Chat bot: built in", "who": "", "commands": built}] + groups


def active(app):
    counts, groups, idle = app.hub.open_counts(), [], []
    for ident, found in app.instances().items():
        group = overlay(app, ident, found, counts)
        if group:
            groups.append(group)
    playing = app.games.config("wheel")["on"]
    if playing or any(app.library.base(f["overlay"]) == "giveaway-wheel" for f in app.instances().values()):
        rules = app.games.rules()
        joins = [w.strip() for w in str(rules["joinWords"]).replace(",", " ").split()]
        groups.append({"title": "Giveaway Wheel", "who": "You" if rules["whoCanSpin"] == "broadcaster" else "You and your moderators",
                       "note": "" if playing else GAME_OFF,
                       "commands": [{"type": w, "anyone": True, "does": "Enters the giveaway"} for w in joins] + lines(rules["command"], ACTIONS["giveaway-wheel"])})
    groups.append({"title": "This stream", "who": "You and your moderators",
                   "commands": lines("!totals", ("set bits <n>", "set subs <n>", "set bitsgoal <n>", "set subsgoal <n>", "reset"))})
    if app.chatbot.on():
        groups += chat_bot(app)
    else:
        idle.append({"title": "Chat bot", "why": "It is not running. Start it on the Chat bot page or from the dock."})
    songs = app.songs.words() if app.songs.on() else []
    if songs:
        groups.append({"title": "Song requests", "who": "", "commands": songs})
    elif app.songs.used():
        idle.append({"title": "Song requests", "why": "The song bot is not switched on."})
    if app.moves.config()["on"]:
        word = app.moves.config()["word"]
        groups.insert(0, {"title": "Scene moves", "who": "You and moderators", "note": "" if app.chatbot.on() else "The chat bot is not running, so these are not heard.",
                          "commands": [{"type": f"{word} <name> [seconds]", "anyone": False, "does": "Makes that move in the scene showing, and it stays (or give seconds)"},
                                       {"type": f"{word} back", "anyone": False, "does": "Puts the scene back"},
                                       {"type": f"{word} cam <spot>", "anyone": False, "does": "Drops the camera at top-left, top, top-right, left, middle, right, bottom-left, bottom or bottom-right"},
                                       {"type": f"{word} swipe <up|down|left|right> [scene]", "anyone": False, "does": "Slides to the next, previous or named scene"}]})
    if app.lobby.config()["on"]:
        word = app.lobby.config()["word"]
        groups.insert(0, {"title": "Viewer queue", "who": "Anyone", "note": "" if app.chatbot.on() else "The chat bot is not running, so these are not heard.",
                          "commands": [{"type": f"{word} {more}".strip(), "anyone": anyone, "does": does} for more, anyone, does in
                                       (("join", True, "Joins the queue"), ("leave", True, "Leaves it"), ("", True, "Says your place"), ("open", False, "Opens it"),
                                        ("close", False, "Closes it"), ("next", False, "Takes the next players"), ("remove <name>", False, "Takes somebody out"), ("clear", False, "Empties it"))]})
    if app.speech.config()["choose"] and app.speech.can():
        groups.insert(0, {"title": "Text to speech", "who": "Anyone", "note": "" if app.chatbot.on() else "The chat bot is not running, so these are not heard.",
                          "commands": [{"type": f"!tts voice {kind}", "anyone": True, "does": does} for kind, does in
                                       (("femme", "Reads your messages in the feminine voice"), ("masc", "Reads your messages in the masculine voice"),
                                        ("neutral", "Reads your messages in the neutral voice"), ("default", "Goes back to the usual voice"))]})
    if app.bit_sources():
        groups.insert(0, {"title": "Bit alerts", "who": "You and your moderators", "note": "" if app.chatbot.on() else "The chat bot is not running, so these are not heard.",
                          "commands": [{"type": "!bits skip", "anyone": False, "does": "Stops the alert that is playing"},
                                       {"type": "!bits hold", "anyone": False, "does": "Holds new alerts back"},
                                       {"type": "!bits release", "anyone": False, "does": "Plays those held back"}]})
    offered = [r for r in app.redeems.rows() if r["on"]] if app.points.on() else []
    if offered:
        name = app.points.config()["name"]
        groups.insert(0, {"title": "Redeems", "who": "", "note": "" if app.chatbot.on() else "The chat bot is not running, so these are not heard.",
                          "commands": [{"type": r["command"], "anyone": r["who"] == "everyone", "does": f"{r['cost']} {name}", "for": r["who"], "price": r["cost"]} for r in offered]})
    return {"connected": app.eventsub.state == "connected", "groups": groups, "idle": idle, "shared": commandwords.shared(app)}
