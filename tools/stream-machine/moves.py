"""Scene moves: OBS slides one source, A, aside to bring in another, B. The new layout stays until another is asked for.
A and B can be any two sources in the scene: a game, a camera, a video, a chat window. Each scene has its own list of
moves, each with a name, so the same name can bring in something different from one scene to the next.

Where everything was before the first move in a scene is written down before anything moves, and kept until the scene is
put back, however many layouts come in between and even if the app or OBS is closed."""
import base64
import math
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
}
CORNERS = ("bottom-right", "bottom-left", "top-right", "top-left")
NAME = re.compile(r"[a-z0-9_-]{1,30}")
MOST_ROWS = 40
# Going through a feed: up or left is on to the next scene, down or right back to the one before.
SWIPES = {"up": 1, "left": 1, "down": -1, "right": -1}
# The side of the incoming scene that meets the outgoing one. An edge drawn there is carried across by OBS with the scene.
LEADING = {"up": "top", "down": "bottom", "left": "left", "right": "right"}
# Where the camera can sit: the corners, the middle of each side, and the middle. As (across, down), 0 to 2.
SPOTS = {"top-left": (0, 0), "top": (1, 0), "top-right": (2, 0), "left": (0, 1), "middle": (1, 1), "right": (2, 1),
         "bottom-left": (0, 2), "bottom": (1, 2), "bottom-right": (2, 2)}
CLAIM_FOR = 12                        # seconds a card's claim on the screen lasts unless its overlay says again that it is there
LIFT, CARRY, DROP = 6, 22, 8          # steps to pick the camera up, carry it, and let it settle
NO_SLIDE = "OBS has no Slide transition yet. In OBS, under Scene Transitions, press + and choose Slide, once."
# What OBS lets us set on a source's place, and so what is needed to put it back.
KEPT = ("positionX", "positionY", "rotation", "scaleX", "scaleY", "alignment", "boundsType", "boundsAlignment", "boundsWidth",
        "boundsHeight", "cropLeft", "cropRight", "cropTop", "cropBottom", "cropToBounds")
SLIDE = 0.6                  # seconds to get there, and to get back
STEPS = 36                   # one for each frame at 60 a second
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


def touched(now, placed):
    """Whether something is somewhere other than where a layout left it, which means a person has moved it since."""
    return bool(placed) and (any(abs(a - b) > 2 for a, b in zip(now[:4], placed[:4])) or abs(now[4] - placed[4]) > 1)


def together(obs, requests):
    """Does them in one frame where the connection can, and one after another where it cannot."""
    if len(requests) > 1 and hasattr(obs, "batch"):
        obs.batch(requests)
    else:
        for kind, data in requests:
            obs.ask(kind, data)


def between(start, end, share):
    eased = share * share * (3 - 2 * share)
    return tuple(a + (b - a) * eased for a, b in zip(start, end))


def corner(where, width, height):
    wide, high, gap = width * 0.28, height * 0.28, width * 0.015
    x = wide / 2 + gap if where.endswith("left") else width - wide / 2 - gap
    y = high / 2 + gap if where.startswith("top") else height - high / 2 - gap
    return (x, y, wide, high, 0)


def plan(move, config, width, height):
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
    return {"a": (width * 0.39, height * 0.39, width * 0.78, height * 0.78, 0), "b": whole}, ("a", "b")


def entry(move, config, width, height):
    """Where the incoming picture waits, just off screen, so that it is pulled in with its edge against the one leaving."""
    flip = config["side"] == "right"
    return {"split": (width * (-0.25 if flip else 1.25), height / 2, width / 2, height, 0),
            "stack": (width / 2, height * 1.25, width, height / 2, 0),
            "pip": (width * 1.5, height / 2, width, height, 0),
            "squeeze": (width / 2, height / 2, width, height, 0)}.get(move)   # a backdrop: there already as A shrinks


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
    return [dict(line, at=round(max(0.0, min(1.0, line["at"])), 4)) for line in lines]


def outline(place, width, height):
    """A frame round something small that sits over something else, as shares of the screen."""
    x, y, wide, high, _ = place
    return {"box": [round((x - wide / 2) / width, 4), round((y - high / 2) / height, 4), round(wide / width, 4), round(high / height, 4)]}


def spot_place(spot, width, height, wide, high):
    """Where a picture of this size sits for one of the nine spots, a small gap in from the edges."""
    across, down = SPOTS[spot]
    gap = width * 0.015
    return ((wide / 2 + gap, width / 2, width - wide / 2 - gap)[across], (high / 2 + gap, height / 2, height - high / 2 - gap)[down], wide, high, 0)


def carried(start, end, step):
    """The camera at one step of being picked up, carried and dropped: a little larger while held, leaning into the way it
    goes, and settling with a small bounce."""
    if step <= LIFT:
        grow = 1 + 0.08 * (step / LIFT)
        return (start[0], start[1], start[2] * grow, start[3] * grow, 0), True
    if step <= LIFT + CARRY:
        share = (step - LIFT) / CARRY
        x, y, wide, high, _ = between((start[0], start[1], start[2] * 1.08, start[3] * 1.08, 0), (end[0], end[1], end[2] * 1.08, end[3] * 1.08, 0), share)
        lean = 4 * math.sin(math.pi * share) * (1 if end[0] > start[0] + 1 else -1 if end[0] < start[0] - 1 else 0)
        return (x, y, wide, high, lean), True
    share = (step - LIFT - CARRY) / DROP
    grow = 1 + 0.08 * (1 - share) - 0.07 * math.sin(math.pi * share)
    return (end[0], end[1], end[2] * grow, end[3] * grow, 0), False


def jpeg(data):
    """A picture from OBS as something the page may show, or nothing. OBS says what the picture is in its own words, so what is trusted is
    the picture's first bytes, which are those of a jpeg, and that all of it is plain base64."""
    found = re.fullmatch(r"(?:data:image/[a-z]+;base64,)?([A-Za-z0-9+/]+={0,2})", data) if isinstance(data, str) and len(data) < 400_000 else None
    try:
        if found and base64.b64decode(found.group(1)[:8] + "=" * (-len(found.group(1)[:8]) % 4))[:3] == b"\xff\xd8\xff":
            return "data:image/jpeg;base64," + found.group(1)
    except ValueError:
        pass
    return ""


class NotHere(ObsError):
    """The scene OBS is showing has no move by that name, which is only worth saying to somebody who asked for it."""


def row(sent):
    """One move in a scene's list, checked."""
    if not isinstance(sent, dict) or sent.get("move") not in MOVES:
        raise ValueError("Choose what kind of move each one is.")
    name = str(sent.get("name") or sent["move"]).strip().lower().replace(" ", "-")
    if not NAME.fullmatch(name) or name in ("back", "cam") or name.startswith(("swipe", "cam-")):
        raise ValueError(f"{name} cannot be a name. Use letters, numbers and hyphens, and not the words back, swipe or cam.")
    return {"name": name, "move": sent["move"], "a": str(sent.get("a", "")).strip()[:200], "b": str(sent.get("b", "")).strip()[:200],
            "cam": sent["cam"] if sent.get("cam") in SPOTS else "", "side": "right" if sent.get("side") == "right" else "left",
            "corner": sent["corner"] if sent.get("corner") in CORNERS else CORNERS[0]}


class Moves:
    def __init__(self, settings, undo, obs, turns=None, sleep=time.sleep, background=True):
        self.settings, self.undo, self.obs, self.turns = settings, undo, obs, turns
        self.sleep, self.background = sleep, background
        self.lock = threading.RLock()
        self.one = threading.RLock()                 # one thing moving at a time
        self.playing = None                          # (name, the event that ends it), for a move with an end to it
        self.replaced = set()                        # ends belonging to moves something else has taken over from
        self.clock = time.monotonic
        self.aside = {}                              # each source while it is out of an alert's way: where it was, and where it went
        self.coming_back = None                      # a timer, so that alerts that follow one another do not make it dart about
        self.claims = {}                             # card url -> (where it is, as shares of its overlay, when the claim lapses)
        self.lapse = None                            # a timer for the first claim to lapse
        if background:
            threading.Thread(target=self.watch_sources, daemon=True).start()
        self.showing = ""                            # the scene last moved or swiped to
        self.with_ticket = {}
        self.problem = ""
        self.show_edge = lambda lines: None          # told where the seam is, for the Move Edge overlay

    # ---- settings ----------------------------------------------------------------------------------------------------

    def config(self):
        usual = {"on": False, "word": "!move", "bits": "", "clips": "", "scenes": {}, "feed": [], "swipeMs": 500, "stage": {}, "keepClear": [], "keepClearSources": [], "dodge": True}
        return dict(usual, **self.settings.get("moves", {}))

    def names(self, config=None):
        """Every name any scene has given a move, for the places that set one off."""
        return sorted({one["name"] for rows in (config or self.config())["scenes"].values() for one in rows})

    def stage(self, scene, config=None):
        """What a scene is built round: its main content, its camera, how big that is and where it was last put."""
        return dict({"main": "", "camera": "", "size": 25, "spot": "bottom-right", "dodgers": []}, **(config or self.config())["stage"].get(scene, {}))

    def save(self, sent):
        kept = self.config()
        if "scene" in sent and "stage" in sent:
            scene, given = str(sent["scene"])[:200], sent["stage"]
            if not scene or not isinstance(given, dict):
                raise ValueError("Those are not the settings for a scene.")
            made = self.stage(scene, kept)
            for key in ("main", "camera"):
                if key in given:
                    made[key] = str(given[key]).strip()[:200]
            if "dodgers" in given:                       # other sources that also step out of the way, as the camera does
                names = given["dodgers"]
                if not isinstance(names, list) or len(names) > 8 or not all(isinstance(one, str) and 0 < len(one) <= 200 for one in names):
                    raise ValueError("Those are not sources.")
                made["dodgers"] = list(dict.fromkeys(names))
            if made["main"] in made["dodgers"] or made["camera"] in made["dodgers"]:
                raise ValueError("The main content and the camera are not among the others that move.")
            if "size" in given:
                if not isinstance(given["size"], int) or not 8 <= given["size"] <= 60:
                    raise ValueError("The camera is from 8 to 60 percent of the screen's width.")
                made["size"] = given["size"]
            if made["main"] and made["main"] == made["camera"]:
                raise ValueError("The main content and the camera are two different sources.")
            kept["stage"] = dict(kept["stage"], **{scene: made})
        if "scene" in sent and "rows" in sent:         # one scene's whole list
            scene, rows = str(sent["scene"])[:200], sent.get("rows")
            if not scene or not isinstance(rows, list) or len(rows) > MOST_ROWS:
                raise ValueError("Those are not the moves for a scene.")
            made = [row(one) for one in rows]
            twice = next((one["name"] for number, one in enumerate(made) if one["name"] in [o["name"] for o in made[:number]]), None)
            if twice:
                raise ValueError(f"Two moves in {scene} are called {twice}.")
            kept["scenes"] = {name: list_ for name, list_ in dict(kept["scenes"], **{scene: made}).items() if list_}
        for key in ("on", "dodge"):
            if key in sent:
                kept[key] = sent[key] is True
        if "keepClearSources" in sent:                 # sources in OBS the camera keeps clear of whenever they are showing
            given = sent["keepClearSources"]
            if not isinstance(given, list) or len(given) > 20 or not all(isinstance(one, str) and 0 < len(one) <= 200 for one in given):
                raise ValueError("Those are not sources.")
            kept["keepClearSources"] = list(dict.fromkeys(given))
        if "copyStage" in sent:                        # one scene's camera rules, for other scenes to use too
            given = sent["copyStage"]
            if not isinstance(given, dict) or not isinstance(given.get("to"), list) or len(given["to"]) > 100:
                raise ValueError("Choose the scene to copy from and the scenes to copy to.")
            mine = self.stage(str(given.get("from", ""))[:200], kept)
            for scene in {str(one)[:200] for one in given["to"] if one}:
                copied = dict(self.stage(scene, kept), **{key: mine[key] for key in ("camera", "size", "spot", "dodgers")})
                if copied["main"] and copied["main"] in [copied["camera"]] + copied["dodgers"]:
                    copied["main"] = ""             # that scene's main content is the very source this one has as its camera
                kept["stage"] = dict(kept["stage"], **{scene: copied})
        if "keepClear" in sent:                        # overlays whose shown parts the camera keeps out of the way of
            given = sent["keepClear"]
            if not isinstance(given, list) or len(given) > 60 or not all(isinstance(one, str) and 0 < len(one) <= 80 for one in given):
                raise ValueError("Those are not overlays.")
            kept["keepClear"] = sorted(set(given))
        if "forget" in sent or "rename" in sent:       # for a scene since renamed or removed in OBS
            old, new = str(sent.get("rename") or sent.get("forget"))[:200], str(sent.get("to", ""))[:200]
            for key in ("scenes", "stage"):
                held = dict(kept[key])
                found = held.pop(old, None)
                if found and "rename" in sent and new and new not in held:
                    held[new] = found
                kept[key] = held
        if "word" in sent:
            word = str(sent["word"]).strip().lower()[:30]
            if not word.startswith("!") or len(word) < 2 or " " in word:
                raise ValueError("The chat word starts with ! and has no spaces.")
            kept["word"] = word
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
                if name and name not in self.names(kept) and name[6:] not in SWIPES and name[4:] not in SPOTS:
                    raise ValueError(f"There is no move called {name}.")
                kept[key] = name
        self.settings.set("moves", kept)

    def status(self):
        playing, config = self.playing, self.config()
        return {"config": config, "kinds": [{"id": key, "label": label} for key, label in MOVES.items()], "names": self.names(config),
                "spots": list(SPOTS), "cameras": any(one.get("camera") for one in config["stage"].values()),
                "corners": list(CORNERS), "playing": playing[0] if playing else "", "problem": self.problem,
                "moved": {scene: kept["name"] for scene, kept in self.layouts().items()}}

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

    def preview(self, scene):
        """A small picture of a scene as OBS draws it, for the page to show behind the camera's nine spots."""
        def work(obs):
            found = obs.ask("GetSceneList").get("scenes", [])
            if scene not in [s["sceneName"] for s in found]:
                raise NotHere(f"OBS has no scene called {scene}.")
            data = obs.ask("GetSourceScreenshot", {"sourceName": scene, "imageFormat": "jpg", "imageWidth": 480, "imageHeight": 270,
                                                   "imageCompressionQuality": 55}).get("imageData", "")
            return jpeg(data)
        return self.obs.run(work)

    # ---- what is moved -----------------------------------------------------------------------------------------------

    def layouts(self):
        """scene -> the layout it is in now, with how everything in it was before the first move."""
        return self.undo.get("layouts") or {}

    def remember(self, scene, kept):
        every = self.layouts()
        if kept:
            every[scene] = kept
        else:
            every.pop(scene, None)
        self.undo.set("layouts", every)

    def standing(self):
        """The edges each moved scene is left with, for the Move Edge overlay to show whenever that scene is."""
        found = {}
        for scene, kept in self.layouts().items():
            seam = kept.get("seam")
            if not seam:
                continue
            if seam["move"] in IN_TURN:
                found[scene] = [outline(seam["a"][1], *seam["size"])]
            else:
                places = {"a": seam["a"][1], **({"b": seam["to"]} if seam["to"] else {})}
                found[scene] = edges(seam["move"], seam, places, *seam["size"])
        return found

    # ---- moving ------------------------------------------------------------------------------------------------------

    def start(self, name, seconds=None, queue=True, until=None):
        """Make the move of this name in the scene showing. The layout stays, unless `seconds` or `until` give it an end, in
        which case the scene then goes back to what it was before this move."""
        name = str(name).lower()
        config = self.config()
        if name.startswith("swipe-") and name[6:] in SWIPES:
            return self.swipe(name[6:])
        if name.startswith("cam-") and name[4:] in SPOTS:
            return self.camera(name[4:])
        if name not in self.names(config) and name not in MOVES:
            raise ValueError(f"No move is called {name}. Add one on the Scene moves page.")
        if self.playing and until is None:
            self.take_over()
        ended = until or threading.Event()
        work = lambda: self.play(name, config, seconds, ended, queue, until is not None)
        if self.background:
            threading.Thread(target=work, daemon=True).start()
        else:
            work()
        return ended

    def take_over(self):
        """Something else has been asked for: a move waiting out its time lets it be, and does not undo itself."""
        playing = self.playing
        if playing:
            self.replaced.add(playing[1])
            playing[1].set()

    def play(self, name, config, seconds, ended, queue, going_with=False):
        who = f"move{id(ended)}"
        try:
            with self.one:
                if ended.is_set():
                    return
                # On its own a move waits its turn, so as not to happen in the middle of an alert. It holds the turn only
                # while it is moving. One going with an alert is part of that alert's turn.
                if queue and self.turns:
                    while not self.turns.ask(who, "silent", who):
                        if ended.wait(0.2):
                            return
                try:
                    self.problem = ""
                    found = self.obs.run(lambda obs: self.go(obs, name, config))
                finally:
                    if queue and self.turns:
                        self.turns.done(who)
                hold = LONGEST if going_with else seconds
                if not hold:
                    return
                self.playing = (name, ended)
            ended.wait(max(3, min(LONGEST, int(hold))))
            with self.one:
                if ended in self.replaced:
                    return
                if found["previous"]:
                    self.obs.run(lambda obs: self.go(obs, found["previous"], config, found["scene"]))
                else:
                    self.put_back(found["scene"], slide=True)
        except NotHere as error:
            if not going_with:
                self.problem = str(error)
        except ValueError as error:
            self.problem = str(error)
        finally:
            self.replaced.discard(ended)
            if self.playing and self.playing[1] is ended:
                self.playing = None

    def check(self, name):
        """Says now, before anything is waited for, why a move could not be made."""
        config = self.config()
        self.obs.run(lambda obs: self.look(obs, str(name).lower(), config))

    def look(self, obs, name, config, scene=""):
        """The scene, the move of that name in it, its size and its two sources, or why it cannot be made."""
        scene = scene or obs.ask("GetCurrentProgramScene").get("currentProgramSceneName", "")
        rows = config["scenes"].get(scene, [])
        one = next((r for r in rows if r["name"] == name), None) or next((r for r in rows if r["move"] == name), None)
        if not one:
            raise NotHere(f"The scene {scene} has no move called {name}.")
        one = dict(one, a=one["a"] or self.stage(scene, config)["main"])        # with no A of its own, it moves the main content
        if not one["a"]:
            raise ObsError(f"{one['name']} in {scene} has no source A, and the scene has no main content chosen.")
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

    def go(self, obs, name, config, scene=""):
        """Takes the scene from however it is now to the named layout."""
        scene, one, width, height, found = self.look(obs, name, config, scene)
        move, config = one["move"], dict(config, side=one["side"], corner=one["corner"])
        old = self.layouts().get(scene) or {}
        first = {item["id"]: item for item in old.get("items", [])}       # how each was before any move
        placed = old.get("placed") or {}
        self.bring_camera(obs, scene, one, config, found)
        # Anything moved by hand since the last layout is where it belongs now, and that is what it goes back to.
        for ident in list(first):
            live = obs.ask("GetSceneItemTransform", {"sceneName": scene, "sceneItemId": ident})["sceneItemTransform"] if str(ident) in placed else None
            if live and touched(rect(live), placed[str(ident)]):
                del first[ident]
        shown = {found[part]["id"]: found[part]["enabled"] for part in found}
        current = {part: rect(found[part]["transform"]) for part in found}
        for part in found:
            if found[part]["id"] in first:
                found[part] = dict(first[found[part]["id"]], part=part)
        planned, lift = plan(move, config, width, height)
        places = {part: place for part, place in planned.items() if part in found}
        if "cam" in found:
            aspect = current["cam"][3] / current["cam"][2] if current["cam"][2] else 9 / 16
            wide = width * self.stage(scene, config)["size"] / 100
            places["cam"] = spot_place(one["cam"], width, height, wide, wide * aspect)
        ids = {part: found[part]["id"] for part in places}
        leaving = [item for ident, item in first.items() if ident not in ids.values()]
        coming = entry(move, config, width, height)
        already = "b" in places and ids["b"] in first and shown[ids["b"]]
        if coming and "b" in places:
            found["b"]["from"] = list(coming)
        fill = True                          # trimmed to fill, so there are no black bars
        # The seam is worked out even with nothing chosen to fill the space, so the edge still leads the way.
        seam = {"move": move, "side": config["side"], "size": [width, height],
                "from": list(current["b"] if already else coming) if coming else None,
                "to": list(planned["b"]) if "b" in planned else None,
                "a": [list(current["a"]), list(planned.get("a", current["a"]))], "fill": fill}
        kept = {"name": one["name"], "seam": seam, "items": [found[part] for part in places]}
        # Written down first: whatever happens next, this is how the scene is put back.
        self.remember(scene, dict(kept, items=kept["items"] + leaving))
        self.showing = scene
        starts, ends = {}, dict(places)
        for part in places:
            live = shown[ids[part]] and current[part][2] and current[part][3]
            if part == "b" and coming and not already:
                starts[part] = coming
            else:
                # A source that was not showing has nowhere to slide from, so it grows from where it is going.
                starts[part] = current[part] if live else (places[part][0], places[part][1], 1, 1, 0)
            if not shown[ids[part]]:
                if part == "b" and coming:                 # put where it comes in from before it can be seen
                    obs.ask("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": ids[part], "sceneItemTransform": frame(coming, fill)})
                obs.ask("SetSceneItemEnabled", {"sceneName": scene, "sceneItemId": ids[part], "sceneItemEnabled": True})
        for number, item in enumerate(leaving):            # what the last layout used and this one does not
            key = f"leaving{number}"
            ids[key] = item["id"]
            starts[key] = rect(obs.ask("GetSceneItemTransform", {"sceneName": scene, "sceneItemId": item["id"]})["sceneItemTransform"])
            ends[key] = tuple(item["from"]) if item.get("from") else rect(item["transform"])
        for item in sorted(first.values(), key=lambda item: item["index"]):      # the last layout's lifting is undone
            obs.ask("SetSceneItemIndex", {"sceneName": scene, "sceneItemId": item["id"], "sceneItemIndex": item["index"]})
        self.keep_on_top(obs, scene, config, [ids[part] for part in ids if part != "cam"])
        if "cam" in ids:
            for part in ("a", "b"):
                if part in ids:
                    self.over(obs, scene, ids["cam"], ids[part])
        follow = lambda share: self.seam_at(seam, share)
        if move in IN_TURN and lift and lift[0] in places and lift[1] in places:
            small, big = lift
            self.over(obs, scene, ids[big], ids[small])
            self.slide(obs, scene, {key: ident for key, ident in ids.items() if key != small}, starts, ends, fill, follow)
            point = (places[small][0], places[small][1], 1, 1, 0)
            obs.ask("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": ids[small], "sceneItemTransform": frame(point, fill)})
            self.over(obs, scene, ids[small], ids[big])
            self.slide(obs, scene, {small: ids[small]}, {small: point}, places, fill,
                       lambda share: self.show_edge([outline(between(point, places[small], share), width, height)]))
        else:
            if lift and lift[0] in places and lift[1] in places:
                self.over(obs, scene, ids[lift[0]], ids[lift[1]])
            self.slide(obs, scene, ids, starts, ends, fill, follow)
        self.leave(obs, scene, leaving)
        self.remember(scene, dict(kept, placed={str(ids[part]): list(places[part]) for part in places}))
        return {"scene": scene, "items": found, "places": places, "move": move,
                "previous": old.get("name", "") if old.get("name") != one["name"] else ""}

    def bring_camera(self, obs, scene, one, config, found):
        """Adds the camera to what a move acts on, where the move says which spot it should go to."""
        name = self.stage(scene, config)["camera"]
        if not one["cam"] or not name or name in (one["a"], one["b"]):
            return
        item = next((i for i in obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or [] if i.get("sourceName") == name), None)
        if item:
            transform = obs.ask("GetSceneItemTransform", {"sceneName": scene, "sceneItemId": item["sceneItemId"]})["sceneItemTransform"]
            found["cam"] = {"part": "cam", "id": item["sceneItemId"], "name": name, "transform": transform,
                            "index": item.get("sceneItemIndex", 0), "enabled": item.get("sceneItemEnabled", True)}

    def leave(self, obs, scene, items):
        """Puts sources exactly as they were before any move touched them."""
        for item in items:
            if not item["enabled"]:
                obs.ask("SetSceneItemEnabled", {"sceneName": scene, "sceneItemId": item["id"], "sceneItemEnabled": False})
            obs.ask("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": item["id"], "sceneItemTransform": restorable(item["transform"])})
        for item in sorted(items, key=lambda item: item["index"]):
            obs.ask("SetSceneItemIndex", {"sceneName": scene, "sceneItemId": item["id"], "sceneItemIndex": item["index"]})

    def keep_on_top(self, obs, scene, config, moving):
        """The camera decorates whatever else is going on, so it is lifted over what a layout is about to move."""
        name = self.stage(scene, config)["camera"]
        found = next((i for i in obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or [] if i.get("sourceName") == name), None)
        if found and found["sceneItemId"] not in moving:
            for ident in moving:
                self.over(obs, scene, found["sceneItemId"], ident)

    # ---- the camera and the main content -----------------------------------------------------------------------------

    def camera(self, spot):
        """Picks the camera up and drops it at one of the nine spots. It stays there."""
        if spot not in SPOTS:
            raise ValueError(f"The camera can go to: {', '.join(SPOTS)}.")
        self.in_background(lambda obs: self.carry(obs, spot, self.config()))

    def fill_screen(self):
        """Makes the scene's main content fill the screen, for everything else to sit round."""
        self.in_background(lambda obs: self.fill_main(obs, self.config()))

    def in_background(self, job):
        def work():
            with self.one:
                try:
                    self.obs.run(job)
                    self.problem = ""
                except ValueError as error:
                    self.show_edge([])
                    self.problem = str(error)
        if self.background:
            threading.Thread(target=work, daemon=True).start()
        else:
            work()

    def setup(self, scene, main, other):
        """Names a scene's main content and gives it the usual moves between that and another source."""
        if not main or not other or main == other:
            raise ValueError("Choose two different sources: the main content, and what the moves bring in.")
        self.save({"scene": scene, "stage": {"main": main}})
        rows = self.config()["scenes"].get(scene, [])
        have = {one["name"] for one in rows}
        self.save({"scene": scene, "rows": rows + [{"name": move, "move": move, "a": "", "b": other} for move in MOVES if move not in have]})

    def lower(self, scene, name):
        """Puts a source at the very bottom of a scene, under everything else."""
        def work(obs):
            item = next((i for i in obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or [] if i.get("sourceName") == name), None)
            if item:
                obs.ask("SetSceneItemIndex", {"sceneName": scene, "sceneItemId": item["sceneItemId"], "sceneItemIndex": 0})
        self.obs.run(work)

    def part_of_stage(self, obs, config, part):
        scene = obs.ask("GetCurrentProgramScene").get("currentProgramSceneName", "")
        name = self.stage(scene, config)[part]
        words = "camera" if part == "camera" else "main content"
        if not name:
            raise NotHere(f"The scene {scene} has no {words} chosen.")
        item = next((i for i in obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or [] if i.get("sourceName") == name), None)
        if not item:
            raise ObsError(f"{name} is not in the scene {scene}.")
        transform = obs.ask("GetSceneItemTransform", {"sceneName": scene, "sceneItemId": item["sceneItemId"]})["sceneItemTransform"]
        if not transform.get("sourceWidth", 1):
            raise ObsError(f"{name} has no picture yet. Open what it captures, or check it in OBS, and try again.")
        video = obs.ask("GetVideoSettings")
        return scene, item["sceneItemId"], transform, video.get("baseWidth", 1920), video.get("baseHeight", 1080)

    def let_go(self, scene, ident):
        """A source placed by hand is where it belongs now, so no layout puts it back anywhere else."""
        kept = self.layouts().get(scene)
        if kept:
            kept["items"] = [item for item in kept["items"] if item["id"] != ident]
            self.remember(scene, kept if kept["items"] else None)

    def carry(self, obs, spot, config):
        scene, ident, transform, width, height = self.part_of_stage(obs, config, "camera")
        stage = self.stage(scene, config)
        start = rect(transform)
        shape = start[3] / start[2] if start[2] and start[3] else transform.get("sourceHeight", 9) / max(1, transform.get("sourceWidth", 16))
        wide = width * stage["size"] / 100
        end = spot_place(spot, width, height, wide, wide * shape)
        main = next((i for i in obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or [] if i.get("sourceName") == stage["main"]), None)
        if main:
            self.over(obs, scene, ident, main["sceneItemId"])
        self.let_go(scene, ident)
        self.showing = scene
        self.aside.pop(ident, None)                  # put there by hand: nothing is to be given back
        self.glide(obs, scene, ident, transform, start, end, width, height)
        kept = self.config()
        kept["stage"] = dict(kept["stage"], **{scene: dict(self.stage(scene, kept), spot=spot)})
        self.settings.set("moves", kept)

    def glide(self, obs, scene, ident, transform, start, end, width, height):
        """The camera picked up, carried to `end` and dropped."""
        crop = bool(transform.get("cropToBounds"))
        for step in range(1, LIFT + CARRY + DROP + 1):
            place, held = carried(start, end, step)
            self.show_edge([{"grab": outline(place, width, height)["box"], "turn": round(place[4], 2), "held": held}])
            obs.ask("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": ident, "sceneItemTransform": frame(place, crop)})
            self.sleep(0.025)
        obs.ask("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": ident, "sceneItemTransform": frame(end, crop)})
        self.sleep(0.2)
        self.show_edge([])

    # ---- stepping out of an alert's way ------------------------------------------------------------------------------

    def dodge(self, url, shares, ttl=CLAIM_FOR):
        """An overlay is showing a card at `shares` of its own size, or has finished with it (None). Every card showing is a claim on
        part of the screen, and a claim lapses unless the overlay says again that it is still there, so a card that was never taken
        down, because OBS refreshed its source, cannot keep the camera away. If the camera is under a claim it is shunted to the nearest
        spot that is not under any, and brought back once no claim is left."""
        if not self.config()["dodge"]:
            return
        now = self.clock()
        with self.lock:
            held = self.claims.get(url)
            if shares is not None and held and held[0] == list(shares) and held[1] > now:
                self.claims[url] = (held[0], now + ttl)          # still the same card, so no more than a longer wait
                self.watch_claims()
                return
            if shares is None:
                self.claims.pop(url, None)
            else:
                self.claims[url] = (list(shares), now + ttl)
        self.settle()

    def claim(self, name, rect, seconds=30):
        """Another program says part of the screen is taken, as shares of the whole canvas, for a number of seconds, or says it is free (None)."""
        name = str(name or "").strip()[:40]
        if not name:
            raise ValueError("Name what is taking the space.")
        if rect is not None and not (isinstance(rect, list) and len(rect) == 4 and all(isinstance(n, (int, float)) and not isinstance(n, bool) and 0 <= n <= 1 for n in rect)):
            raise ValueError("That is not a part of the screen: give left, top, width and height as shares of it, from 0 to 1.")
        if not isinstance(seconds, (int, float)) or isinstance(seconds, bool) or not 1 <= seconds <= 600:
            raise ValueError("A claim lasts from 1 to 600 seconds.")
        self.dodge("ext:" + name, rect, seconds)


    def settle(self):
        """Does what the claims now ask: out of the way of every card showing, or back where it was when there are none."""
        now = self.clock()
        with self.lock:
            self.claims = {url: claim for url, claim in self.claims.items() if claim[1] > now}
            live = {url: claim[0] for url, claim in self.claims.items()}
            self.watch_claims()
            if self.coming_back:
                self.coming_back.cancel()
                self.coming_back = None
        if live:
            self.in_background(lambda obs: self.step_aside(obs, live, self.config()))
        elif not self.background:
            self.in_background(self.step_back)
        else:
            timer = self.coming_back = threading.Timer(0.8, lambda: self.in_background(self.step_back))
            timer.daemon = True
            timer.start()

    def watch_claims(self):
        """Wakes up when the first claim will lapse, to see whether the camera can come back."""
        if self.lapse:
            self.lapse.cancel()
            self.lapse = None
        if not self.claims or not self.background:
            return
        timer = self.lapse = threading.Timer(max(0.05, min(c[1] for c in self.claims.values()) - self.clock()) + 0.05, self.settle)
        timer.daemon = True
        timer.start()

    def cards_now(self, obs, scene, claims, config):
        """Everything the camera is to keep clear of, as places on the canvas: the cards overlays have claimed that are showing in the scene
        that is showing, the claims other programs have made, and the sources in OBS it was told to keep clear of whenever they show."""
        video = obs.ask("GetVideoSettings")
        width, height = video.get("baseWidth", 1920), video.get("baseHeight", 1080)
        items = obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or []
        found = [(shares[0] * width, shares[1] * height, shares[2] * width, shares[3] * height) for url, shares in claims.items() if url.startswith("ext:")]
        urls = {}
        if any(not url.startswith("ext:") for url in claims):
            for one in obs.ask("GetInputList", {"inputKind": "browser_source"}).get("inputs") or []:
                url = (obs.ask("GetInputSettings", {"inputName": one["inputName"]}).get("inputSettings") or {}).get("url")
                if url in claims:
                    urls[one["inputName"]] = url
        for item in items:
            if not item.get("sceneItemEnabled", True):
                continue
            name = item.get("sourceName")
            if name not in urls and name not in config["keepClearSources"]:
                continue
            x, y, wide, high, _ = rect(obs.ask("GetSceneItemTransform", {"sceneName": scene, "sceneItemId": item["sceneItemId"]})["sceneItemTransform"])
            left, top = x - wide / 2, y - high / 2
            if name in urls:
                shares = claims[urls[name]]
                found.append((left + shares[0] * wide, top + shares[1] * high, shares[2] * wide, shares[3] * high))
            else:
                found.append((left, top, wide, high))
        return found, items, width, height

    def step_aside(self, obs, claims, config, seen=None):
        scene = obs.ask("GetCurrentProgramScene").get("currentProgramSceneName", "")
        stage = self.stage(scene, config)
        movers = [name for name in [stage["camera"]] + list(stage["dodgers"]) if name]
        if not movers:
            return
        cards, items, width, height = seen or self.cards_now(obs, scene, claims, config)
        if not cards:
            return
        gap = width * 0.012
        taken = list(cards)

        def covers(place):
            return sum(max(0, min(place[0] + place[2] / 2, card[0] + card[2] + gap) - max(place[0] - place[2] / 2, card[0] - gap)) *
                       max(0, min(place[1] + place[3] / 2, card[1] + card[3] + gap) - max(place[1] - place[3] / 2, card[1] - gap)) for card in taken)
        for name in movers:
            item = next((i for i in items if i.get("sourceName") == name), None)
            if not item:
                continue
            ident = item["sceneItemId"]
            transform = obs.ask("GetSceneItemTransform", {"sceneName": scene, "sceneItemId": ident})["sceneItemTransform"]
            if not transform.get("sourceWidth", 1):
                continue
            now = rect(transform)
            if covers(now):
                shape = now[3] / now[2] if now[2] else 9 / 16
                options = [spot_place(spot, width, height, now[2], now[2] * shape) for spot in SPOTS]
                end = min(options, key=lambda place: (covers(place) > 0, covers(place), math.hypot(place[0] - now[0], place[1] - now[1])))
                origin = self.aside[ident]["from"] if ident in self.aside else now
                self.showing = scene
                self.glide(obs, scene, ident, transform, now, end, width, height)
                self.aside[ident] = {"scene": scene, "id": ident, "from": origin, "placed": end}
                now = end
            taken.append((now[0] - now[2] / 2, now[1] - now[3] / 2, now[2], now[3]))     # the next to move keeps clear of this one too

    def poll(self, obs):
        """For the sources the camera keeps clear of whenever they show, which say nothing themselves: look, and move or return it."""
        config = self.config()
        if not config["dodge"] or not config["keepClearSources"]:
            return
        now = self.clock()
        with self.lock:
            live = {url: claim[0] for url, claim in self.claims.items() if claim[1] > now}
        scene = obs.ask("GetCurrentProgramScene").get("currentProgramSceneName", "")
        seen = self.cards_now(obs, scene, live, config)
        if seen[0]:
            self.step_aside(obs, live, config, seen)
        elif self.aside and not live and not self.coming_back:
            self.step_back(obs)

    def watch_sources(self):
        """A quiet look every couple of seconds, only while there are sources to keep clear of. It never reports that OBS is away."""
        while True:
            time.sleep(2)
            try:
                config = self.config()
                if config["dodge"] and config["keepClearSources"]:
                    with self.one:
                        self.obs.run(self.poll)
            except (ValueError, OSError):
                pass

    def step_back(self, obs):
        gone, self.aside = self.aside, {}
        if not gone:
            return
        scene = obs.ask("GetCurrentProgramScene").get("currentProgramSceneName", "")
        video = obs.ask("GetVideoSettings")
        for one in gone.values():
            live = obs.ask("GetSceneItemTransform", {"sceneName": one["scene"], "sceneItemId": one["id"]})["sceneItemTransform"]
            if touched(rect(live), one["placed"]):
                continue                                 # somebody has put it somewhere since, and that is where it stays
            if scene != one["scene"]:                    # not on screen, so there is nothing to show
                obs.ask("SetSceneItemTransform", {"sceneName": one["scene"], "sceneItemId": one["id"], "sceneItemTransform": frame(one["from"], bool(live.get("cropToBounds")))})
                continue
            self.showing = scene
            self.glide(obs, scene, one["id"], live, rect(live), tuple(one["from"]), video.get("baseWidth", 1920), video.get("baseHeight", 1080))

    def fill_main(self, obs, config):
        scene, ident, transform, width, height = self.part_of_stage(obs, config, "main")
        self.let_go(scene, ident)
        whole = (width / 2, height / 2, width, height, 0)
        start = rect(transform)
        self.slide(obs, scene, {"main": ident}, {"main": start if start[2] and start[3] else whole}, {"main": whole}, True)
        self.keep_on_top(obs, scene, config, [ident])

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
        """Moves them there together. Each step is one request OBS carries out within a single frame, and steps are paced by
        the clock, so a slow answer makes it skip ahead instead of taking longer."""
        began = self.clock()
        for step in range(1, STEPS + 1):
            if step < STEPS and self.clock() - began > SLIDE * (step + 1) / STEPS:
                continue
            # The edge is told first: a browser source takes a frame or two longer to draw than OBS takes to move its sources.
            if each:
                each(step / STEPS)
            together(obs, [("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": ident, "sceneItemTransform":
                                                      frame(between(starts[part], ends[part], step / STEPS), fill)}) for part, ident in ids.items()])
            self.sleep(max(0.0, began + SLIDE * step / STEPS - self.clock()))

    def put_back(self, scene="", slide=False):
        """Returns one scene, or every moved scene, to how it was. A scene that has gone from OBS is forgotten. False if
        anything could not be done, and what it needs is kept."""
        with self.one:
            wanted = [name for name in ([scene] if scene else list(self.layouts())) if name in self.layouts()]
            if not wanted:
                return True
            try:
                there = self.obs.run(lambda obs: [s.get("sceneName") for s in obs.ask("GetSceneList").get("scenes") or []])
            except ValueError as error:
                self.show_edge([])
                self.problem = f"Nothing has been put back yet. {error}"
                return False
            told, done = [], True
            for name in wanted:
                kept = self.layouts()[name]
                if name not in there:
                    self.remember(name, None)
                    told.append(f"{name} is no longer a scene in OBS, so there was nothing to put back there.")
                    continue
                try:
                    left = self.obs.run(lambda obs: self.restore(obs, name, kept, slide))
                except ValueError as error:
                    told.append(f"{name} has not been put back yet. {error}")
                    done = False
                    continue
                if left:
                    told.append(f"{', '.join(left)} in {name} had been moved by hand since, so was left where you put it.")
                self.remember(name, None)
                self.showing = name
            self.show_edge([])
            self.problem = " ".join(told)
            return done

    def restore(self, obs, scene, kept, slide):
        here = {i.get("sceneItemId"): str(i.get("sourceName", "")) for i in
                obs.ask("GetSceneItemList", {"sceneName": scene}).get("sceneItems") or []}
        found = [one for one in kept["items"] if here.get(one["id"]) == one["name"]]     # one since removed is left alone
        seam, placed, left = kept.get("seam"), kept.get("placed") or {}, []
        for one in list(found):
            if str(one["id"]) in placed:
                live = obs.ask("GetSceneItemTransform", {"sceneName": scene, "sceneItemId": one["id"]})["sceneItemTransform"]
                if touched(rect(live), placed[str(one["id"])]):
                    found.remove(one)
                    left.append(one["name"])
        if slide and found:
            ids, starts = {}, {}
            for number, one in enumerate(found):
                ids[number] = one["id"]
                starts[number] = rect(obs.ask("GetSceneItemTransform", {"sceneName": scene, "sceneItemId": one["id"]})["sceneItemTransform"])
            ends = {number: tuple(one["from"]) if one.get("from") else rect(one["transform"]) if one["enabled"] else
                    (starts[number][0], starts[number][1], 1, 1, 0) for number, one in enumerate(found)}
            fill = bool(seam and seam["fill"])
            # The edge runs the seam backwards, from the layout it is in to off the side it came from.
            back = seam and dict(seam, **{"from": list(entry(seam["move"], seam, *seam["size"]) or seam["to"] or ()) or None})
            follow = lambda share: self.seam_at(back, 1 - share)
            small = next((n for n, one in enumerate(found) if one.get("part") == "a"), None)
            big = next((n for n, one in enumerate(found) if one.get("part") == "b"), None)
            if seam and seam["move"] in IN_TURN and small is not None and big is not None:
                point = (starts[small][0], starts[small][1], 1, 1, 0)
                self.slide(obs, scene, {small: ids[small]}, starts, {small: point}, fill,
                           lambda share: self.show_edge([outline(between(starts[small], point, share), *seam["size"])]))
                self.over(obs, scene, ids[big], ids[small])
                obs.ask("SetSceneItemTransform", {"sceneName": scene, "sceneItemId": ids[small], "sceneItemTransform": restorable(found[small]["transform"])})
                self.slide(obs, scene, {number: ident for number, ident in ids.items() if number != small}, starts, ends, fill, follow)
            else:
                self.slide(obs, scene, ids, starts, ends, fill, follow)
        self.leave(obs, scene, found)
        return left

    def back(self, every=False):
        """Put the scene showing, or every moved scene, back to how it was."""
        self.take_over()
        if not self.layouts():
            return

        def work():
            if every:
                return self.put_back(slide=False)
            try:
                scene = self.obs.run(lambda obs: obs.ask("GetCurrentProgramScene").get("currentProgramSceneName", ""))
            except ValueError as error:
                self.problem = str(error)
                return
            self.put_back(scene, slide=True)
        if self.background:
            threading.Thread(target=work, daemon=True).start()
        else:
            work()

    # ---- swiping between scenes --------------------------------------------------------------------------------------

    def swipe(self, direction, scene=""):
        """Slides to another scene, as through a feed: the next or the one before, or the one named."""
        if direction not in SWIPES:
            raise ValueError("Swipe up, down, left or right.")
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
        # How Slide was set, so that a swipe leaves no trace on it: the direction and time are only ever borrowed.
        own = obs.ask("GetCurrentSceneTransition")
        try:
            obs.ask("SetCurrentSceneTransitionDuration", {"transitionDuration": config["swipeMs"]})
            obs.ask("SetCurrentSceneTransitionSettings", {"transitionSettings": {"direction": direction}, "overlay": True})
            self.show_edge([{"lip": LEADING[direction]}])
            self.sleep(0.12)                                   # so the edge is drawn before the incoming scene is first seen
            obs.ask("SetCurrentProgramScene", {"sceneName": wanted})
            self.sleep(config["swipeMs"] / 1000)
            self.showing = wanted
            self.show_edge(self.standing().get(wanted, []))       # the scene arrived at keeps the edges it was left with
            self.sleep(0.25)                                   # changing transition part way would cut this one short
        except Exception:
            self.show_edge([])
            raise
        finally:
            if own.get("transitionSettings") is not None:
                obs.ask("SetCurrentSceneTransitionSettings", {"transitionSettings": own["transitionSettings"], "overlay": True})
            if own.get("transitionDuration"):
                obs.ask("SetCurrentSceneTransitionDuration", {"transitionDuration": own["transitionDuration"]})
            if before.get("transitionName") and before["transitionName"] != slide:
                obs.ask("SetCurrentSceneTransition", {"transitionName": before["transitionName"]})
            if before.get("transitionDuration") and before.get("transitionName") != slide:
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
        if parts[0] == "cam":
            spot = "-".join(parts[1:]).replace("centre", "middle").replace("center", "middle")
            if spot not in SPOTS:
                return f"{word} cam and one of: {', '.join(SPOTS)}."
            self.camera(spot)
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
