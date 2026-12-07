"""Scene moves: OBS slides one source, A, aside to bring in another, B, and then puts them back exactly where they were.
A and B can be any two sources in the scene: a game, a camera, a video, a chat window. Each scene has its own list of
moves, each with a name, so the same name can bring in something different from one scene to the next.

Where everything was is written down before anything moves. If OBS closes, or the app does, part way through, the note is
still there and the scene is put right the next time OBS answers."""
import re
import threading
import time

from obs import ObsError          # raised inside a job for OBS, so that the connection does not mistake it for its own trouble

# Where something fills the screen: it goes across first, and then A pops out into its corner on top.
IN_TURN = ("pip",)
MOVES = {
    "split": "Split screen: A one side, B the other",
    "stack": "Stacked: A on top, B underneath",
    "pip": "Picture in picture: B full screen, A in a corner",
    "squeeze": "TV squeeze: A shrinks, with B as the backdrop around it",
    "drop": "Drop down: A slides down to show B as a banner above it",
    "tiny": "Chat's mischief: A goes tiny",
    "upside": "Chat's mischief: A turns upside down",
    "spin": "Chat's mischief: A spins",
}
CORNERS = ("bottom-right", "bottom-left", "top-right", "top-left")
NAME = re.compile(r"[a-z0-9_-]{1,30}")
MOST_ROWS = 40
# Going through a feed: up or left is on to the next scene, down or right back to the one before.
SWIPES = {"up": 1, "left": 1, "down": -1, "right": -1}
# The side of the incoming scene that meets the outgoing one. An edge drawn there is carried across by OBS with the scene.
LEADING = {"up": "top", "down": "bottom", "left": "left", "right": "right"}
NO_SLIDE = "OBS has no Slide transition yet. In OBS, under Scene Transitions, press + and choose Slide, once."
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
    """What goes where: {"a": place, "b": place}, and who is lifted above whom."""
    whole, mid = (width / 2, height / 2, width, height, 0), (width / 2, height / 2)
    flip = config["side"] == "right"
    half = lambda right: (width * (0.75 if right else 0.25), mid[1], width / 2, height, 0)
    if move == "split":
        return {"a": half(flip), "b": half(not flip)}, None
    if move == "stack":
        return {"a": (mid[0], height * 0.25, width, height / 2, 0), "b": (mid[0], height * 0.75, width, height / 2, 0)}, None
    if move == "pip":
        return {"b": whole, "a": corner(config["corner"], width, height)}, ("a", "b")
    if move == "squeeze":
        return {"a": (width * 0.39, height * 0.39, width * 0.78, height * 0.78, 0), "b": whole}, ("a", "b")
    if move == "drop":
        x, y, wide, high, turn = now["a"]
        return {"a": (x, y + height * 0.18, wide, high, turn), "b": (mid[0], height * 0.09, width, height * 0.18, 0)}, None
    x, y, wide, high, turn = now["a"]
    if move == "tiny":
        return {"a": (mid[0], mid[1], width * 0.22, height * 0.22, turn)}, None
    if move == "upside":
        return {"a": (x, y, wide, high, turn + 180)}, None
    return {"a": (x, y, wide * 0.7, high * 0.7, turn)}, None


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
    incoming, main = places.get("b"), places.get("a")
    lines = []
    if move == "squeeze" and main:
        x, y, wide, high, _ = main
        lines = [{"flat": False, "before": False, "at": (x + wide / 2) / width}, {"flat": True, "before": False, "at": (y + high / 2) / height}]
    elif incoming:
        x, y, wide, high, _ = incoming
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


def outline(place, width, height):
    """A frame round something small that sits over something else, as shares of the screen."""
    x, y, wide, high, _ = place
    return {"box": [round((x - wide / 2) / width, 4), round((y - high / 2) / height, 4), round(wide / width, 4), round(high / height, 4)]}


class NotHere(ObsError):
    """The scene OBS is showing has no move by that name, which is only worth saying to somebody who asked for it."""


def row(sent):
    """One move in a scene's list, checked."""
    if not isinstance(sent, dict) or sent.get("move") not in MOVES:
        raise ValueError("Choose what kind of move each one is.")
    name = str(sent.get("name") or sent["move"]).strip().lower().replace(" ", "-")
    if not NAME.fullmatch(name) or name == "back" or name.startswith("swipe"):
        raise ValueError(f"{name} cannot be a name. Use letters, numbers and hyphens, and not the words back or swipe.")
    seconds = sent.get("seconds") or 0
    if not isinstance(seconds, int) or seconds and not 3 <= seconds <= LONGEST:
        raise ValueError(f"{name}: a move lasts from 3 to {LONGEST} seconds, or leave it empty for the usual.")
    return {"name": name, "move": sent["move"], "a": str(sent.get("a", "")).strip()[:200], "b": str(sent.get("b", "")).strip()[:200],
            "seconds": seconds, "side": "right" if sent.get("side") == "right" else "left",
            "corner": sent["corner"] if sent.get("corner") in CORNERS else CORNERS[0]}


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
        usual = {"on": False, "word": "!move", "seconds": 20, "fill": True, "bits": "", "clips": "", "scenes": {}, "feed": [], "swipeMs": 500}
        return dict(usual, **self.settings.get("moves", {}))

    def names(self, config=None):
        """Every name any scene has given a move, for the places that set one off."""
        return sorted({one["name"] for rows in (config or self.config())["scenes"].values() for one in rows})

    def save(self, sent):
        kept = self.config()
        if "scene" in sent:                            # one scene's whole list
            scene, rows = str(sent["scene"])[:200], sent.get("rows")
            if not scene or not isinstance(rows, list) or len(rows) > MOST_ROWS:
                raise ValueError("Those are not the moves for a scene.")
            made = [row(one) for one in rows]
            twice = next((one["name"] for number, one in enumerate(made) if one["name"] in [o["name"] for o in made[:number]]), None)
            if twice:
                raise ValueError(f"Two moves in {scene} are called {twice}.")
            kept["scenes"] = {name: list_ for name, list_ in dict(kept["scenes"], **{scene: made}).items() if list_}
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
        if "feed" in sent:
            if not isinstance(sent["feed"], list) or len(sent["feed"]) > 100:
                raise ValueError("That is not a list of scenes.")
            kept["feed"] = [str(name)[:200] for name in sent["feed"]]
        if "swipeMs" in sent:
            if not isinstance(sent["swipeMs"], int) or not 150 <= sent["swipeMs"] <= 3000:
                raise ValueError("A swipe takes from 150 to 3000 milliseconds.")
            kept["swipeMs"] = sent["swipeMs"]
        for key in ("bits", "clips"):
            if key in sent:
                name = str(sent[key]).strip().lower()
                if name and name not in self.names(kept) and name[6:] not in SWIPES:
                    raise ValueError(f"There is no move called {name}.")
                kept[key] = name
        self.settings.set("moves", kept)

    def status(self):
        playing, config = self.playing, self.config()
        return {"config": config, "kinds": [{"id": key, "label": label} for key, label in MOVES.items()], "names": self.names(config),
                "corners": list(CORNERS), "playing": playing[0] if playing else "", "problem": self.problem,
                "waiting": bool(self.undo.get("items"))}

    def sources(self, scene=""):
        """The scenes OBS has, and what is in one of them (the one showing, unless another is named)."""
        def work(obs):
            found = obs.ask("GetSceneList")
            current = found.get("currentProgramSceneName", "")
            scenes = [s["sceneName"] for s in found.get("scenes", [])][::-1]
            wanted = scene if scene in scenes else current
            items = obs.ask("GetSceneItemList", {"sceneName": wanted}).get("sceneItems") or []
            slide = any(t.get("transitionKind") == "slide_transition" for t in obs.ask("GetSceneTransitionList").get("transitions") or [])
            video = obs.ask("GetVideoSettings")
            return {"scenes": scenes, "current": current, "scene": wanted, "slide": slide, "width": video.get("baseWidth", 1920),
                    "height": video.get("baseHeight", 1080), "sources": [str(item.get("sourceName", "")) for item in items][::-1]}
        return self.obs.run(work)

    # ---- moving ------------------------------------------------------------------------------------------------------

    def start(self, name, seconds=None, queue=True, until=None):
        """Make the move of this name in the scene showing. It ends after `seconds`, or when `until` is set, and either way
        when `back` is called."""
        name = str(name).lower()
        config = self.config()
        if name.startswith("swipe-") and name[6:] in SWIPES:
            return self.swipe(name[6:])
        if name not in self.names(config) and name not in MOVES:
            raise ValueError(f"No move is called {name}. Add one on the Scene moves page.")
        ended = until or threading.Event()
        work = lambda: self.play(name, config, seconds, ended, queue, until is not None)
        if self.background:
            threading.Thread(target=work, daemon=True).start()
        else:
            work()
        return ended

    def play(self, name, config, seconds, ended, queue, going_with=False):
        who = f"move{id(ended)}"
        with self.one:
            if ended.is_set():
                return
            self.playing = (name, ended)
            try:
                # On its own a move waits its turn like anything else. One going with an alert is part of that alert's turn.
                if queue and self.turns:
                    while not self.turns.ask(who, "silent", who):
                        if ended.wait(0.2):
                            return
                if not self.put_back():
                    return                                   # never move on top of a move that is still to be undone
                found = self.obs.run(lambda obs: self.go(obs, name, config))
                hold = LONGEST if going_with else max(3, min(LONGEST, int(seconds or found["seconds"] or config["seconds"])))
                try:
                    if found["move"] == "spin":
                        self.obs.run(lambda obs: self.spin(obs, found, min(hold, 12), ended))
                    else:
                        waited = 0
                        while waited < hold and not ended.wait(min(2, hold - waited)):
                            waited += 2
                            if queue and self.turns:
                                self.turns.ask(who, "silent", who)      # still here
                finally:
                    self.put_back(slide=True)
            except NotHere as error:
                if not going_with:
                    self.problem = str(error)
            except ValueError as error:
                self.problem = str(error)
            finally:
                self.playing = None
                if queue and self.turns:
                    self.turns.done(who)

    def check(self, name):
        """Says now, before anything is waited for, why a move could not be made."""
        config = self.config()
        self.obs.run(lambda obs: self.look(obs, str(name).lower(), config))

    def look(self, obs, name, config):
        """The scene, the move of that name in it, its size and its two sources, or why it cannot be made."""
        scene = obs.ask("GetCurrentProgramScene").get("currentProgramSceneName", "")
        rows = config["scenes"].get(scene, [])
        one = next((r for r in rows if r["name"] == name), None) or next((r for r in rows if r["move"] == name), None)
        if not one:
            raise NotHere(f"The scene {scene} has no move called {name}.")
        if not one["a"]:
            raise ObsError(f"{one['name']} in {scene} has no source A yet.")
        if one["a"] == one["b"]:
            raise ObsError(f"{one['name']} in {scene} has the same source as A and B.")
        video = obs.ask("GetVideoSettings")
        width, height = video.get("baseWidth", 1920), video.get("baseHeight", 1080)
        items = {str(i.get("sourceName", "")): i for i in obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or []}
        found = {}
        for part in ("a", "b"):
            item = items.get(one[part])
            if item:
                transform = obs.ask("GetSceneItemTransform", {"sceneName": scene, "sceneItemId": item["sceneItemId"]})["sceneItemTransform"]
                found[part] = {"part": part, "id": item["sceneItemId"], "name": one[part], "transform": transform,
                               "index": item.get("sceneItemIndex", 0), "enabled": item.get("sceneItemEnabled", True)}
        if "a" not in found:
            raise ObsError(f"{one['a']} is not in the scene {scene}, so nothing was moved.")
        if not found["a"]["transform"].get("sourceWidth", 1):
            raise ObsError(f"{one['a']} has no picture yet, so nothing was moved. Open what it captures, or check it in OBS, and try again.")
        return scene, one, width, height, found

    def go(self, obs, name, config):
        scene, one, width, height, found = self.look(obs, name, config)
        move, config = one["move"], dict(config, side=one["side"], corner=one["corner"])
        now = {part: rect(one["transform"]) for part, one in found.items()}
        planned, lift = plan(move, config, width, height, now)
        places = {part: place for part, place in planned.items() if part in found}
        coming = entry(move, config, width, height)
        if coming and "b" in places:
            found["b"]["from"] = list(coming)
        fill = config["fill"]
        # The seam is worked out even with nothing chosen to fill the space, so the edge still leads the way.
        seam = {"move": move, "side": config["side"], "size": [width, height], "from": list(coming) if coming else None,
                "to": list(planned["b"]) if "b" in planned else None,
                "a": [list(now["a"]), list(planned.get("a", now["a"]))], "fill": fill}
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
        if coming and "b" in places:
            starts["b"] = coming
        ids = {part: found[part]["id"] for part in places}
        follow = lambda share: self.seam_at(seam, share)
        if move in IN_TURN and lift and lift[0] in places and lift[1] in places:
            small, big = lift
            self.over(obs, scene, ids[big], ids[small])
            self.slide(obs, scene, {big: ids[big]}, starts, places, fill, follow)
            point = (places[small][0], places[small][1], 1, 1, 0)
            obs.ask("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": ids[small], "sceneItemTransform": frame(point, fill)})
            self.over(obs, scene, ids[small], ids[big])
            self.slide(obs, scene, {small: ids[small]}, {small: point}, places, fill,
                       lambda share: self.show_edge([outline(between(point, places[small], share), width, height)]))
        else:
            self.slide(obs, scene, ids, starts, places, fill, follow)
        return {"scene": scene, "items": found, "places": places, "move": move, "seconds": one["seconds"]}

    def over(self, obs, scene, above, below):
        """Lifts one source over another, if it is not over it already."""
        at = {i.get("sceneItemId"): i.get("sceneItemIndex", 0) for i in obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or []}
        if at.get(above, 0) < at.get(below, 0):
            obs.ask("SetSceneItemIndex", {"sceneName": scene, "sceneItemId": above, "sceneItemIndex": at[below]})

    def seam_at(self, seam, share):
        """Where the seam is `share` of the way into a move."""
        if not seam:
            return
        places = {"a": between(seam["a"][0], seam["a"][1], share)}
        if seam["to"]:
            places["b"] = between(seam["from"] or seam["to"], seam["to"], share)
        self.show_edge(edges(seam["move"], seam, places, *seam["size"]))

    def slide(self, obs, scene, ids, starts, ends, fill=False, each=None):
        for step in range(1, STEPS + 1):
            # The edge is told first: a browser source takes a frame or two longer to draw than OBS takes to move its sources.
            if each:
                each(step / STEPS)
            for part, ident in ids.items():
                place = between(starts[part], ends[part], step / STEPS)
                obs.ask("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": ident, "sceneItemTransform": frame(place, fill)})
            self.sleep(SLIDE / STEPS)

    def spin(self, obs, found, seconds, ended):
        x, y, wide, high, turn = found["places"]["a"]
        steps = int(seconds / 0.025)
        for step in range(1, steps + 1):
            if ended.is_set():
                return
            obs.ask("SetSceneItemTransform", {"sceneName": found["scene"], "sceneItemId": found["items"]["a"]["id"],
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
                    small = next((n for n, one in enumerate(found) if one.get("part") == "a"), None)
                    if seam and seam["move"] in IN_TURN and small is not None and len(found) == 2:
                        big = 1 - small
                        point = (starts[small][0], starts[small][1], 1, 1, 0)
                        self.slide(obs, scene, {small: ids[small]}, starts, {small: point}, fill,
                                   lambda share: self.show_edge([outline(between(starts[small], point, share), *seam["size"])]))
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

    # ---- swiping between scenes --------------------------------------------------------------------------------------

    def swipe(self, direction, scene=""):
        """Slides to another scene, as through a feed: the next or the one before, or the one named."""
        if direction not in SWIPES:
            raise ValueError("Swipe up, down, left or right.")
        self.back()                                  # a move in progress is undone before leaving its scene
        config = self.config()
        if self.background:
            threading.Thread(target=self.swiping, args=(direction, scene, config), daemon=True).start()
        else:
            self.swiping(direction, scene, config)

    def swiping(self, direction, scene, config):
        with self.one:
            try:
                self.obs.run(lambda obs: self.slide_to(obs, direction, scene, config))
                self.problem = ""
            except ValueError as error:
                self.problem = str(error)

    def slide_to(self, obs, direction, scene, config):
        listed = obs.ask("GetSceneList")
        current = listed.get("currentProgramSceneName", "")
        scenes = [s["sceneName"] for s in listed.get("scenes", [])][::-1]
        feed = [name for name in scenes if not config["feed"] or name in config["feed"]]
        if scene:
            wanted = next((name for name in scenes if name.lower() == scene.lower()), None)
            if not wanted:
                raise ObsError(f"There is no scene called {scene}.")
        else:
            if not feed:
                raise ObsError("None of the scenes ticked for swiping are in OBS.")
            wanted = feed[(feed.index(current) + SWIPES[direction]) % len(feed)] if current in feed else feed[0]
        if wanted == current:
            return
        transitions = obs.ask("GetSceneTransitionList").get("transitions") or []
        slide = next((t["transitionName"] for t in transitions if t.get("transitionKind") == "slide_transition"), None)
        if not slide:
            raise ObsError(NO_SLIDE)
        before = obs.ask("GetCurrentSceneTransition")
        obs.ask("SetCurrentSceneTransition", {"transitionName": slide})
        try:
            obs.ask("SetCurrentSceneTransitionDuration", {"transitionDuration": config["swipeMs"]})
            obs.ask("SetCurrentSceneTransitionSettings", {"transitionSettings": {"direction": direction}, "overlay": True})
            self.show_edge([{"lip": LEADING[direction]}])
            self.sleep(0.12)                                   # so the edge is drawn before the incoming scene is first seen
            obs.ask("SetCurrentProgramScene", {"sceneName": wanted})
            self.sleep(config["swipeMs"] / 1000)
            self.show_edge([])
            self.sleep(0.25)                                   # changing transition part way would cut this one short
        finally:
            self.show_edge([])
            if before.get("transitionName") and before["transitionName"] != slide:
                obs.ask("SetCurrentSceneTransition", {"transitionName": before["transitionName"]})
            if before.get("transitionDuration"):
                obs.ask("SetCurrentSceneTransitionDuration", {"transitionDuration": before["transitionDuration"]})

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
        if config[kind] and not self.playing:
            ended = self.with_ticket[key] = threading.Event()
            try:
                self.start(config[kind], queue=False, until=ended)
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
        if parts[0] == "swipe":
            if len(parts) < 2 or parts[1] not in SWIPES:
                return f"{word} swipe up, down, left or right, and a scene's name if you want a particular one."
            self.swipe(parts[1], " ".join(rest.split()[2:]))
            return ""
        names = self.names(config)
        if parts[0] not in names and parts[0] not in MOVES:
            return f"Moves are: {', '.join(names)}, or back." if names else "No moves are set up yet."
        try:
            self.start(parts[0], int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else None)
        except ValueError as error:
            return str(error)
        return ""
