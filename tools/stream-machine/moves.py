"""Scene moves: OBS slides the game, the camera and another source about to make room for something, and then puts them
back exactly where they were.

Where everything was is written down before anything moves. If OBS closes, or the app does, part way through, the note is
still there and the scene is put right the next time OBS answers."""
import threading
import time

from obs import ObsError          # raised inside a job for OBS, so that the connection does not mistake it for its own trouble

# The ones where something fills the screen: it goes across first, and then the game pops out into its corner on top.
IN_TURN = ("pip", "camera")
MOVES = {
    "split": "Split screen: game one side, media the other",
    "stack": "Stacked: game on top, media underneath",
    "pip": "Picture in picture: media full screen, game in a corner",
    "camera": "Big camera: camera full screen, game in a corner",
    "squeeze": "TV squeeze: game shrinks, leaving a side column and a bottom strip",
    "drop": "Drop down: game slides down to show a banner above it",
    "tiny": "Chat's mischief: the game goes tiny",
    "upside": "Chat's mischief: the game turns upside down",
    "spin": "Chat's mischief: the game spins",
}
CORNERS = ("bottom-right", "bottom-left", "top-right", "top-left")
SOURCES = ("game", "camera", "media", "bitsMedia", "clipsMedia")
# What OBS lets us set on a source's place, and so what is needed to put it back.
KEPT = ("positionX", "positionY", "rotation", "scaleX", "scaleY", "alignment", "boundsType", "boundsAlignment", "boundsWidth",
        "boundsHeight", "cropLeft", "cropRight", "cropTop", "cropBottom", "cropToBounds")
SLIDE = 0.6                  # seconds to get there, and to get back
STEPS = 24
LONGEST = 600


def rect(transform):
    """Where something is on screen, as (middle across, middle down, width, height, turn)."""
    bounded = transform.get("boundsType") not in (None, "OBS_BOUNDS_NONE")
    wide = transform["boundsWidth"] if bounded else abs(transform.get("width", 0))
    high = transform["boundsHeight"] if bounded else abs(transform.get("height", 0))
    anchor, x, y = transform.get("alignment", 5), transform.get("positionX", 0), transform.get("positionY", 0)
    left = x if anchor & 1 else x - wide if anchor & 2 else x - wide / 2
    top = y if anchor & 4 else y - high if anchor & 8 else y - high / 2
    return (left + wide / 2, top + high / 2, wide, high, transform.get("rotation", 0))


def frame(place, fill=False):
    x, y, wide, high, turn = place
    return {"positionX": x, "positionY": y, "alignment": 0, "rotation": turn, "boundsAlignment": 0,
            "boundsType": "OBS_BOUNDS_SCALE_OUTER" if fill else "OBS_BOUNDS_SCALE_INNER", "cropToBounds": fill,
            "boundsWidth": max(1.0, wide), "boundsHeight": max(1.0, high)}


def restorable(transform):
    kept = {key: transform[key] for key in KEPT if key in transform}
    for key in ("boundsWidth", "boundsHeight"):
        if kept.get(key, 1) < 1:
            del kept[key]                 # OBS gives 0 for a source without bounds, and then will not take 0 back
    return kept


def between(start, end, share):
    eased = share * share * (3 - 2 * share)
    return tuple(a + (b - a) * eased for a, b in zip(start, end))


def corner(where, width, height):
    wide, high, gap = width * 0.28, height * 0.28, width * 0.015
    x = wide / 2 + gap if where.endswith("left") else width - wide / 2 - gap
    y = high / 2 + gap if where.startswith("top") else height - high / 2 - gap
    return (x, y, wide, high, 0)


def plan(move, config, width, height, now):
    """What goes where: {"game": place, "camera": place, "media": place}, and who is lifted above whom."""
    whole, mid = (width / 2, height / 2, width, height, 0), (width / 2, height / 2)
    flip = config["side"] == "right"
    half = lambda right: (width * (0.75 if right else 0.25), mid[1], width / 2, height, 0)
    if move == "split":
        return {"game": half(flip), "media": half(not flip)}, None
    if move == "stack":
        return {"game": (mid[0], height * 0.25, width, height / 2, 0), "media": (mid[0], height * 0.75, width, height / 2, 0)}, None
    if move == "pip":
        return {"media": whole, "game": corner(config["corner"], width, height)}, ("game", "media")
    if move == "camera":
        return {"camera": whole, "game": corner(config["corner"], width, height)}, ("game", "camera")
    if move == "squeeze":
        return {"game": (width * 0.39, height * 0.39, width * 0.78, height * 0.78, 0), "media": whole}, ("game", "media")
    if move == "drop":
        x, y, wide, high, turn = now["game"]
        return {"game": (x, y + height * 0.18, wide, high, turn), "media": (mid[0], height * 0.09, width, height * 0.18, 0)}, None
    x, y, wide, high, turn = now["game"]
    if move == "tiny":
        return {"game": (mid[0], mid[1], width * 0.22, height * 0.22, turn)}, None
    if move == "upside":
        return {"game": (x, y, wide, high, turn + 180)}, None
    return {"game": (x, y, wide * 0.7, high * 0.7, turn)}, None


def entry(move, config, width, height):
    """Where the incoming picture waits, just off screen, so that it is pulled in with its edge against the one leaving."""
    flip = config["side"] == "right"
    return {"split": (width * (-0.25 if flip else 1.25), height / 2, width / 2, height, 0),
            "stack": (width / 2, height * 1.25, width, height / 2, 0),
            "pip": (width * 1.5, height / 2, width, height, 0),
            "squeeze": (width / 2, height / 2, width, height, 0),      # a backdrop: it is there already as the game shrinks
            "drop": (width / 2, -height * 0.09, width, height * 0.18, 0)}.get(move)


def edges(move, config, places, width, height):
    """The seams to draw along, as shares of the screen. `before` says the new picture is to the left of, or above, one."""
    media, game = places.get("media"), places.get("game")
    lines = []
    if move == "squeeze" and game:
        x, y, wide, high, _ = game
        lines = [{"flat": False, "before": False, "at": (x + wide / 2) / width}, {"flat": True, "before": False, "at": (y + high / 2) / height}]
    elif media:
        x, y, wide, high, _ = media
        if move == "split":
            before = config["side"] == "right"
            lines.append({"flat": False, "before": before, "at": (x + wide / 2 if before else x - wide / 2) / width})
        elif move == "pip":
            lines.append({"flat": False, "before": False, "at": (x - wide / 2) / width})
        elif move == "stack":
            lines.append({"flat": True, "before": False, "at": (y - high / 2) / height})
        elif move == "drop":
            lines.append({"flat": True, "before": True, "at": (y + high / 2) / height})
    return [dict(line, at=round(max(0.0, min(1.0, line["at"])), 4)) for line in lines]


class Moves:
    def __init__(self, settings, undo, obs, turns=None, sleep=time.sleep, background=True):
        self.settings, self.undo, self.obs, self.turns = settings, undo, obs, turns
        self.sleep, self.background = sleep, background
        self.lock = threading.RLock()
        self.one = threading.Lock()                  # one move at a time
        self.playing = None                          # (name, the event that ends it)
        self.with_ticket = {}
        self.problem = ""
        self.show_edge = lambda lines: None          # told where the seam is, for the Move Edge overlay

    # ---- settings ----------------------------------------------------------------------------------------------------

    def config(self):
        usual = {"on": False, "word": "!move", "seconds": 20, "side": "left", "corner": "bottom-right", "fill": True,
                 "bits": "", "clips": "", **{key: "" for key in SOURCES}}
        return dict(usual, **self.settings.get("moves", {}))

    def save(self, sent):
        kept = self.config()
        for key in SOURCES:
            if key in sent:
                kept[key] = str(sent[key]).strip()[:200]
        for key in ("on", "fill"):
            if key in sent:
                kept[key] = sent[key] is True
        if "word" in sent:
            word = str(sent["word"]).strip().lower()[:30]
            if not word.startswith("!") or len(word) < 2 or " " in word:
                raise ValueError("The chat word starts with ! and has no spaces.")
            kept["word"] = word
        if "seconds" in sent:
            seconds = sent["seconds"]
            if not isinstance(seconds, int) or not 3 <= seconds <= LONGEST:
                raise ValueError(f"A move lasts from 3 to {LONGEST} seconds.")
            kept["seconds"] = seconds
        for key, allowed in (("side", ("left", "right")), ("corner", CORNERS), ("bits", ("",) + tuple(MOVES)), ("clips", ("",) + tuple(MOVES))):
            if key in sent:
                if sent[key] not in allowed:
                    raise ValueError(f"{sent[key]} is not a choice for {key}.")
                kept[key] = sent[key]
        self.settings.set("moves", kept)

    def status(self):
        playing = self.playing
        return {"config": self.config(), "moves": [{"id": key, "label": label} for key, label in MOVES.items()],
                "corners": list(CORNERS), "playing": playing[0] if playing else "", "problem": self.problem,
                "waiting": bool(self.undo.get("items"))}

    def sources(self):
        """The names of what is in the scene OBS is showing, for choosing from."""
        def work(obs):
            scene = obs.ask("GetCurrentProgramScene").get("currentProgramSceneName", "")
            items = obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or []
            return {"scene": scene, "sources": [str(item.get("sourceName", "")) for item in items][::-1]}
        return self.obs.run(work)

    # ---- moving ------------------------------------------------------------------------------------------------------

    def start(self, move, seconds=None, media=None, queue=True, until=None):
        """Make a move. It ends after `seconds`, or when `until` is set, and either way when `back` is called."""
        if move not in MOVES:
            raise ValueError("That is not a move.")
        config = self.config()
        if not config["game"]:
            raise ValueError("First say which OBS source is your game, on the Scene moves page.")
        if move == "camera" and not config["camera"]:
            raise ValueError("Say which OBS source is your camera, on the Scene moves page.")
        ended = until or threading.Event()
        if until is None:
            hold = max(3, min(LONGEST, int(seconds or config["seconds"])))
        else:
            hold = LONGEST
        work = lambda: self.play(move, dict(config, media=media or config["media"]), hold, ended, queue)
        if self.background:
            threading.Thread(target=work, daemon=True).start()
        else:
            work()
        return ended

    def play(self, move, config, hold, ended, queue):
        who = f"move{id(ended)}"
        with self.one:
            if ended.is_set():
                return
            self.playing = (move, ended)
            try:
                # On its own a move waits its turn like anything else. One going with an alert is part of that alert's turn.
                if queue and self.turns:
                    while not self.turns.ask(who, "silent", who):
                        if ended.wait(0.2):
                            return
                if not self.put_back():
                    return                                   # never move on top of a move that is still to be undone
                found = self.obs.run(lambda obs: self.go(obs, move, config))
                try:
                    if move == "spin":
                        self.obs.run(lambda obs: self.spin(obs, found, min(hold, 12), ended))
                    else:
                        waited = 0
                        while waited < hold and not ended.wait(min(2, hold - waited)):
                            waited += 2
                            if queue and self.turns:
                                self.turns.ask(who, "silent", who)      # still here
                finally:
                    self.put_back(slide=True)
            except ValueError as error:
                self.problem = str(error)
            finally:
                self.playing = None
                if queue and self.turns:
                    self.turns.done(who)

    def check(self, move):
        """Says now, before anything is waited for, why a move could not be made."""
        config = self.config()
        if move not in MOVES or not config["game"]:
            return
        self.obs.run(lambda obs: self.look(obs, move, config))

    def look(self, obs, move, config):
        """The scene, its size and the sources a move would use, or why it cannot be made."""
        scene = obs.ask("GetCurrentProgramScene").get("currentProgramSceneName", "")
        video = obs.ask("GetVideoSettings")
        width, height = video.get("baseWidth", 1920), video.get("baseHeight", 1080)
        items = {str(i.get("sourceName", "")): i for i in obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or []}
        found = {}
        for part in ("game", "camera", "media"):
            item = items.get(config.get(part) or "")
            if item:
                transform = obs.ask("GetSceneItemTransform", {"sceneName": scene, "sceneItemId": item["sceneItemId"]})["sceneItemTransform"]
                found[part] = {"part": part, "id": item["sceneItemId"], "name": config[part], "transform": transform,
                               "index": item.get("sceneItemIndex", 0), "enabled": item.get("sceneItemEnabled", True)}
        for part in ("game",) + (("camera",) if move == "camera" else ()):
            if part not in found:
                raise ObsError(f"{config.get(part)} is not in the scene {scene}, so nothing was moved.")
            if not found[part]["transform"].get("sourceWidth", 1):
                raise ObsError(f"{config[part]} has no picture yet, so nothing was moved. Open what it captures, or check it in OBS, and try again.")
        return scene, width, height, found

    def go(self, obs, move, config):
        scene, width, height, found = self.look(obs, move, config)
        now = {part: rect(one["transform"]) for part, one in found.items()}
        planned, lift = plan(move, config, width, height, now)
        places = {part: place for part, place in planned.items() if part in found}
        coming = entry(move, config, width, height)
        if coming and "media" in places:
            found["media"]["from"] = list(coming)
        fill = config["fill"]
        # The seam is worked out even with nothing chosen to fill the space, so the edge still leads the way.
        seam = {"move": move, "side": config["side"], "size": [width, height], "from": list(coming) if coming else None,
                "to": list(planned["media"]) if "media" in planned else None,
                "game": [list(now["game"]), list(planned.get("game", now["game"]))], "fill": fill}
        self.undo.set("seam", seam)
        # Written down first: whatever happens next, this is how the scene is put back.
        self.undo.set("scene", scene)
        self.undo.set("items", [{k: v for k, v in found[part].items()} for part in places])
        for part in places:
            if not found[part]["enabled"]:
                if "from" in found[part]:           # put where it comes in from before it can be seen
                    obs.ask("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": found[part]["id"], "sceneItemTransform": frame(coming, fill)})
                obs.ask("SetSceneItemEnabled", {"sceneName": scene, "sceneItemId": found[part]["id"], "sceneItemEnabled": True})
        if move not in IN_TURN and lift and lift[0] in places and lift[1] in places:
            self.over(obs, scene, found[lift[0]]["id"], found[lift[1]]["id"])
        # A source that was not showing has nowhere to slide from, so it grows from where it is going.
        starts = {part: now[part] if found[part]["enabled"] and now[part][2] and now[part][3] else
                  (places[part][0], places[part][1], 1, 1, 0) for part in places}
        if coming and "media" in places:
            starts["media"] = coming
        ids = {part: found[part]["id"] for part in places}
        follow = lambda share: self.seam_at(seam, share)
        if move in IN_TURN and lift and lift[0] in places and lift[1] in places:
            small, big = lift
            self.over(obs, scene, ids[big], ids[small])
            self.slide(obs, scene, {big: ids[big]}, starts, places, fill, follow)
            point = (places[small][0], places[small][1], 1, 1, 0)
            obs.ask("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": ids[small], "sceneItemTransform": frame(point, fill)})
            self.over(obs, scene, ids[small], ids[big])
            self.slide(obs, scene, {small: ids[small]}, {small: point}, places, fill)
        else:
            self.slide(obs, scene, ids, starts, places, fill, follow)
        return {"scene": scene, "items": found, "places": places}

    def over(self, obs, scene, above, below):
        """Lifts one source over another, if it is not over it already."""
        at = {i.get("sceneItemId"): i.get("sceneItemIndex", 0) for i in obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or []}
        if at.get(above, 0) < at.get(below, 0):
            obs.ask("SetSceneItemIndex", {"sceneName": scene, "sceneItemId": above, "sceneItemIndex": at[below]})

    def seam_at(self, seam, share):
        """Where the seam is `share` of the way into a move."""
        if not seam:
            return
        places = {"game": between(seam["game"][0], seam["game"][1], share)}
        if seam["to"]:
            places["media"] = between(seam["from"] or seam["to"], seam["to"], share)
        self.show_edge(edges(seam["move"], seam, places, *seam["size"]))

    def slide(self, obs, scene, ids, starts, ends, fill=False, each=None):
        for step in range(1, STEPS + 1):
            for part, ident in ids.items():
                place = between(starts[part], ends[part], step / STEPS)
                obs.ask("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": ident, "sceneItemTransform": frame(place, fill)})
            if each:
                each(step / STEPS)
            self.sleep(SLIDE / STEPS)

    def spin(self, obs, found, seconds, ended):
        x, y, wide, high, turn = found["places"]["game"]
        steps = int(seconds / 0.025)
        for step in range(1, steps + 1):
            if ended.is_set():
                return
            obs.ask("SetSceneItemTransform", {"sceneName": found["scene"], "sceneItemId": found["items"]["game"]["id"],
                                              "sceneItemTransform": {"rotation": turn + (step * 0.025 * 180) % 360}})
            self.sleep(0.025)

    def put_back(self, slide=False):
        """Returns everything to where it was written down. False if OBS would not answer, and the note is kept."""
        with self.lock:
            saved, scene = self.undo.get("items") or [], self.undo.get("scene") or ""
            seam = self.undo.get("seam")
            if not saved:
                return True

            def work(obs):
                here = {i.get("sceneItemId"): str(i.get("sourceName", "")) for i in
                        obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or []}
                found = [one for one in saved if here.get(one["id"]) == one["name"]]     # one since removed is left alone
                if slide and found:
                    ids, starts = {}, {}
                    for number, one in enumerate(found):
                        ids[number] = one["id"]
                        starts[number] = rect(obs.ask("GetSceneItemTransform", {"sceneName": scene, "sceneItemId": one["id"]})["sceneItemTransform"])
                    ends = {number: tuple(one["from"]) if one.get("from") else rect(one["transform"]) if one["enabled"] else
                            (starts[number][0], starts[number][1], 1, 1, 0) for number, one in enumerate(found)}
                    fill, follow = bool(seam and seam["fill"]), lambda share: self.seam_at(seam, 1 - share)
                    small = next((n for n, one in enumerate(found) if one.get("part") == "game"), None)
                    if seam and seam["move"] in IN_TURN and small is not None and len(found) == 2:
                        big = 1 - small
                        point = (starts[small][0], starts[small][1], 1, 1, 0)
                        self.slide(obs, scene, {small: ids[small]}, starts, {small: point}, fill)
                        self.over(obs, scene, ids[big], ids[small])
                        obs.ask("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": ids[small], "sceneItemTransform": restorable(found[small]["transform"])})
                        self.slide(obs, scene, {big: ids[big]}, starts, ends, fill, follow)
                    else:
                        self.slide(obs, scene, ids, starts, ends, fill, follow)
                for one in found:
                    if not one["enabled"]:
                        obs.ask("SetSceneItemEnabled", {"sceneName": scene, "sceneItemId": one["id"], "sceneItemEnabled": False})
                    obs.ask("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": one["id"], "sceneItemTransform": restorable(one["transform"])})
                for one in sorted(found, key=lambda one: one["index"]):
                    obs.ask("SetSceneItemIndex", {"sceneName": scene, "sceneItemId": one["id"], "sceneItemIndex": one["index"]})
            try:
                self.obs.run(work)
            except ValueError as error:
                self.show_edge([])
                self.problem = f"The scene has not been put back yet. {error}"
                return False
            self.show_edge([])
            self.undo.set("items", [])
            self.problem = ""
            return True

    def back(self):
        """End whatever move is on and put the scene right."""
        playing = self.playing
        if playing:
            playing[1].set()
        elif self.undo.get("items"):
            if self.background:
                threading.Thread(target=self.put_back, daemon=True).start()
            else:
                self.put_back()

    # ---- what sets one off -------------------------------------------------------------------------------------------

    def turn(self, key, on):
        """Something has begun or finished its turn on stream. A move goes with bit alerts or clips if one is chosen."""
        kind = "bits" if " bits|" in key else "clips" if " clip|" in key else ""
        if not kind:
            return
        if not on:
            ended = self.with_ticket.pop(key, None)
            if ended:
                ended.set()
            return
        config = self.config()
        if config[kind] and config["game"] and not self.playing:
            ended = self.with_ticket[key] = threading.Event()
            try:
                self.start(config[kind], media=config[kind + "Media"] or None, queue=False, until=ended)
            except ValueError as error:
                self.problem = str(error)

    def chat(self, word, rest, badges):
        """What to answer, "" for nothing, or None when the message is not for scene moves."""
        config = self.config()
        if not config["on"] or word != config["word"]:
            return None
        parts = rest.lower().split()
        if not badges & {"broadcaster", "moderator"} or not parts:
            return ""
        if parts[0] == "back":
            self.back()
            return ""
        if parts[0] not in MOVES:
            return f"Moves are: {', '.join(MOVES)}, or back."
        try:
            self.start(parts[0], int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else None)
        except ValueError as error:
            return str(error)
        return ""
